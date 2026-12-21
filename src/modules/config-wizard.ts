/**
 * Configuration Wizard Manager for Mesh Browser.
 * Guides users step-by-step through configuring the 5 sovereign substrate subsystems:
 * 1. Participant Identity & Cryptographic Keyring (Ed25519 for HAL-fm attestation)
 * 2. OpenBao Secrets Vault & PKI Engine (Endpoint, Token, ACL policies, leaf certificates)
 * 3. Workspace & Git Engine (Author name/email, repo remote, branch, signing key)
 * 4. Matrix Mesh Bridge (Homeserver URL, MXID, access token, target room)
 * 5. Substrate Runtime & Package Registry (ESM CDN, starter packages, final review)
 */

import { trustManager, CryptographicKey } from './trust-manager';
import { codeStudio } from './code-studio';
import { matrixBridge } from './matrix-client';
import { packageManager } from './package-manager';
import { ledger } from './provenance-ledger';

export type WizardStepId = 1 | 2 | 3 | 4 | 5;

export interface WizardDraftState {
  currentStep: WizardStepId;
  identity: {
    participantName: string;
    participantRole: string;
    selectedKeyId: string;
  };
  openbao: {
    endpoint: string;
    namespace: string;
    token: string;
    testStatus: {
      tested: boolean;
      ok: boolean;
      message: string;
      policies?: string[];
      kvScopes?: string[];
    };
  };
  workspace: {
    workspaceRoot: string;
    gitAuthorName: string;
    gitAuthorEmail: string;
    remoteUrl: string;
    defaultBranch: string;
    signingKeyId: string;
    openBaoTokenPath: string;
  };
  matrix: {
    homeserverUrl: string;
    userId: string;
    accessToken: string;
    roomId: string;
    testStatus: {
      tested: boolean;
      ok: boolean;
      message: string;
      versions?: string[];
    };
  };
  runtime: {
    registryCdn: string;
    testPackage: string;
    installedTestPackage: boolean;
    installStatusMessage: string;
  };
  isCompleted: boolean;
  completedAt?: string;
}

const STORAGE_KEY_WIZARD = 'mesh_config_wizard_v2';

class ConfigWizardManager {
  private state: WizardDraftState;
  private listeners: Array<() => void> = [];

  constructor() {
    this.state = this.loadInitialState();
  }

