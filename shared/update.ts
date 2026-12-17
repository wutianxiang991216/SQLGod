export type InstallKind =
  | 'win-nsis'
  | 'win-portable'
  | 'mac-dmg'
  | 'linux-appimage'
  | 'linux-package'
  | 'web';

export interface ReleaseAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
  label: string;
  recommended?: boolean;
}

export interface AppVersionInfo {
  version: string;
  platform: string;
  arch: string;
  installKind: InstallKind;
  repoUrl: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  hasUpdate: boolean;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  publishedAt: string | null;
  platform: string;
  arch: string;
  installKind: InstallKind;
  recommendedAsset: ReleaseAssetInfo | null;
  assets: ReleaseAssetInfo[];
  checkedAt: string;
  source: 'github';
  cached?: boolean;
}

export interface RawReleaseAsset {
  name?: unknown;
  browser_download_url?: unknown;
  size?: unknown;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const EXCLUDED_ASSET_PATTERNS: RegExp[] = [
  /\.(blockmap|yml|yaml)$/i,
  /^(checksums|sha256)/i,
  /sha256sums/i,
];

const ASSET_LABEL_RULES: Array<[RegExp, string]> = [
  [/setup.*\.exe$/i, 'Windows 安装版 (.exe)'],
  [/portable.*\.exe$/i, 'Windows 便携版 (.exe)'],
  [/lite.*\.exe$/i, 'Windows 轻量版 (.exe)'],
  [/\.exe$/i, 'Windows 安装包 (.exe)'],
  [/mac.*arm64.*\.dmg$/i, 'macOS Apple Silicon (.dmg)'],
  [/mac.*x64.*\.dmg$/i, 'macOS Intel (.dmg)'],
  [/\.dmg$/i, 'macOS 安装镜像 (.dmg)'],
  [/mac.*arm64.*\.zip$/i, 'macOS Apple Silicon (.zip)'],
  [/mac.*x64.*\.zip$/i, 'macOS Intel (.zip)'],
  [/\.zip$/i, 'macOS 压缩包 (.zip)'],
  [/\.appimage$/i, 'Linux AppImage'],
  [/\.deb$/i, 'Linux Debian / Ubuntu (.deb)'],
  [/\.rpm$/i, 'Linux Fedora / RPM (.rpm)'],
];

/**
 * Validate that a URL uses the https scheme before exposing or opening it externally.
 */
export function isSafeHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    return new URL(raw).protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Normalize a SemVer tag/version string by removing leading v/V and +build metadata.
 */
export function normalizeVersion(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/^[vV]+/, '');
  const plusIdx = trimmed.indexOf('+');
  return (plusIdx >= 0 ? trimmed.slice(0, plusIdx) : trimmed).trim();
}

function parseSemver(raw: string): ParsedSemver {
  const cleaned = normalizeVersion(raw);
  const dashIdx = cleaned.indexOf('-');
  const coreStr = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
  const preStr = dashIdx >= 0 ? cleaned.slice(dashIdx + 1) : '';
  const parts = coreStr.split('.');
  const toNum = (part: string | undefined): number => {
    if (!part) return 0;
    const match = /^\d+/.exec(part.trim());
    return match ? Number.parseInt(match[0], 10) : 0;
  };
  return {
    major: toNum(parts[0]),
    minor: toNum(parts[1]),
    patch: toNum(parts[2]),
    prerelease: preStr ? preStr.split('.').filter(Boolean) : [],
  };
}

/**
 * Compare two SemVer strings: returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);

  for (const key of ['major', 'minor', 'patch'] as const) {
    if (pa[key] !== pb[key]) {
      return pa[key] > pb[key] ? 1 : -1;
    }
  }

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.min(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const idA = aPre[i];
    const idB = bPre[i];
    if (idA === idB) continue;
    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      return Number.parseInt(idA, 10) > Number.parseInt(idB, 10) ? 1 : -1;
    }
    // Numeric identifiers always have lower precedence than non-numeric identifiers in SemVer
    if (numA !== numB) {
      return numA ? -1 : 1;
    }
    return idA > idB ? 1 : -1;
  }

  if (aPre.length === bPre.length) return 0;
  return aPre.length > bPre.length ? 1 : -1;
}

function getAssetLabel(name: string): string {
  for (const [pattern, label] of ASSET_LABEL_RULES) {
    if (pattern.test(name)) return label;
  }
  return name;
}

function getRecommendationPredicates(
  platform: string,
  arch: string,
  installKind: InstallKind
): RegExp[] {
  if (platform === 'win32') {
    return installKind === 'win-portable'
      ? [/portable.*\.exe$/i, /setup.*\.exe$/i, /\.exe$/i]
      : [/setup.*\.exe$/i, /portable.*\.exe$/i, /\.exe$/i];
  }
  if (platform === 'darwin') {
    return arch === 'arm64'
      ? [/mac.*arm64.*\.dmg$/i, /mac.*arm64.*\.zip$/i, /\.dmg$/i, /\.zip$/i]
      : [/mac.*x64.*\.dmg$/i, /mac.*x64.*\.zip$/i, /\.dmg$/i, /\.zip$/i];
  }
  if (platform === 'linux') {
    return [/\.appimage$/i, /\.deb$/i, /\.rpm$/i];
  }
  return [];
}

function isSameOsAsset(name: string, platform: string): boolean {
  if (platform === 'win32') return /\.exe$/i.test(name);
  if (platform === 'darwin') return /\.(dmg|zip)$/i.test(name);
  if (platform === 'linux') return /\.(appimage|deb|rpm)$/i.test(name);
  return false;
}

/**
 * Filter, label, recommend, and sort downloadable GitHub Release assets for the active OS/arch.
 */
