import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AutomationJob,
  AutomationRunLog,
  BackupSnapshot,
  ChartConfig,
  ErModelDocument,
} from '../../shared/types';
import { getAppDataDir } from './appData';

function readJson<T>(fileName: string, fallback: T): T {
  const filePath = path.join(getAppDataDir(), fileName);
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw.trim() ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(fileName: string, data: unknown): void {
  const filePath = path.join(getAppDataDir(), fileName);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

// ER Models
export function listErModels(): ErModelDocument[] {
  return readJson<ErModelDocument[]>('er-models.json', []);
}

export function saveErModel(
  input: Omit<ErModelDocument, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): ErModelDocument {
  const list = listErModels();
  const now = new Date().toISOString();
  if (input.id) {
    const idx = list.findIndex((m) => m.id === input.id);
    if (idx !== -1) {
      const updated: ErModelDocument = {
        ...list[idx],
        ...input,
        id: list[idx].id,
        updatedAt: now,
      };
      list[idx] = updated;
      writeJson('er-models.json', list);
      return updated;
    }
  }
  const created: ErModelDocument = {
    ...input,
    id: input.id || crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
  list.unshift(created);
  writeJson('er-models.json', list);
  return created;
}

export function deleteErModel(id: string): boolean {
  const list = listErModels();
  const next = list.filter((m) => m.id !== id);
  if (next.length === list.length) return false;
  writeJson('er-models.json', next);
  return true;
}

// BI Charts
export function ensureDefaultChartsSeeded(): void {
  const filePath = path.join(getAppDataDir(), 'charts.json');
  if (fs.existsSync(filePath)) return;
  const now = new Date().toISOString();
  const defaults: ChartConfig[] = [
    {
      id: 'demo-chart-orders-status',
      name: '订单状态分布（饼图）',
      connectionId: 'demo-shop-prod',
      database: 'main',
      sql: 'SELECT status AS 状态, COUNT(*) AS 订单数, ROUND(SUM(total_amount), 2) AS 总金额 FROM orders GROUP BY status ORDER BY 订单数 DESC;',
      chartType: 'pie',
      xField: '状态',
      yFields: ['订单数'],
      aggregation: 'none',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-chart-category-stock',
      name: '各品类商品库存与均价（柱状图）',
      connectionId: 'demo-shop-prod',
      database: 'main',
      sql: 'SELECT c.name AS 品类, SUM(p.stock) AS 总库存, ROUND(AVG(p.price), 2) AS 平均单价 FROM products p JOIN categories c ON c.id = p.category_id GROUP BY c.id, c.name ORDER BY 总库存 DESC;',
      chartType: 'bar',
      xField: '品类',
      yFields: ['总库存', '平均单价'],
      aggregation: 'none',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-chart-vip-spend',
      name: '会员账户余额与消费趋势（折线图）',
      connectionId: 'demo-shop-prod',
      database: 'main',
      sql: 'SELECT u.username AS 用户名, u.balance AS 账户余额, ROUND(COALESCE(SUM(o.total_amount), 0), 2) AS 累计消费 FROM users u LEFT JOIN orders o ON o.user_id = u.id GROUP BY u.id, u.username, u.balance ORDER BY u.balance DESC LIMIT 8;',
      chartType: 'line',
      xField: '用户名',
      yFields: ['账户余额', '累计消费'],
      aggregation: 'none',
      createdAt: now,
      updatedAt: now,
    },
  ];
  writeJson('charts.json', defaults);
}

export function listCharts(): ChartConfig[] {
  ensureDefaultChartsSeeded();
  return readJson<ChartConfig[]>('charts.json', []);
}

export function saveChart(
  input: Omit<ChartConfig, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): ChartConfig {
  const list = listCharts();
  const now = new Date().toISOString();
  if (input.id) {
    const idx = list.findIndex((c) => c.id === input.id);
    if (idx !== -1) {
      const updated: ChartConfig = {
        ...list[idx],
        ...input,
        id: list[idx].id,
        updatedAt: now,
      };
      list[idx] = updated;
      writeJson('charts.json', list);
      return updated;
    }
  }
  const created: ChartConfig = {
    ...input,
    id: input.id || crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
  list.unshift(created);
  writeJson('charts.json', list);
  return created;
}

export function deleteChart(id: string): boolean {
  const list = listCharts();
  const next = list.filter((c) => c.id !== id);
  if (next.length === list.length) return false;
  writeJson('charts.json', next);
  return true;
}

// Backups Metadata
export function listBackupsMeta(): BackupSnapshot[] {
  return readJson<BackupSnapshot[]>('backups-meta.json', []);
}

export function saveBackupsMeta(list: BackupSnapshot[]): void {
  writeJson('backups-meta.json', list);
}

// Automation Jobs & Logs
export function ensureDefaultAutomationSeeded(): void {
  const filePath = path.join(getAppDataDir(), 'automation-jobs.json');
  if (fs.existsSync(filePath)) return;
  const now = new Date().toISOString();
  const sampleJob: AutomationJob = {
    id: 'demo-job-daily-check',
    name: '示例批处理：生产库备份与巡检',
    description: '先执行一次订单统计查询，再自动备份 Shop_Prod 数据库',
    enabled: false,
    intervalMinutes: 0,
    steps: [
      {
        id: 'step-1',
        name: '统计生产库订单总量',
        type: 'query',
        enabled: true,
        config: {
          connectionId: 'demo-shop-prod',
          database: 'main',
          sql: 'SELECT COUNT(*) AS total_orders, ROUND(SUM(total_amount), 2) AS gmv FROM orders;',
        },
      },
      {
        id: 'step-2',
        name: '备份 Shop_Prod',
        type: 'backup',
        enabled: true,
        config: {
          connectionId: 'demo-shop-prod',
          database: 'main',
          comment: '自动巡检备份',
        },
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
  writeJson('automation-jobs.json', [sampleJob]);
}

export function listAutomationJobs(): AutomationJob[] {
  ensureDefaultAutomationSeeded();
  return readJson<AutomationJob[]>('automation-jobs.json', []);
}

export function saveAutomationJob(
  input: Omit<AutomationJob, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
): AutomationJob {
  const list = listAutomationJobs();
  const now = new Date().toISOString();
  if (input.id) {
    const idx = list.findIndex((j) => j.id === input.id);
    if (idx !== -1) {
      const updated: AutomationJob = {
        ...list[idx],
        ...input,
        id: list[idx].id,
        updatedAt: now,
      };
      list[idx] = updated;
      writeJson('automation-jobs.json', list);
      return updated;
    }
  }
  const created: AutomationJob = {
    ...input,
    id: input.id || crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  };
  list.unshift(created);
  writeJson('automation-jobs.json', list);
  return created;
}

export function deleteAutomationJob(id: string): boolean {
  const list = listAutomationJobs();
  const next = list.filter((j) => j.id !== id);
  if (next.length === list.length) return false;
  writeJson('automation-jobs.json', next);
  return true;
}

export function listAutomationLogs(): AutomationRunLog[] {
  return readJson<AutomationRunLog[]>('automation-logs.json', []);
}

export function appendAutomationLog(log: AutomationRunLog): void {
  const list = listAutomationLogs();
  list.unshift(log);
  if (list.length > 100) list.length = 100;
  writeJson('automation-logs.json', list);
}

export function listRawCharts(): ChartConfig[] {
  return readJson<ChartConfig[]>('charts.json', []);
}

export function listRawAutomationJobs(): AutomationJob[] {
  return readJson<AutomationJob[]>('automation-jobs.json', []);
}

export function replaceErModels(items: ErModelDocument[]): void {
  writeJson('er-models.json', items);
}

export function replaceCharts(items: ChartConfig[]): void {
  writeJson('charts.json', items);
}

export function replaceAutomationJobs(items: AutomationJob[]): void {
  writeJson('automation-jobs.json', items);
}
