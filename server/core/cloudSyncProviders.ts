import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { SFTPWrapper } from 'ssh2';
import {
  normalizeRemotePath,
  type CloudSyncConfig,
  type FolderProviderConfig,
  type GitProviderConfig,
  type S3ProviderConfig,
  type SftpProviderConfig,
  type WebDavProviderConfig,
} from '../../shared/cloudSync';

export interface ProviderDownloadResult {
  exists: boolean;
  raw?: string;
  etag?: string;
  sha?: string;
}

export interface ProviderTestOutput {
  latencyMs: number;
  message: string;
}

export interface CloudSyncProvider {
  test(): Promise<ProviderTestOutput>;
  download(): Promise<ProviderDownloadResult>;
  upload(raw: string, opts?: { expectedSha?: string }): Promise<{ sha?: string; etag?: string }>;
}

const DEFAULT_TIMEOUT_MS = 15000;

function assertHttpUrl(rawUrl: string, label: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`${label} 格式无效，请填写完整的 http(s) 地址`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${label} 仅支持 http:// 或 https:// 协议`);
  }
  return parsed;
}

function redactErrorText(text: string, secret?: string): string {
  if (!secret || !text) return text;
  return text.split(secret).join('***');
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  opts?: { timeoutMs?: number; secretToRedact?: string; label?: string }
): Promise<Response> {
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const cleaned = redactErrorText(rawMsg, opts?.secretToRedact);
    const prefix = opts?.label ? `${opts.label} 请求失败` : '网络请求失败';
    if (/abort|timeout/i.test(cleaned)) {
      throw new Error(`${prefix}：连接超时（${Math.round(timeoutMs / 1000)} 秒）`);
    }
    throw new Error(`${prefix}：${cleaned}`);
  }
}

function joinUrlPath(base: URL, relativePath: string, encodeSegments = true): string {
  const out = new URL(base.toString());
  const basePath = out.pathname.replace(/\/+$/, '');
  const cleanRel = relativePath.replace(/^\/+|\/+$/g, '');
  if (!cleanRel) {
    out.pathname = `${basePath}/`;
    return out.toString();
  }
  const encodedRel = encodeSegments
    ? cleanRel
        .split('/')
        .filter(Boolean)
        .map((s) => encodeURIComponent(s))
        .join('/')
    : cleanRel;
  out.pathname = `${basePath}/${encodedRel}`;
  return out.toString();
}

// ---------------------------------------------------------------------------
// 1. WebDAV Provider (Jianguoyun, NAS, Nextcloud, Alist)
// ---------------------------------------------------------------------------
class WebDavCloudSyncProvider implements CloudSyncProvider {
  private readonly cfg: WebDavProviderConfig;
  private readonly remotePath: string;

  constructor(cfg: WebDavProviderConfig) {
    this.cfg = cfg;
    this.remotePath = normalizeRemotePath(cfg.remotePath, 'SQLGod/sqlgod-sync.enc.json');
  }

  private getBaseUrl(): URL {
    if (!this.cfg.url.trim()) {
      throw new Error('请填写 WebDAV 服务器地址');
    }
    return assertHttpUrl(this.cfg.url, 'WebDAV 地址');
  }

  private getAuthHeaders(): Record<string, string> {
    if (!this.cfg.username.trim() || !this.cfg.password) {
      throw new Error('请填写 WebDAV 账号与密码（坚果云需使用应用密码）');
    }
    const token = Buffer.from(`${this.cfg.username.trim()}:${this.cfg.password}`, 'utf8').toString(
      'base64'
    );
    return {
      Authorization: `Basic ${token}`,
      'User-Agent': 'SQLGod-CloudSync/1.0',
    };
  }

