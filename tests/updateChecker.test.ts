import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  compareVersions,
  formatNativeUpdaterError,
  getNativeUpdaterCapability,
  isSafeHttpsUrl,
  selectReleaseAssets,
  type RawReleaseAsset,
} from '../shared/update';
import { resetUpdateCheckerCache } from '../server/core/updateChecker';
import { connectionManager } from '../server/drivers/connectionManager';

describe('Update Checker & /api/system routes', () => {
  let tmpDataDir: string;
  let appServer: http.Server;
  let appBaseUrl: string;
  let mockServer: http.Server;
  let mockApiUrl: string;

  let mockHits = 0;
  let mockStatus = 200;
  let mockBody: unknown = {};
  let mockDelayMs = 0;

  const sampleRawAssets: RawReleaseAsset[] = [
    {
      name: 'SQLGod-1.2.0-windows-x64-setup.exe.blockmap',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/SQLGod-1.2.0-windows-x64-setup.exe.blockmap',
      size: 120000,
    },
    {
      name: 'latest.yml',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/latest.yml',
      size: 350,
    },
    {
      name: 'sha256sums.txt',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/sha256sums.txt',
      size: 620,
    },
    {
      name: 'SQLGod-1.2.0-windows-x64-portable.exe',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/SQLGod-1.2.0-windows-x64-portable.exe',
      size: 123000000,
    },
    {
      name: 'SQLGod-1.2.0-windows-x64-setup.exe',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/SQLGod-1.2.0-windows-x64-setup.exe',
      size: 142000000,
    },
    {
      name: 'SQLGod-1.2.0-windows-x64-lite.exe',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/SQLGod-1.2.0-windows-x64-lite.exe',
      size: 170000,
    },
    {
      name: 'SQLGod-1.2.0-macos-arm64.dmg',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/SQLGod-1.2.0-macos-arm64.dmg',
      size: 118000000,
    },
    {
      name: 'SQLGod-1.2.0-macos-x64.dmg',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/SQLGod-1.2.0-macos-x64.dmg',
      size: 124000000,
    },
    {
      name: 'SQLGod-1.2.0-linux-x64.AppImage',
      browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.2.0/SQLGod-1.2.0-linux-x64.AppImage',
      size: 132000000,
    },
  ];

  beforeAll(async () => {
    tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlgod-update-test-'));
    process.env.NAVICAT_STUDIO_DATA_DIR = tmpDataDir;

    mockServer = http.createServer((_req, res) => {
      mockHits += 1;
      const respond = () => {
        if (res.destroyed || res.writableEnded) return;
        res.statusCode = mockStatus;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify(mockBody));
      };
      if (mockDelayMs > 0) {
        const timer = setTimeout(respond, mockDelayMs);
        res.on('close', () => clearTimeout(timer));
      } else {
        respond();
      }
    });

    await new Promise<void>((resolve) => {
      mockServer.listen(0, '127.0.0.1', () => resolve());
    });
    const mockAddr = mockServer.address();
    const mockPort = typeof mockAddr === 'object' && mockAddr ? mockAddr.port : 0;
    mockApiUrl = `http://127.0.0.1:${mockPort}/repos/test/releases/latest`;

    const { startServer } = await import('../server/index');
    const started = await startServer(0);
    appServer = started.server;
    appBaseUrl = `http://127.0.0.1:${started.port}`;
  });

  afterEach(() => {
    resetUpdateCheckerCache();
    delete process.env.SQLGOD_UPDATE_API_URL;
    delete process.env.SQLGOD_APP_VERSION;
    delete process.env.SQLGOD_UPDATE_TIMEOUT_MS;
    mockHits = 0;
    mockStatus = 200;
    mockBody = {};
    mockDelayMs = 0;
  });

  afterAll(async () => {
    await connectionManager.closeAll();
    if (typeof appServer.closeAllConnections === 'function') {
      appServer.closeAllConnections();
    }
    if (typeof mockServer.closeAllConnections === 'function') {
      mockServer.closeAllConnections();
    }
    await new Promise<void>((resolve) => appServer.close(() => resolve()));
    await new Promise<void>((resolve) => mockServer.close(() => resolve()));
    fs.rmSync(tmpDataDir, { recursive: true, force: true });
    delete process.env.NAVICAT_STUDIO_DATA_DIR;
  });

  it('compares SemVer tags accurately and validates strict https URLs', () => {
    expect(compareVersions('v1.10.0', '1.2.0')).toBe(1);
    expect(compareVersions('1.2.0', 'v1.2.0')).toBe(0);
    expect(compareVersions('1.2.0-beta.1', '1.2.0')).toBe(-1);
    expect(compareVersions('1.2.0-beta.2', '1.2.0-beta.10')).toBe(-1);
    expect(compareVersions('1.2.0-alpha.1', '1.2.0-1')).toBe(1);
    expect(compareVersions('V1.1.0+build5', '1.1.0')).toBe(0);

    expect(isSafeHttpsUrl('https://github.com/wutianxiang991216/SQLGod/releases')).toBe(true);
    expect(isSafeHttpsUrl('http://github.com/test')).toBe(false);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('file:///C:/Windows/System32/calc.exe')).toBe(false);
  });

  it('filters metadata/unsafe assets and picks recommended installer per platform', () => {
    const unsafeMixed: RawReleaseAsset[] = [
      ...sampleRawAssets,
      { name: 'evil.exe', browser_download_url: 'javascript:alert(1)', size: 10 },
      { name: 'plain-http.exe', browser_download_url: 'http://example.com/a.exe', size: 10 },
    ];

    const winNsis = selectReleaseAssets(unsafeMixed, 'win32', 'x64', 'win-nsis');
    expect(winNsis.recommendedAsset?.name).toBe('SQLGod-1.2.0-windows-x64-setup.exe');
    expect(winNsis.assets.some((a) => /blockmap|latest\.yml|sha256|evil|plain-http/i.test(a.name))).toBe(false);

    const winPortable = selectReleaseAssets(unsafeMixed, 'win32', 'x64', 'win-portable');
    expect(winPortable.recommendedAsset?.name).toBe('SQLGod-1.2.0-windows-x64-portable.exe');

    const macArm = selectReleaseAssets(unsafeMixed, 'darwin', 'arm64', 'mac-dmg');
    expect(macArm.recommendedAsset?.name).toBe('SQLGod-1.2.0-macos-arm64.dmg');

    const macIntel = selectReleaseAssets(unsafeMixed, 'darwin', 'x64', 'mac-dmg');
    expect(macIntel.recommendedAsset?.name).toBe('SQLGod-1.2.0-macos-x64.dmg');

    const linux = selectReleaseAssets(unsafeMixed, 'linux', 'x64', 'linux-appimage');
    expect(linux.recommendedAsset?.name).toBe('SQLGod-1.2.0-linux-x64.AppImage');

    // Backward-compatible recognition for legacy v1.1.0 artifact filenames
    const legacyRaw: RawReleaseAsset[] = [
      {
        name: 'SQLGod-Setup-1.1.0.exe',
        browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.1.0/SQLGod-Setup-1.1.0.exe',
        size: 142000000,
      },
      {
        name: 'SQLGod-1.1.0-mac-arm64.dmg',
        browser_download_url: 'https://github.com/wutianxiang991216/SQLGod/releases/download/v1.1.0/SQLGod-1.1.0-mac-arm64.dmg',
        size: 118000000,
      },
    ];
    expect(selectReleaseAssets(legacyRaw, 'win32', 'x64', 'win-nsis').recommendedAsset?.name).toBe(
      'SQLGod-Setup-1.1.0.exe'
    );
    expect(selectReleaseAssets(legacyRaw, 'darwin', 'arm64', 'mac-dmg').recommendedAsset?.name).toBe(
      'SQLGod-1.1.0-mac-arm64.dmg'
    );
  });

  it('serves /api/system/info with package version and runtime environment', async () => {
    const info = await fetch(`${appBaseUrl}/api/system/info`).then((r) => r.json());
    expect(info.version).toBeTruthy();
    expect(info.platform).toBe(process.platform);
    expect(info.arch).toBe(process.arch);
    expect(info.repoUrl).toContain('SQLGod');
  });

  it('detects newer GitHub release, caches within TTL, and bypasses cache with force=1', async () => {
    process.env.SQLGOD_UPDATE_API_URL = mockApiUrl;
    process.env.SQLGOD_APP_VERSION = '1.1.0';
    mockStatus = 200;
    mockBody = {
      tag_name: 'v1.2.0',
      name: 'SQLGod v1.2.0',
      body: '## 新增\n- 应用内更新检测',
      html_url: 'https://github.com/wutianxiang991216/SQLGod/releases/tag/v1.2.0',
      published_at: '2026-12-17T06:00:00Z',
      draft: false,
      assets: sampleRawAssets,
    };

    const first = await fetch(`${appBaseUrl}/api/system/update-check`).then((r) => r.json());
    expect(first.hasUpdate).toBe(true);
    expect(first.currentVersion).toBe('1.1.0');
    expect(first.latestVersion).toBe('1.2.0');
    expect(first.recommendedAsset).toBeTruthy();
    expect(first.cached).toBeUndefined();
    expect(mockHits).toBe(1);

    const second = await fetch(`${appBaseUrl}/api/system/update-check`).then((r) => r.json());
    expect(second.cached).toBe(true);
    expect(mockHits).toBe(1);

    const forced = await fetch(`${appBaseUrl}/api/system/update-check?force=1`).then((r) => r.json());
    expect(forced.cached).toBeUndefined();
    expect(mockHits).toBe(2);
  });

  it('returns hasUpdate=false when already on same version or upstream returns 404', async () => {
    process.env.SQLGOD_UPDATE_API_URL = mockApiUrl;
    process.env.SQLGOD_APP_VERSION = '1.2.0';
    mockStatus = 200;
    mockBody = {
      tag_name: 'v1.2.0',
      name: 'SQLGod v1.2.0',
      body: '',
      html_url: 'https://github.com/wutianxiang991216/SQLGod/releases/tag/v1.2.0',
      assets: sampleRawAssets,
    };

    const same = await fetch(`${appBaseUrl}/api/system/update-check`).then((r) => r.json());
    expect(same.hasUpdate).toBe(false);

    resetUpdateCheckerCache();
    mockStatus = 404;
    mockBody = { message: 'Not Found' };
    const notFound = await fetch(`${appBaseUrl}/api/system/update-check`).then((r) => r.json());
    expect(notFound.hasUpdate).toBe(false);
    expect(notFound.recommendedAsset).toBeNull();
  });

  it('returns 502 with friendly Chinese message on rate limit (403) and network timeout', async () => {
    process.env.SQLGOD_UPDATE_API_URL = mockApiUrl;
    process.env.SQLGOD_APP_VERSION = '1.1.0';
    mockStatus = 403;
    mockBody = { message: 'API rate limit exceeded' };

    const rateRes = await fetch(`${appBaseUrl}/api/system/update-check`);
    expect(rateRes.status).toBe(502);
    const rateJson = await rateRes.json();
    expect(rateJson.error).toContain('请求过于频繁');

    resetUpdateCheckerCache();
    process.env.SQLGOD_UPDATE_API_URL = mockApiUrl;
    process.env.SQLGOD_APP_VERSION = '1.1.0';
    process.env.SQLGOD_UPDATE_TIMEOUT_MS = '200';
    mockStatus = 200;
    mockBody = { tag_name: 'v1.2.0' };
    mockDelayMs = 600;

    const timeoutRes = await fetch(`${appBaseUrl}/api/system/update-check`);
    expect(timeoutRes.status).toBe(502);
    const timeoutJson = await timeoutRes.json();
    expect(timeoutJson.error).toContain('网络超时或受限');
  });

  it('evaluates native updater capability across platforms and packaging modes', () => {
    expect(
      getNativeUpdaterCapability({
        isElectron: true,
        isPackaged: true,
        platform: 'win32',
        isPortable: false,
        isAppImage: false,
        hasAppUpdateYml: true,
      })
    ).toEqual({ supported: true });

    expect(
      getNativeUpdaterCapability({
        isElectron: true,
        isPackaged: true,
        platform: 'win32',
        isPortable: true,
        isAppImage: false,
        hasAppUpdateYml: true,
      })
    ).toEqual({ supported: false, reason: 'portable' });

    expect(
      getNativeUpdaterCapability({
        isElectron: true,
        isPackaged: false,
        platform: 'win32',
        isPortable: false,
        isAppImage: false,
        hasAppUpdateYml: false,
      })
    ).toEqual({ supported: false, reason: 'dev' });

    expect(
      getNativeUpdaterCapability({
        isElectron: true,
        isPackaged: true,
        platform: 'win32',
        isPortable: false,
        isAppImage: false,
        hasAppUpdateYml: false,
      })
    ).toEqual({ supported: false, reason: 'missing-config' });

    expect(
      getNativeUpdaterCapability({
        isElectron: true,
        isPackaged: true,
        platform: 'linux',
        isPortable: false,
        isAppImage: true,
        hasAppUpdateYml: true,
      })
    ).toEqual({ supported: true });

    expect(
      getNativeUpdaterCapability({
        isElectron: true,
        isPackaged: true,
        platform: 'linux',
        isPortable: false,
        isAppImage: false,
        hasAppUpdateYml: true,
      })
    ).toEqual({ supported: false, reason: 'linux-package' });

    expect(
      getNativeUpdaterCapability({
        isElectron: true,
        isPackaged: true,
        platform: 'darwin',
        isPortable: false,
        isAppImage: false,
        hasAppUpdateYml: true,
      })
    ).toEqual({ supported: false, reason: 'macos-unsigned' });

    expect(
      getNativeUpdaterCapability({
        isElectron: false,
        isPackaged: true,
        platform: 'win32',
        isPortable: false,
        isAppImage: false,
        hasAppUpdateYml: true,
      })
    ).toEqual({ supported: false, reason: 'web' });
  });

  it('formats native updater errors into clear Chinese messages', () => {
    expect(formatNativeUpdaterError(new Error('HttpError: 404 latest.yml not found'))).toContain(
      '自动更新清单'
    );
    expect(formatNativeUpdaterError(new Error('sha512 checksum mismatch'))).toContain(
      '完整性校验失败'
    );
    expect(formatNativeUpdaterError(new Error('net::ERR_CONNECTION_TIMED_OUT'))).toContain(
      '网络中断或超时'
    );
    expect(formatNativeUpdaterError(new Error('HTTP 403 rate limit exceeded'))).toContain(
      '请求过于频繁'
    );
    expect(formatNativeUpdaterError(new Error('Unexpected disk write failure'))).toContain(
      '下载更新失败：Unexpected disk write failure'
    );
  });
});
