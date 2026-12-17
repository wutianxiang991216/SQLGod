import { createRequire } from 'module';
import { describe, expect, it } from 'vitest';
import {
  ALL_ENGINES,
  DOMESTIC_ENGINES,
  STANDARD_ENGINES,
  getEngineDefaults,
  getEngineFamily,
  isDmEngine,
  isMysqlFamily,
  isOracleFamily,
  isPostgresFamily,
} from '../shared/engines';
import { buildPaginationClause, getEngineTypes, quoteIdent, quoteTable } from '../server/core/dialect';
import { compileSqlFilter } from '../server/core/filterCompiler';
import { generateCreateTableDdl } from '../server/core/tableDesigner';
import { instantiateDriver } from '../server/drivers/connectionManager';

const require = createRequire(import.meta.url);

describe('Domestic database engines support', () => {
  it('registers all 9 domestic engines and classifies families accurately', () => {
    expect(STANDARD_ENGINES).toHaveLength(9);
    expect(DOMESTIC_ENGINES).toHaveLength(9);
    expect(ALL_ENGINES).toHaveLength(18);

    expect(getEngineFamily('dm')).toBe('dm');
    expect(isDmEngine('dm')).toBe(true);

    for (const eng of ['kingbase', 'opengauss', 'gaussdb'] as const) {
      expect(getEngineFamily(eng)).toBe('postgres');
      expect(isPostgresFamily(eng)).toBe(true);
    }

    for (const eng of ['oceanbase', 'tidb', 'polardb', 'doris'] as const) {
      expect(getEngineFamily(eng)).toBe('mysql');
      expect(isMysqlFamily(eng)).toBe(true);
    }

    expect(getEngineFamily('oceanbase_oracle')).toBe('oracle');
    expect(isOracleFamily('oceanbase_oracle')).toBe(true);

    expect(getEngineDefaults('dm')).toMatchObject({ port: 5236, username: 'SYSDBA' });
    expect(getEngineDefaults('kingbase').port).toBe(54321);
    expect(getEngineDefaults('tidb').port).toBe(4000);
    expect(getEngineDefaults('doris').port).toBe(9030);
  });

  it('compiles identifiers, pagination, filters, and DDL across domestic SQL dialects', () => {
    // DM8
    expect(quoteIdent('dm', 't_user')).toBe('"t_user"');
    expect(quoteTable('dm', 'SYSDBA', 'users')).toBe('"SYSDBA"."users"');
    expect(buildPaginationClause('dm', 50, 100, false)).toBe('LIMIT 50 OFFSET 100');
    const dmFilter = compileSqlFilter('dm', [
      { id: '1', enabled: true, logic: 'AND', field: 'name', operator: 'contains', value: '张' },
    ]);
    expect(dmFilter.whereSql).toContain('LIKE ?');
    expect(dmFilter.params).toEqual(['%张%']);

    const dmDdl = generateCreateTableDdl('dm', 'SYSDBA', {
      tableName: 'orders',
      columns: [
        { name: 'id', type: 'BIGINT', nullable: false, primaryKey: true, autoIncrement: true, ordinalPosition: 1 },
        { name: 'title', type: 'VARCHAR', nullable: false, primaryKey: false, autoIncrement: false, ordinalPosition: 2 },
      ],
      indexes: [],
      foreignKeys: [],
      triggers: [],
      ddl: '',
    });
    expect(dmDdl).toContain('IDENTITY(1,1)');
    expect(dmDdl).toContain('"SYSDBA"."orders"');
    expect(dmDdl).toContain('VARCHAR(255)');
    expect(getEngineTypes('dm')).toContain('VARCHAR2');

    // KingbaseES & openGauss & GaussDB
    for (const pgLike of ['kingbase', 'opengauss', 'gaussdb'] as const) {
      const f = compileSqlFilter(pgLike, [
        { id: '1', enabled: true, logic: 'AND', field: 'name', operator: 'contains', value: 'ab' },
      ]);
      expect(f.whereSql).toContain('ILIKE $1');
    }

    // TiDB / OceanBase MySQL / PolarDB / Doris
    for (const myLike of ['oceanbase', 'tidb', 'polardb', 'doris'] as const) {
      expect(quoteIdent(myLike, 'col')).toBe('`col`');
      const ddl = generateCreateTableDdl(myLike, 'app_db', {
        tableName: 'items',
        columns: [
          { name: 'id', type: 'INT', nullable: false, primaryKey: true, autoIncrement: true, ordinalPosition: 1 },
        ],
        indexes: [],
        foreignKeys: [],
        triggers: [],
        ddl: '',
      });
      expect(ddl).toContain('AUTO_INCREMENT');
      expect(ddl).toContain('`app_db`.`items`');
      expect(ddl).not.toContain('ENGINE=');
    }

    // OceanBase Oracle mode
    expect(buildPaginationClause('oceanbase_oracle', 20, 40, true)).toBe(
      'OFFSET 40 ROWS FETCH NEXT 20 ROWS ONLY'
    );
  });

  it('loads pure-JS dmdb and instantiates drivers for every domestic engine', async () => {
    const dmdb = require('dmdb') as {
      createPool: unknown;
      getConnection: unknown;
      OUT_FORMAT_OBJECT: number;
    };
    expect(typeof dmdb.createPool).toBe('function');
    expect(typeof dmdb.getConnection).toBe('function');
    expect(typeof dmdb.OUT_FORMAT_OBJECT).toBe('number');

    const now = new Date().toISOString();
    for (const eng of DOMESTIC_ENGINES) {
      const drv = await instantiateDriver({
        id: `test-${eng}`,
        name: `Test ${eng}`,
        engine: eng,
        host: '127.0.0.1',
        createdAt: now,
        updatedAt: now,
      });
      expect(drv.engine).toBe(eng);
    }
  });
});