  private async ensureParentDirectories(base: URL, headers: Record<string, string>): Promise<void> {
    const parts = this.remotePath.split('/').filter(Boolean);
    if (parts.length <= 1) return;
    let current = '';
    for (let i = 0; i < parts.length - 1; i++) {
      current = current ? `${current}/${parts[i]}` : parts[i];
      const dirUrl = `${joinUrlPath(base, current)}/`;
      const res = await fetchWithTimeout(
        dirUrl,
        { method: 'MKCOL', headers },
        { secretToRedact: this.cfg.password, label: 'WebDAV 创建目录' }
      );
      if (res.status === 401 || res.status === 403) {
        throw new Error(`WebDAV 认证或权限不足（HTTP ${res.status}）`);
      }
      if (
        ![200, 201, 204, 301, 302, 405, 409].includes(res.status) &&
        res.status >= 400
      ) {
        throw new Error(`WebDAV 创建远程目录失败（HTTP ${res.status}）`);
      }
    }
  }

  async test(): Promise<ProviderTestOutput> {
    const base = this.getBaseUrl();
    const headers = this.getAuthHeaders();
    const started = Date.now();
    const rootUrl = joinUrlPath(base, '');

    let res = await fetchWithTimeout(
      rootUrl,
      {
        method: 'PROPFIND',
        headers: { ...headers, Depth: '0' },
      },
      { secretToRedact: this.cfg.password, label: 'WebDAV' }
    );

    if (res.status === 405 || res.status === 501) {
      res = await fetchWithTimeout(
        rootUrl,
        { method: 'OPTIONS', headers },
        { secretToRedact: this.cfg.password, label: 'WebDAV' }
      );
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error(`WebDAV 认证失败（HTTP ${res.status}），请检查账号或应用密码`);
    }
    if (res.status === 404) {
      throw new Error('WebDAV 根路径不存在（HTTP 404），请检查服务器地址');
    }
    if (!res.ok && res.status !== 207) {
      throw new Error(`WebDAV 连接异常（HTTP ${res.status}）`);
    }

    return {
      latencyMs: Date.now() - started,
      message: 'WebDAV 服务器连通正常',
    };
  }

  async download(): Promise<ProviderDownloadResult> {
    const base = this.getBaseUrl();
    const headers = this.getAuthHeaders();
    const fileUrl = joinUrlPath(base, this.remotePath);
    const res = await fetchWithTimeout(
      fileUrl,
      { method: 'GET', headers },
      { secretToRedact: this.cfg.password, label: 'WebDAV 下载' }
    );

    if (res.status === 404) {
      return { exists: false };
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`WebDAV 认证失败（HTTP ${res.status}）`);
    }
    if (!res.ok) {
      throw new Error(`WebDAV 下载失败（HTTP ${res.status}）`);
    }

    return {
      exists: true,
      raw: await res.text(),
      etag: res.headers.get('etag') || undefined,
    };
  }

  async upload(raw: string): Promise<{ etag?: string }> {
    const base = this.getBaseUrl();
    const headers = this.getAuthHeaders();
    await this.ensureParentDirectories(base, headers);

    const fileUrl = joinUrlPath(base, this.remotePath);
    const res = await fetchWithTimeout(
      fileUrl,
      {
        method: 'PUT',
        headers: {
          ...headers,
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: raw,
      },
      { secretToRedact: this.cfg.password, label: 'WebDAV 上传' }
    );

    if (res.status === 401 || res.status === 403) {
      throw new Error(`WebDAV 写入权限不足（HTTP ${res.status}）`);
    }
    if (!res.ok && res.status !== 201 && res.status !== 204) {
      throw new Error(`WebDAV 上传失败（HTTP ${res.status}）`);
    }

    return {
      etag: res.headers.get('etag') || undefined,
    };
  }
}

// ---------------------------------------------------------------------------
// 2. Git Private Repo Provider (Gitee & GitHub Contents API)
// ---------------------------------------------------------------------------
class GitCloudSyncProvider implements CloudSyncProvider {
  private readonly cfg: GitProviderConfig;
  private readonly filePath: string;

  constructor(cfg: GitProviderConfig) {
    this.cfg = cfg;
    this.filePath = normalizeRemotePath(cfg.filePath, 'sqlgod-sync.enc.json');
  }

