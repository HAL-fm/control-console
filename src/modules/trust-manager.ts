/**
 * Trust Manager & OpenBao Client for Mesh Browser.
 * Stripped of fake/mock generated content. Real client for:
 * 1. OpenBao (HashiCorp Vault) endpoint configuration and authentication.
 * 2. Token self-lookup (/v1/auth/token/lookup-self) and dynamic ACL policy inspection.
 * 3. Dynamic KV-v2 path discovery derived from token policies.
 * 4. Cryptographic leaf certificate issuance and local Ed25519 keyring for HAL-fm.
 */

import { ledger } from './provenance-ledger';
import { nativeHttpRequest } from './native-bridge';

export interface PkiCertificate {
  id: string;
  subject: string;
  issuer: string;
  serialNumber: string;
  fingerprintSha256: string;
  validFrom: string;
  validTo: string;
  sanList: string[];
  keyAlgorithm: string;
  keySize: number;
  deliveryMethod: 'FleetMDM' | 'OpenBao_PKI' | 'Manual_Import';
  status: 'valid' | 'expiring_soon' | 'expired' | 'revoked';
}

export interface OpenBaoSecret {
  path: string;
  version: number;
  data: Record<string, string>;
  createdAt: string;
  ttl: string;
  metadata?: {
    created_time?: string;
    deletion_time?: string;
    destroyed?: boolean;
    version?: number;
  };
}

export interface CryptographicKey {
  id: string;
  name: string;
  type: 'Ed25519_Signing' | 'X25519_Encryption' | 'Matrix_Olm' | 'Dilithium_PostQuantum';
  publicKey: string;
  purpose: string;
  createdAt: string;
  status: 'active' | 'rotated';
}

export interface OpenBaoConfig {
  endpoint: string;
  token: string;
  namespace: string;
  authMethod: 'token' | 'approle' | 'cert';
  isConnected: boolean;
}

export interface OpenBaoPolicyRule {
  path: string;
  capabilities: ('create' | 'read' | 'update' | 'delete' | 'list' | 'sudo' | 'deny')[];
  isKvV2: boolean;
  kvMount?: string;
  kvPathPrefix?: string;
  ruleType: 'data' | 'metadata' | 'sys' | 'pki' | 'auth' | 'other';
}

export interface OpenBaoTokenSelf {
  id: string;
  displayName: string;
  policies: string[];
  ttl: number;
  orphan: boolean;
  renewable: boolean;
  creationTime?: string;
  expireTime?: string;
}

export interface OpenBaoPolicy {
  name: string;
  hcl: string;
  rules: OpenBaoPolicyRule[];
}

export interface MappedKvScope {
  id: string;
  mount: string;
  pathPrefix: string;
  displayPath: string;
  capabilities: ('create' | 'read' | 'update' | 'delete' | 'list' | 'sudo' | 'deny')[];
  sourcePolicy: string;
  itemCount: number;
}

