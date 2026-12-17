import crypto from 'crypto';
import type {
  DatabaseEngine,
  ErModelDocument,
  ErRelationEdge,
  ErTableNode,
  TableStructure,
} from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { generateCreateTableStatements } from './tableDesigner';

export async function reverseEngineerErModel(
  driver: DatabaseDriver,
  database: string,
  connectionId?: string,
  modelName?: string
): Promise<ErModelDocument> {
  const summary = await driver.getDatabaseSummary(database);
  const structures: TableStructure[] = [];

  for (const tbl of summary.tables) {
    const struct = await driver.getTableStructure(database, tbl.name, tbl.schema);
    structures.push(struct);
  }

  // Compute grid layout with spacing so nodes never overlap
  const colsPerRow = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(structures.length || 1))));
  const colWidth = 310;
  const rowHeights: number[] = [];

  structures.forEach((s, idx) => {
    const rowIdx = Math.floor(idx / colsPerRow);
    const estHeight = 64 + Math.min(14, s.columns.length) * 24 + 32;
    rowHeights[rowIdx] = Math.max(rowHeights[rowIdx] || 180, estHeight);
  });

  const nodes: ErTableNode[] = structures.map((s, idx) => {
    const colIdx = idx % colsPerRow;
    const rowIdx = Math.floor(idx / colsPerRow);
    let yOffset = 36;
    for (let r = 0; r < rowIdx; r++) {
      yOffset += rowHeights[r] + 50;
    }
    return {
      id: `node:${s.tableName}`,
      tableName: s.tableName,
      x: 40 + colIdx * colWidth,
      y: yOffset,
      columns: s.columns,
      indexes: s.indexes,
      comment: s.comment,
    };
  });

  const edges: ErRelationEdge[] = [];
  for (const s of structures) {
    for (let i = 0; i < (s.foreignKeys || []).length; i++) {
      const fk = s.foreignKeys[i];
      if (!fk.referencedTable) continue;
      const isUniqueFk = s.indexes.some(
        (idx) =>
          idx.unique &&
          idx.columns.length === fk.columns.length &&
          idx.columns.every((c, ci) => c === fk.columns[ci])
      );
      edges.push({
        id: `edge:${s.tableName}:${fk.name || i}`,
        name: fk.name || `fk_${s.tableName}_${i + 1}`,
        sourceTable: s.tableName,
        sourceColumns: fk.columns,
        targetTable: fk.referencedTable,
        targetColumns: fk.referencedColumns,
        onDelete: fk.onDelete,
        onUpdate: fk.onUpdate,
        cardinality: isUniqueFk ? '1:1' : '1:N',
      });
    }
  }

  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    name: modelName || `${database} ER 模型`,
    engine: driver.engine,
    connectionId,
    database,
    nodes,
    edges,
    createdAt: now,
    updatedAt: now,
  };
}

export function forwardEngineerErDdl(
  model: ErModelDocument,
  targetEngine?: DatabaseEngine,
  targetDatabase = 'main'
): { statements: string[]; sql: string } {
  const engine = targetEngine || model.engine || 'sqlite';
  const statements: string[] = [];

  for (const node of model.nodes) {
    const nodeFks = model.edges
      .filter((e) => e.sourceTable === node.tableName)
      .map((e) => ({
        name: e.name,
        columns: e.sourceColumns,
        referencedTable: e.targetTable,
        referencedColumns: e.targetColumns,
        onDelete: e.onDelete,
        onUpdate: e.onUpdate,
      }));

    const stmts = generateCreateTableStatements(engine, targetDatabase, {
      tableName: node.tableName,
      comment: node.comment,
      columns: node.columns,
      indexes: node.indexes || [],
      foreignKeys: nodeFks,
      triggers: [],
      ddl: '',
    });
    statements.push(...stmts);
  }

  return { statements, sql: statements.join('\n\n') };
}
