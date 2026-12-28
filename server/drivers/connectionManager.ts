import type { ConnectionConfig, ConnectionTestResult } from '../../shared/types';
import { getConnectionWithSecrets } from '../store/connectionStore';
import type { DatabaseDriver } from './types';

export async function instantiateDriver(config: ConnectionConfig): Promise<DatabaseDriver> {
  switch (config.engine) {
    case 'sqlite': {
      const { SqliteDriver } = await import('./sqlite');
      return new SqliteDriver(config);
    }
    case 'mysql':
    case 'mariadb':
    case 'oceanbase':
    case 'tidb':
    case 'polardb':
    case 'doris': {
      const { MysqlDriver } = await import('./mysql');
      return new MysqlDriver(config);
    }
    case 'postgres':
    case 'kingbase':
    case 'opengauss':
    case 'gaussdb': {
      const { PostgresDriver } = await import('./postgres');
      return new PostgresDriver(config);
    }
    case 'mssql': {
      const { MssqlDriver } = await import('./mssql');
      return new MssqlDriver(config);
    }
    case 'oracle':
    case 'oceanbase_oracle': {
      const { OracleDriver } = await import('./oracle');
      return new OracleDriver(config);
    }
    case 'dm': {
      const { DmDriver } = await import('./dm');
      return new DmDriver(config);
    }
    case 'mongodb': {
      const { MongoDriver } = await import('./mongodb');
      return new MongoDriver(config);
    }
    case 'redis': {
      const { RedisDriver } = await import('./redis');
      return new RedisDriver(config);
    }
    case 'elasticsearch': {
      const { ElasticsearchDriver } = await import('./elasticsearch');
      return new ElasticsearchDriver(config);
    }
    default:
      throw new Error(`Unsupported database engine: ${String(config.engine)}`);
  }
}

class ConnectionManager {
  private openDrivers = new Map<string, DatabaseDriver>();

  async getOrOpenDriver(connectionId: string): Promise<DatabaseDriver> {
    const existing = this.openDrivers.get(connectionId);
    if (existing) return existing;

    const config = getConnectionWithSecrets(connectionId);
    if (!config) {
      throw new Error(`Connection not found: ${connectionId}`);
    }

    const driver = await instantiateDriver(config);
    await driver.connect();
    this.openDrivers.set(connectionId, driver);
    return driver;
  }

  isOpen(connectionId: string): boolean {
    return this.openDrivers.has(connectionId);
  }

  getOpenConnectionIds(): string[] {
    return Array.from(this.openDrivers.keys());
  }

  async openConnection(connectionId: string): Promise<{ version: string; latencyMs: number }> {
    const driver = await this.getOrOpenDriver(connectionId);
    return driver.ping();
  }

  async closeConnection(connectionId: string): Promise<void> {
    const existing = this.openDrivers.get(connectionId);
    if (existing) {
      await existing.close();
      this.openDrivers.delete(connectionId);
    }
  }

  async invalidateConnection(connectionId: string): Promise<void> {
    await this.closeConnection(connectionId);
  }

  async testConnection(config: ConnectionConfig): Promise<ConnectionTestResult> {
    const start = Date.now();
    const driver = await instantiateDriver(config);
    try {
      await driver.connect();
      const ping = await driver.ping();
      return {
        ok: true,
        latencyMs: ping.latencyMs,
        serverVersion: ping.version,
      };
    } catch (err) {
      const errorCode =
        err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
          ? (err as { code: string }).code
          : undefined;
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
        ...(errorCode ? { errorCode } : {}),
      };
    } finally {
      await driver.close().catch(() => {});
    }
  }

  async closeAll(): Promise<void> {
    const ids = Array.from(this.openDrivers.keys());
    await Promise.all(ids.map((id) => this.closeConnection(id).catch(() => {})));
  }
}

export const connectionManager = new ConnectionManager();
