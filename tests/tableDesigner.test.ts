import { describe, expect, it } from 'vitest';
import type { TableStructure } from '../shared/types';
import {
  generateAlterTableStatements,
  generateCreateTableStatements,
} from '../server/core/tableDesigner';

describe('tableDesigner DDL generation', () => {
  const baseTable: TableStructure = {
    tableName: 'items',
    columns: [
      {
        name: 'id',
        type: 'INTEGER',
        rawType: 'INTEGER',
        nullable: false,
        primaryKey: true,
        autoIncrement: true,
        ordinalPosition: 1,
      },
      {
        name: 'title',
        type: 'TEXT',
        rawType: 'TEXT',
        nullable: false,
        primaryKey: false,
        autoIncrement: false,
        ordinalPosition: 2,
      },
    ],
    indexes: [{ name: 'idx_items_title', columns: ['title'], unique: false }],
    foreignKeys: [],
    triggers: [],
    ddl: '',
  };

  it('generates dialect CREATE TABLE statements for sqlite and mysql', () => {
    const sqliteStmts = generateCreateTableStatements('sqlite', 'main', baseTable);
    expect(sqliteStmts[0]).toContain('CREATE TABLE "items"');
    expect(sqliteStmts[0]).toContain('"id" INTEGER PRIMARY KEY AUTOINCREMENT');
    expect(sqliteStmts[1]).toBe('CREATE INDEX "idx_items_title" ON "items" ("title");');

    const mysqlStmts = generateCreateTableStatements('mysql', 'shop', {
      ...baseTable,
      columns: [
        { ...baseTable.columns[0], type: 'INT', rawType: 'INT' },
        { ...baseTable.columns[1], type: 'VARCHAR', rawType: 'VARCHAR', length: 120 },
      ],
    });
    expect(mysqlStmts[0]).toContain('CREATE TABLE `shop`.`items`');
    expect(mysqlStmts[0]).toContain('`id` INT NOT NULL AUTO_INCREMENT');
    expect(mysqlStmts[0]).toContain('`title` VARCHAR(120) NOT NULL');
  });

  it('generates safe SQLite table-rebuild transaction when modifying a column', () => {
    const modified: TableStructure = {
      ...baseTable,
      columns: [
        baseTable.columns[0],
        { ...baseTable.columns[1], nullable: true, defaultValue: 'untitled' },
        {
          name: 'price',
          type: 'REAL',
          rawType: 'REAL',
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
          defaultValue: '0',
          ordinalPosition: 3,
        },
      ],
    };

    const stmts = generateAlterTableStatements('sqlite', 'main', baseTable, modified);
    expect(stmts[0]).toBe('PRAGMA foreign_keys=OFF;');
    expect(stmts[1]).toBe('BEGIN TRANSACTION;');
    expect(stmts.some((s) => s.startsWith('INSERT INTO "__tmp_rebuild_items_'))).toBe(true);
    expect(stmts).toContain('DROP TABLE "items";');
    expect(stmts).toContain('COMMIT;');
    expect(stmts[stmts.length - 1]).toBe('PRAGMA foreign_keys=ON;');
  });
});