  private validate(): { owner: string; repo: string; branch: string; token: string } {
    const owner = this.cfg.owner.trim();
    const repo = this.cfg.repo.trim();
    const branch = this.cfg.branch.trim() || 'main';
    const token = this.cfg.token?.trim() || '';
    if (!owner || !repo || !token) {
      throw new Error('请填写完整的仓库拥有者、仓库名与访问令牌（PAT）');
    }
    return { owner, repo, branch, token };
  }

  private encodeRepoPath(): string {
    return this.filePath
      .split('/')
      .filter(Boolean)
      .map((s) => encodeURIComponent(s))
      .join('/');
  }

  private getHeaders(token: string): Record<string, string> {
    if (this.cfg.platform === 'github') {
      return {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'SQLGod-CloudSync',
        'X-GitHub-Api-Version': '2022-11-28',
      };
    }
    return {
      Accept: 'application/json',
      'User-Agent': 'SQLGod-CloudSync',
    };
  }

  private buildRepoUrl(owner: string, repo: string, token: string): string {
    const encOwner = encodeURIComponent(owner);
    const encRepo = encodeURIComponent(repo);
    if (this.cfg.platform === 'github') {
      return `https://api.github.com/repos/${encOwner}/${encRepo}`;
    }
    return `https://gitee.com/api/v5/repos/${encOwner}/${encRepo}?access_token=${encodeURIComponent(token)}`;
  }

  private buildContentsUrl(
    owner: string,
    repo: string,
    branch: string,
    token: string,
    includeQuery: boolean
  ): string {
    const encOwner = encodeURIComponent(owner);
    const encRepo = encodeURIComponent(repo);
    const encPath = this.encodeRepoPath();
    if (this.cfg.platform === 'github') {
      return `https://api.github.com/repos/${encOwner}/${encRepo}/contents/${encPath}${
        includeQuery ? `?ref=${encodeURIComponent(branch)}` : ''
      }`;
    }
    return `https://gitee.com/api/v5/repos/${encOwner}/${encRepo}/contents/${encPath}${
      includeQuery
        ? `?access_token=${encodeURIComponent(token)}&ref=${encodeURIComponent(branch)}`
        : ''
    }`;
  }

