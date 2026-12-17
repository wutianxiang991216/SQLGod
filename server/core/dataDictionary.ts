import type { DataDictionaryRequest, TableStructure } from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function generateDataDictionary(
  driver: DatabaseDriver,
  req: DataDictionaryRequest
): Promise<{ filename: string; mimeType: string; content: string; tableCount: number }> {
  const summary = await driver.getDatabaseSummary(req.database);
  const targetTables =
    req.tables && req.tables.length > 0
      ? summary.tables.filter((t) => req.tables!.includes(t.name))
      : summary.tables;

  const structures: {
    struct: TableStructure;
    rowCount?: number;
  }[] = [];

  for (const tbl of targetTables) {
    const struct = await driver.getTableStructure(req.database, tbl.name, tbl.schema);
    structures.push({ struct, rowCount: tbl.rowCount });
  }

  const now = new Date().toLocaleString('zh-CN');

  if (req.format === 'markdown') {
    const lines: string[] = [
      `# 数据字典报告 — ${req.database}`,
      '',
      `- **数据库引擎**: ${driver.engine.toUpperCase()}`,
      `- **生成时间**: ${now}`,
      `- **数据表数量**: ${structures.length}`,
      `- **视图数量**: ${summary.views.length}`,
      '',
      '## 目录',
      ...structures.map(
        ({ struct, rowCount }, i) =>
          `${i + 1}. [${struct.tableName}](#${struct.tableName.toLowerCase()})${
            req.includeRowCounts && rowCount !== undefined ? ` (${rowCount} 行)` : ''
          }`
      ),
      '',
    ];

    for (const { struct, rowCount } of structures) {
      lines.push(`## ${struct.tableName}`);
      if (req.includeRowCounts && rowCount !== undefined) {
        lines.push(`- **估算行数**: ${rowCount}`);
      }
      lines.push('', '| 序号 | 字段名 | 数据类型 | 长度 | 可空 | 主键 | 自增 | 默认值 | 注释 |');
      lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
      struct.columns.forEach((c, idx) => {
        lines.push(
          `| ${idx + 1} | \`${c.name}\` | ${c.rawType || c.type} | ${c.length ?? '-'} | ${
            c.nullable ? '是' : '否'
          } | ${c.primaryKey ? 'PK' : ''} | ${c.autoIncrement ? 'AI' : ''} | ${
            c.defaultValue ?? ''
          } | ${c.comment || ''} |`
        );
      });
      lines.push('');

      if (req.includeIndexes && struct.indexes.length > 0) {
        lines.push('### 索引');
        for (const idx of struct.indexes) {
          lines.push(
            `- \`${idx.name}\` (${idx.unique ? '唯一' : '普通'}): ${idx.columns.join(', ')}`
          );
        }
        lines.push('');
      }

      if (req.includeForeignKeys && struct.foreignKeys.length > 0) {
        lines.push('### 外键');
        for (const fk of struct.foreignKeys) {
          lines.push(
            `- \`${fk.name}\`: (${fk.columns.join(', ')}) → \`${fk.referencedTable}\` (${fk.referencedColumns.join(', ')})`
          );
        }
        lines.push('');
      }

      if (req.includeDdl && struct.ddl) {
        lines.push('### 建表 DDL', '```sql', struct.ddl.trim(), '```', '');
      }
    }

    return {
      filename: `${req.database}_data_dictionary.md`,
      mimeType: 'text/markdown;charset=utf-8',
      content: lines.join('\n'),
      tableCount: structures.length,
    };
  }

  // Self-contained printable HTML document
  const htmlSections = structures
    .map(({ struct, rowCount }) => {
      const colRows = struct.columns
        .map(
          (c, i) => `
          <tr>
            <td>${i + 1}</td>
            <td><code>${escapeHtml(c.name)}</code></td>
            <td><code>${escapeHtml(c.rawType || c.type)}</code></td>
            <td>${c.length ?? '-'}</td>
            <td>${c.nullable ? '是' : '<strong>否</strong>'}</td>
            <td>${c.primaryKey ? '<span class="badge pk">PK</span>' : ''}</td>
            <td>${c.autoIncrement ? '<span class="badge ai">AI</span>' : ''}</td>
            <td>${c.defaultValue !== null && c.defaultValue !== undefined ? escapeHtml(String(c.defaultValue)) : '<span class="muted">NULL</span>'}</td>
            <td>${escapeHtml(c.comment || '')}</td>
          </tr>`
        )
        .join('');

      const idxBlock =
        req.includeIndexes && struct.indexes.length > 0
          ? `<h4>索引 (${struct.indexes.length})</h4><ul>${struct.indexes
              .map(
                (idx) =>
                  `<li><code>${escapeHtml(idx.name)}</code> — ${idx.unique ? '唯一索引' : '普通索引'} (${escapeHtml(idx.columns.join(', '))})</li>`
              )
              .join('')}</ul>`
          : '';

      const fkBlock =
        req.includeForeignKeys && struct.foreignKeys.length > 0
          ? `<h4>外键 (${struct.foreignKeys.length})</h4><ul>${struct.foreignKeys
              .map(
                (fk) =>
                  `<li><code>${escapeHtml(fk.name)}</code>: (${escapeHtml(fk.columns.join(', '))}) → <code>${escapeHtml(fk.referencedTable)}</code> (${escapeHtml(fk.referencedColumns.join(', '))})</li>`
              )
              .join('')}</ul>`
          : '';

      const ddlBlock =
        req.includeDdl && struct.ddl
          ? `<h4>建表 DDL</h4><pre>${escapeHtml(struct.ddl)}</pre>`
          : '';

      return `
        <section id="tbl-${escapeHtml(struct.tableName)}">
          <h2>${escapeHtml(struct.tableName)} ${
            req.includeRowCounts && rowCount !== undefined
              ? `<span class="row-pill">${rowCount} 行</span>`
              : ''
          }</h2>
          <table>
            <thead>
              <tr><th>#</th><th>字段名</th><th>类型</th><th>长度</th><th>可空</th><th>主键</th><th>自增</th><th>默认值</th><th>注释</th></tr>
            </thead>
            <tbody>${colRows}</tbody>
          </table>
          ${idxBlock}${fkBlock}${ddlBlock}
        </section>`;
    })
    .join('\n');

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>数据字典 — ${escapeHtml(req.database)}</title>
<style>
  body { font-family: "Segoe UI", "Microsoft YaHei UI", sans-serif; color: #1f2328; margin: 32px auto; max-width: 1100px; line-height: 1.5; padding: 0 20px; }
  h1 { border-bottom: 2px solid #2b7cd3; padding-bottom: 10px; margin-bottom: 8px; }
  .meta { color: #59636e; font-size: 13px; margin-bottom: 24px; }
  .toc { background: #f6f8fa; border: 1px solid #d5d9e0; border-radius: 6px; padding: 14px 20px; margin-bottom: 28px; }
  .toc a { color: #2b7cd3; text-decoration: none; margin-right: 14px; font-size: 13px; display: inline-block; padding: 2px 0; }
  section { margin-bottom: 34px; border: 1px solid #e6e9ef; border-radius: 6px; padding: 16px 20px; }
  h2 { margin-top: 0; font-size: 18px; display: flex; align-items: center; gap: 10px; }
  .row-pill { font-size: 12px; font-weight: 500; background: #eef5fc; color: #2b7cd3; padding: 2px 8px; border-radius: 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 10px; }
  th, td { border: 1px solid #d5d9e0; padding: 6px 8px; text-align: left; }
  th { background: #f1f3f6; }
  code { font-family: "JetBrains Mono", Consolas, monospace; font-size: 12px; }
  pre { background: #f6f8fa; border: 1px solid #d5d9e0; border-radius: 4px; padding: 10px; overflow-x: auto; font-size: 12px; }
  .badge { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: 11px; font-weight: 600; }
  .pk { background: #fef3c7; color: #b45309; }
  .ai { background: #dcfce7; color: #15803d; }
  .muted { color: #848d97; }
</style>
</head>
<body>
  <h1>数据字典报告 — ${escapeHtml(req.database)}</h1>
  <div class="meta">引擎：<strong>${escapeHtml(driver.engine.toUpperCase())}</strong> &nbsp;|&nbsp; 表数量：<strong>${structures.length}</strong> &nbsp;|&nbsp; 生成时间：${escapeHtml(now)}</div>
  <div class="toc">
    <strong>表目录：</strong><br/>
    ${structures
      .map(
        ({ struct }) =>
          `<a href="#tbl-${escapeHtml(struct.tableName)}">${escapeHtml(struct.tableName)}</a>`
      )
      .join('')}
  </div>
  ${htmlSections}
</body>
</html>`;

  return {
    filename: `${req.database}_data_dictionary.html`,
    mimeType: 'text/html;charset=utf-8',
    content: html,
    tableCount: structures.length,
  };
}