export function selectReleaseAssets(
  rawAssets: RawReleaseAsset[],
  platform: string,
  arch: string,
  installKind: InstallKind
): { recommendedAsset: ReleaseAssetInfo | null; assets: ReleaseAssetInfo[] } {
  const validAssets: ReleaseAssetInfo[] = [];

  for (const raw of rawAssets) {
    const name = typeof raw.name === 'string' ? raw.name.trim() : '';
    const downloadUrl = raw.browser_download_url;
    const size = typeof raw.size === 'number' && Number.isFinite(raw.size) && raw.size >= 0 ? raw.size : -1;
    if (!name || !isSafeHttpsUrl(downloadUrl) || size < 0) continue;
    if (EXCLUDED_ASSET_PATTERNS.some((rx) => rx.test(name))) continue;

    validAssets.push({
      name,
      downloadUrl,
      size,
      label: getAssetLabel(name),
    });
  }

  let recommendedIndex = -1;
  const predicates = getRecommendationPredicates(platform, arch, installKind);
  for (const rx of predicates) {
    const idx = validAssets.findIndex((a) => rx.test(a.name));
    if (idx >= 0) {
      recommendedIndex = idx;
      break;
    }
  }

  let recommendedAsset: ReleaseAssetInfo | null = null;
  if (recommendedIndex >= 0) {
    validAssets[recommendedIndex] = { ...validAssets[recommendedIndex], recommended: true };
    recommendedAsset = validAssets[recommendedIndex];
  }

  const bucketOf = (asset: ReleaseAssetInfo): number => {
    if (asset.recommended) return 0;
    if (isSameOsAsset(asset.name, platform)) return 1;
    return 2;
  };

  const sortedAssets = validAssets
    .map((asset, index) => ({ asset, index }))
    .sort((a, b) => bucketOf(a.asset) - bucketOf(b.asset) || a.index - b.index)
    .map((entry) => entry.asset);

  return {
    recommendedAsset,
    assets: sortedAssets,
  };
}

export type NativeUpdatePhase = 'idle' | 'checking' | 'downloading' | 'downloaded' | 'error';

export interface NativeUpdateStatus {
  phase: NativeUpdatePhase;
  version?: string;
  percent?: number;
  transferred?: number;
  total?: number;
  bytesPerSecond?: number;
  message?: string;
}

export type NativeUpdaterReason =
  | 'web'
  | 'dev'
  | 'portable'
  | 'macos-unsigned'
  | 'linux-package'
  | 'missing-config'
  | 'unsupported';

export interface UpdaterCapability {
  supported: boolean;
  reason?: NativeUpdaterReason;
}

export function getNativeUpdaterCapability(opts: {
  isElectron: boolean;
  isPackaged: boolean;
  platform: string;
  isPortable: boolean;
  isAppImage: boolean;
  hasAppUpdateYml: boolean;
}): UpdaterCapability {
  if (!opts.isElectron) return { supported: false, reason: 'web' };
  if (!opts.isPackaged) return { supported: false, reason: 'dev' };

  if (opts.platform === 'win32') {
    if (opts.isPortable) return { supported: false, reason: 'portable' };
    if (!opts.hasAppUpdateYml) return { supported: false, reason: 'missing-config' };
    return { supported: true };
  }

  if (opts.platform === 'linux') {
    if (!opts.isAppImage) return { supported: false, reason: 'linux-package' };
    if (!opts.hasAppUpdateYml) return { supported: false, reason: 'missing-config' };
    return { supported: true };
  }

  if (opts.platform === 'darwin') {
    return { supported: false, reason: 'macos-unsigned' };
  }

  return { supported: false, reason: 'unsupported' };
}

const NATIVE_UPDATER_ERROR_RULES: Array<[RegExp, string]> = [
  [/(404|latest\.yml|latest-linux\.yml|app-update\.yml|cannot find.*release)/i, '该版本暂未提供自动更新清单，请稍后重试或改用浏览器下载。'],
  [/(sha512|checksum|integrity|mismatch)/i, '安装包完整性校验失败，请重试或改用浏览器下载。'],
  [/(403|429|rate limit)/i, 'GitHub 下载请求过于频繁，请稍后重试或改用浏览器下载。'],
  [/(timeout|timed out|etimedout|econnreset|enotfound|econnrefused|net::|fetch failed|network)/i, '下载更新失败（网络中断或超时），请重试或改用浏览器下载。'],
];

export function formatNativeUpdaterError(raw: unknown): string {
  const msg = (raw instanceof Error ? raw.message : String(raw ?? ''))
    .replace(/\s+/g, ' ')
    .trim();
  for (const [pattern, friendly] of NATIVE_UPDATER_ERROR_RULES) {
    if (pattern.test(msg)) return friendly;
  }
  const clipped = msg.length > 160 ? `${msg.slice(0, 157)}...` : msg;
  return clipped ? `下载更新失败：${clipped}` : '下载更新失败，请重试或改用浏览器下载。';
}
