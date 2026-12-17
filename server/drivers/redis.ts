import Redis from 'ioredis';
import type {
  ConnectionConfig,
  DatabaseInfo,
  DatabaseSummary,
  ExplainResult,
  QueryResultSet,
  RedisKeyDetail,
  RedisKeyItem,
  RowMutationBatch,
  RowMutationResult,
  TableDataQueryRequest,
  TableDataQueryResponse,
  TableStructure,
} from '../../shared/types';
import { createSshTunnel, type SshTunnelHandle } from './sshTunnel';
import type { DatabaseDriver } from './types';

function parseDbIndex(database: string): number {
  const m = database.match(/(\d+)/);
  return m ? Math.max(0, Math.min(15, Number(m[1]))) : 0;
}

export class RedisDriver implements DatabaseDriver {
  readonly engine = 'redis' as const;
  private client: Redis | null = null;
  private tunnel: SshTunnelHandle | null = null;

  constructor(private readonly config: ConnectionConfig) {}

  async connect(): Promise<void> {
    if (this.client) return;

    let host = this.config.host || '127.0.0.1';
    let port = this.config.port || 6379;

    if (this.config.ssh?.enabled) {
      this.tunnel = await createSshTunnel(this.config.ssh, host, port);
      host = this.tunnel.localHost;
      port = this.tunnel.localPort;
    }

    this.client = new Redis({
      host,
      port,
      username: this.config.username || undefined,
      password: this.config.password || undefined,
      db: this.config.redisDb ?? 0,
      tls: this.config.ssl?.enabled
        ? { rejectUnauthorized: this.config.ssl.rejectUnauthorized !== false }
        : undefined,
      connectTimeout: this.config.options?.connectTimeout || 10000,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    await this.client.connect();
  }

  private ensureClient(): Redis {
    if (!this.client) throw new Error('Redis connection is not open');
    return this.client;
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.quit().catch(() => this.client?.disconnect());
      this.client = null;
    }
    if (this.tunnel) {
      await this.tunnel.close();
      this.tunnel = null;
    }
  }

  async ping(): Promise<{ version: string; latencyMs: number }> {
    const start = Date.now();
    await this.connect();
    const pong = await this.ensureClient().ping();
    const info = await this.ensureClient().info('server');
    const verMatch = info.match(/redis_version:([^\r\n]+)/);
    return {
      version: verMatch ? `Redis ${verMatch[1]} (${pong})` : `Redis (${pong})`,
      latencyMs: Date.now() - start,
    };
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    await this.connect();
    const info = await this.ensureClient().info('keyspace');
    const counts = new Map<number, number>();
    for (const line of info.split(/\r?\n/)) {
      const m = line.match(/^db(\d+):keys=(\d+)/);
      if (m) counts.set(Number(m[1]), Number(m[2]));
    }
    return Array.from({ length: 16 }, (_, i) => ({
      name: `db${i}`,
      tableCount: counts.get(i) ?? 0,
    }));
  }

  async createDatabase(_name: string): Promise<void> {
    throw new Error('Redis uses fixed databases db0-db15');
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    const { keys } = await this.listRedisKeys(database, '*', '0', 200);
    return {
      database,
      tables: keys.map((k) => ({
        name: k.key,
        type: 'collection',
        engine: k.type,
      })),
      views: [],
      functions: [],
      triggers: [],
    };
  }

  async getTableStructure(_database: string, table: string): Promise<TableStructure> {
    return {
      tableName: table,
      engine: 'Redis',
      columns: [
        { name: 'key', type: 'STRING', rawType: 'STRING', nullable: false, primaryKey: true, autoIncrement: false, ordinalPosition: 1 },
        { name: 'type', type: 'STRING', rawType: 'STRING', nullable: false, primaryKey: false, autoIncrement: false, ordinalPosition: 2 },
        { name: 'ttl', type: 'INTEGER', rawType: 'INTEGER', nullable: false, primaryKey: false, autoIncrement: false, ordinalPosition: 3 },
        { name: 'value', type: 'TEXT', rawType: 'TEXT', nullable: true, primaryKey: false, autoIncrement: false, ordinalPosition: 4 },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
      ddl: `-- Redis Key: ${table}`,
    };
  }

  async listRedisKeys(
    database: string,
    pattern = '*',
    cursor = '0',
    count = 200,
    typeFilter?: string
  ): Promise<{ cursor: string; keys: RedisKeyItem[] }> {
    await this.connect();
    const client = this.ensureClient();
    await client.select(parseDbIndex(database));
    const [nextCursor, rawKeys] = await client.scan(
      cursor,
      'MATCH',
      pattern || '*',
      'COUNT',
      count
    );

    const items: RedisKeyItem[] = [];
    for (const k of rawKeys) {
      const [type, ttl] = await Promise.all([client.type(k), client.ttl(k)]);
      if (typeFilter && typeFilter !== 'all' && type !== typeFilter) continue;
      items.push({ key: k, type, ttl });
    }
    return { cursor: nextCursor, keys: items };
  }

  async getRedisKeyDetail(database: string, key: string): Promise<RedisKeyDetail> {
    await this.connect();
    const client = this.ensureClient();
    await client.select(parseDbIndex(database));
    const [type, ttl] = await Promise.all([client.type(key), client.ttl(key)]);
    let value: unknown = null;
    if (type === 'string') value = await client.get(key);
    else if (type === 'hash') value = await client.hgetall(key);
    else if (type === 'list') value = await client.lrange(key, 0, 500);
    else if (type === 'set') value = await client.smembers(key);
    else if (type === 'zset') {
      const raw = await client.zrange(key, 0, 500, 'WITHSCORES');
      const pairs: { member: string; score: number }[] = [];
      for (let i = 0; i < raw.length; i += 2) {
        pairs.push({ member: raw[i], score: Number(raw[i + 1]) });
      }
      value = pairs;
    }
    return { key, type, ttl, value };
  }

  async setRedisKey(
    database: string,
    payload: { key: string; type: string; ttl?: number; value: unknown }
  ): Promise<void> {
    await this.connect();
    const client = this.ensureClient();
    await client.select(parseDbIndex(database));
    const { key, type, ttl, value } = payload;

    await client.del(key);
    if (type === 'string') {
      await client.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    } else if (type === 'hash' && typeof value === 'object' && value !== null) {
      const entries = Object.entries(value as Record<string, string>);
      if (entries.length > 0) await client.hset(key, Object.fromEntries(entries));
    } else if (type === 'list' && Array.isArray(value)) {
      if (value.length > 0) await client.rpush(key, ...value.map(String));
    } else if (type === 'set' && Array.isArray(value)) {
      if (value.length > 0) await client.sadd(key, ...value.map(String));
    } else if (type === 'zset' && Array.isArray(value)) {
      for (const item of value as { member: string; score: number }[]) {
        await client.zadd(key, item.score ?? 0, String(item.member ?? ''));
      }
    }

    if (ttl !== undefined && ttl > 0) {
      await client.expire(key, ttl);
    }
  }

  async deleteRedisKey(database: string, key: string): Promise<void> {
    await this.connect();
    const client = this.ensureClient();
    await client.select(parseDbIndex(database));
    await client.del(key);
  }

  async runRedisCommand(database: string, commandLine: string): Promise<unknown> {
    await this.connect();
    const client = this.ensureClient();
    await client.select(parseDbIndex(database));
    const parts = commandLine.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
    const args = parts.map((p) => p.replace(/^['"]|['"]$/g, ''));
    if (args.length === 0) return null;
    const [cmd, ...rest] = args;
    return client.call(cmd, ...rest);
  }

  async queryTableData(
    database: string,
    table: string
  ): Promise<TableDataQueryResponse> {
    const start = Date.now();
    const detail = await this.getRedisKeyDetail(database, table);
    return {
      columns: [
        { name: 'key', type: 'STRING', primaryKey: true },
        { name: 'type', type: 'STRING' },
        { name: 'ttl', type: 'INTEGER' },
        { name: 'value', type: 'TEXT' },
      ],
      rows: [detail as unknown as Record<string, unknown>],
      totalCount: 1,
      page: 1,
      pageSize: 1,
      durationMs: Date.now() - start,
      executedSql: `GET ${table}`,
      filterSqlPreview: '',
    };
  }

  async mutateTableRows(
    _database: string,
    _table: string,
    _batch: RowMutationBatch
  ): Promise<RowMutationResult> {
    return { inserted: 0, updated: 0, deleted: 0, executedSqls: [] };
  }

  async executeSql(database: string, sql: string): Promise<QueryResultSet[]> {
    const start = Date.now();
    try {
      const out = await this.runRedisCommand(database, sql);
      return [
        {
          columns: [{ name: 'result' }],
          rows: [{ result: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }],
          durationMs: Date.now() - start,
          sql,
          message: 'OK',
        },
      ];
    } catch (err) {
      return [
        {
          columns: [],
          rows: [],
          durationMs: Date.now() - start,
          sql,
          error: err instanceof Error ? err.message : String(err),
        },
      ];
    }
  }

  async explainSql(_database: string, sql: string): Promise<ExplainResult> {
    return { sql, planText: 'N/A for Redis', rows: [], columns: [], durationMs: 0 };
  }

  async dropTable(database: string, table: string): Promise<void> {
    await this.deleteRedisKey(database, table);
  }

  async truncateTable(database: string, table: string): Promise<void> {
    await this.deleteRedisKey(database, table);
  }

  async duplicateTable(): Promise<void> {
    throw new Error('Duplicate table not applicable to Redis keys');
  }
}
