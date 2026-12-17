import { describe, expect, it } from 'vitest';
import { formatRowsForCopy } from '../src/utils/gridTools';
import {
  compressSql,
  convertSelectionToInList,
  convertSqlToCodeString,
  extractStatementAtOffset,
  stripSqlComments,
  uppercaseSqlKeywords,
} from '../src/utils/sqlEditorTools';

describe('sqlEditorTools', () => {
  it('extracts the statement covering cursor offset while respecting strings and comments', () => {
    const sql =
      "-- leading note;\nSELECT * FROM users WHERE note = 'a;b';\nSELECT * FROM orders /* keep;semi */ LIMIT 5;\n  ";

    // Cursor inside first statement
    const first = extractStatementAtOffset(sql, 22);
    expect(first?.text).toBe("SELECT * FROM users WHERE note = 'a;b'");

    // Cursor before first executable statement (inside leading comment)
    const before = extractStatementAtOffset(sql, 4);
    expect(before?.text).toBe("SELECT * FROM users WHERE note = 'a;b'");

    // Cursor right on / after trailing semicolon of statement 1
    const semiIdx = sql.indexOf("';") + 1;
    expect(extractStatementAtOffset(sql, semiIdx)?.text).toBe(
      "SELECT * FROM users WHERE note = 'a;b'"
    );
    expect(extractStatementAtOffset(sql, semiIdx + 1)?.text).toBe(
      "SELECT * FROM users WHERE note = 'a;b'"
    );

    // Cursor inside second statement (including inside /* keep;semi */)
    const secondOffset = sql.indexOf('keep;semi') + 2;
    expect(extractStatementAtOffset(sql, secondOffset)?.text).toBe(
      'SELECT * FROM orders /* keep;semi */ LIMIT 5'
    );

    // Cursor in trailing whitespace at end of file falls back to last statement
    expect(extractStatementAtOffset(sql, sql.length)?.text).toBe(
      'SELECT * FROM orders /* keep;semi */ LIMIT 5'
    );

    // Comment-only SQL returns null
    expect(extractStatementAtOffset('-- comment\n/* block */', 5)).toBeNull();
  });

  it('compresses SQL without altering string literals', () => {
    const sql = `
      -- fetch items
      SELECT  id ,  'hello   world; keep' , ( a + 1 )
      /* inline note */
      FROM  products
      WHERE  status = "active   mode" ;
    `;
    expect(compressSql(sql)).toBe(
      `SELECT id, 'hello   world; keep', (a + 1) FROM products WHERE status = "active   mode";`
    );
  });

  it('strips comments cleanly without removing quoted -- or /* tokens', () => {
    const sql = [
      '-- header comment',
      'SELECT id, -- col note',
      "  '-- literal comment',",
      '  /* block',
      '     note */',
      '  name',
      'FROM users;',
    ].join('\n');
    expect(stripSqlComments(sql)).toBe(
      ['SELECT id,', "  '-- literal comment',", '  name', 'FROM users;'].join('\n')
    );
  });

  it('uppercases only SQL keywords outside literals, comments, and dot-members', () => {
    const sql =
      "select u.id, u.default, 'select from where' as note from users u left join orders o on u.id = o.user_id -- and or";
    expect(uppercaseSqlKeywords(sql)).toBe(
      "SELECT u.id, u.default, 'select from where' AS note FROM users u LEFT JOIN orders o ON u.id = o.user_id -- and or"
    );
  });

  it('converts mixed delimiter selections into deduplicated IN (...) lists', () => {
    expect(convertSelectionToInList('101\n102, 101\t103')).toBe('IN (101, 102, 103)');
    expect(convertSelectionToInList("'alice'\n\"bob\", 'alice'\tcarol's")).toBe(
      "IN ('alice', 'bob', 'carol''s')"
    );
    expect(convertSelectionToInList('  \n\t  ')).toBe('');
  });

  it('formats SQL as Java and JS/TS strings with proper escaping', () => {
    const sample = 'SELECT "name"\nFROM users WHERE path = \'a\\b\'';
    expect(convertSqlToCodeString(sample, 'java')).toBe(
      'String sql = "SELECT \\"name\\"" +\n    "FROM users WHERE path = \'a\\\\b\'";'
    );
    expect(convertSqlToCodeString('SELECT `${id}` FROM `users`', 'js')).toBe(
      'const sql = `SELECT \\`\\${id}\\` FROM \\`users\\``;'
    );
  });

  it('formats result rows as TSV, TSV without header, and UPDATE SQL', () => {
    const opts = {
      tableName: 'orders',
      columns: ['id', 'status', 'total'],
      rows: [
        { id: 1, status: 'paid\tok', total: 99.5 },
        { id: 2, status: null, total: 10 },
      ],
    };

    expect(formatRowsForCopy('tsv', opts)).toBe(
      'id\tstatus\ttotal\n1\tpaid ok\t99.5\n2\t\t10'
    );
    expect(formatRowsForCopy('tsv_no_header', opts)).toBe(
      '1\tpaid ok\t99.5\n2\t\t10'
    );
    expect(formatRowsForCopy('update_sql', opts)).toBe(
      `UPDATE "orders" SET "status" = 'paid\tok', "total" = 99.5 WHERE "id" = 1;\nUPDATE "orders" SET "status" = NULL, "total" = 10 WHERE "id" = 2;`
    );
  });
});
