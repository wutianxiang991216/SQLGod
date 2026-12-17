import { describe, expect, it } from 'vitest';
import type { FilterCondition } from '../shared/types';
import { compileMongoFilter, compileSqlFilter } from '../server/core/filterCompiler';

describe('compileSqlFilter', () => {
  it('compiles all core operators for sqlite with parameterized bindings', () => {
    const conds: FilterCondition[] = [
      { id: '1', enabled: true, logic: 'AND', field: 'status', operator: '=', value: 'active' },
      { id: '2', enabled: true, logic: 'AND', field: 'price', operator: 'between', value: '10', value2: '500' },
      { id: '3', enabled: true, logic: 'OR', field: 'name', operator: 'contains', value: 'Pro_100%' },
      { id: '4', enabled: true, logic: 'AND', field: 'category_id', operator: 'in', value: '1, 2, 5' },
      { id: '5', enabled: true, logic: 'AND', field: 'deleted_at', operator: 'is_null' },
      { id: '6', enabled: true, logic: 'AND', field: 'city', operator: 'is_not_empty' },
      { id: '7', enabled: false, logic: 'AND', field: 'ignored', operator: '=', value: 'skip' },
    ];

    const res = compileSqlFilter('sqlite', conds, [
      { field: 'price', direction: 'DESC' },
      { field: 'id', direction: 'ASC' },
    ]);

    expect(res.whereSql).toContain('"status" = ?');
    expect(res.whereSql).toContain('"price" BETWEEN ? AND ?');
    expect(res.whereSql).toContain('"name" LIKE ? ESCAPE \'!\'');
    expect(res.whereSql).toContain('"category_id" IN (?, ?, ?)');
    expect(res.whereSql).toContain('"deleted_at" IS NULL');
    expect(res.whereSql).toContain('("city" IS NOT NULL AND "city" <> \'\')');
    expect(res.whereSql).not.toContain('ignored');
    expect(res.params).toEqual(['active', 10, 500, '%Pro!_100!%%', 1, 2, 5]);
    expect(res.orderBySql).toBe('ORDER BY "price" DESC, "id" ASC');
    expect(res.previewWhereSql).toContain("'active'");
    expect(res.previewWhereSql).toContain('10 AND 500');
  });

  it('uses dialect-specific placeholders and quoting across mysql, postgres, mssql, oracle', () => {
    const conds: FilterCondition[] = [
      { id: '1', enabled: true, logic: 'AND', field: 'title', operator: 'starts_with', value: 'Dev' },
      { id: '2', enabled: true, logic: 'AND', field: 'score', operator: '>=', value: '90' },
    ];

    const pg = compileSqlFilter('postgres', conds);
    expect(pg.whereSql).toBe('WHERE "title" ILIKE $1 ESCAPE \'!\' AND "score" >= $2');
    expect(pg.params).toEqual(['Dev%', 90]);

    const my = compileSqlFilter('mysql', conds);
    expect(my.whereSql).toBe('WHERE `title` LIKE ? ESCAPE \'!\' AND `score` >= ?');

    const ms = compileSqlFilter('mssql', conds);
    expect(ms.whereSql).toBe('WHERE [title] LIKE @p1 ESCAPE \'!\' AND [score] >= @p2');

    const ora = compileSqlFilter('oracle', [
      { id: '1', enabled: true, logic: 'AND', field: 'note', operator: 'is_empty' },
    ]);
    expect(ora.whereSql).toBe('WHERE "note" IS NULL');
  });

  it('supports parenthesis grouping and balances unclosed parens', () => {
    const conds: FilterCondition[] = [
      { id: '1', enabled: true, logic: 'AND', openParens: 1, field: 'a', operator: '=', value: '1' },
      { id: '2', enabled: true, logic: 'OR', closeParens: 1, field: 'b', operator: '=', value: '2' },
      { id: '3', enabled: true, logic: 'AND', field: 'c', operator: '!=', value: '3' },
    ];
    const res = compileSqlFilter('sqlite', conds);
    expect(res.previewWhereSql).toBe('WHERE ("a" = 1 OR "b" = 2) AND "c" != 3');
  });
});

describe('compileMongoFilter', () => {
  it('translates Navicat filter wizard conditions to MongoDB query document', () => {
    const doc = compileMongoFilter([
      { id: '1', enabled: true, logic: 'AND', field: 'status', operator: '=', value: 'active' },
      { id: '2', enabled: true, logic: 'AND', field: 'price', operator: 'between', value: '50', value2: '200' },
      { id: '3', enabled: true, logic: 'AND', field: 'name', operator: 'contains', value: 'Pro' },
    ]);
    expect(doc).toEqual({
      $and: [
        { status: 'active' },
        { price: { $gte: 50, $lte: 200 } },
        { name: { $regex: 'Pro', $options: 'i' } },
      ],
    });
  });
});
