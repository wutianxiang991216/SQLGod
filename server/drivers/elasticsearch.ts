import http from 'http';
import https from 'https';
import type {
  ColumnInfo,
  ConnectionConfig,
  DatabaseInfo,
  DatabaseSummary,
  EsClusterOverview,
  EsIndexDetail,
  EsIndexSummary,
  EsNodeSummary,
  EsRestResponse,
  ExplainResult,
  QueryResultSet,
  RowMutationBatch,
  RowMutationResult,
  TableDataQueryRequest,
  TableDataQueryResponse,
  TableInfo,
  TableStructure,
  ViewInfo,
} from '../../shared/types';
import { compileEsFilter } from '../core/filterCompiler';
import { createSshTunnel, type SshTunnelHandle } from './sshTunnel';
import type { DatabaseDriver } from './types';

interface ParsedEsEndpoint {
  protocol: 'http:' | 'https:';
  host: string;
  port: number;
  basePath: string;
  hostHeader: string;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function flattenDoc(
  src: Record<string, unknown> | undefined,
  prefix = '',
  depth = 0,
  out: Record<string, unknown> = {}
): Record<string, unknown> {
  if (!src) return out;
  for (const [k, v] of Object.entries(src)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (isPlainObject(v) && depth < 3) {
      flattenDoc(v, key, depth + 1, out);
    } else {
      out[key] = v;
    }
  }
  return out;
}

function unflattenPatch(changes: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(changes)) {
    if (key === '_id') continue;
    if (!key.includes('.')) {
      out[key] = value;
      continue;
    }
    const parts = key.split('.');
    let cursor = out;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      if (!isPlainObject(cursor[p])) {
        cursor[p] = {};
      }
      cursor = cursor[p] as Record<string, unknown>;
    }
    cursor[parts[parts.length - 1]] = value;
  }
  return out;
}

function collectMappingFields(
  props: Record<string, unknown> | undefined,
  prefix = '',
  outColumns: ColumnInfo[] = [],
  keywordFields: Set<string> = new Set()
): { columns: ColumnInfo[]; keywordFields: Set<string> } {
  if (!props || !isPlainObject(props)) return { columns: outColumns, keywordFields };

  for (const [name, rawDef] of Object.entries(props)) {
    if (!isPlainObject(rawDef)) continue;
    const fullName = prefix ? `${prefix}.${name}` : name;

    if (isPlainObject(rawDef.properties)) {
      collectMappingFields(rawDef.properties, fullName, outColumns, keywordFields);
      continue;
    }

    const fieldType = typeof rawDef.type === 'string' ? rawDef.type : 'object';
    if (
      fieldType === 'text' &&
      isPlainObject(rawDef.fields) &&
      isPlainObject(rawDef.fields.keyword)
    ) {
      keywordFields.add(fullName);
    }

    outColumns.push({
      name: fullName,
      type: fieldType.toUpperCase(),
      rawType: fieldType,
      nullable: true,
      primaryKey: false,
      autoIncrement: false,
      ordinalPosition: outColumns.length + 1,
    });
  }

  return { columns: outColumns, keywordFields };
}

function extractEsError(data: unknown, status: number, rawText: string): string {
  if (isPlainObject(data)) {
    const err = data.error;
    if (typeof err === 'string') return `ES ${status}: ${err}`;
    if (isPlainObject(err)) {
      const reason =
        (Array.isArray(err.root_cause) && isPlainObject(err.root_cause[0]) && err.root_cause[0].reason) ||
        err.reason ||
        err.type ||
        JSON.stringify(err);
      return `ES ${status}: ${String(reason)}`;
    }
  }
  return `ES HTTP ${status}: ${rawText.slice(0, 240) || 'Request failed'}`;
}

export class ElasticsearchDriver implements DatabaseDriver {
  readonly engine = 'elasticsearch' as const;
  private endpoint: ParsedEsEndpoint | null = null;
  private tunnel: SshTunnelHandle | null = null;

