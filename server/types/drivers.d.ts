declare module 'pg' {
  export interface FieldDef {
    name: string;
    dataTypeID?: number;
  }
  export interface QueryResult<R = Record<string, unknown>> {
    rows: R[];
    rowCount: number | null;
    fields: FieldDef[];
  }
  export interface PoolClient {
    query<R = Record<string, unknown>>(
      text: string,
      values?: unknown[]
    ): Promise<QueryResult<R>>;
    release(): void;
  }
  export class Pool {
    constructor(config?: Record<string, unknown>);
    query<R = Record<string, unknown>>(
      text: string,
      values?: unknown[]
    ): Promise<QueryResult<R>>;
    connect(): Promise<PoolClient>;
    end(): Promise<void>;
  }
}

declare module 'oracledb' {
  export const OUT_FORMAT_OBJECT: number;
  export interface MetadataItem {
    name: string;
  }
  export interface Result<R = Record<string, unknown>> {
    rows?: R[];
    rowsAffected?: number;
    metaData?: MetadataItem[];
  }
  export interface Connection {
    execute<R = Record<string, unknown>>(
      sql: string,
      binds?: unknown,
      options?: Record<string, unknown>
    ): Promise<Result<R>>;
    commit(): Promise<void>;
    rollback(): Promise<void>;
    close(): Promise<void>;
  }
  export interface Pool {
    getConnection(): Promise<Connection>;
    close(drainTime?: number): Promise<void>;
  }
  export function createPool(config: Record<string, unknown>): Promise<Pool>;
  const oracledb: {
    OUT_FORMAT_OBJECT: number;
    createPool: typeof createPool;
  };
  export default oracledb;
}
