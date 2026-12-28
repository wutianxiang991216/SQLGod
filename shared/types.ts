export type DatabaseEngine =
  | 'mysql'
  | 'mariadb'
  | 'postgres'
  | 'sqlite'
  | 'mssql'
  | 'oracle'
  | 'mongodb'
  | 'redis'
  | 'elasticsearch'
  | 'dm'
  | 'kingbase'
  | 'opengauss'
  | 'gaussdb'
  | 'oceanbase'
  | 'oceanbase_oracle'
  | 'tidb'
  | 'polardb'
  | 'doris';

export type ConnectionColor =
  | 'none'
  | 'red'
  | 'orange'
  | 'yellow'
  | 'green'
  | 'cyan'
  | 'blue'
  | 'purple'
  | 'pink';

export interface SslConfig {
  enabled: boolean;
  rejectUnauthorized?: boolean;
  ca?: string;
  cert?: string;
  key?: string;
}

export interface SshConfig {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  authMethod: 'password' | 'key';
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
}

export interface ConnectionOptions {
  connectTimeout?: number;
  encrypt?: boolean;
  trustServerCertificate?: boolean;
  instanceName?: string;
  allowPublicKeyRetrieval?: boolean;
}

export interface ConnectionConfig {
  id: string;
  name: string;
  engine: DatabaseEngine;
  group?: string;
  color?: ConnectionColor | string;
  colorLabel?: string;
  readOnly?: boolean;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  hasPassword?: boolean;
  apiKey?: string;
  hasApiKey?: boolean;
  database?: string;
  filePath?: string;
  serviceName?: string;
  sid?: string;
  connectMode?: 'serviceName' | 'sid';
  uri?: string;
  authSource?: string;
  redisDb?: number;
  ssl?: SslConfig;
  ssh?: SshConfig;
  options?: ConnectionOptions;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  serverVersion?: string;
  error?: string;
  errorCode?: string;
}

export interface DatabaseInfo {
  name: string;
  charset?: string;
  sizeBytes?: number;
  tableCount?: number;
}

export interface TableInfo {
  name: string;
  schema?: string;
  type: 'table' | 'view' | 'collection' | 'index';
  rowCount?: number;
  dataLength?: number;
  engine?: string;
  comment?: string;
  updatedAt?: string;
}

export interface ColumnInfo {
  name: string;
  type: string;
  rawType: string;
  length?: number;
  decimals?: number;
  nullable: boolean;
  primaryKey: boolean;
  autoIncrement: boolean;
  defaultValue?: string | null;
  comment?: string;
  ordinalPosition: number;
}

export interface IndexInfo {
  name: string;
  columns: string[];
  unique: boolean;
  primary?: boolean;
  type?: string;
  comment?: string;
}

export interface ForeignKeyInfo {
  name: string;
  columns: string[];
  referencedTable: string;
  referencedSchema?: string;
  referencedColumns: string[];
  onDelete?: string;
  onUpdate?: string;
}

export interface TriggerInfo {
  name: string;
  timing: string;
  event: string;
  tableName: string;
  statement: string;
  ddl?: string;
}

export interface ViewInfo {
  name: string;
  schema?: string;
  definition?: string;
}

export interface FunctionInfo {
  name: string;
  schema?: string;
  type: 'FUNCTION' | 'PROCEDURE' | string;
  returnType?: string;
  definition?: string;
}

export interface TableStructure {
  tableName: string;
  schema?: string;
  engine?: string;
  comment?: string;
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  foreignKeys: ForeignKeyInfo[];
  triggers: TriggerInfo[];
  ddl: string;
}

export interface DatabaseSummary {
  database: string;
  tables: TableInfo[];
  views: ViewInfo[];
  functions: FunctionInfo[];
  triggers: TriggerInfo[];
}

export type FilterOperator =
  | '='
  | '!='
  | '<'
  | '<='
  | '>'
  | '>='
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'not_starts_with'
  | 'ends_with'
  | 'not_ends_with'
  | 'is_null'
  | 'is_not_null'
  | 'is_empty'
  | 'is_not_empty'
  | 'between'
  | 'not_between'
  | 'in'
  | 'not_in'
  | 'custom';

export interface FilterCondition {
  id: string;
  enabled: boolean;
  logic: 'AND' | 'OR';
  openParens?: number;
  closeParens?: number;
  field: string;
  operator: FilterOperator;
  value?: string;
  value2?: string;
}