  private loadInitialState(): WizardDraftState {
    const saved = localStorage.getItem(STORAGE_KEY_WIZARD);
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // Fall back to bootstrapping from modules
      }
    }

    const bao = trustManager.getBaoConfig();
    const studio = codeStudio.getWorkspaceConfig();
    const matrix = matrixBridge.getConfig();
    const cdn = packageManager.getRegistryCdn();
    const keys = trustManager.getKeys();
    const primaryKey = keys.find((k) => k.type === 'Ed25519_Signing') || keys[0];

    return {
      currentStep: 1,
      identity: {
        participantName: studio.gitAuthorName || 'Operator',
        participantRole: 'Human Principal / Sovereign Operator',
        selectedKeyId: primaryKey?.id || '',
      },
      openbao: {
        endpoint: bao.endpoint || 'http://127.0.0.1:8200',
        namespace: bao.namespace || '',
        token: bao.token || '',
        testStatus: {
          tested: bao.isConnected,
          ok: bao.isConnected,
          message: bao.isConnected ? 'Connected to OpenBao vault' : 'Unverified endpoint.',
        },
      },
      workspace: {
        workspaceRoot: studio.workspaceRoot || '.',
        gitAuthorName: studio.gitAuthorName || 'Operator',
        gitAuthorEmail: studio.gitAuthorEmail || 'operator@example.com',
        remoteUrl: studio.remoteUrl || 'https://git.example.com/org/control-console-config.git',
        defaultBranch: studio.defaultBranch || 'main',
        signingKeyId: studio.signingKeyId || primaryKey?.id || '',
        openBaoTokenPath: studio.openBaoTokenPath || 'secret/data/mesh/git',
      },
      matrix: {
        homeserverUrl: matrix.homeserverUrl || 'https://matrix.org',
        userId: matrix.userId || '@operator:matrix.org',
        accessToken: matrix.accessToken || '',
        roomId: matrix.roomId || '',
        testStatus: {
          tested: matrix.isConnected,
          ok: matrix.isConnected,
          message: matrix.isConnected ? 'Connected to Matrix Homeserver' : 'Unverified endpoint.',
        },
      },
      runtime: {
        registryCdn: cdn || 'https://esm.sh/',
        testPackage: 'dayjs',
        installedTestPackage: false,
        installStatusMessage: 'Click "Test Install Package" to verify dynamic ESM loader.',
      },
      isCompleted: false,
    };
  }

  public getState(): WizardDraftState {
    return JSON.parse(JSON.stringify(this.state));
  }

  public setStep(step: WizardStepId): void {
    if (step >= 1 && step <= 5) {
      this.state.currentStep = step;
      this.persist();
      this.notify();
    }
  }

  public nextStep(): void {
    if (this.state.currentStep < 5) {
      this.setStep((this.state.currentStep + 1) as WizardStepId);
    }
  }

  public prevStep(): void {
    if (this.state.currentStep > 1) {
      this.setStep((this.state.currentStep - 1) as WizardStepId);
    }
  }

  public updateIdentity(data: Partial<WizardDraftState['identity']>): void {
    this.state.identity = { ...this.state.identity, ...data };
    // Synchronize Git Author name if blank
    if (data.participantName && (!this.state.workspace.gitAuthorName || this.state.workspace.gitAuthorName === 'Operator')) {
      this.state.workspace.gitAuthorName = data.participantName;
    }
    this.persist();
    this.notify();
  }

  public generateSigningKey(): CryptographicKey {
    const keyName = `${this.state.identity.participantName || 'Operator'} HAL-fm Root Key`;
    const purpose = 'HAL-fm epistemic consensus, Git commit signatures & substrate identity attestation';
    const newKey = trustManager.generateSigningKey(keyName, purpose);

    this.state.identity.selectedKeyId = newKey.id;
    this.state.workspace.signingKeyId = newKey.id;
    this.persist();
    this.notify();
    return newKey;
  }

  public updateOpenBao(data: Partial<WizardDraftState['openbao']>): void {
    this.state.openbao = { ...this.state.openbao, ...data };
    this.persist();
    this.notify();
  }

  public async testOpenBao(): Promise<{ ok: boolean; message: string }> {
    trustManager.updateBaoConfig({
      endpoint: this.state.openbao.endpoint,
      namespace: this.state.openbao.namespace,
      token: this.state.openbao.token,
    });

    try {
      const result = await trustManager.testAndDiscover();
      const tokenSelf = trustManager.getTokenSelf();
      const scopes = trustManager.getMappedScopes().map((s) => s.displayPath);

      this.state.openbao.testStatus = {
        tested: true,
        ok: result.ok,
        message: result.message,
        policies: tokenSelf ? tokenSelf.policies : undefined,
        kvScopes: scopes.length > 0 ? scopes : undefined,
      };
      this.persist();
      this.notify();
      return result;
    } catch (err: any) {
      const msg = `Connection error: ${err.message || String(err)}`;
      this.state.openbao.testStatus = {
        tested: true,
        ok: false,
        message: msg,
      };
      this.persist();
      this.notify();
      return { ok: false, message: msg };
    }
  }

  public updateWorkspace(data: Partial<WizardDraftState['workspace']>): void {
    this.state.workspace = { ...this.state.workspace, ...data };
    this.persist();
    this.notify();
  }

  public updateMatrix(data: Partial<WizardDraftState['matrix']>): void {
    this.state.matrix = { ...this.state.matrix, ...data };
    this.persist();
    this.notify();
  }

  public autoFillMatrixTokenFromVault(): boolean {
    const secrets = trustManager.getSecrets();
    const match = secrets.find(
      (s) => s.path.toLowerCase().includes('matrix') || s.path.toLowerCase().includes('chat')
    );
    if (match && match.data) {
      if (match.data['access_token'] || match.data['token']) {
        this.state.matrix.accessToken = match.data['access_token'] || match.data['token'];
      }
      if (match.data['user_id'] || match.data['mxid']) {
        this.state.matrix.userId = match.data['user_id'] || match.data['mxid'];
      }
      if (match.data['homeserver_url'] || match.data['homeserver']) {
        this.state.matrix.homeserverUrl = match.data['homeserver_url'] || match.data['homeserver'];
      }
      if (match.data['room_id'] || match.data['room']) {
        this.state.matrix.roomId = match.data['room_id'] || match.data['room'];
      }
      this.persist();
      this.notify();
      return true;
    }
    return false;
  }

  public async testMatrixConnection(): Promise<{ ok: boolean; message: string }> {
    matrixBridge.updateConfig({
      homeserverUrl: this.state.matrix.homeserverUrl,
      userId: this.state.matrix.userId,
      accessToken: this.state.matrix.accessToken,
      roomId: this.state.matrix.roomId,
    });

    const res = await matrixBridge.testConnection();
    this.state.matrix.testStatus = {
      tested: true,
      ok: res.ok,
      message: res.message,
      versions: res.versions,
    };
    this.persist();
    this.notify();
    return res;
  }

  public updateRuntime(data: Partial<WizardDraftState['runtime']>): void {
    this.state.runtime = { ...this.state.runtime, ...data };
    if (data.registryCdn) {
      packageManager.setRegistryCdn(data.registryCdn);
    }
    this.persist();
    this.notify();
  }

  public async testInstallPackage(): Promise<boolean> {
    const pkgName = this.state.runtime.testPackage || 'dayjs';
    this.state.runtime.installStatusMessage = `Testing ESM resolution for "${pkgName}"...`;
    this.notify();

    try {
      const pkg = await packageManager.installPackage(pkgName);
      this.state.runtime.installedTestPackage = true;
      this.state.runtime.installStatusMessage = `✓ Successfully resolved and dynamically mounted ${pkg.name}@${pkg.version} (${pkg.size})`;
      this.persist();
      this.notify();
      return true;
    } catch (err: any) {
      this.state.runtime.installedTestPackage = false;
      this.state.runtime.installStatusMessage = `Install test failed: ${err.message || String(err)}`;
      this.persist();
      this.notify();
      return false;
    }
  }

  /**
   * Commits all draft values to their respective sovereign modules,
   * stamps HAL-fm attestation event, and marks setup as complete.
   */
  public applyAndComplete(): void {
    // 1. Commit OpenBao
    trustManager.updateBaoConfig({
      endpoint: this.state.openbao.endpoint,
      namespace: this.state.openbao.namespace,
      token: this.state.openbao.token,
    });

    // 2. Commit Workspace & Git
    codeStudio.updateWorkspaceConfig({
      workspaceRoot: this.state.workspace.workspaceRoot,
      gitAuthorName: this.state.workspace.gitAuthorName,
      gitAuthorEmail: this.state.workspace.gitAuthorEmail,
      remoteUrl: this.state.workspace.remoteUrl,
      defaultBranch: this.state.workspace.defaultBranch,
      signingKeyId: this.state.workspace.signingKeyId || this.state.identity.selectedKeyId,
      openBaoTokenPath: this.state.workspace.openBaoTokenPath,
      isConfigured: true,
    });

    // 3. Commit Matrix
    matrixBridge.updateConfig({
      homeserverUrl: this.state.matrix.homeserverUrl,
      userId: this.state.matrix.userId,
      accessToken: this.state.matrix.accessToken,
      roomId: this.state.matrix.roomId,
    });

    // 4. Commit Package Registry
    if (this.state.runtime.registryCdn) {
      packageManager.setRegistryCdn(this.state.runtime.registryCdn);
    }

    // 5. Attest to HAL-fm Ledger
    this.state.isCompleted = true;
    this.state.completedAt = new Date().toISOString();
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.wizard.completed',
      resource: 'mesh://setup/wizard',
      action: 'complete_substrate_configuration',
      participant: 'human',
      participantId: this.state.identity.participantName || 'local-operator',
      consentBasis: 'explicit_user_action',
      metadata: {
        participantName: this.state.identity.participantName,
        participantRole: this.state.identity.participantRole,
        signingKeyId: this.state.workspace.signingKeyId,
        openBaoEndpoint: this.state.openbao.endpoint,
        gitRemote: this.state.workspace.remoteUrl,
        matrixHomeserver: this.state.matrix.homeserverUrl,
        matrixUser: this.state.matrix.userId,
        runtimeCdn: this.state.runtime.registryCdn,
        completedAt: this.state.completedAt,
      },
    });
  }

  public isConfigured(): boolean {
    if (this.state.isCompleted) return true;
    const studio = codeStudio.getWorkspaceConfig();
    return !!(studio.gitAuthorName && studio.remoteUrl);
  }

  public resetWizard(): void {
    localStorage.removeItem(STORAGE_KEY_WIZARD);
    this.state = this.loadInitialState();
    this.persist();
    this.notify();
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
      localStorage.setItem(STORAGE_KEY_WIZARD, JSON.stringify(this.state));
    } catch (e) {
      console.warn('Failed to persist wizard state', e);
    }
  }
}

export const configWizard = new ConfigWizardManager();