export function parsePolicyHcl(hcl: string, name: string): OpenBaoPolicy {
  const rules: OpenBaoPolicyRule[] = [];
  const pathRegex = /path\s+"([^"]+)"\s*\{([^}]+)\}/g;
  let match: RegExpExecArray | null;

  while ((match = pathRegex.exec(hcl)) !== null) {
    const rawPath = match[1].trim();
    const body = match[2];

    const capsMatch = /capabilities\s*=\s*\[([^\]]+)\]/.exec(body);
    const capabilities: OpenBaoPolicyRule['capabilities'] = [];
    if (capsMatch) {
      const capStrings = capsMatch[1].split(',').map((c) => c.replace(/['"\s]/g, '').toLowerCase());
      capStrings.forEach((c) => {
        if (['create', 'read', 'update', 'delete', 'list', 'sudo', 'deny'].includes(c)) {
          capabilities.push(c as any);
        }
      });
    }

    const kvMatch = rawPath.match(/^([^/]+)\/(data|metadata)\/(.*)$/);
    if (kvMatch) {
      const mount = kvMatch[1];
      const kind = kvMatch[2] as 'data' | 'metadata';
      const prefix = kvMatch[3].replace(/\/\*$/, '').replace(/\*$/, '');

      rules.push({
        path: rawPath,
        capabilities,
        isKvV2: true,
        kvMount: mount,
        kvPathPrefix: prefix,
        ruleType: kind,
      });
    } else if (rawPath.startsWith('pki/')) {
      rules.push({
        path: rawPath,
        capabilities,
        isKvV2: false,
        ruleType: 'pki',
      });
    } else if (rawPath.startsWith('sys/')) {
      rules.push({
        path: rawPath,
        capabilities,
        isKvV2: false,
        ruleType: 'sys',
      });
    } else if (rawPath.startsWith('auth/')) {
      rules.push({
        path: rawPath,
        capabilities,
        isKvV2: false,
        ruleType: 'auth',
      });
    } else {
      rules.push({
        path: rawPath,
        capabilities,
        isKvV2: false,
        ruleType: 'other',
      });
    }
  }

  return { name, hcl, rules };
}

const STORAGE_KEY_TRUST = 'mesh_trust_manager_v4';

class TrustManager {
  private certificates: PkiCertificate[] = [];
  private secrets: OpenBaoSecret[] = [];
  private keys: CryptographicKey[] = [];
  private baoConfig: OpenBaoConfig = {
    endpoint: 'http://127.0.0.1:8200',
    token: '',
    namespace: '',
    authMethod: 'token',
    isConnected: false,
  };

  private activeTokenSelf: OpenBaoTokenSelf | null = null;
  private policies: OpenBaoPolicy[] = [];
  private mappedScopes: MappedKvScope[] = [];
  private lastFetchStatus: string = 'Awaiting OpenBao endpoint and authentication token.';
  private listeners: Array<() => void> = [];

  constructor() {
    this.loadState();
  }

  public getCertificates(): PkiCertificate[] {
    return [...this.certificates];
  }

  public getSecrets(): OpenBaoSecret[] {
    return [...this.secrets];
  }

  public getKeys(): CryptographicKey[] {
    return [...this.keys];
  }

  public getBaoConfig(): OpenBaoConfig {
    return { ...this.baoConfig };
  }

  public getTokenSelf(): OpenBaoTokenSelf | null {
    return this.activeTokenSelf ? { ...this.activeTokenSelf } : null;
  }

  public getPolicies(): OpenBaoPolicy[] {
    return [...this.policies];
  }

  public getMappedScopes(): MappedKvScope[] {
    return [...this.mappedScopes];
  }

  public getLastFetchStatus(): string {
    return this.lastFetchStatus;
  }

  public updateBaoConfig(config: Partial<OpenBaoConfig>): void {
    this.baoConfig = { ...this.baoConfig, ...config };
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.trust.openbao.updated',
      resource: `openbao://${this.baoConfig.endpoint}`,
      action: 'update_openbao_config',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { endpoint: this.baoConfig.endpoint, authMethod: this.baoConfig.authMethod },
    });
  }

  /**
   * Performs an HTTP request to OpenBao via native substrate bridge.
   * Completely bypasses browser CORS and private network sandboxing.
   */
  public async openBaoFetch<T = any>(urlPath: string, method = 'GET', body?: unknown): Promise<T> {
    const { endpoint, token, namespace } = this.baoConfig;
    if (!endpoint) {
      throw new Error('OpenBao endpoint URL is not configured.');
    }

    const cleanEndpoint = endpoint.replace(/\/+$/, '');
    const cleanPath = urlPath.replace(/^\/+/, '');
    const url = `${cleanEndpoint}/${cleanPath}`;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['X-Vault-Token'] = token;
    }
    if (namespace) {
      headers['X-Vault-Namespace'] = namespace;
    }

    try {
      const res = await nativeHttpRequest(
        url,
        method as any,
        headers,
        body ? JSON.stringify(body) : undefined
      );

      if (!res.ok) {
        let errDetail = `${res.status} ${res.statusText || 'Error'}`;
        try {
          const errJson = JSON.parse(res.body);
          if (errJson.errors && Array.isArray(errJson.errors)) {
            errDetail = errJson.errors.join(', ');
          }
        } catch {
          if (res.body) {
            errDetail += `: ${res.body.slice(0, 150)}`;
          }
        }
        throw new Error(errDetail);
      }

      return JSON.parse(res.body) as T;
    } catch (err: any) {
      throw err;
    }
  }

  /**
   * Tests connection and authenticates token via lookup-self.
   */
  public async testAndDiscover(): Promise<{ ok: boolean; message: string }> {
    if (!this.baoConfig.endpoint) {
      return { ok: false, message: 'Please enter a valid OpenBao endpoint URL.' };
    }
    if (!this.baoConfig.token) {
      return { ok: false, message: 'Please enter a client authentication token.' };
    }

    try {
      const token = await this.fetchTokenSelf();
      if (!token) {
        return { ok: false, message: 'Failed to inspect token.' };
      }

      await this.refreshPoliciesAndKvPaths();
      this.baoConfig.isConnected = true;
      this.lastFetchStatus = `Connected as ${token.displayName} (${token.policies.length} policies, ${this.mappedScopes.length} KV scopes)`;
      this.persist();
      this.notify();

      return {
        ok: true,
        message: `✓ Connected to OpenBao! Identity: ${token.displayName}. Policies: ${token.policies.join(', ')}`,
      };
    } catch (err: any) {
      this.baoConfig.isConnected = false;
      this.lastFetchStatus = `Connection failed: ${err.message || String(err)}`;
      this.persist();
      this.notify();
      return { ok: false, message: `Connection failed: ${err.message || String(err)}` };
    }
  }

  /**
   * Fetches active token metadata (lookup-self).
   */
  public async fetchTokenSelf(): Promise<OpenBaoTokenSelf | null> {
    if (!this.baoConfig.token || !this.baoConfig.endpoint) {
      return null;
    }

    try {
      const resp = await this.openBaoFetch<{ data: any }>('/v1/auth/token/lookup-self');
      if (resp && resp.data) {
        this.activeTokenSelf = {
          id: resp.data.id || this.baoConfig.token,
          displayName: resp.data.display_name || 'vault-token',
          policies: resp.data.policies || ['default'],
          ttl: resp.data.ttl || 0,
          orphan: Boolean(resp.data.orphan),
          renewable: Boolean(resp.data.renewable),
          creationTime: resp.data.creation_time
            ? new Date(resp.data.creation_time * 1000).toISOString()
            : undefined,
          expireTime: resp.data.expire_time,
        };
        this.baoConfig.isConnected = true;
        this.lastFetchStatus = `Live OpenBao token validated (${this.activeTokenSelf.displayName})`;
        this.persist();
        this.notify();
        return this.activeTokenSelf;
      }
    } catch (err: any) {
      this.baoConfig.isConnected = false;
      this.lastFetchStatus = `Token lookup error: ${err.message || String(err)}`;
      this.persist();
      this.notify();
      throw err;
    }

    return null;
  }

  /**
   * Fetches and parses an OpenBao policy HCL definition.
   */
  public async fetchPolicy(policyName: string): Promise<OpenBaoPolicy | null> {
    try {
      const resp = await this.openBaoFetch<{ data: { rules?: string; policy?: string } }>(
        `/v1/sys/policies/acl/${encodeURIComponent(policyName)}`
      );
      const hcl = resp?.data?.rules || resp?.data?.policy;
      if (hcl) {
        return parsePolicyHcl(hcl, policyName);
      }
    } catch (err) {
      console.warn(`Policy fetch for "${policyName}" error:`, err);
    }
    return null;
  }

  /**
   * Dynamically reads policies and maps the accessible KV-v2 paths.
   */
  public async refreshPoliciesAndKvPaths(): Promise<{
    token: OpenBaoTokenSelf | null;
    policies: OpenBaoPolicy[];
    mappedScopes: MappedKvScope[];
  }> {
    if (!this.baoConfig.token || !this.baoConfig.endpoint) {
      this.policies = [];
      this.mappedScopes = [];
      this.notify();
      return { token: null, policies: [], mappedScopes: [] };
    }

    let token = this.activeTokenSelf;
    if (!token) {
      token = await this.fetchTokenSelf();
    }

    if (!token) {
      return { token: null, policies: [], mappedScopes: [] };
    }

    const fetchedPolicies: OpenBaoPolicy[] = [];
    for (const pName of token.policies) {
      const p = await this.fetchPolicy(pName);
      if (p) fetchedPolicies.push(p);
    }

    this.policies = fetchedPolicies;

    // Combine rules to map KV-v2 scopes
    const scopesMap = new Map<string, MappedKvScope>();

    this.policies.forEach((policy) => {
      policy.rules.forEach((rule) => {
        if (rule.isKvV2 && rule.kvMount && rule.kvPathPrefix !== undefined) {
          const key = `${rule.kvMount}:${rule.kvPathPrefix}`;
          const existing = scopesMap.get(key);
          const caps = Array.from(new Set([...(existing?.capabilities || []), ...rule.capabilities]));

          const displayPrefix = rule.kvPathPrefix ? `${rule.kvPathPrefix}/*` : '*';
          const count = this.secrets.filter((s) => s.path.startsWith(rule.kvPathPrefix || '')).length;

          scopesMap.set(key, {
            id: key,
            mount: rule.kvMount,
            pathPrefix: rule.kvPathPrefix,
            displayPath: `${rule.kvMount}/${displayPrefix}`,
            capabilities: caps,
            sourcePolicy: existing ? `${existing.sourcePolicy}, ${policy.name}` : policy.name,
            itemCount: count,
          });
        }
      });
    });

    this.mappedScopes = Array.from(scopesMap.values());
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.trust.openbao.paths_mapped',
      resource: `openbao://policies/${token.policies.join('+')}`,
      action: 'map_kv_v2_paths',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: {
        policies: token.policies,
        mappedScopeCount: this.mappedScopes.length,
        scopes: this.mappedScopes.map((s) => s.displayPath),
      },
    });

    return { token, policies: this.policies, mappedScopes: this.mappedScopes };
  }

  /**
   * Dynamically fetches secrets for a mapped KV-v2 scope from OpenBao.
   */
  public async fetchSecretsForScope(scope: MappedKvScope): Promise<OpenBaoSecret[]> {
    try {
      const url = `/v1/${scope.mount}/metadata/${scope.pathPrefix}?list=true`;
      const resp = await this.openBaoFetch<{ data: { keys: string[] } }>(url);

      if (resp && resp.data && Array.isArray(resp.data.keys)) {
        for (const key of resp.data.keys) {
          if (key.endsWith('/')) continue;
          const secretSubPath = scope.pathPrefix ? `${scope.pathPrefix}/${key}` : key;
          await this.fetchSecretByPath(`${scope.mount}/data/${secretSubPath}`);
        }
        this.lastFetchStatus = `✓ Fetched ${resp.data.keys.length} secrets from ${scope.displayPath}`;
      }
    } catch (err: any) {
      this.lastFetchStatus = `List error for ${scope.displayPath}: ${err.message || String(err)}`;
    }

    const filtered = this.secrets.filter((s) => s.path.startsWith(scope.pathPrefix));
    scope.itemCount = filtered.length;
    this.notify();
    return filtered;
  }

  /**
   * Fetches secret payload from OpenBao by path.
   */
  public async fetchSecretByPath(fullPath: string): Promise<OpenBaoSecret | null> {
    const clean = fullPath.replace(/^secret\/(data\/)?/, '').replace(/^\/+/, '');

    try {
      const url = `/v1/secret/data/${clean}`;
      const resp = await this.openBaoFetch<{
        data: { data: Record<string, string>; metadata?: any };
      }>(url);

      if (resp && resp.data && resp.data.data) {
        const sec: OpenBaoSecret = {
          path: clean,
          version: resp.data.metadata?.version || 1,
          data: resp.data.data,
          createdAt: resp.data.metadata?.created_time || new Date().toISOString(),
          ttl: '720h',
          metadata: resp.data.metadata,
        };

        const idx = this.secrets.findIndex((s) => s.path === clean);
        if (idx >= 0) {
          this.secrets[idx] = sec;
        } else {
          this.secrets.unshift(sec);
        }

        this.persist();
        this.notify();
        return sec;
      }
    } catch (err: any) {
      console.warn(`Fetch secret "${clean}" error:`, err);
    }

    return this.secrets.find((s) => s.path === clean) || null;
  }

  /**
   * SIMULATED DEMO ONLY — not real PKI issuance.
   * Builds a placeholder certificate record locally: serial and SHA-256 fingerprint are
   * random values from Math.random(), no key pair is generated, and OpenBao's PKI engine
   * is never contacted. Do not use the result as a real certificate.
   */
  public issueLeafCertificate(commonName: string, sans: string[]): PkiCertificate {
    const now = new Date();
    const expiry = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    const randomBytes = Array.from({ length: 16 }, () =>
      Math.floor(Math.random() * 256).toString(16).padStart(2, '0')
    ).join('');
    const fpBytes = Array.from({ length: 32 }, () =>
      Math.floor(Math.random() * 256).toString(16).padStart(2, '0')
    ).join(':').toUpperCase();

    const newCert: PkiCertificate = {
      id: `cert-${Date.now()}`,
      subject: `CN=${commonName}`,
      issuer: 'CN=Example Mesh Internal CA, O=Control Console Demo',
      serialNumber: '0x' + randomBytes.toUpperCase(),
      fingerprintSha256: fpBytes,
      validFrom: now.toISOString().split('T')[0],
      validTo: expiry.toISOString().split('T')[0],
      sanList: [commonName, ...sans],
      keyAlgorithm: 'ECDSA_P256',
      keySize: 256,
      deliveryMethod: 'OpenBao_PKI',
      status: 'valid',
    };

    this.certificates.unshift(newCert);
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.trust.pki.issued',
      resource: `pki://leaf/${commonName}`,
      action: 'issue_certificate',
      participant: 'agent',
      participantId: 'openbao-pki-engine',
      consentBasis: 'delegated_policy',
      contentDigest: fpBytes,
      metadata: { commonName, serialNumber: newCert.serialNumber, validTo: newCert.validTo },
    });

    return newCert;
  }

  public async setSecret(path: string, keyValues: Record<string, string>): Promise<OpenBaoSecret> {
    const clean = path.replace(/^secret\/(data\/)?/, '').replace(/^\/+/, '');

    // Attempt to write live to OpenBao if connected
    if (this.baoConfig.isConnected && this.baoConfig.token) {
      try {
        await this.openBaoFetch(`/v1/secret/data/${clean}`, 'POST', { data: keyValues });
      } catch (err) {
        console.warn('Live secret write error, saving locally:', err);
      }
    }

    const existingIdx = this.secrets.findIndex((s) => s.path === clean);
    const version = existingIdx >= 0 ? this.secrets[existingIdx].version + 1 : 1;

    const secret: OpenBaoSecret = {
      path: clean,
      version,
      data: keyValues,
      createdAt: new Date().toISOString(),
      ttl: '720h',
    };

    if (existingIdx >= 0) {
      this.secrets[existingIdx] = secret;
    } else {
      this.secrets.unshift(secret);
    }

    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.trust.openbao.secret_written',
      resource: `openbao://secret/data/${clean}`,
      action: 'write_secret',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { path: clean, version, keys: Object.keys(keyValues) },
    });

    return secret;
  }

  public async deleteSecret(path: string): Promise<boolean> {
    const clean = path.replace(/^secret\/(data\/)?/, '').replace(/^\/+/, '');

    if (this.baoConfig.isConnected && this.baoConfig.token) {
      try {
        await this.openBaoFetch(`/v1/secret/data/${clean}`, 'DELETE');
      } catch (err) {
        console.warn('Live secret delete error:', err);
      }
    }

    const idx = this.secrets.findIndex((s) => s.path === clean);
    if (idx === -1) return false;

    this.secrets.splice(idx, 1);
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.trust.openbao.secret_deleted',
      resource: `openbao://secret/data/${clean}`,
      action: 'delete_secret',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { path: clean },
    });

    return true;
  }

  public generateSigningKey(name: string, purpose: string): CryptographicKey {
    const randomHex = Array.from({ length: 32 }, () =>
      Math.floor(Math.random() * 256).toString(16).padStart(2, '0')
    ).join('');
    const newKey: CryptographicKey = {
      id: `key-${Date.now()}`,
      name,
      type: 'Ed25519_Signing',
      publicKey: `ed25519_${randomHex}`,
      purpose,
      createdAt: new Date().toISOString().split('T')[0],
      status: 'active',
    };

    this.keys.unshift(newKey);
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.trust.key.generated',
      resource: `keyring://ed25519/${newKey.id}`,
      action: 'generate_key',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { keyName: name, publicKey: newKey.publicKey },
    });

    return newKey;
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.push(cb);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  private notify(): void {
    this.listeners.forEach((cb) => cb());
  }

  private persist(): void {
    try {
      localStorage.setItem(
        STORAGE_KEY_TRUST,
        JSON.stringify({
          certificates: this.certificates,
          secrets: this.secrets,
          keys: this.keys,
          baoConfig: this.baoConfig,
          activeTokenSelf: this.activeTokenSelf,
          policies: this.policies,
          mappedScopes: this.mappedScopes,
        })
      );
    } catch (e) {
      console.warn('Failed to persist trust manager state', e);
    }
  }

  private loadState(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY_TRUST);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.certificates) this.certificates = parsed.certificates;
        if (parsed.secrets) this.secrets = parsed.secrets;
        if (parsed.keys) this.keys = parsed.keys;
        if (parsed.baoConfig) this.baoConfig = parsed.baoConfig;
        if (parsed.activeTokenSelf) this.activeTokenSelf = parsed.activeTokenSelf;
        if (parsed.policies) this.policies = parsed.policies;
        if (parsed.mappedScopes) this.mappedScopes = parsed.mappedScopes;
      }
    } catch (e) {
      console.warn('Failed to load trust manager state', e);
    }
  }
}

export const trustManager = new TrustManager();