export interface SortRule {
  field: string;
  direction: 'ASC' | 'DESC';
}

export interface FilterPreset {
  id: string;
  name: string;
  connectionId?: string;
  database?: string;
  tableName?: string;
  conditions: FilterCondition[];
  sorts?: SortRule[];
  createdAt: string;
}

export interface TableDataQueryRequest {
  page: number;
  pageSize: number;
  filters?: FilterCondition[];
  sorts?: SortRule[];
  columns?: string[];
}

export interface GridColumnMeta {
  name: string;
  type: string;
  primaryKey?: boolean;
  nullable?: boolean;
  autoIncrement?: boolean;
}

export interface TableDataQueryResponse {
  columns: GridColumnMeta[];
  rows: Record<string, unknown>[];
  totalCount: number;
  page: number;
  pageSize: number;
  durationMs: number;
  executedSql: string;
  filterSqlPreview: string;
}

export interface RowUpdateItem {
  key: Record<string, unknown>;
  changes: Record<string, unknown>;
}

export interface RowMutationBatch {
  inserts: Record<string, unknown>[];
  updates: RowUpdateItem[];
  deletes: Record<string, unknown>[];
  keyColumns: string[];
}

export interface RowMutationResult {
  inserted: number;
  updated: number;
  deleted: number;
  executedSqls: string[];
}

export interface QueryResultSet {
  columns: { name: string; type?: string }[];
  rows: Record<string, unknown>[];
  affectedRows?: number;
  insertId?: string | number;
  durationMs: number;
  sql: string;
  message?: string;
  error?: string;
}

export interface QueryExecuteResponse {
  results: QueryResultSet[];
  totalDurationMs: number;
}

export interface ExplainResult {
  sql: string;
  planText: string;
  rows: Record<string, unknown>[];
  columns: string[];
  durationMs: number;
}

export interface SavedQuery {
  id: string;
  name: string;
  connectionId: string;
  database: string;
  sql: string;
  createdAt: string;
  updatedAt: string;
}

export interface QueryHistoryItem {
  id: string;
  connectionId: string;
  connectionName: string;
  database: string;
  sql: string;
  status: 'success' | 'error';
  durationMs: number;
  rowCount?: number;
  error?: string;
  executedAt: string;
}

export interface SyncEndpoint {
  connectionId: string;
  database: string;
}

export interface DataSyncOptions {
  includeInsert: boolean;
  includeUpdate: boolean;
  includeDelete: boolean;
  ignoreCase: boolean;
  trimStrings: boolean;
  useTransaction: boolean;
  maxRowsPerTable?: number;
}

export interface DataSyncRequest {
  source: SyncEndpoint;
  target: SyncEndpoint;
  tables?: string[];
  keyOverrides?: Record<string, string[]>;
  options: DataSyncOptions;
}

export type DataDiffStatus = 'insert' | 'update' | 'delete' | 'identical';

export interface DataDiffRow {
  id: string;
  rowKey: string;
  status: DataDiffStatus;
  sourceRow?: Record<string, unknown>;
  targetRow?: Record<string, unknown>;
  changedColumns: string[];
  sql?: string;
}

export interface TableDataDiff {
  tableName: string;
  keyColumns: string[];
  columns: string[];
  hasPrimaryKey: boolean;
  warning?: string;
  identicalCount: number;
  insertCount: number;
  updateCount: number;
  deleteCount: number;
  rows: DataDiffRow[];
}

export interface DataSyncCompareResponse {
  tables: TableDataDiff[];
  summary: {
    totalTables: number;
    insertCount: number;
    updateCount: number;
    deleteCount: number;
    identicalCount: number;
  };
  durationMs: number;
}

export interface SyncDeployLogItem {
  index: number;
  sql: string;
  status: 'success' | 'error';
  message?: string;
}

export interface SyncDeployResponse {
  total: number;
  succeeded: number;
  failed: number;
  durationMs: number;
  logs: SyncDeployLogItem[];
}

export interface StructureSyncOptions {
  compareTables: boolean;
  compareViews: boolean;
  compareTriggers: boolean;
  compareIndexes: boolean;
  compareForeignKeys: boolean;
  includeDrops: boolean;
  useTransaction: boolean;
}

export interface StructureSyncRequest {
  source: SyncEndpoint;
  target: SyncEndpoint;
  options: StructureSyncOptions;
}

