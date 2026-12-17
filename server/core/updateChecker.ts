import fs from 'fs';
import path from 'path';
import {
  type AppVersionInfo,
  type InstallKind,
  type RawReleaseAsset,
  type UpdateCheckResult,
  compareVersions,
  isSafeHttpsUrl,
  normalizeVersion,
  selectReleaseAssets,
} from '../../shared/update';

const DEFAULT_GITHUB_REPO = 'wutianxiang991216/SQLGod';
const DEFAULT_TIMEOUT_MS = 8000;
const CACHE_TTL_MS = 5 * 60 * 1000;

interface GitHubLatestReleasePayload {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

class UpstreamHttpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UpstreamHttpError';
  }
}

let cachedPackageVersion: string | null = null;
let cachedResult: UpdateCheckResult | null = null;
let cachedKey: string | null = null;
let cachedAtMs = 0;
let inFlightPromise: Promise<UpdateCheckResult> | null = null;
let inFlightKey: string | null = null;

export function getRepoSlug(): string {
  return process.env.SQLGOD_UPDATE_REPO?.trim() || DEFAULT_GITHUB_REPO;
}

export function getReleasesPageUrl(): string {
  return `https://github.com/${getRepoSlug()}/releases`;
}

export function readCurrentAppVersion(): string {
  const envVersion = process.env.SQLGOD_APP_VERSION?.trim();
  if (envVersion) {
    return normalizeVersion(envVersion);
  }
  if (cachedPackageVersion) {
    return cachedPackageVersion;
  }

  // Compiled code sits in dist-electron/server/core (3 levels deep); tsx/vitest sits 2 levels deep
  const candidates = [
    path.resolve(__dirname, '..', '..', '..', 'package.json'),
    path.resolve(__dirname, '..', '..', 'package.json'),
    path.resolve(process.cwd(), 'package.json'),
  ];

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue;
      const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
        name?: unknown;
        version?: unknown;
      };
      if (parsed.name === 'sqlgod' && typeof parsed.version === 'string' && parsed.version.trim()) {
        cachedPackageVersion = normalizeVersion(parsed.version);
        return cachedPackageVersion;
      }
    } catch {
      // Probe next package.json candidate
    }
  }

  return '0.0.0';
}

export function detectInstallKind(): InstallKind {
  if (process.platform === 'darwin') return 'mac-dmg';
  if (process.platform === 'win32') {
    if (process.env.PORTABLE_EXECUTABLE_FILE) return 'win-portable';
    return process.versions.electron ? 'win-nsis' : 'web';
  }
  if (process.platform === 'linux') {
    if (process.env.APPIMAGE) return 'linux-appimage';
    return process.versions.electron ? 'linux-package' : 'web';
  }
  return 'web';
}

export function getAppVersionInfo(): AppVersionInfo {
  return {
    version: readCurrentAppVersion(),
    platform: process.platform,
    arch: process.arch,
    installKind: detectInstallKind(),
    repoUrl: `https://github.com/${getRepoSlug()}`,
  };
}

export function resetUpdateCheckerCache(): void {
  cachedPackageVersion = null;
  cachedResult = null;
  cachedKey = null;
  cachedAtMs = 0;
  inFlightPromise = null;
  inFlightKey = null;
}

function getTimeoutMs(): number {
  const raw = Number(process.env.SQLGOD_UPDATE_TIMEOUT_MS);
  if (Number.isFinite(raw) && raw > 0) {
    return Math.max(200, Math.min(30000, Math.round(raw)));
  }
  return DEFAULT_TIMEOUT_MS;
}

export interface CheckForUpdatesOptions {
  force?: boolean;
  fetchImpl?: typeof fetch;
  platform?: string;
  arch?: string;
  installKind?: InstallKind;
}