  constructor(private readonly config: ConnectionConfig) {}

  private parseEndpoint(): ParsedEsEndpoint {
    const rawUri = this.config.uri?.trim();
    if (rawUri) {
      const normalized = /^https?:\/\//i.test(rawUri) ? rawUri : `http://${rawUri}`;
      const u = new URL(normalized);
      const protocol: 'http:' | 'https:' = u.protocol === 'https:' ? 'https:' : 'http:';
      const defaultPort = protocol === 'https:' ? 443 : 9200;
      const port = u.port ? Number(u.port) : defaultPort;
      const basePath = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '';
      return {
        protocol,
        host: u.hostname || '127.0.0.1',
        port,
        basePath,
        hostHeader: u.host,
      };
    }

    const protocol: 'http:' | 'https:' = this.config.ssl?.enabled ? 'https:' : 'http:';
    const host = this.config.host?.trim() || '127.0.0.1';
    const port = this.config.port || 9200;
    return {
      protocol,
      host,
      port,
      basePath: '',
      hostHeader: `${host}:${port}`,
    };
  }

  async connect(): Promise<void> {
    if (!this.endpoint) {
      const parsed = this.parseEndpoint();
      if (this.config.ssh?.enabled && !this.tunnel) {
        this.tunnel = await createSshTunnel(this.config.ssh, parsed.host, parsed.port);
      }
      this.endpoint = parsed;
    }
  }

  async close(): Promise<void> {
    this.endpoint = null;
    if (this.tunnel) {
      await this.tunnel.close();
      this.tunnel = null;
    }
  }

  private buildAuthHeader(): string | undefined {
    const apiKey = this.config.apiKey?.trim();
    if (apiKey) {
      if (/^(ApiKey|Bearer)\s+/i.test(apiKey)) return apiKey;
      return `ApiKey ${apiKey}`;
    }
    if (this.config.username) {
      const token = Buffer.from(
        `${this.config.username}:${this.config.password || ''}`,
        'utf8'
      ).toString('base64');
      return `Basic ${token}`;
    }
    return undefined;
  }