export type StructureDiffStatus = 'create' | 'alter' | 'drop' | 'identical';

export interface StructureObjectDiff {
  id: string;
  objectType: 'table' | 'view' | 'trigger';
  name: string;
  status: StructureDiffStatus;
  sourceDdl?: string;
  targetDdl?: string;
  statements: string[];
  columnDiffs: string[];
  indexDiffs: string[];
  fkDiffs: string[];
}

export interface StructureSyncCompareResponse {
  objects: StructureObjectDiff[];
  summary: {
    createCount: number;
    alterCount: number;
    dropCount: number;
    identicalCount: number;
  };
  durationMs: number;
}

export type ExportFormat = 'csv' | 'json' | 'xlsx' | 'sql';
export type ImportFormat = 'csv' | 'json' | 'xlsx';

export interface ImportPreviewResult {
  headers: string[];
  rows: Record<string, unknown>[];
  totalRows: number;
}

export interface ImportExecuteRequest {
  connectionId: string;
  database: string;
  tableName: string;
  format: ImportFormat;
  contentBase64: string;
  columnMapping: Record<string, string>;
  mode: 'append' | 'replace';
  hasHeader?: boolean;
  delimiter?: string;
}

export interface RedisKeyItem {
  key: string;
  type: string;
  ttl: number;
  size?: number;
}

export interface RedisKeyDetail {
  key: string;
  type: string;
  ttl: number;
  value: unknown;
}

export interface EsIndexSummary {
  index: string;
  health: string;
  status: string;
  pri: number;
  rep: number;
  docsCount: number;
  storeSizeBytes: number;
  aliases: string[];
}

export interface EsNodeSummary {
  name: string;
  ip: string;
  role: string;
  master: boolean;
  heapPercent: string;
  ramPercent: string;
  cpu: string;
  load1m: string;
}

export interface EsClusterOverview {
  clusterName: string;
  version: string;
  distribution: string;
  status: string;
  nodeCount: number;
  dataNodeCount: number;
  activePrimaryShards: number;
  activeShards: number;
  unassignedShards: number;
  totalDocs: number;
  totalStoreBytes: number;
  indices: EsIndexSummary[];
  nodes: EsNodeSummary[];
}

export interface EsIndexDetail {
  index: string;
  mappings: Record<string, unknown>;
  settings: Record<string, unknown>;
  aliases: Record<string, unknown>;
  stats?: Record<string, unknown>;
}

export interface EsRestResponse {
  status: number;
  ok: boolean;
  durationMs: number;
  method: string;
  path: string;
  data: unknown;
  rawText?: string;
}

// ==========================================
// Navicat Premium Advanced Features Types
// ==========================================

// 1. ER Model Designer
export interface ErTableNode {
  id: string;
  tableName: string;
  x: number;
  y: number;
  columns: ColumnInfo[];
  indexes: IndexInfo[];
  comment?: string;
}

export interface ErRelationEdge {
  id: string;
  name: string;
  sourceTable: string;
  sourceColumns: string[];
  targetTable: string;
  targetColumns: string[];
  onDelete?: string;
  onUpdate?: string;
  cardinality: '1:N' | '1:1';
}

export interface ErModelDocument {
  id: string;
  name: string;
  engine: DatabaseEngine;
  connectionId?: string;
  database?: string;
  nodes: ErTableNode[];
  edges: ErRelationEdge[];
  createdAt: string;
  updatedAt: string;
}

// 2. Cross-DB Data Transfer
export interface DataTransferOptions {
  createTable: boolean;
  dropBeforeCreate: boolean;
  transferData: boolean;
  transferIndexes: boolean;
  transferForeignKeys: boolean;
  continueOnError: boolean;
  useTransaction: boolean;
}

export interface DataTransferRequest {
  source: SyncEndpoint;
  target: SyncEndpoint;
  tables: string[];
  views?: string[];
  options: DataTransferOptions;
}

export interface DataTransferLogItem {
  objectName: string;
  objectType: 'table' | 'view';
  status: 'success' | 'error';
  rowsCopied: number;
  message?: string;
}

export interface DataTransferResponse {
  totalTables: number;
  succeededTables: number;
  totalRows: number;
  durationMs: number;
  logs: DataTransferLogItem[];
}

