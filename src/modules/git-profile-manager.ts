/**
 * Sovereign Git Profile & Workspace Repository Manager for Mesh Browser.
 * Enables multi-profile Git workflows across local self-hosted instances
 * (Forgejo, Gitea, GitLab) and public hosts (GitHub), allowing first-class
 * CLI execution and workspace repository binding.
 */

import {
  nativeGitExec,
  nativeGitCheckInstalled,
  nativeHttpRequest,
  NativeGitResult,
  nativeLibgit2Clone,
  nativeLibgit2Status,
  nativeLibgit2Commit,
  nativeLibgit2Push,
  nativeLibgit2Version,
} from './native-bridge';
import { ledger } from './provenance-ledger';
import { workspaceManager } from './workspace-manager';

export type GitProviderType = 'forgejo' | 'github' | 'gitlab' | 'gitea' | 'custom';

export interface GitProfile {
  id: string;
  name: string;
  provider: GitProviderType;
  serverUrl: string;
  username: string;
  authorName: string;
  authorEmail: string;
  token?: string;
  sshKeyPath?: string;
  signingKeyId?: string;
  isDefault: boolean;
  createdAt: string;
}

export interface WorkspaceRepository {
  id: string;
  name: string;
  localPath: string;
  remoteUrl: string;
  profileId: string;
  workspaceId: string;
  currentBranch: string;
  lastSyncedAt?: string;
}

const STORAGE_KEY_PROFILES = 'mesh_git_profiles_v1';
const STORAGE_KEY_REPOS = 'mesh_workspace_repos_v1';

const DEFAULT_PROFILES: GitProfile[] = [
  {
    id: 'forgejo-homelab',
    name: 'Forgejo (Self-Hosted)',
    provider: 'forgejo',
    serverUrl: 'https://forgejo.mesh.internal',
    username: 'operator',
    authorName: 'Sovereign Operator',
    authorEmail: 'operator@mesh.internal',
    isDefault: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'github-personal',
    name: 'GitHub (Account)',
    provider: 'github',
    serverUrl: 'https://github.com',
    username: 'operator',
    authorName: 'Operator',
    authorEmail: 'operator@example.com',
    isDefault: false,
    createdAt: new Date().toISOString(),
  },
];

class GitProfileManager {
  private profiles: GitProfile[] = [];
  private activeProfileId: string = 'forgejo-homelab';
  private repositories: WorkspaceRepository[] = [];
  private activeRepoId: string | null = null;
  private listeners: Array<() => void> = [];

  constructor() {
    this.loadState();
  }

  private loadState(): void {
    try {
      const rawProfiles = localStorage.getItem(STORAGE_KEY_PROFILES);
      if (rawProfiles) {
        this.profiles = JSON.parse(rawProfiles);
      } else {
        this.profiles = [...DEFAULT_PROFILES];
      }

      const defaultProf = this.profiles.find((p) => p.isDefault) || this.profiles[0];
      if (defaultProf) {
        this.activeProfileId = defaultProf.id;
      }

      const rawRepos = localStorage.getItem(STORAGE_KEY_REPOS);
      if (rawRepos) {
        this.repositories = JSON.parse(rawRepos);
        if (this.repositories.length > 0) {
          this.activeRepoId = this.repositories[0].id;
        }
      }
    } catch (e) {
      console.warn('[git-profile-manager] Failed to load state:', e);
      this.profiles = [...DEFAULT_PROFILES];
    }
  }