export async function checkForUpdates(opts?: CheckForUpdatesOptions): Promise<UpdateCheckResult> {
  const force = Boolean(opts?.force);
  const fetchFn = opts?.fetchImpl ?? fetch;
  const currentVersion = readCurrentAppVersion();
  const platform = opts?.platform ?? process.platform;
  const arch = opts?.arch ?? process.arch;
  const installKind = opts?.installKind ?? detectInstallKind();
  const apiUrl =
    process.env.SQLGOD_UPDATE_API_URL?.trim() ||
    `https://api.github.com/repos/${getRepoSlug()}/releases/latest`;
  const key = `${apiUrl}::${currentVersion}::${platform}::${arch}::${installKind}`;

  if (!force && cachedResult && cachedKey === key && Date.now() - cachedAtMs < CACHE_TTL_MS) {
    return { ...cachedResult, cached: true };
  }

  if (!force && !opts?.fetchImpl && inFlightPromise && inFlightKey === key) {
    return inFlightPromise;
  }

  const runCheck = async (): Promise<UpdateCheckResult> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), getTimeoutMs());

    try {
      let res: Response;
      try {
        res = await fetchFn(apiUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `SQLGod/${currentVersion}`,
            'X-GitHub-Api-Version': '2022-11-28',
          },
          signal: controller.signal,
        });
      } catch {
        throw new Error('无法连接 GitHub（网络超时或受限），请稍后重试或手动前往 Releases 页面查看');
      }

      const checkedAt = new Date().toISOString();

      if (res.status === 404) {
        const noReleaseResult: UpdateCheckResult = {
          currentVersion,
          latestVersion: currentVersion,
          tagName: `v${currentVersion}`,
          hasUpdate: false,
          releaseName: '',
          releaseNotes: '',
          releaseUrl: getReleasesPageUrl(),
          publishedAt: null,
          platform,
          arch,
          installKind,
          recommendedAsset: null,
          assets: [],
          checkedAt,
          source: 'github',
        };
        cachedResult = noReleaseResult;
        cachedKey = key;
        cachedAtMs = Date.now();
        return noReleaseResult;
      }

      if (res.status === 403 || res.status === 429) {
        throw new UpstreamHttpError('GitHub 接口请求过于频繁，请稍后重试或直接前往 Releases 页面查看');
      }

      if (!res.ok) {
        throw new UpstreamHttpError(`检查更新失败（GitHub 返回 HTTP ${res.status}）`);
      }

      let payload: GitHubLatestReleasePayload;
      try {
        payload = (await res.json()) as GitHubLatestReleasePayload;
      } catch {
        throw new UpstreamHttpError('检查更新失败（GitHub 返回数据格式异常）');
      }

      const rawTag =
        typeof payload.tag_name === 'string' && payload.tag_name.trim()
          ? payload.tag_name.trim()
          : `v${currentVersion}`;
      const latestVersion = normalizeVersion(rawTag) || currentVersion;
      const isDraft = Boolean(payload.draft);
      const hasUpdate = !isDraft && compareVersions(latestVersion, currentVersion) > 0;
      const releaseUrl = isSafeHttpsUrl(payload.html_url)
        ? payload.html_url
        : getReleasesPageUrl();
      const rawAssets = Array.isArray(payload.assets)
        ? (payload.assets as RawReleaseAsset[])
        : [];
      const { recommendedAsset, assets } = selectReleaseAssets(
        rawAssets,
        platform,
        arch,
        installKind
      );

      const result: UpdateCheckResult = {
        currentVersion,
        latestVersion,
        tagName: rawTag,
        hasUpdate,
        releaseName:
          typeof payload.name === 'string' && payload.name.trim()
            ? payload.name.trim()
            : rawTag,
        releaseNotes: typeof payload.body === 'string' ? payload.body : '',
        releaseUrl,
        publishedAt:
          typeof payload.published_at === 'string' && payload.published_at.trim()
            ? payload.published_at
            : null,
        platform,
        arch,
        installKind,
        recommendedAsset,
        assets,
        checkedAt,
        source: 'github',
      };

      cachedResult = result;
      cachedKey = key;
      cachedAtMs = Date.now();
      return result;
    } finally {
      clearTimeout(timer);
    }
  };

  if (opts?.fetchImpl) {
    return runCheck();
  }

  inFlightKey = key;
  inFlightPromise = runCheck().finally(() => {
    if (inFlightKey === key) {
      inFlightPromise = null;
      inFlightKey = null;
    }
  });
  return inFlightPromise;
}
