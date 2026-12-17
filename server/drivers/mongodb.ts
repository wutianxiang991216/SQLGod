import { MongoClient, ObjectId } from 'mongodb';
import type {
  ColumnInfo,
  ConnectionConfig,
  DatabaseInfo,
  DatabaseSummary,
  ExplainResult,
  QueryResultSet,
  RowMutationBatch,
  RowMutationResult,
  TableDataQueryRequest,
  TableDataQueryResponse,
  TableInfo,
  TableStructure,
} from '../../shared/types';
import { compileMongoFilter } from '../core/filterCompiler';
import { createSshTunnel, type SshTunnelHandle } from './sshTunnel';
import type { DatabaseDriver } from './types';

function serializeDoc(doc: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc)) {
    if (v instanceof ObjectId) {
      out[k] = v.toHexString();
    } else if (v instanceof Date) {
      out[k] = v.toISOString();
    } else if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      out[k] = v;
    } else {
      out[k] = v;
    }
  }
  return out;
}

function toObjectIdIfPossible(idVal: unknown): unknown {
  if (typeof idVal === 'string' && /^[a-fA-F0-9]{24}$/.test(idVal)) {
    try {
      return new ObjectId(idVal);
    } catch {
      return idVal;
    }
  }
  return idVal;
}

export class MongoDriver implements DatabaseDriver {
  readonly engine = 'mongodb' as const;
  private client: MongoClient | null = null;
  private tunnel: SshTunnelHandle | null = null;

  constructor(private readonly config: ConnectionConfig) {}

  async connect(): Promise<void> {
    if (this.client) return;

    let uri = this.config.uri?.trim();
    if (!uri) {
      let host = this.config.host || '127.0.0.1';
      let port = this.config.port || 27017;

      if (this.config.ssh?.enabled) {
        this.tunnel = await createSshTunnel(this.config.ssh, host, port);
        host = this.tunnel.localHost;
        port = this.tunnel.localPort;
      }

      const authPart = this.config.username
        ? `${encodeURIComponent(this.config.username)}:${encodeURIComponent(this.config.password || '')}@`
        : '';
      const dbPart = this.config.database || 'admin';
      const params = new URLSearchParams();
      if (this.config.authSource) params.set('authSource', this.config.authSource);
      if (this.config.ssl?.enabled) params.set('tls', 'true');
      const qs = params.toString();
      uri = `mongodb://${authPart}${host}:${port}/${dbPart}${qs ? `?${qs}` : ''}`;
    }

    this.client = new MongoClient(uri, {
      serverSelectionTimeoutMS: this.config.options?.connectTimeout || 10000,
    });
    await this.client.connect();
  }

  private ensureClient(): MongoClient {
    if (!this.client) throw new Error('MongoDB connection is not open');
    return this.client;
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.close();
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
    const admin = this.ensureClient().db('admin');
    const info = await admin.command({ buildInfo: 1 });
    return {
      version: `MongoDB ${info.version || ''}`.trim(),
      latencyMs: Date.now() - start,
    };
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    await this.connect();
    try {
      const res = await this.ensureClient().db('admin').admin().listDatabases();
      return res.databases.map((d) => ({
        name: d.name,
        sizeBytes: d.sizeOnDisk,
      }));
    } catch {
      return [{ name: this.config.database || 'test' }];
    }
  }

  async createDatabase(name: string): Promise<void> {
    await this.connect();
    await this.ensureClient().db(name).createCollection('_init');
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    await this.connect();
    const db = this.ensureClient().db(database);
    const colls = await db.listCollections().toArray();
    const tables: TableInfo[] = await Promise.all(
      colls.map(async (c) => {
        let count = 0;
        try {
          count = await db.collection(c.name).estimatedDocumentCount();
        } catch {
          count = 0;
        }
        return {
          name: c.name,
          type: 'collection' as const,
          rowCount: count,
          engine: 'MongoDB',
        };
      })
    );
    return { database, tables, views: [], functions: [], triggers: [] };
  }

  async getTableStructure(database: string, table: string): Promise<TableStructure> {
    await this.connect();
    const coll = this.ensureClient().db(database).collection(table);
    const samples = await coll.find({}).limit(25).toArray();
    const fieldTypes = new Map<string, string>();
    fieldTypes.set('_id', 'ObjectId');
    for (const doc of samples) {
      for (const [k, v] of Object.entries(doc)) {
        if (!fieldTypes.has(k)) {
          const t =
            v === null
              ? 'Null'
              : Array.isArray(v)
                ? 'Array'
                : v instanceof ObjectId
                  ? 'ObjectId'
                  : v instanceof Date
                    ? 'Date'
                    : typeof v;
          fieldTypes.set(k, t);
        }
      }
    }

    const columns: ColumnInfo[] = Array.from(fieldTypes.entries()).map(
      ([name, t], idx) => ({
        name,
        type: t.toUpperCase(),
        rawType: t,
        nullable: name !== '_id',
        primaryKey: name === '_id',
        autoIncrement: false,
        ordinalPosition: idx + 1,
      })
    );

    return {
      tableName: table,
      engine: 'MongoDB',
      columns,
      indexes: [],
      foreignKeys: [],
      triggers: [],
      ddl: `// Collection: ${database}.${table}\ndb.createCollection("${table}");`,
    };
  }