// 3. Smart Test Data Generator
export type DataGenMethod =
  | 'auto_inc'
  | 'sequence'
  | 'full_name'
  | 'username'
  | 'email'
  | 'phone'
  | 'city'
  | 'int_range'
  | 'float_range'
  | 'datetime_range'
  | 'enum'
  | 'pattern'
  | 'uuid'
  | 'boolean'
  | 'fk_sample'
  | 'fixed'
  | 'lorem';

export interface ColumnGeneratorRule {
  column: string;
  type: string;
  generator: DataGenMethod;
  min?: number;
  max?: number;
  values?: string[];
  pattern?: string;
  fkTable?: string;
  fkColumn?: string;
  nullPct?: number;
  fixedValue?: string;
  enabled: boolean;
}

export interface DataGenRequest {
  connectionId: string;
  database: string;
  tableName: string;
  rowCount: number;
  truncateFirst?: boolean;
  rules: ColumnGeneratorRule[];
}

export interface DataGenResult {
  inserted: number;
  durationMs: number;
  previewRows: Record<string, unknown>[];
}

// 4. BI Charts & Dashboards
export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'radar' | 'kpi';

export interface ChartConfig {
  id: string;
  name: string;
  connectionId: string;
  database: string;
  sql: string;
  chartType: ChartType;
  xField: string;
  yFields: string[];
  aggregation?: 'none' | 'sum' | 'avg' | 'count' | 'max' | 'min';
  createdAt: string;
  updatedAt: string;
}

// 5. Server Monitor
export interface MonitorProcessItem {
  id: string;
  user: string;
  host: string;
  db: string;
  command: string;
  timeSec: number;
  state: string;
  info: string;
}

export interface MonitorMetricCard {
  key: string;
  label: string;
  value: string;
  unit?: string;
  sub?: string;
}

export interface ServerMonitorSnapshot {
  engine: DatabaseEngine;
  serverVersion: string;
  uptimeSec?: number;
  latencyMs: number;
  metrics: MonitorMetricCard[];
  processes: MonitorProcessItem[];
  variables: { name: string; value: string }[];
  tableStats?: { name: string; rows: number }[];
  collectedAt: string;
}

// 6. Backup & Restore
export interface BackupSnapshot {
  id: string;
  name: string;
  connectionId: string;
  connectionName: string;
  database: string;
  engine: DatabaseEngine;
  tables: string[];
  filePath: string;
  sizeBytes: number;
  comment?: string;
  createdAt: string;
}

// 7. Automation Batch Jobs & Scheduler
export type AutomationStepType =
  | 'query'
  | 'backup'
  | 'data_sync'
  | 'structure_sync'
  | 'data_transfer';

export interface AutomationStep {
  id: string;
  name: string;
  type: AutomationStepType;
  enabled: boolean;
  config: Record<string, unknown>;
}

export interface AutomationJob {
  id: string;
  name: string;
  description?: string;
  enabled: boolean;
  intervalMinutes: number;
  steps: AutomationStep[];
  lastRunAt?: string;
  lastStatus?: 'success' | 'error';
  createdAt: string;
  updatedAt: string;
}

export interface AutomationRunLog {
  id: string;
  jobId: string;
  jobName: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  status: 'success' | 'error';
  stepLogs: {
    stepName: string;
    type: AutomationStepType;
    status: 'success' | 'error' | 'skipped';
    message: string;
    durationMs: number;
  }[];
}

// 8. User & Privilege Management
export interface DbUserInfo {
  username: string;
  host?: string;
  roles: string[];
  isSuperuser?: boolean;
  locked?: boolean;
  privileges: string[];
}

// 9. Data Dictionary Report
export interface DataDictionaryRequest {
  connectionId: string;
  database: string;
  tables?: string[];
  format: 'html' | 'markdown';
  includeIndexes: boolean;
  includeForeignKeys: boolean;
  includeDdl: boolean;
  includeRowCounts: boolean;
}

// 10. All-in-One Productivity Fusion: SQL Snippets & Entity Code Generation
export interface SqlSnippetItem {
  id: string;
  name: string;
  category: string;
  sql: string;
  description?: string;
  builtin?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type EntityCodeLang = 'typescript' | 'java' | 'go' | 'python' | 'prisma';

export interface EntityCodeRequest {
  connectionId: string;
  database: string;
  tableName: string;
  schema?: string;
  lang: EntityCodeLang;
  camelCase?: boolean;
  packageName?: string;
  includeComments?: boolean;
}

export interface EntityCodeResponse {
  filename: string;
  lang: EntityCodeLang;
  code: string;
  tableName: string;
}

