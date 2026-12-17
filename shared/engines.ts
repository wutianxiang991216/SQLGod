import type { DatabaseEngine } from './types';

export type EngineFamily =
  | 'mysql'
  | 'postgres'
  | 'oracle'
  | 'dm'
  | 'mssql'
  | 'sqlite'
  | 'mongodb'
  | 'redis'
  | 'elasticsearch';

export const STANDARD_ENGINES: DatabaseEngine[] = [
  'mysql',
  'postgres',
  'oracle',
  'sqlite',
  'mssql',
  'mariadb',
  'mongodb',
  'redis',
  'elasticsearch',
];

export const DOMESTIC_ENGINES: DatabaseEngine[] = [
  'dm',
  'kingbase',
  'opengauss',
  'gaussdb',
  'oceanbase',
  'oceanbase_oracle',
  'tidb',
  'polardb',
  'doris',
];

export const ALL_ENGINES: DatabaseEngine[] = [...STANDARD_ENGINES, ...DOMESTIC_ENGINES];

const MYSQL_FAMILY = new Set<DatabaseEngine>([
  'mysql',
  'mariadb',
  'oceanbase',
  'tidb',
  'polardb',
  'doris',
]);

const POSTGRES_FAMILY = new Set<DatabaseEngine>([
  'postgres',
  'kingbase',
  'opengauss',
  'gaussdb',
]);

const ORACLE_FAMILY = new Set<DatabaseEngine>(['oracle', 'oceanbase_oracle']);

export function getEngineFamily(engine: DatabaseEngine): EngineFamily {
  if (MYSQL_FAMILY.has(engine)) return 'mysql';
  if (POSTGRES_FAMILY.has(engine)) return 'postgres';
  if (ORACLE_FAMILY.has(engine)) return 'oracle';
  if (engine === 'dm') return 'dm';
  if (engine === 'mssql') return 'mssql';
  if (engine === 'sqlite') return 'sqlite';
  if (engine === 'mongodb') return 'mongodb';
  if (engine === 'redis') return 'redis';
  if (engine === 'elasticsearch') return 'elasticsearch';
  return 'mysql';
}

export function isMysqlFamily(engine: DatabaseEngine): boolean {
  return MYSQL_FAMILY.has(engine);
}

export function isPostgresFamily(engine: DatabaseEngine): boolean {
  return POSTGRES_FAMILY.has(engine);
}

export function isOracleFamily(engine: DatabaseEngine): boolean {
  return ORACLE_FAMILY.has(engine);
}

export function isDmEngine(engine: DatabaseEngine): boolean {
  return engine === 'dm';
}

export function isDomesticEngine(engine: DatabaseEngine): boolean {
  return DOMESTIC_ENGINES.includes(engine);
}

export interface EngineDefaults {
  label: string;
  port?: number;
  username?: string;
  database?: string;
}

const ENGINE_DEFAULTS: Record<DatabaseEngine, EngineDefaults> = {
  mysql: { label: 'MySQL', port: 3306, username: 'root', database: '' },
  mariadb: { label: 'MariaDB', port: 3306, username: 'root', database: '' },
  postgres: { label: 'PostgreSQL', port: 5432, username: 'postgres', database: 'postgres' },
  sqlite: { label: 'SQLite', database: 'main' },
  mssql: { label: 'SQL Server', port: 1433, username: 'sa', database: 'master' },
  oracle: { label: 'Oracle', port: 1521, username: 'system', database: 'ORCL' },
  mongodb: { label: 'MongoDB', port: 27017, username: '', database: 'admin' },
  redis: { label: 'Redis', port: 6379, username: '', database: '0' },
  elasticsearch: { label: 'Elasticsearch', port: 9200, username: 'elastic', database: '' },
  dm: { label: '达梦 (DM8)', port: 5236, username: 'SYSDBA', database: 'SYSDBA' },
  kingbase: { label: '人大金仓', port: 54321, username: 'system', database: 'test' },
  opengauss: { label: 'openGauss', port: 5432, username: 'omm', database: 'postgres' },
  gaussdb: { label: 'GaussDB', port: 8000, username: 'root', database: 'postgres' },
  oceanbase: { label: 'OceanBase', port: 2881, username: 'root@sys', database: '' },
  oceanbase_oracle: { label: 'OceanBase (Oracle)', port: 2881, username: 'SYS@oracle', database: 'SYS' },
  tidb: { label: 'TiDB', port: 4000, username: 'root', database: '' },
  polardb: { label: 'PolarDB', port: 3306, username: 'root', database: '' },
  doris: { label: 'Apache Doris', port: 9030, username: 'root', database: '' },
};

export function getEngineDefaults(engine: DatabaseEngine): EngineDefaults {
  return ENGINE_DEFAULTS[engine] || ENGINE_DEFAULTS.mysql;
}