  async queryTableData(
    database: string,
    table: string,
    req: TableDataQueryRequest
  ): Promise<TableDataQueryResponse> {
    await this.connect();
    const start = Date.now();
    const coll = this.ensureClient().db(database).collection(table);
    const filter = compileMongoFilter(req.filters || []);

    const sortDoc: Record<string, 1 | -1> = {};
    for (const s of req.sorts || []) {
      if (s.field) sortDoc[s.field] = s.direction === 'DESC' ? -1 : 1;
    }

    const page = Math.max(1, req.page || 1);
    const pageSize = Math.max(1, Math.min(5000, req.pageSize || 100));
    const totalCount = await coll.countDocuments(filter);

    const cursor = coll.find(filter);
    if (Object.keys(sortDoc).length > 0) cursor.sort(sortDoc);
    const docs = await cursor.skip((page - 1) * pageSize).limit(pageSize).toArray();
    const rows = docs.map((d) => serializeDoc(d as Record<string, unknown>));

    const structure = await this.getTableStructure(database, table);
    const fieldSet = new Set(structure.columns.map((c) => c.name));
    for (const r of rows) {
      for (const k of Object.keys(r)) fieldSet.add(k);
    }

    const columns = Array.from(fieldSet).map((name) => ({
      name,
      type: structure.columns.find((c) => c.name === name)?.rawType || 'Mixed',
      primaryKey: name === '_id',
      nullable: name !== '_id',
    }));

    return {
      columns,
      rows,
      totalCount,
      page,
      pageSize,
      durationMs: Date.now() - start,
      executedSql: `db.getCollection("${table}").find(${JSON.stringify(filter)}).limit(${pageSize})`,
      filterSqlPreview: JSON.stringify(filter),
    };
  }

  async mutateTableRows(
    database: string,
    table: string,
    batch: RowMutationBatch
  ): Promise<RowMutationResult> {
    await this.connect();
    const coll = this.ensureClient().db(database).collection(table);
    const executedSqls: string[] = [];
    let inserted = 0;
    let updated = 0;
    let deleted = 0;

    for (const row of batch.inserts || []) {
      const doc = { ...row };
      if (!doc._id) delete doc._id;
      await coll.insertOne(doc);
      executedSqls.push(`db.${table}.insertOne(${JSON.stringify(doc)})`);
      inserted++;
    }

    for (const item of batch.updates || []) {
      const idVal = toObjectIdIfPossible(item.key._id);
      const changes = { ...item.changes };
      delete changes._id;
      await coll.updateOne({ _id: idVal as ObjectId }, { $set: changes });
      executedSqls.push(`db.${table}.updateOne({_id: ${JSON.stringify(item.key._id)}}, {$set: ${JSON.stringify(changes)}})`);
      updated++;
    }

    for (const keyObj of batch.deletes || []) {
      const idVal = toObjectIdIfPossible(keyObj._id);
      await coll.deleteOne({ _id: idVal as ObjectId });
      executedSqls.push(`db.${table}.deleteOne({_id: ${JSON.stringify(keyObj._id)}})`);
      deleted++;
    }

    return { inserted, updated, deleted, executedSqls };
  }

  async executeSql(database: string, sql: string): Promise<QueryResultSet[]> {
    await this.connect();
    const start = Date.now();
    const trimmed = sql.trim();
    try {
      // Support JSON command or db.<collection>.find({...})
      const findMatch = trimmed.match(
        /^db\.(?:getCollection\(["']([^"']+)["']\)|([a-zA-Z0-9_.-]+))\.find\(([\s\S]*)\);?$/
      );
      if (findMatch) {
        const collName = findMatch[1] || findMatch[2];
        const argText = findMatch[3].trim() || '{}';
        const filter = JSON.parse(argText) as Record<string, unknown>;
        const docs = await this.ensureClient()
          .db(database)
          .collection(collName)
          .find(filter)
          .limit(200)
          .toArray();
        const rows = docs.map((d) => serializeDoc(d as Record<string, unknown>));
        const colSet = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
        return [
          {
            columns: colSet.map((name) => ({ name })),
            rows,
            durationMs: Date.now() - start,
            sql: trimmed,
            message: `${rows.length} document(s) returned`,
          },
        ];
      }

      const cmd = JSON.parse(trimmed) as Record<string, unknown>;
      const res = await this.ensureClient().db(database).command(cmd);
      return [
        {
          columns: Object.keys(res).map((name) => ({ name })),
          rows: [serializeDoc(res)],
          durationMs: Date.now() - start,
          sql: trimmed,
          message: 'Command executed',
        },
      ];
    } catch (err) {
      return [
        {
          columns: [],
          rows: [],
          durationMs: Date.now() - start,
          sql: trimmed,
          error:
            err instanceof Error
              ? err.message
              : 'Use JSON command {"ping":1} or db.collection.find({...})',
        },
      ];
    }
  }

  async explainSql(database: string, sql: string): Promise<ExplainResult> {
    return {
      sql,
      planText: `MongoDB query preview on database "${database}":\n${sql}`,
      rows: [],
      columns: [],
      durationMs: 0,
    };
  }

  async dropTable(database: string, table: string): Promise<void> {
    await this.connect();
    await this.ensureClient().db(database).collection(table).drop();
  }

  async truncateTable(database: string, table: string): Promise<void> {
    await this.connect();
    await this.ensureClient().db(database).collection(table).deleteMany({});
  }

  async duplicateTable(
    database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean
  ): Promise<void> {
    await this.connect();
    const db = this.ensureClient().db(database);
    await db.createCollection(newTableName);
    if (withData) {
      const docs = await db.collection(sourceTable).find({}).toArray();
      if (docs.length > 0) {
        await db.collection(newTableName).insertMany(docs);
      }
    }
  }
}