  async runEsRequest(method: string, reqPath: string, body?: unknown): Promise<EsRestResponse> {
    await this.connect();
    const ep = this.endpoint!;
    const cleanMethod = (method || 'GET').toUpperCase();
    const normalizedPath = reqPath.startsWith('/') ? reqPath : `/${reqPath}`;
    const fullPath = `${ep.basePath}${normalizedPath}`;
    const connectHost = this.tunnel ? this.tunnel.localHost : ep.host;
    const connectPort = this.tunnel ? this.tunnel.localPort : ep.port;
    const timeoutMs = this.config.options?.connectTimeout || 15000;

    let payloadText: string | undefined;
    let contentType = 'application/json';
    if (body !== undefined && body !== null && cleanMethod !== 'GET' && cleanMethod !== 'HEAD') {
      if (typeof body === 'string') {
        payloadText = body;
        if (normalizedPath.includes('_bulk') && !body.endsWith('\n')) {
          payloadText = `${body}\n`;
          contentType = 'application/x-ndjson';
        }
      } else {
        payloadText = JSON.stringify(body);
      }
    }

    const headers: Record<string, string | number> = {
      Accept: 'application/json',
      Host: ep.hostHeader,
    };
    const auth = this.buildAuthHeader();
    if (auth) headers.Authorization = auth;
    if (payloadText !== undefined) {
      headers['Content-Type'] = contentType;
      headers['Content-Length'] = Buffer.byteLength(payloadText, 'utf8');
    }

    const start = Date.now();
    const lib = ep.protocol === 'https:' ? https : http;

    return new Promise<EsRestResponse>((resolve, reject) => {
      const req = lib.request(
        {
          hostname: connectHost,
          port: connectPort,
          path: fullPath,
          method: cleanMethod,
          headers,
          timeout: timeoutMs,
          ...(ep.protocol === 'https:'
            ? {
                rejectUnauthorized: this.config.ssl?.rejectUnauthorized ?? true,
                servername: ep.host,
              }
            : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => {
            const rawText = Buffer.concat(chunks).toString('utf8');
            let parsedData: unknown = rawText;
            if (rawText.trim().length > 0) {
              try {
                parsedData = JSON.parse(rawText);
              } catch {
                parsedData = rawText;
              }
            } else {
              parsedData = {};
            }
            const status = res.statusCode || 0;
            resolve({
              status,
              ok: status >= 200 && status < 300,
              durationMs: Date.now() - start,
              method: cleanMethod,
              path: normalizedPath,
              data: parsedData,
              rawText,
            });
          });
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error(`Elasticsearch request timeout (${timeoutMs} ms)`));
      });
      req.on('error', (err) => reject(err));

      if (payloadText !== undefined) {
        req.write(payloadText);
      }
      req.end();
    });
  }

  private async requestJson<T = unknown>(
    method: string,
    reqPath: string,
    body?: unknown
  ): Promise<T> {
    const res = await this.runEsRequest(method, reqPath, body);
    if (!res.ok) {
      throw new Error(extractEsError(res.data, res.status, res.rawText || ''));
    }
    return res.data as T;
  }

  async ping(): Promise<{ version: string; latencyMs: number }> {
    const start = Date.now();
    const info = await this.requestJson<Record<string, unknown>>('GET', '/');
    const verObj = isPlainObject(info.version) ? info.version : {};
    const num = typeof verObj.number === 'string' ? verObj.number : '';
    const dist =
      typeof verObj.distribution === 'string' && verObj.distribution.toLowerCase().includes('opensearch')
        ? 'OpenSearch'
        : 'Elasticsearch';
    const cluster = typeof info.cluster_name === 'string' ? ` · ${info.cluster_name}` : '';
    return {
      version: `${dist}${num ? ` ${num}` : ''}${cluster}`.trim(),
      latencyMs: Date.now() - start,
    };
  }

  async listDatabases(): Promise<DatabaseInfo[]> {
    const raw = await this.requestJson<Array<Record<string, string>>>(
      'GET',
      '/_cat/indices?format=json&bytes=b&h=index'
    ).catch(() => []);
    let userCount = 0;
    let sysCount = 0;
    for (const item of Array.isArray(raw) ? raw : []) {
      const name = String(item.index || '');
      if (!name) continue;
      if (name.startsWith('.')) sysCount++;
      else userCount++;
    }
    const list: DatabaseInfo[] = [{ name: 'indices', tableCount: userCount }];
    if (sysCount > 0) {
      list.push({ name: 'system_indices', tableCount: sysCount });
    }
    return list;
  }

  async createDatabase(name: string): Promise<void> {
    await this.createEsIndex(name);
  }

  async createEsIndex(indexName: string, body?: Record<string, unknown>): Promise<void> {
    const clean = indexName.trim();
    if (!clean) throw new Error('索引名称不能为空');
    await this.requestJson('PUT', `/${encodeURIComponent(clean)}`, body || {});
  }

  async getDatabaseSummary(database: string): Promise<DatabaseSummary> {
    const [indicesRaw, aliasesRaw] = await Promise.all([
      this.requestJson<Array<Record<string, string>>>(
        'GET',
        '/_cat/indices?format=json&bytes=b&h=index,health,status,pri,rep,docs.count,store.size'
      ).catch(() => []),
      this.requestJson<Array<Record<string, string>>>(
        'GET',
        '/_cat/aliases?format=json&h=alias,index'
      ).catch(() => []),
    ]);

    const wantSystem = database === 'system_indices';
    const tables: TableInfo[] = (Array.isArray(indicesRaw) ? indicesRaw : [])
      .filter((row) => {
        const idx = String(row.index || '');
        if (!idx) return false;
        return wantSystem ? idx.startsWith('.') : !idx.startsWith('.');
      })
      .sort((a, b) => String(a.index || '').localeCompare(String(b.index || '')))
      .map((row) => ({
        name: String(row.index),
        type: 'index' as const,
        rowCount: Number(row['docs.count'] || 0) || 0,
        dataLength: Number(row['store.size'] || 0) || 0,
        engine: `ES (${row.health || 'unknown'} · ${row.pri || 1}P/${row.rep || 0}R)`,
        comment: row.status === 'close' ? 'closed' : undefined,
      }));

    const seenAlias = new Set<string>();
    const views: ViewInfo[] = [];
    for (const row of Array.isArray(aliasesRaw) ? aliasesRaw : []) {
      const alias = String(row.alias || '');
      const idx = String(row.index || '');
      if (!alias) continue;
      if (wantSystem ? !idx.startsWith('.') : idx.startsWith('.')) continue;
      if (seenAlias.has(alias)) continue;
      seenAlias.add(alias);
      views.push({
        name: alias,
        definition: `Alias -> ${idx}`,
      });
    }

    return {
      database: database || 'indices',
      tables,
      views,
      functions: [],
      triggers: [],
    };
  }

  private async getMappingMeta(indexName: string): Promise<{
    columns: ColumnInfo[];
    keywordFields: Set<string>;
    mappingsRaw: Record<string, unknown>;
    settingsRaw: Record<string, unknown>;
  }> {
    const enc = encodeURIComponent(indexName);
    const [mapRes, setRes] = await Promise.all([
      this.requestJson<Record<string, unknown>>('GET', `/${enc}/_mapping`),
      this.requestJson<Record<string, unknown>>('GET', `/${enc}/_settings`).catch(
        () => ({}) as Record<string, unknown>
      ),
    ]);

    const firstKey = Object.keys(mapRes || {})[0];
    const indexObj = (firstKey && isPlainObject(mapRes[firstKey]) ? mapRes[firstKey] : {}) as Record<string, unknown>;
    const mappingsRaw = isPlainObject(indexObj.mappings) ? indexObj.mappings : {};

    const settingsIdxObj = (firstKey && isPlainObject(setRes[firstKey]) ? setRes[firstKey] : {}) as Record<string, unknown>;
    const settingsRaw = isPlainObject(settingsIdxObj.settings) ? settingsIdxObj.settings : {};

    const collected = {
      columns: [
        {
          name: '_id',
          type: 'KEYWORD',
          rawType: 'keyword',
          nullable: false,
          primaryKey: true,
          autoIncrement: false,
          ordinalPosition: 1,
        } as ColumnInfo,
      ],
      keywordFields: new Set<string>(),
    };

    if (isPlainObject(mappingsRaw.properties)) {
      collectMappingFields(mappingsRaw.properties, '', collected.columns, collected.keywordFields);
    } else {
      for (const typeDef of Object.values(mappingsRaw)) {
        if (isPlainObject(typeDef) && isPlainObject(typeDef.properties)) {
          collectMappingFields(typeDef.properties, '', collected.columns, collected.keywordFields);
        }
      }
    }

    collected.columns.forEach((c, idx) => {
      c.ordinalPosition = idx + 1;
    });

    return {
      columns: collected.columns,
      keywordFields: collected.keywordFields,
      mappingsRaw,
      settingsRaw,
    };
  }

  async getTableStructure(_database: string, table: string): Promise<TableStructure> {
    const meta = await this.getMappingMeta(table);
    return {
      tableName: table,
      engine: 'Elasticsearch',
      columns: meta.columns,
      indexes: [],
      foreignKeys: [],
      triggers: [],
      ddl: JSON.stringify(
        {
          index: table,
          mappings: meta.mappingsRaw,
          settings: meta.settingsRaw,
        },
        null,
        2
      ),
    };
  }

  async queryTableData(
    _database: string,
    table: string,
    req: TableDataQueryRequest
  ): Promise<TableDataQueryResponse> {
    const start = Date.now();
    const meta = await this.getMappingMeta(table);
    const query = compileEsFilter(req.filters || [], meta.keywordFields);

    const sortClauses: Array<Record<string, unknown>> = [];
    for (const s of req.sorts || []) {
      if (!s.field) continue;
      const sortField =
        s.field !== '_id' && meta.keywordFields.has(s.field) ? `${s.field}.keyword` : s.field;
      sortClauses.push({
        [sortField]: {
          order: s.direction === 'DESC' ? 'desc' : 'asc',
          ...(s.field !== '_id' ? { unmapped_type: 'keyword' } : {}),
        },
      });
    }

    const page = Math.max(1, req.page || 1);
    const pageSize = Math.max(1, Math.min(5000, req.pageSize || 100));
    const searchBody: Record<string, unknown> = {
      from: (page - 1) * pageSize,
      size: pageSize,
      track_total_hits: true,
      query,
      ...(sortClauses.length > 0 ? { sort: sortClauses } : {}),
    };

    const res = await this.requestJson<Record<string, unknown>>(
      'POST',
      `/${encodeURIComponent(table)}/_search`,
      searchBody
    );

    const hitsEnvelope = isPlainObject(res.hits) ? res.hits : {};
    const totalRaw = hitsEnvelope.total;
    const totalCount =
      typeof totalRaw === 'number'
        ? totalRaw
        : isPlainObject(totalRaw) && typeof totalRaw.value === 'number'
          ? totalRaw.value
          : 0;

    const hitList = Array.isArray(hitsEnvelope.hits) ? hitsEnvelope.hits : [];
    const rows: Record<string, unknown>[] = [];
    const colOrder = new Set(meta.columns.map((c) => c.name));

    for (const h of hitList) {
      if (!isPlainObject(h)) continue;
      const flat = flattenDoc(isPlainObject(h._source) ? h._source : {});
      const row: Record<string, unknown> = {
        _id: h._id ?? '',
        ...flat,
      };
      for (const k of Object.keys(row)) colOrder.add(k);
      rows.push(row);
    }

    const colMap = new Map(meta.columns.map((c) => [c.name, c]));
    const columns = Array.from(colOrder).map((name) => ({
      name,
      type: colMap.get(name)?.rawType || 'dynamic',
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
      executedSql: `POST /${table}/_search\n${JSON.stringify(searchBody)}`,
      filterSqlPreview: JSON.stringify(query),
    };
  }

  async mutateTableRows(
    _database: string,
    table: string,
    batch: RowMutationBatch
  ): Promise<RowMutationResult> {
    const encIndex = encodeURIComponent(table);
    let inserted = 0;
    let updated = 0;
    let deleted = 0;
    const executedSqls: string[] = [];

    for (const row of batch.inserts || []) {
      const clean = { ...row };
      delete clean.__tempId;
      const customId = typeof clean._id === 'string' && clean._id.trim() ? clean._id.trim() : '';
      delete clean._id;
      const doc = unflattenPatch(clean);
      if (customId) {
        const reqPath = `/${encIndex}/_doc/${encodeURIComponent(customId)}?refresh=wait_for`;
        await this.requestJson('PUT', reqPath, doc);
        executedSqls.push(`PUT ${reqPath} ${JSON.stringify(doc)}`);
      } else {
        const reqPath = `/${encIndex}/_doc?refresh=wait_for`;
        await this.requestJson('POST', reqPath, doc);
        executedSqls.push(`POST ${reqPath} ${JSON.stringify(doc)}`);
      }
      inserted++;
    }

    for (const upd of batch.updates || []) {
      const docId = String(upd.key._id ?? upd.key.id ?? '');
      if (!docId) throw new Error('Elasticsearch 更新文档需要 _id');
      const docPatch = unflattenPatch(upd.changes);
      const reqPath = `/${encIndex}/_update/${encodeURIComponent(docId)}?refresh=wait_for`;
      await this.requestJson('POST', reqPath, { doc: docPatch });
      executedSqls.push(`POST ${reqPath} ${JSON.stringify({ doc: docPatch })}`);
      updated++;
    }

    for (const delKey of batch.deletes || []) {
      const docId = String(delKey._id ?? delKey.id ?? '');
      if (!docId) throw new Error('Elasticsearch 删除文档需要 _id');
      const reqPath = `/${encIndex}/_doc/${encodeURIComponent(docId)}?refresh=wait_for`;
      await this.requestJson('DELETE', reqPath);
      executedSqls.push(`DELETE ${reqPath}`);
      deleted++;
    }

    return { inserted, updated, deleted, executedSqls };
  }

  async executeSql(_database: string, sql: string): Promise<QueryResultSet[]> {
    const start = Date.now();
    const trimmed = sql.trim();
    if (!trimmed) return [];

    const firstLineBreak = trimmed.indexOf('\n');
    const firstLine = (firstLineBreak === -1 ? trimmed : trimmed.slice(0, firstLineBreak)).trim();
    const restText = firstLineBreak === -1 ? '' : trimmed.slice(firstLineBreak + 1).trim();
    const httpMatch = firstLine.match(/^(GET|POST|PUT|DELETE|HEAD|PATCH)\s+(\S+)$/i);

    if (httpMatch) {
      const method = httpMatch[1].toUpperCase();
      const reqPath = httpMatch[2];
      let parsedBody: unknown;
      if (restText) {
        try {
          parsedBody = JSON.parse(restText);
        } catch {
          parsedBody = restText;
        }
      }
      const res = await this.runEsRequest(method, reqPath, parsedBody);
      if (!res.ok) {
        throw new Error(extractEsError(res.data, res.status, res.rawText || ''));
      }
      return [this.formatResponseAsResultSet(res.data, Date.now() - start, trimmed)];
    }

    const sqlRes = await this.runEsRequest('POST', '/_sql?format=json', { query: trimmed }).then(
      async (res) => {
        if (!res.ok && (res.status === 404 || res.status === 400)) {
          const osRes = await this.runEsRequest('POST', '/_plugins/_sql', { query: trimmed });
          if (osRes.ok) return osRes;
        }
        return res;
      }
    );

    if (!sqlRes.ok) {
      throw new Error(extractEsError(sqlRes.data, sqlRes.status, sqlRes.rawText || ''));
    }

    return [this.formatResponseAsResultSet(sqlRes.data, Date.now() - start, trimmed)];
  }

  private formatResponseAsResultSet(
    data: unknown,
    durationMs: number,
    sqlText: string
  ): QueryResultSet {
    if (isPlainObject(data) && Array.isArray(data.columns) && Array.isArray(data.rows)) {
      const cols = data.columns.map((c) => ({
        name: isPlainObject(c) ? String(c.name || 'col') : String(c),
        type: isPlainObject(c) ? String(c.type || 'string') : 'string',
      }));
      const rows = data.rows.map((r) => {
        const obj: Record<string, unknown> = {};
        if (Array.isArray(r)) {
          cols.forEach((c, idx) => {
            obj[c.name] = r[idx];
          });
        }
        return obj;
      });
      return { columns: cols, rows, durationMs, sql: sqlText };
    }

    if (isPlainObject(data) && isPlainObject(data.hits) && Array.isArray(data.hits.hits)) {
      const colNames = new Set<string>();
      const rows = data.hits.hits.map((h) => {
        const obj = isPlainObject(h)
          ? {
              _id: h._id,
              _score: h._score,
              ...flattenDoc(isPlainObject(h._source) ? h._source : {}),
            }
          : { value: h };
        for (const k of Object.keys(obj)) colNames.add(k);
        return obj;
      });
      return {
        columns: Array.from(colNames).map((name) => ({ name, type: 'text' })),
        rows,
        durationMs,
        sql: sqlText,
      };
    }

    if (Array.isArray(data)) {
      const colNames = new Set<string>();
      const rows = data.map((item) => {
        const obj = isPlainObject(item) ? item : { value: item };
        for (const k of Object.keys(obj)) colNames.add(k);
        return obj;
      });
      return {
        columns: Array.from(colNames).map((name) => ({ name, type: 'text' })),
        rows,
        durationMs,
        sql: sqlText,
      };
    }

    if (isPlainObject(data)) {
      const flat: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(data)) {
        flat[k] = typeof v === 'object' && v !== null ? JSON.stringify(v) : v;
      }
      return {
        columns: Object.keys(flat).map((name) => ({ name, type: 'json' })),
        rows: [flat],
        durationMs,
        sql: sqlText,
      };
    }

    return {
      columns: [{ name: 'result', type: 'text' }],
      rows: [{ result: String(data ?? '') }],
      durationMs,
      sql: sqlText,
    };
  }

  async explainSql(_database: string, sql: string): Promise<ExplainResult> {
    return {
      sql,
      planText: `Elasticsearch Query / REST Preview:\n${sql}`,
      rows: [],
      columns: [],
      durationMs: 0,
    };
  }

  async dropTable(_database: string, table: string): Promise<void> {
    await this.requestJson('DELETE', `/${encodeURIComponent(table)}`);
  }

  async truncateTable(_database: string, table: string): Promise<void> {
    await this.requestJson('POST', `/${encodeURIComponent(table)}/_delete_by_query?refresh=true`, {
      query: { match_all: {} },
    });
  }

  async duplicateTable(
    _database: string,
    sourceTable: string,
    newTableName: string,
    withData: boolean
  ): Promise<void> {
    const meta = await this.getMappingMeta(sourceTable);
    const cleanedSettings: Record<string, unknown> = {};
    const indexSettings = isPlainObject(meta.settingsRaw.index) ? meta.settingsRaw.index : {};
    for (const [k, v] of Object.entries(indexSettings)) {
      if (k === 'creation_date' || k === 'uuid' || k === 'version' || k === 'provided_name') {
        continue;
      }
      cleanedSettings[k] = v;
    }

    await this.createEsIndex(newTableName, {
      ...(Object.keys(cleanedSettings).length > 0 ? { settings: cleanedSettings } : {}),
      ...(Object.keys(meta.mappingsRaw).length > 0 ? { mappings: meta.mappingsRaw } : {}),
    });

    if (withData) {
      await this.requestJson('POST', '/_reindex?refresh=true', {
        source: { index: sourceTable },
        dest: { index: newTableName },
      });
    }
  }

  async getEsClusterOverview(): Promise<EsClusterOverview> {
    const [rootInfo, healthRes, catIndices, catAliases, catNodes] = await Promise.all([
      this.requestJson<Record<string, unknown>>('GET', '/').catch(
        () => ({}) as Record<string, unknown>
      ),
      this.requestJson<Record<string, unknown>>('GET', '/_cluster/health').catch(
        () => ({}) as Record<string, unknown>
      ),
      this.requestJson<Array<Record<string, string>>>(
        'GET',
        '/_cat/indices?format=json&bytes=b&h=index,health,status,pri,rep,docs.count,store.size'
      ).catch(() => []),
      this.requestJson<Array<Record<string, string>>>(
        'GET',
        '/_cat/aliases?format=json&h=alias,index'
      ).catch(() => []),
      this.requestJson<Array<Record<string, string>>>(
        'GET',
        '/_cat/nodes?format=json&h=name,ip,node.role,master,heap.percent,ram.percent,cpu,load_1m'
      ).catch(() => []),
    ]);

    const aliasMap = new Map<string, string[]>();
    for (const a of Array.isArray(catAliases) ? catAliases : []) {
      const idx = String(a.index || '');
      const alias = String(a.alias || '');
      if (!idx || !alias) continue;
      const list = aliasMap.get(idx) || [];
      list.push(alias);
      aliasMap.set(idx, list);
    }

    let totalDocs = 0;
    let totalStoreBytes = 0;
    const indices: EsIndexSummary[] = (Array.isArray(catIndices) ? catIndices : [])
      .filter((r) => Boolean(r.index))
      .sort((a, b) => String(a.index).localeCompare(String(b.index)))
      .map((r) => {
        const docsCount = Number(r['docs.count'] || 0) || 0;
        const storeSizeBytes = Number(r['store.size'] || 0) || 0;
        totalDocs += docsCount;
        totalStoreBytes += storeSizeBytes;
        return {
          index: String(r.index),
          health: String(r.health || 'unknown'),
          status: String(r.status || 'open'),
          pri: Number(r.pri || 1) || 1,
          rep: Number(r.rep || 0) || 0,
          docsCount,
          storeSizeBytes,
          aliases: aliasMap.get(String(r.index)) || [],
        };
      });

    const nodes: EsNodeSummary[] = (Array.isArray(catNodes) ? catNodes : []).map((n) => ({
      name: String(n.name || '-'),
      ip: String(n.ip || '-'),
      role: String(n['node.role'] || '-'),
      master: String(n.master || '') === '*',
      heapPercent: String(n['heap.percent'] ?? '-'),
      ramPercent: String(n['ram.percent'] ?? '-'),
      cpu: String(n.cpu ?? '-'),
      load1m: String(n.load_1m ?? '-'),
    }));

    const verObj = isPlainObject(rootInfo.version) ? rootInfo.version : {};
    const dist =
      typeof verObj.distribution === 'string' && verObj.distribution.toLowerCase().includes('opensearch')
        ? 'OpenSearch'
        : 'Elasticsearch';

    return {
      clusterName: String(healthRes.cluster_name || rootInfo.cluster_name || 'elasticsearch'),
      version: String(verObj.number || ''),
      distribution: dist,
      status: String(healthRes.status || 'unknown'),
      nodeCount: Number(healthRes.number_of_nodes || nodes.length || 0) || 0,
      dataNodeCount: Number(healthRes.number_of_data_nodes || 0) || 0,
      activePrimaryShards: Number(healthRes.active_primary_shards || 0) || 0,
      activeShards: Number(healthRes.active_shards || 0) || 0,
      unassignedShards: Number(healthRes.unassigned_shards || 0) || 0,
      totalDocs,
      totalStoreBytes,
      indices,
      nodes,
    };
  }

  async getEsIndexDetail(indexName: string): Promise<EsIndexDetail> {
    const enc = encodeURIComponent(indexName);
    const [mapRes, setRes, aliasRes, statsRes] = await Promise.all([
      this.requestJson<Record<string, unknown>>('GET', `/${enc}/_mapping`),
      this.requestJson<Record<string, unknown>>('GET', `/${enc}/_settings`).catch(
        () => ({}) as Record<string, unknown>
      ),
      this.requestJson<Record<string, unknown>>('GET', `/${enc}/_alias`).catch(
        () => ({}) as Record<string, unknown>
      ),
      this.requestJson<Record<string, unknown>>('GET', `/${enc}/_stats`).catch(
        () => ({}) as Record<string, unknown>
      ),
    ]);

    const key = Object.keys(mapRes || {})[0] || indexName;
    const mObj = isPlainObject(mapRes[key]) ? mapRes[key] : {};
    const sObj = isPlainObject(setRes[key]) ? setRes[key] : {};
    const aObj = isPlainObject(aliasRes[key]) ? aliasRes[key] : {};

    return {
      index: key,
      mappings: isPlainObject(mObj.mappings) ? mObj.mappings : {},
      settings: isPlainObject(sObj.settings) ? sObj.settings : {},
      aliases: isPlainObject(aObj.aliases) ? aObj.aliases : {},
      stats: isPlainObject(statsRes) ? statsRes : {},
    };
  }
}