  private persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY_PROFILES, JSON.stringify(this.profiles));
      localStorage.setItem(STORAGE_KEY_REPOS, JSON.stringify(this.repositories));
    } catch (e) {
      console.warn('[git-profile-manager] Failed to persist state:', e);
    }
  }

  // ── Git Profiles ──

  public getProfiles(): GitProfile[] {
    return JSON.parse(JSON.stringify(this.profiles));
  }

  public getProfile(id: string): GitProfile | undefined {
    return this.profiles.find((p) => p.id === id);
  }

  public getActiveProfile(): GitProfile {
    return (
      this.profiles.find((p) => p.id === this.activeProfileId) ||
      this.profiles[0] ||
      DEFAULT_PROFILES[0]
    );
  }

  public setActiveProfile(id: string): void {
    const prof = this.profiles.find((p) => p.id === id);
    if (prof) {
      this.profiles.forEach((p) => {
        p.isDefault = p.id === id;
      });
      this.activeProfileId = id;
      this.persist();
      this.notify();

      ledger.record({
        type: 'org.halfm.git.profile.activated',
        resource: `git-profile://${id}`,
        action: 'activate_profile',
        participant: 'human',
        participantId: prof.authorEmail,
        consentBasis: 'explicit_user_action',
        metadata: { profileName: prof.name, provider: prof.provider, host: prof.serverUrl },
      });
    }
  }

  public addProfile(profile: Omit<GitProfile, 'createdAt'>): GitProfile {
    const newProfile: GitProfile = {
      ...profile,
      id: profile.id.trim() || `profile-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };

    if (newProfile.isDefault) {
      this.profiles.forEach((p) => (p.isDefault = false));
      this.activeProfileId = newProfile.id;
    }

    this.profiles.push(newProfile);
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.git.profile.created',
      resource: `git-profile://${newProfile.id}`,
      action: 'create_profile',
      participant: 'human',
      participantId: newProfile.authorEmail,
      consentBasis: 'explicit_user_action',
      metadata: { profileName: newProfile.name, provider: newProfile.provider },
    });

    return newProfile;
  }

  public updateProfile(id: string, updates: Partial<GitProfile>): void {
    const idx = this.profiles.findIndex((p) => p.id === id);
    if (idx !== -1) {
      this.profiles[idx] = { ...this.profiles[idx], ...updates };
      if (updates.isDefault) {
        this.profiles.forEach((p) => {
          if (p.id !== id) p.isDefault = false;
        });
        this.activeProfileId = id;
      }
      this.persist();
      this.notify();
    }
  }

  public deleteProfile(id: string): boolean {
    if (this.profiles.length <= 1) return false;
    this.profiles = this.profiles.filter((p) => p.id !== id);
    if (this.activeProfileId === id) {
      this.activeProfileId = this.profiles[0].id;
      this.profiles[0].isDefault = true;
    }
    this.persist();
    this.notify();
    return true;
  }

  public async testProfileConnection(id: string): Promise<{ ok: boolean; message: string; versionOrUser?: string }> {
    const profile = this.getProfile(id);
    if (!profile) return { ok: false, message: 'Profile not found' };

    try {
      const serverUrl = profile.serverUrl.replace(/\/+$/, '');
      if (profile.provider === 'forgejo' || profile.provider === 'gitea') {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (profile.token) {
          headers['Authorization'] = `token ${profile.token.trim()}`;
        }
        const endpoint = profile.token ? `${serverUrl}/api/v1/user` : `${serverUrl}/api/v1/version`;
        const res = await nativeHttpRequest(endpoint, 'GET', headers);
        if (res.ok) {
          try {
            const data = JSON.parse(res.body);
            const detail = data.username ? `Authenticated as @${data.username} (${data.full_name || 'Forgejo User'})` : `Forgejo API Version: ${data.version || 'OK'}`;
            return { ok: true, message: `Connected to Forgejo successfully!`, versionOrUser: detail };
          } catch {
            return { ok: true, message: `Forgejo instance responded (${res.status} OK)` };
          }
        } else {
          return { ok: false, message: `Forgejo HTTP ${res.status}: ${res.statusText || 'Access Denied'}` };
        }
      } else if (profile.provider === 'github') {
        const headers: Record<string, string> = {
          Accept: 'application/vnd.github.v3+json',
          'User-Agent': 'Mesh-Browser-GitProfile/1.0',
        };
        if (profile.token) {
          headers['Authorization'] = `Bearer ${profile.token.trim()}`;
        }
        const endpoint = profile.token ? 'https://api.github.com/user' : 'https://api.github.com/zen';
        const res = await nativeHttpRequest(endpoint, 'GET', headers);
        if (res.ok) {
          try {
            const data = JSON.parse(res.body);
            const detail = data.login ? `Authenticated as @${data.login} (${data.name || ''})` : `GitHub Zen: "${res.body.trim()}"`;
            return { ok: true, message: `Connected to GitHub successfully!`, versionOrUser: detail };
          } catch {
            return { ok: true, message: `GitHub responded (${res.status} OK)` };
          }
        } else {
          return { ok: false, message: `GitHub HTTP ${res.status}: ${res.statusText || 'Unauthorized'}` };
        }
      } else {
        const res = await nativeHttpRequest(serverUrl, 'HEAD');
        return { ok: res.ok, message: res.ok ? `Endpoint reachable (${res.status})` : `HTTP ${res.status}` };
      }
    } catch (e: any) {
      return { ok: false, message: `Connection failed: ${e.message || String(e)}` };
    }
  }

  // ── Workspace Repositories ──

  public getRepositories(): WorkspaceRepository[] {
    return JSON.parse(JSON.stringify(this.repositories));
  }

  public getRepositoriesForWorkspace(wsId?: string): WorkspaceRepository[] {
    const targetWs = wsId || workspaceManager.getActiveWorkspaceId();
    return this.repositories.filter((r) => !r.workspaceId || r.workspaceId === targetWs);
  }

  public getActiveRepository(): WorkspaceRepository | undefined {
    return this.repositories.find((r) => r.id === this.activeRepoId) || this.repositories[0];
  }

  public setActiveRepository(repoId: string): void {
    const repo = this.repositories.find((r) => r.id === repoId);
    if (repo) {
      this.activeRepoId = repoId;
      this.persist();
      this.notify();
    }
  }

  public addRepository(repo: Omit<WorkspaceRepository, 'id'>): WorkspaceRepository {
    const id = `repo-${Date.now()}`;
    const newRepo: WorkspaceRepository = {
      ...repo,
      id,
    };
    this.repositories.push(newRepo);
    this.activeRepoId = id;
    this.persist();
    this.notify();

    ledger.record({
      type: 'org.halfm.workspace.repo.added',
      resource: `git-repo://${newRepo.localPath}`,
      action: 'add_workspace_repository',
      participant: 'human',
      participantId: 'local-user',
      consentBasis: 'explicit_user_action',
      metadata: { name: newRepo.name, remote: newRepo.remoteUrl, profileId: newRepo.profileId },
    });

    return newRepo;
  }

  public removeRepository(repoId: string): boolean {
    const prevLen = this.repositories.length;
    this.repositories = this.repositories.filter((r) => r.id !== repoId);
    if (this.activeRepoId === repoId) {
      this.activeRepoId = this.repositories[0]?.id || null;
    }
    this.persist();
    this.notify();
    return this.repositories.length < prevLen;
  }

  // ── First-Class Real Git Execution ──

  public async checkGitInstalled(): Promise<string> {
    return await nativeGitCheckInstalled();
  }

  public async executeGit(
    args: string[],
    repoIdOrPath?: string,
    profileId?: string
  ): Promise<NativeGitResult> {
    const activeProfile = profileId ? this.getProfile(profileId) || this.getActiveProfile() : this.getActiveProfile();
    let workingDir = '';

    if (repoIdOrPath) {
      const matchRepo = this.repositories.find((r) => r.id === repoIdOrPath || r.name === repoIdOrPath);
      if (matchRepo) {
        workingDir = matchRepo.localPath;
      } else {
        workingDir = repoIdOrPath;
      }
    } else {
      const activeRepo = this.getActiveRepository();
      if (activeRepo && activeRepo.localPath) {
        workingDir = activeRepo.localPath;
      }
    }

    const env: Record<string, string> = {
      GIT_AUTHOR_NAME: activeProfile.authorName || activeProfile.username,
      GIT_AUTHOR_EMAIL: activeProfile.authorEmail,
      GIT_COMMITTER_NAME: activeProfile.authorName || activeProfile.username,
      GIT_COMMITTER_EMAIL: activeProfile.authorEmail,
    };

    if (activeProfile.sshKeyPath) {
      env['GIT_SSH_COMMAND'] = `ssh -i "${activeProfile.sshKeyPath}" -o IdentitiesOnly=yes`;
    }

    // Process clone commands to inject auth if requested
    const processedArgs = [...args];
    const isClone = processedArgs[0]?.toLowerCase() === 'clone';

    if (isClone && processedArgs[1]) {
      const targetUrl = processedArgs[1];
      const targetDirName = processedArgs[2] || targetUrl.split('/').pop()?.replace(/\.git$/, '') || 'repository';
      const localPath = workingDir ? `${workingDir}/${targetDirName}` : targetDirName;

      // 1. In-process baked libgit2 execution (runs anywhere: desktop, mobile, tablet without host git.exe)
      try {
        const libRes = await nativeLibgit2Clone(
          targetUrl,
          localPath,
          activeProfile.username,
          activeProfile.token,
          activeProfile.sshKeyPath
        );

        if (libRes.success) {
          this.addRepository({
            name: targetDirName,
            localPath,
            remoteUrl: targetUrl,
            profileId: activeProfile.id,
            workspaceId: workspaceManager.getActiveWorkspaceId(),
            currentBranch: 'main',
            lastSyncedAt: new Date().toISOString(),
          });

          ledger.record({
            type: 'org.halfm.git.executed',
            resource: `git://${localPath}#clone`,
            action: 'git_clone_libgit2',
            participant: 'human',
            participantId: activeProfile.authorEmail,
            consentBasis: 'explicit_user_action',
            metadata: { args, engine: 'libgit2_in_process', profile: activeProfile.name },
          });

          return {
            exitCode: 0,
            stdout: libRes.stdout || libRes.message,
            stderr: libRes.stderr,
            success: true,
          };
        }
      } catch (libErr: any) {
        console.warn('[git-profile-manager] In-process libgit2 clone failed, checking CLI fallback:', libErr);
      }

      // If user provided token and target is HTTP/S, format url for CLI fallback
      if (activeProfile.token) {
        try {
          const parsed = new URL(targetUrl);
          if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username) {
            parsed.username = activeProfile.username;
            parsed.password = activeProfile.token;
            if (activeProfile.serverUrl.includes(parsed.hostname)) {
              processedArgs[1] = parsed.toString();
            }
          }
        } catch {
          // Leave URL as is
        }
      }
    }

    const result = await nativeGitExec(processedArgs, workingDir || undefined, env);

    // If CLI clone succeeded, automatically register repository to workspace
    if (isClone && result.success) {
      const targetUrl = args[1];
      const targetDirName = args[2] || targetUrl.split('/').pop()?.replace(/\.git$/, '') || 'repository';
      const localPath = workingDir ? `${workingDir}/${targetDirName}` : targetDirName;
      
      this.addRepository({
        name: targetDirName,
        localPath,
        remoteUrl: targetUrl,
        profileId: activeProfile.id,
        workspaceId: workspaceManager.getActiveWorkspaceId(),
        currentBranch: 'main',
        lastSyncedAt: new Date().toISOString(),
      });
    }

    // Record provenance audit
    ledger.record({
      type: 'org.halfm.git.executed',
      resource: `git://${workingDir || 'root'}#${args.join('_')}`,
      action: 'git_exec',
      participant: 'human',
      participantId: activeProfile.authorEmail,
      consentBasis: 'explicit_user_action',
      metadata: { args, exitCode: result.exitCode, profile: activeProfile.name },
    });

    return result;
  }

  public async getEngineVersion(): Promise<string> {
    return await nativeLibgit2Version();
  }

  public async getRepoStatus(repoPath: string) {
    return await nativeLibgit2Status(repoPath);
  }

  public async commitInProcess(repoPath: string, message: string) {
    const prof = this.getActiveProfile();
    return await nativeLibgit2Commit(repoPath, message, prof.authorName, prof.authorEmail);
  }

  public async pushInProcess(repoPath: string, remoteName?: string, branch?: string) {
    const prof = this.getActiveProfile();
    return await nativeLibgit2Push(repoPath, remoteName, branch, prof.username, prof.token, prof.sshKeyPath);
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
}

export const gitProfileManager = new GitProfileManager();
