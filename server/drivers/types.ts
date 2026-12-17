import type {
  DatabaseEngine,
  DatabaseInfo,
  DatabaseSummary,
  EsClusterOverview,
  EsIndexDetail,
  EsRestResponse,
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

export interface DatabaseDriver {
  readonly engine: DatabaseEngine;
  connect(): Promise<void>;
  close(): Promise<void>;
  ping(): Promise<{ version: string; latencyMs: number }>;
  listDatabases(): Promise<DatabaseInfo[]>;
  createDatabase(name: string): Promise<void>;
  getDatabaseSummary(database: string): Promise<DatabaseSummary>;
  getTableStructure(
    database: string,
    table: string,
    schema?: string
  ): Promise<TableStructure>;
  queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest,
    schema?: string
  ): Promise<TableDataQueryResponse>;
  mutateTableRows(
    database: string,
    table: string,
    batch: RowMutationBatch,
    schema?: string
  ): Promise<RowMutationResult>;
  executeSql(
    database: string,
    sql: string,
    params?: unknown[]
  ): Promise<QueryResultSet[]>;
  explainSql(database: string, sql: string): Promise<ExplainResult>;
  dropTable(database: string, table: string, schema?: string): Promise<void>;
  truncateTable(database: string, table: string, schema?: string): Promise<void>;
  duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean,
    schema?: string
  ): Promise<void>;

  // Optional Redis operations
  listRedisKeys?(
    database: string,
    pattern: string,
    cursor: string,
    count: number,
    typeFilter?: string
  ): Promise<{ cursor: string; keys: RedisKeyItem[] }>;
  getRedisKeyDetail?(database: string, key: string): Promise<RedisKeyDetail>;
  setRedisKey?(
    database: string,
    payload: { key: string; type: string; ttl?: number; value: unknown }
  ): Promise<void>;
  deleteRedisKey?(database: string, key: string): Promise<void>;
  runRedisCommand?(database: string, commandLine: string): Promise<unknown>;

  // Optional Elasticsearch operations
  getEsClusterOverview?(): Promise<EsClusterOverview>;
  getEsIndexDetail?(indexName: string): Promise<EsIndexDetail>;
  createEsIndex?(indexName: string, body?: Record<string, unknown>): Promise<void>;
  runEsRequest?(method: string, path: string, body?: unknown): Promise<EsRestResponse>;
}
