import { isMysqlFamily, isPostgresFamily } from '../../shared/engines';
import type {
  MonitorMetricCard,
  MonitorProcessItem,
  ServerMonitorSnapshot,
} from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';

export async function collectServerMonitorSnapshot(
  driver: DatabaseDriver,
  database = 'main'
): Promise<ServerMonitorSnapshot> {
  const ping = await driver.ping();
  const collectedAt = new Date().toISOString();
  const metrics: MonitorMetricCard[] = [];
  const processes: MonitorProcessItem[] = [];
  const variables: { name: string; value: string }[] = [];
  const tableStats: { name: string; rows: number }[] = [];

  try {
    const summary = await driver.getDatabaseSummary(database);
    for (const t of summary.tables) {
      tableStats.push({ name: t.name, rows: t.rowCount ?? 0 });
    }
  } catch {
    // ignore
  }

  if (driver.engine === 'sqlite') {
    const dbs = await driver.listDatabases();
    const mainDb = dbs.find((d) => d.name === 'main') || dbs[0];
    const sizeKb = mainDb?.sizeBytes ? (mainDb.sizeBytes / 1024).toFixed(1) : '0';
    const totalRows = tableStats.reduce((s, t) => s + t.rows, 0);

    const pragmas = [
      'journal_mode',
      'synchronous',
      'cache_size',
      'page_size',
      'page_count',
      'foreign_keys',
      'encoding',
      'temp_store',
    ];
    let pageCount = 0;
    let pageSize = 4096;
    for (const p of pragmas) {
      try {
        const res = await driver.executeSql(database, `PRAGMA ${p};`);
        const row = res[0]?.rows?.[0];
        const val = row ? String(Object.values(row)[0] ?? '') : '';
        if (p === 'page_count') pageCount = Number(val || 0);
        if (p === 'page_size') pageSize = Number(val || 4096);
        variables.push({ name: p, value: val });
      } catch {
        // ignore
      }
    }

    metrics.push(
      { key: 'latency', label: '响应延迟', value: `${ping.latencyMs}`, unit: 'ms', sub: '本地实时探活' },
      { key: 'tables', label: '表总数', value: `${tableStats.length}`, unit: '张', sub: `累计 ${totalRows} 行` },
      { key: 'size', label: '文件体积', value: sizeKb, unit: 'KB', sub: `${pageCount} 页 × ${pageSize}B` },
      {
        key: 'journal',
        label: '日志模式',
        value: variables.find((v) => v.name === 'journal_mode')?.value || 'DELETE',
        sub: 'SQLite WAL / Journal',
      }
    );

    processes.push({
      id: 'sqlite-main',
      user: 'local',
      host: '127.0.0.1',
      db: database,
      command: 'Active Session',
      timeSec: 0,
      state: '空闲 / 就绪',
      info: ping.version,
    });
  } else if (isMysqlFamily(driver.engine)) {
    const statusRes = await driver.executeSql(database, 'SHOW GLOBAL STATUS');
    const statusMap = new Map<string, string>();
    for (const r of statusRes[0]?.rows || []) {
      statusMap.set(String(r.Variable_name), String(r.Value));
    }
    const uptime = Number(statusMap.get('Uptime') || 0);
    metrics.push(
      { key: 'latency', label: '响应延迟', value: `${ping.latencyMs}`, unit: 'ms' },
      { key: 'threads', label: '当前连接数', value: statusMap.get('Threads_connected') || '1', unit: '个' },
      { key: 'running', label: '活跃线程', value: statusMap.get('Threads_running') || '1', unit: '个' },
      { key: 'queries', label: '累计查询数', value: statusMap.get('Questions') || '0', unit: '次' }
    );

    const procRes = await driver.executeSql(database, 'SHOW FULL PROCESSLIST');
    for (const p of procRes[0]?.rows || []) {
      processes.push({
        id: String(p.Id ?? ''),
        user: String(p.User ?? ''),
        host: String(p.Host ?? ''),
        db: String(p.db ?? ''),
        command: String(p.Command ?? ''),
        timeSec: Number(p.Time ?? 0),
        state: String(p.State ?? ''),
        info: String(p.Info ?? ''),
      });
    }

    const varsRes = await driver.executeSql(database, 'SHOW VARIABLES');
    for (const v of (varsRes[0]?.rows || []).slice(0, 120)) {
      variables.push({ name: String(v.Variable_name), value: String(v.Value) });
    }

    return {
      engine: driver.engine,
      serverVersion: ping.version,
      uptimeSec: uptime,
      latencyMs: ping.latencyMs,
      metrics,
      processes,
      variables,
      tableStats,
      collectedAt,
    };
  } else if (isPostgresFamily(driver.engine)) {
    const procRes = await driver.executeSql(
      database,
      `SELECT pid::text AS id, usename AS "user", COALESCE(client_addr::text, 'local') AS host,
              datname AS db, state AS command,
              COALESCE(EXTRACT(EPOCH FROM (now() - query_start))::int, 0) AS time_sec,
              wait_event_type AS state, LEFT(query, 200) AS info
       FROM pg_stat_activity ORDER BY pid`
    );
    for (const p of procRes[0]?.rows || []) {
      processes.push({
        id: String(p.id ?? ''),
        user: String(p.user ?? ''),
        host: String(p.host ?? ''),
        db: String(p.db ?? ''),
        command: String(p.command ?? ''),
        timeSec: Number(p.time_sec ?? 0),
        state: String(p.state ?? ''),
        info: String(p.info ?? ''),
      });
    }
    metrics.push(
      { key: 'latency', label: '响应延迟', value: `${ping.latencyMs}`, unit: 'ms' },
      { key: 'sessions', label: '会话总数', value: `${processes.length}`, unit: '个' },
      { key: 'tables', label: '表数量', value: `${tableStats.length}`, unit: '张' },
      { key: 'active', label: '活跃查询', value: `${processes.filter((p) => p.command === 'active').length}`, unit: '个' }
    );
  } else {
    metrics.push(
      { key: 'latency', label: '响应延迟', value: `${ping.latencyMs}`, unit: 'ms' },
      { key: 'tables', label: '对象数量', value: `${tableStats.length}`, unit: '个' },
      { key: 'status', label: '服务状态', value: '在线', sub: ping.version }
    );
  }

  return {
    engine: driver.engine,
    serverVersion: ping.version,
    latencyMs: ping.latencyMs,
    metrics,
    processes,
    variables,
    tableStats,
    collectedAt,
  };
}

export async function killServerProcess(
  driver: DatabaseDriver,
  database: string,
  pid: string
): Promise<void> {
  if (isMysqlFamily(driver.engine)) {
    const idNum = Number(pid);
    if (!Number.isFinite(idNum)) throw new Error('无效的进程 ID');
    await driver.executeSql(database, `KILL ${idNum}`);
    return;
  }
  if (isPostgresFamily(driver.engine)) {
    const idNum = Number(pid);
    if (!Number.isFinite(idNum)) throw new Error('无效的 PID');
    await driver.executeSql(database, `SELECT pg_terminate_backend(${idNum})`);
    return;
  }
  if (driver.engine === 'mssql') {
    const idNum = Number(pid);
    if (!Number.isFinite(idNum)) throw new Error('无效的 SPID');
    await driver.executeSql(database, `KILL ${idNum}`);
    return;
  }
  throw new Error(`${driver.engine} 暂不支持远程终止会话`);
}