  async test(): Promise<ProviderTestOutput> {
    const { owner, repo, token } = this.validate();
    const started = Date.now();
    const url = this.buildRepoUrl(owner, repo, token);
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: this.getHeaders(token) },
      { secretToRedact: token, label: this.cfg.platform === 'github' ? 'GitHub' : 'Gitee' }
    );

    if (res.status === 401 || res.status === 403) {
      throw new Error(`访问令牌无效或无权限访问该仓库（HTTP ${res.status}）`);
    }
    if (res.status === 404) {
      throw new Error('未找到指定仓库，请确认用户名、仓库名以及令牌的 repo 权限');
    }
    if (!res.ok) {
      throw new Error(`Git 仓库检测失败（HTTP ${res.status}）`);
    }

    return {
      latencyMs: Date.now() - started,
      message: `${this.cfg.platform === 'github' ? 'GitHub' : 'Gitee'} 私有仓库连通正常`,
    };
  }

  async download(): Promise<ProviderDownloadResult> {
    const { owner, repo, branch, token } = this.validate();
    const url = this.buildContentsUrl(owner, repo, branch, token, true);
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', headers: this.getHeaders(token) },
      { secretToRedact: token, label: 'Git 读取配置' }
    );

    if (res.status === 404) {
      return { exists: false };
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Git 令牌认证或权限不足（HTTP ${res.status}）`);
    }
    if (!res.ok) {
      throw new Error(`Git 读取云端文件失败（HTTP ${res.status}）`);
    }

    const body = (await res.json()) as
      | Array<unknown>
      | { content?: string; encoding?: string; sha?: string };
    // Gitee returns [] when a file path does not exist on the target branch
    if (Array.isArray(body) || !body || typeof body.content !== 'string') {
      return { exists: false };
    }

    const raw = Buffer.from(body.content.replace(/\s+/g, ''), 'base64').toString('utf8');
    return {
      exists: true,
      raw,
      sha: typeof body.sha === 'string' ? body.sha : undefined,
    };
  }

  async upload(raw: string, opts?: { expectedSha?: string }): Promise<{ sha?: string }> {
    const { owner, repo, branch, token } = this.validate();
    let sha = opts?.expectedSha;
    if (!sha) {
      const existing = await this.download();
      if (existing.exists && existing.sha) {
        sha = existing.sha;
      }
    }

    const url = this.buildContentsUrl(owner, repo, branch, token, false);
    const contentBase64 = Buffer.from(raw, 'utf8').toString('base64');
    const commitMsg = `chore(cloud-sync): update snapshot ${new Date().toISOString()}`;

    const isGithub = this.cfg.platform === 'github';
    const method = isGithub ? 'PUT' : sha ? 'PUT' : 'POST';
    const payload = isGithub
      ? { message: commitMsg, content: contentBase64, branch, ...(sha ? { sha } : {}) }
      : {
          access_token: token,
          message: commitMsg,
          content: contentBase64,
          branch,
          ...(sha ? { sha } : {}),
        };

    const res = await fetchWithTimeout(
      url,
      {
        method,
        headers: {
          ...this.getHeaders(token),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      { secretToRedact: token, label: 'Git 上传配置' }
    );

    if (res.status === 409 || res.status === 422) {
      throw new Error(`云端存在更新冲突（HTTP ${res.status}），请重新同步`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error(`Git 写入权限不足（HTTP ${res.status}）`);
    }
    if (!res.ok && res.status !== 201) {
      throw new Error(`Git 上传配置失败（HTTP ${res.status}）`);
    }

    try {
      const parsed = (await res.json()) as { content?: { sha?: string } };
      return { sha: parsed?.content?.sha };
    } catch {
      return {};
    }
  }
}

// ---------------------------------------------------------------------------
// 3. S3-Compatible Object Storage Provider (OSS / COS / R2 / MinIO / S3)
// ---------------------------------------------------------------------------
function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function isLocalOrIpHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  if (h.startsWith('[') || h.includes(':')) return true;
  return false;
}

export function signS3Request(params: {
  method: string;
  url: URL;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  body?: string | Buffer;
  contentType?: string;
  now?: Date;
}): Record<string, string> {
  const now = params.now || new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const bodyBuf =
    params.body === undefined
      ? Buffer.alloc(0)
      : Buffer.isBuffer(params.body)
        ? params.body
        : Buffer.from(params.body, 'utf8');
  const payloadHash = sha256Hex(bodyBuf);

  const canonicalUri =
    '/' +
    params.url.pathname
      .split('/')
      .slice(1)
      .map((seg) => {
        if (!seg) return '';
        try {
          return encodeRfc3986(decodeURIComponent(seg));
        } catch {
          return encodeRfc3986(seg);
        }
      })
      .join('/');

  const queryPairs = Array.from(params.url.searchParams.entries())
    .map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const)
    .sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const canonicalQuery = queryPairs.map(([k, v]) => `${k}=${v}`).join('&');

  const headerEntries: Record<string, string> = {
    host: params.url.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (params.contentType) {
    headerEntries['content-type'] = params.contentType;
  }

  const sortedHeaderKeys = Object.keys(headerEntries).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${headerEntries[k].trim()}\n`)
    .join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    params.method.toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${params.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, params.region);
  const kService = hmacSha256(kRegion, 's3');
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const result: Record<string, string> = {
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    Authorization: `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    'User-Agent': 'SQLGod-CloudSync/1.0',
  };
  if (params.contentType) {
    result['Content-Type'] = params.contentType;
  }
  return result;
}

class S3CloudSyncProvider implements CloudSyncProvider {
  private readonly cfg: S3ProviderConfig;
  private readonly objectKey: string;

  constructor(cfg: S3ProviderConfig) {
    this.cfg = cfg;
    this.objectKey = normalizeRemotePath(cfg.objectKey, 'sqlgod/sqlgod-sync.enc.json');
  }

  private validate(): {
    baseUrl: URL;
    region: string;
    bucket: string;
    accessKeyId: string;
    secretAccessKey: string;
  } {
    const endpoint = this.cfg.endpoint.trim();
    const bucket = this.cfg.bucket.trim();
    const region = this.cfg.region.trim() || 'us-east-1';
    const accessKeyId = this.cfg.accessKeyId.trim();
    const secretAccessKey = this.cfg.secretAccessKey || '';
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new Error('请填写完整的 S3 Endpoint、Bucket、AccessKey 与 SecretKey');
    }
    const baseUrl = assertHttpUrl(endpoint, 'S3 Endpoint');
    return { baseUrl, region, bucket, accessKeyId, secretAccessKey };
  }

  private buildTargetUrl(baseUrl: URL, bucket: string, key?: string): URL {
    const target = new URL(baseUrl.toString());
    const usePathStyle = Boolean(this.cfg.forcePathStyle) || isLocalOrIpHostname(target.hostname);
    const basePath = target.pathname.replace(/\/+$/, '');
    const encodedKey = key
      ? key
          .split('/')
          .filter(Boolean)
          .map((s) => encodeRfc3986(s))
          .join('/')
      : '';

    if (usePathStyle) {
      target.pathname = encodedKey
        ? `${basePath}/${encodeRfc3986(bucket)}/${encodedKey}`
        : `${basePath}/${encodeRfc3986(bucket)}`;
    } else {
      if (!target.hostname.toLowerCase().startsWith(`${bucket.toLowerCase()}.`)) {
        target.hostname = `${bucket}.${target.hostname}`;
      }
      target.pathname = encodedKey ? `${basePath}/${encodedKey}` : `${basePath}/`;
    }
    return target;
  }

  private extractXmlError(xml: string): string | null {
    const code = /<Code>([^<]+)<\/Code>/i.exec(xml)?.[1];
    const msg = /<Message>([^<]+)<\/Message>/i.exec(xml)?.[1];
    if (code && msg) return `${code}: ${msg}`;
    return code || msg || null;
  }

  async test(): Promise<ProviderTestOutput> {
    const { baseUrl, region, bucket, accessKeyId, secretAccessKey } = this.validate();
    const url = this.buildTargetUrl(baseUrl, bucket);
    url.searchParams.set('list-type', '2');
    url.searchParams.set('max-keys', '1');

    const headers = signS3Request({
      method: 'GET',
      url,
      region,
      accessKeyId,
      secretAccessKey,
    });
    const started = Date.now();
    const res = await fetchWithTimeout(
      url.toString(),
      { method: 'GET', headers },
      { secretToRedact: secretAccessKey, label: 'S3 对象存储' }
    );

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const detail = this.extractXmlError(text);
      throw new Error(
        `S3 存储桶校验失败（HTTP ${res.status}）${detail ? `：${detail}` : ''}`
      );
    }

    return {
      latencyMs: Date.now() - started,
      message: 'S3 兼容存储桶连通正常',
    };
  }

  async download(): Promise<ProviderDownloadResult> {
    const { baseUrl, region, bucket, accessKeyId, secretAccessKey } = this.validate();
    const url = this.buildTargetUrl(baseUrl, bucket, this.objectKey);
    const headers = signS3Request({
      method: 'GET',
      url,
      region,
      accessKeyId,
      secretAccessKey,
    });
    const res = await fetchWithTimeout(
      url.toString(),
      { method: 'GET', headers },
      { secretToRedact: secretAccessKey, label: 'S3 下载配置' }
    );

    if (res.status === 404) {
      return { exists: false };
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      const detail = this.extractXmlError(text);
      throw new Error(`S3 下载失败（HTTP ${res.status}）${detail ? `：${detail}` : ''}`);
    }

    return {
      exists: true,
      raw: await res.text(),
      etag: res.headers.get('etag') || undefined,
    };
  }

  async upload(raw: string): Promise<{ etag?: string }> {
    const { baseUrl, region, bucket, accessKeyId, secretAccessKey } = this.validate();
    const url = this.buildTargetUrl(baseUrl, bucket, this.objectKey);
    const headers = signS3Request({
      method: 'PUT',
      url,
      region,
      accessKeyId,
      secretAccessKey,
      body: raw,
      contentType: 'application/json; charset=utf-8',
    });
    const res = await fetchWithTimeout(
      url.toString(),
      { method: 'PUT', headers, body: raw },
      { secretToRedact: secretAccessKey, label: 'S3 上传配置' }
    );

    if (!res.ok && res.status !== 201 && res.status !== 204) {
      const text = await res.text().catch(() => '');
      const detail = this.extractXmlError(text);
      throw new Error(`S3 上传失败（HTTP ${res.status}）${detail ? `：${detail}` : ''}`);
    }

    return {
      etag: res.headers.get('etag') || undefined,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Local Sync-Drive Folder Provider (OneDrive / iCloud / Baidu Netdisk)
// ---------------------------------------------------------------------------
class FolderCloudSyncProvider implements CloudSyncProvider {
  private readonly cfg: FolderProviderConfig;

  constructor(cfg: FolderProviderConfig) {
    this.cfg = cfg;
  }

  private getTargetPaths(): { dirPath: string; filePath: string } {
    const dirPath = this.cfg.dirPath.trim();
    if (!dirPath) {
      throw new Error('请填写或选择同步文件夹路径');
    }
    const safeFileName =
      path.basename((this.cfg.fileName || 'sqlgod-sync.enc.json').trim()) ||
      'sqlgod-sync.enc.json';
    return {
      dirPath,
      filePath: path.join(dirPath, safeFileName),
    };
  }

  async test(): Promise<ProviderTestOutput> {
    const { dirPath } = this.getTargetPaths();
    const started = Date.now();
    fs.mkdirSync(dirPath, { recursive: true });
    const probeFile = path.join(dirPath, `.sqlgod-probe-${process.pid}-${Date.now()}`);
    try {
      fs.writeFileSync(probeFile, 'ok', 'utf8');
    } finally {
      fs.rmSync(probeFile, { force: true });
    }
    return {
      latencyMs: Date.now() - started,
      message: '同步文件夹读写权限正常',
    };
  }

  async download(): Promise<ProviderDownloadResult> {
    const { filePath } = this.getTargetPaths();
    if (!fs.existsSync(filePath)) {
      return { exists: false };
    }
    return {
      exists: true,
      raw: fs.readFileSync(filePath, 'utf8'),
    };
  }

  async upload(raw: string): Promise<Record<string, never>> {
    const { dirPath, filePath } = this.getTargetPaths();
    fs.mkdirSync(dirPath, { recursive: true });
    const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmpFile, raw, 'utf8');
      fs.renameSync(tmpFile, filePath);
    } catch {
      try {
        fs.writeFileSync(filePath, raw, 'utf8');
      } finally {
        fs.rmSync(tmpFile, { force: true });
      }
    }
    return {};
  }
}

// ---------------------------------------------------------------------------
// 5. SSH / SFTP Direct Cloud Server Provider (uses built-in ssh2)
// ---------------------------------------------------------------------------
function mapSftpError(err: unknown): Error {
  const msg = err instanceof Error ? err.message : String(err);
  if (/All configured authentication methods failed/i.test(msg)) {
    return new Error('SSH 认证失败，请检查账号、密码或私钥口令');
  }
  if (/ECONNREFUSED/i.test(msg)) {
    return new Error('无法连接到 SSH 端口（连接被拒绝），请检查 IP/端口与安全组');
  }
  if (/Timed out|ETIMEDOUT/i.test(msg)) {
    return new Error('SSH 连接超时（15 秒）');
  }
  if (/ENOTFOUND/i.test(msg)) {
    return new Error('无法解析服务器主机名');
  }
  if (/Encrypted private key|passphrase|bad decrypt/i.test(msg)) {
    return new Error('SSH 私钥解析失败或私钥口令不正确');
  }
  return err instanceof Error ? err : new Error(msg);
}

function isSftpNoSuchFile(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: number | string; message?: string };
  return (
    e.code === 2 ||
    e.code === 'ENOENT' ||
    /no such file|enoent/i.test(String(e.message || ''))
  );
}

class SftpCloudSyncProvider implements CloudSyncProvider {
  private readonly cfg: SftpProviderConfig;

  constructor(cfg: SftpProviderConfig) {
    this.cfg = cfg;
  }

  private async withSftp<T>(fn: (sftp: SFTPWrapper) => Promise<T>): Promise<T> {
    const host = this.cfg.host.trim();
    const username = this.cfg.username.trim();
    const port = this.cfg.port > 0 ? this.cfg.port : 22;

    if (!host || !username) {
      throw new Error('请填写云服务器 IP/域名与 SSH 用户名');
    }

    const connectConfig: Record<string, unknown> = {
      host,
      port,
      username,
      readyTimeout: DEFAULT_TIMEOUT_MS,
    };

    if (this.cfg.authMethod === 'key') {
      const keyPath = (this.cfg.privateKeyPath || '').trim();
      if (!keyPath || !fs.existsSync(keyPath)) {
        throw new Error(`找不到 SSH 私钥文件: ${keyPath || '（未填写路径）'}`);
      }
      connectConfig.privateKey = fs.readFileSync(keyPath);
      if (this.cfg.passphrase) {
        connectConfig.passphrase = this.cfg.passphrase;
      }
    } else {
      if (!this.cfg.password) {
        throw new Error('请填写 SSH 登录密码');
      }
      connectConfig.password = this.cfg.password;
    }

    const { Client } = await import('ssh2');
    const conn = new Client();

    let sftp: SFTPWrapper;
    try {
      sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
        let settled = false;
        const fail = (err: unknown) => {
          if (settled) return;
          settled = true;
          reject(mapSftpError(err));
        };

        conn.once('error', fail);
        conn.once('ready', () => {
          conn.sftp((err, handle) => {
            if (err || !handle) {
              fail(err || new Error('无法初始化 SFTP 子系统'));
              return;
            }
            if (settled) {
              try {
                handle.end();
              } catch {
                // ignore
              }
              return;
            }
            settled = true;
            resolve(handle);
          });
        });

        try {
          conn.connect(connectConfig as Parameters<typeof conn.connect>[0]);
        } catch (err) {
          fail(err);
        }
      });
    } catch (err) {
      try {
        conn.end();
      } catch {
        // ignore
      }
      throw err;
    }

    try {
      return await fn(sftp);
    } catch (err) {
      throw mapSftpError(err);
    } finally {
      try {
        sftp.end();
      } catch {
        // ignore
      }
      try {
        conn.end();
      } catch {
        // ignore
      }
    }
  }

  private async resolveRemotePath(sftp: SFTPWrapper): Promise<string> {
    const raw =
      (this.cfg.remotePath || '~/sqlgod-sync/sqlgod-sync.enc.json')
        .trim()
        .replace(/\\/g, '/')
        .replace(/\/{2,}/g, '/')
        .replace(/\/+$/, '') || '~/sqlgod-sync/sqlgod-sync.enc.json';

    if (raw === '~' || raw.startsWith('~/') || !raw.startsWith('/')) {
      const home = await new Promise<string>((resolve, reject) => {
        sftp.realpath('.', (err, absPath) => {
          if (err || !absPath) reject(err || new Error('无法获取 SSH 用户主目录'));
          else resolve(absPath.replace(/\\/g, '/'));
        });
      });
      if (raw === '~') return home;
      const rel = raw.startsWith('~/') ? raw.slice(2) : raw;
      return path.posix.normalize(path.posix.join(home, rel));
    }

    return path.posix.normalize(raw);
  }

  private async statExists(sftp: SFTPWrapper, target: string): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
      sftp.stat(target, (err) => {
        if (!err) resolve(true);
        else if (isSftpNoSuchFile(err)) resolve(false);
        else reject(err);
      });
    });
  }

  private async ensureDir(sftp: SFTPWrapper, dirPath: string): Promise<void> {
    const norm = path.posix.normalize(dirPath);
    if (!norm || norm === '/' || norm === '.') return;

    const isAbs = norm.startsWith('/');
    const parts = norm.split('/').filter(Boolean);
    let current = isAbs ? '' : '.';

    for (const part of parts) {
      current = current === '' ? `/${part}` : current === '.' ? part : `${current}/${part}`;
      const exists = await this.statExists(sftp, current);
      if (exists) continue;

      await new Promise<void>((resolve, reject) => {
        sftp.mkdir(current, async (err) => {
          if (!err) {
            resolve();
            return;
          }
          const existsAfter = await this.statExists(sftp, current).catch(() => false);
          if (existsAfter) resolve();
          else reject(err);
        });
      });
    }
  }

  private writeFile(sftp: SFTPWrapper, remotePath: string, data: Buffer): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      sftp.writeFile(remotePath, data, (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  private unlinkSafe(sftp: SFTPWrapper, remotePath: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      sftp.unlink(remotePath, (err) => {
        if (!err || isSftpNoSuchFile(err)) resolve();
        else reject(err);
      });
    });
  }

  async test(): Promise<ProviderTestOutput> {
    const started = Date.now();
    await this.withSftp(async (sftp) => {
      const target = await this.resolveRemotePath(sftp);
      const dir = path.posix.dirname(target);
      await this.ensureDir(sftp, dir);
      const probe = path.posix.join(dir, `.sqlgod-probe-${process.pid}-${Date.now()}`);
      try {
        await this.writeFile(sftp, probe, Buffer.from('ok', 'utf8'));
      } finally {
        await this.unlinkSafe(sftp, probe).catch(() => {});
      }
    });
    return {
      latencyMs: Date.now() - started,
      message: 'SSH / SFTP 云服务器读写正常',
    };
  }

  async download(): Promise<ProviderDownloadResult> {
    return this.withSftp(async (sftp) => {
      const target = await this.resolveRemotePath(sftp);
      return new Promise<ProviderDownloadResult>((resolve, reject) => {
        sftp.readFile(target, (err, buf) => {
          if (err) {
            if (isSftpNoSuchFile(err)) {
              resolve({ exists: false });
              return;
            }
            reject(err);
            return;
          }
          resolve({
            exists: true,
            raw: buf.toString('utf8'),
          });
        });
      });
    });
  }

  async upload(raw: string): Promise<Record<string, never>> {
    await this.withSftp(async (sftp) => {
      const target = await this.resolveRemotePath(sftp);
      const dir = path.posix.dirname(target);
      await this.ensureDir(sftp, dir);
      const buf = Buffer.from(raw, 'utf8');
      const tmpPath = `${target}.${process.pid}.${Date.now()}.tmp`;

      await this.writeFile(sftp, tmpPath, buf);

      const posixRenamed = await new Promise<boolean>((resolve) => {
        if (typeof sftp.ext_openssh_rename !== 'function') {
          resolve(false);
          return;
        }
        try {
          sftp.ext_openssh_rename(tmpPath, target, (err) => {
            resolve(!err);
          });
        } catch {
          resolve(false);
        }
      });
      if (posixRenamed) return;

      await this.unlinkSafe(sftp, target).catch(() => {});
      const renamed = await new Promise<boolean>((resolve) => {
        try {
          sftp.rename(tmpPath, target, (err) => {
            resolve(!err);
          });
        } catch {
          resolve(false);
        }
      });
      if (renamed) return;

      try {
        await this.writeFile(sftp, target, buf);
      } finally {
        await this.unlinkSafe(sftp, tmpPath).catch(() => {});
      }
    });
    return {};
  }
}

export function createCloudSyncProvider(config: CloudSyncConfig): CloudSyncProvider {
  switch (config.provider) {
    case 'webdav':
      return new WebDavCloudSyncProvider(config.webdav);
    case 'sftp':
      return new SftpCloudSyncProvider(config.sftp);
    case 'git':
      return new GitCloudSyncProvider(config.git);
    case 's3':
      return new S3CloudSyncProvider(config.s3);
    case 'folder':
      return new FolderCloudSyncProvider(config.folder);
  }
}
