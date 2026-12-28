import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConnectionConfig } from '../shared/types';
import { buildMysqlPoolOptions, formatMysqlError } from '../server/drivers/mysql';
import {
  createConnection,
  getConnectionWithSecrets,
  resolveRuntimeConnection,
  updateConnection,
} from '../server/store/connectionStore';

function makeMysqlConfig(overrides: Partial<ConnectionConfig> = {}): ConnectionConfig {
  const now = new Date().toISOString();
  return {
    id: 'mysql-test-1',
    name: 'Local MySQL 8',
    engine: 'mysql',
    host: '127.0.0.1',
    port: 3306,
    username: 'root',
    password: 'secret',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('MySQL allowPublicKeyRetrieval support', () => {
  describe('buildMysqlPoolOptions', () => {
    it('defaults allowPublicKeyRetrieval to false and ssl to undefined for standard non-SSH connections', () => {
      const opts = buildMysqlPoolOptions(makeMysqlConfig(), '127.0.0.1', 3306);
      expect(opts.allowPublicKeyRetrieval).toBe(false);
      expect(opts.ssl).toBeUndefined();
      expect(opts.host).toBe('127.0.0.1');
      expect(opts.port).toBe(3306);
    });

    it('enables allowPublicKeyRetrieval when explicitly configured to true', () => {
      const opts = buildMysqlPoolOptions(
        makeMysqlConfig({
          options: { connectTimeout: 8000, allowPublicKeyRetrieval: true },
        }),
        '10.0.0.5',
        3307
      );
      expect(opts.allowPublicKeyRetrieval).toBe(true);
      expect(opts.connectTimeout).toBe(8000);
    });

    it('defaults allowPublicKeyRetrieval to true for SSH-tunneled connections when omitted, while respecting explicit false', () => {
      const sshOmitted = buildMysqlPoolOptions(
        makeMysqlConfig({
          ssh: {
            enabled: true,
            host: 'bastion.example.com',
            port: 22,
            username: 'ubuntu',
            authMethod: 'password',
          },
        }),
        '127.0.0.1',
        45123
      );
      expect(sshOmitted.allowPublicKeyRetrieval).toBe(true);

      const sshExplicitFalse = buildMysqlPoolOptions(
        makeMysqlConfig({
          options: { allowPublicKeyRetrieval: false },
          ssh: {
            enabled: true,
            host: 'bastion.example.com',
            port: 22,
            username: 'ubuntu',
            authMethod: 'password',
          },
        }),
        '127.0.0.1',
        45123
      );
      expect(sshExplicitFalse.allowPublicKeyRetrieval).toBe(false);
    });

    it('configures ssl rejectUnauthorized when ssl is enabled', () => {
      const opts = buildMysqlPoolOptions(
        makeMysqlConfig({
          ssl: { enabled: true, rejectUnauthorized: false },
        }),
        '127.0.0.1',
        3306
      );
      expect(opts.ssl).toEqual({
        rejectUnauthorized: false,
        ca: undefined,
        cert: undefined,
        key: undefined,
      });
    });
  });

  describe('formatMysqlError', () => {
    it('translates PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED error code into friendly Chinese guidance', () => {
      const raw = Object.assign(
        new Error(
          'Server requested authentication using caching_sha2_password, which needs the server RSA public key.'
        ),
        { code: 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED' }
      );

      const formatted = formatMysqlError(raw) as Error & { code?: string };
      expect(formatted).toBeInstanceOf(Error);
      expect(formatted.code).toBe('PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED');
      expect(formatted.message).toContain('caching_sha2_password');
      expect(formatted.message).toContain('SSL');
      expect(formatted.message).toContain('allowPublicKeyRetrieval');
    });

    it('matches allowPublicKeyRetrieval in message text even without error code', () => {
      const formatted = formatMysqlError(
        new Error('or set `allowPublicKeyRetrieval` to `true` to accept this risk.')
      ) as Error & { code?: string };
      expect(formatted.code).toBe('PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED');
      expect(formatted.message).toContain('allowPublicKeyRetrieval');
    });

    it('preserves unrelated MySQL errors untouched', () => {
      const raw = Object.assign(new Error("Access denied for user 'root'@'localhost'"), {
        code: 'ER_ACCESS_DENIED_ERROR',
      });
      const formatted = formatMysqlError(raw);
      expect(formatted).toBe(raw);
    });
  });

  describe('connectionStore persistence round-trip', () => {
    let tmpDir: string;
    let prevDataDir: string | undefined;

    beforeAll(() => {
      prevDataDir = process.env.NAVICAT_STUDIO_DATA_DIR;
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sqlgod-mysql-pubkey-'));
      process.env.NAVICAT_STUDIO_DATA_DIR = tmpDir;
    });

    afterAll(() => {
      if (prevDataDir === undefined) {
        delete process.env.NAVICAT_STUDIO_DATA_DIR;
      } else {
        process.env.NAVICAT_STUDIO_DATA_DIR = prevDataDir;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('persists, updates, and resolves options.allowPublicKeyRetrieval', () => {
      const created = createConnection({
        name: 'Docker MySQL 8',
        engine: 'mysql',
        host: '127.0.0.1',
        port: 3306,
        username: 'root',
        password: 'pw',
        options: {
          connectTimeout: 10000,
          allowPublicKeyRetrieval: true,
        },
        ssl: { enabled: false, rejectUnauthorized: true },
      });

      expect(created.options?.allowPublicKeyRetrieval).toBe(true);
      expect(getConnectionWithSecrets(created.id)?.options?.allowPublicKeyRetrieval).toBe(true);

      const resolvedOverride = resolveRuntimeConnection({
        id: created.id,
        options: {
          connectTimeout: 10000,
          allowPublicKeyRetrieval: false,
        },
      });
      expect(resolvedOverride.options?.allowPublicKeyRetrieval).toBe(false);

      const updated = updateConnection(created.id, {
        options: {
          connectTimeout: 10000,
          allowPublicKeyRetrieval: false,
        },
      });
      expect(updated?.options?.allowPublicKeyRetrieval).toBe(false);
    });
  });
});
