/**
 * URL and omnibox resolution logic for Mesh Browser.
 * Recognizes schemes, local LAN / homelab hostnames (Forgejo, Windmill, Jellyfin),
 * internal mesh:// routes, and falls back to secure search.
 */

export interface ResolvedInput {
  url: string;
  displayUrl: string;
  isInternal: boolean;
  isSearch: boolean;
  securityType: 'secure' | 'insecure' | 'internal' | 'local';
}

const SCHEME_REGEX = /^(https?|mesh|app|file):\/\//i;
const PRIVATE_HOST_REGEX =
  /^(localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|[\w-]+\.(?:local|lan|internal|home\.arpa))(?::\d+)?$/i;
const HOSTLIKE_REGEX = /^(?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d{1,5})?$/i;

export const DEFAULT_SEARCH_ENGINE = 'https://duckduckgo.com/?q=';

export function resolveOmniboxInput(input: string, searchPrefix = DEFAULT_SEARCH_ENGINE): ResolvedInput {
  const raw = (input || '').trim();

  if (!raw) {
    return {
      url: 'mesh://home',
      displayUrl: '',
      isInternal: true,
      isSearch: false,
      securityType: 'internal',
    };
  }

  // Internal mesh browser protocol
  if (raw.startsWith('mesh://')) {
    return {
      url: raw,
      displayUrl: raw,
      isInternal: true,
      isSearch: false,
      securityType: 'internal',
    };
  }

  // Explicit protocol
  if (SCHEME_REGEX.test(raw)) {
    const isHttps = raw.startsWith('https://');
    const isLocal = isHttps || PRIVATE_HOST_REGEX.test(new URL(raw).host);
    return {
      url: raw,
      displayUrl: raw,
      isInternal: false,
      isSearch: false,
      securityType: isHttps ? 'secure' : (isLocal ? 'local' : 'insecure'),
    };
  }

  // Hostname without scheme (e.g. "git.example.com" or "localhost:8000")
  if (!/\s/.test(raw)) {
    const slashIdx = raw.indexOf('/');
    const host = slashIdx === -1 ? raw : raw.slice(0, slashIdx);

    if (HOSTLIKE_REGEX.test(host)) {
      const isPrivate = PRIVATE_HOST_REGEX.test(host);
      const scheme = isPrivate ? 'http://' : 'https://';
      const fullUrl = `${scheme}${raw}`;
      return {
        url: fullUrl,
        displayUrl: fullUrl,
        isInternal: false,
        isSearch: false,
        securityType: isPrivate ? 'local' : 'secure',
      };
    }
  }

  // Fallback to search engine
  const searchUrl = `${searchPrefix}${encodeURIComponent(raw)}`;
  return {
    url: searchUrl,
    displayUrl: searchUrl,
    isInternal: false,
    isSearch: true,
    securityType: 'secure',
  };
}
