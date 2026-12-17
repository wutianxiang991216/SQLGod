import type {
  ColumnInfo,
  EntityCodeLang,
  EntityCodeResponse,
  TableStructure,
} from '../../shared/types';

function toPascalCase(name: string): string {
  return name
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .split('_')
    .filter(Boolean)
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
    .join('') || 'Entity';
}

function toCamelCase(name: string): string {
  const pascal = toPascalCase(name);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

type CanonicalKind =
  | 'bigint'
  | 'int'
  | 'decimal'
  | 'float'
  | 'bool'
  | 'datetime'
  | 'json'
  | 'binary'
  | 'string';

function classifySqlType(col: ColumnInfo): CanonicalKind {
  const t = `${col.rawType || ''} ${col.type || ''}`.toUpperCase();
  if (/\bBOOL(EAN)?\b|\bBIT\b|TINYINT\s*\(\s*1\s*\)/.test(t)) return 'bool';
  if (/BIGINT|INT8/.test(t)) return 'bigint';
  if (/INT|SERIAL|SMALLINT|TINYINT|MEDIUMINT/.test(t)) return 'int';
  if (/DECIMAL|NUMERIC|MONEY/.test(t)) return 'decimal';
  if (/FLOAT|DOUBLE|REAL|NUMBER/.test(t)) return 'float';
  if (/DATETIME|TIMESTAMP|DATE|TIME/.test(t)) return 'datetime';
  if (/JSONB?/.test(t)) return 'json';
  if (/BLOB|BYTEA|BINARY|VARBINARY/.test(t)) return 'binary';
  return 'string';
}

function mapTsType(kind: CanonicalKind): string {
  switch (kind) {
    case 'bigint':
    case 'int':
    case 'float':
    case 'decimal':
      return 'number';
    case 'bool':
      return 'boolean';
    case 'json':
      return 'Record<string, unknown>';
    case 'binary':
      return 'Uint8Array';
    default:
      return 'string';
  }
}

function mapJavaType(kind: CanonicalKind): string {
  switch (kind) {
    case 'bigint':
      return 'Long';
    case 'int':
      return 'Integer';
    case 'decimal':
      return 'BigDecimal';
    case 'float':
      return 'Double';
    case 'bool':
      return 'Boolean';
    case 'datetime':
      return 'LocalDateTime';
    case 'binary':
      return 'byte[]';
    default:
      return 'String';
  }
}

function mapGoType(kind: CanonicalKind, nullable: boolean): string {
  let base: string;
  switch (kind) {
    case 'bigint':
      base = 'int64';
      break;
    case 'int':
      base = 'int';
      break;
    case 'decimal':
    case 'float':
      base = 'float64';
      break;
    case 'bool':
      base = 'bool';
      break;
    case 'datetime':
      base = 'time.Time';
      break;
    case 'binary':
      return '[]byte';
    default:
      base = 'string';
  }
  return nullable ? `*${base}` : base;
}

function mapPythonType(kind: CanonicalKind): string {
  switch (kind) {
    case 'bigint':
    case 'int':
      return 'int';
    case 'decimal':
    case 'float':
      return 'float';
    case 'bool':
      return 'bool';
    case 'datetime':
      return 'datetime';
    case 'json':
      return 'dict[str, Any]';
    case 'binary':
      return 'bytes';
    default:
      return 'str';
  }
}

function mapPrismaType(kind: CanonicalKind): string {
  switch (kind) {
    case 'bigint':
      return 'BigInt';
    case 'int':
      return 'Int';
    case 'decimal':
      return 'Decimal';
    case 'float':
      return 'Float';
    case 'bool':
      return 'Boolean';
    case 'datetime':
      return 'DateTime';
    case 'json':
      return 'Json';
    case 'binary':
      return 'Bytes';
    default:
      return 'String';
  }
}

export function generateEntityCode(
  structure: TableStructure,
  lang: EntityCodeLang,
  opts?: { camelCase?: boolean; packageName?: string; includeComments?: boolean }
): EntityCodeResponse {
  const camelCase = opts?.camelCase !== false;
  const includeComments = opts?.includeComments !== false;
  const className = toPascalCase(structure.tableName);
  const cols = structure.columns || [];

  const fieldNameFor = (colName: string) =>
    camelCase ? toCamelCase(colName) : colName;

  if (lang === 'typescript') {
    const lines: string[] = [];
    if (includeComments && structure.comment) {
      lines.push(`/** ${structure.comment} (Table: ${structure.tableName}) */`);
    }
    lines.push(`export interface ${className} {`);
    for (const c of cols) {
      const tsType = mapTsType(classifySqlType(c));
      const fName = fieldNameFor(c.name);
      if (includeComments && (c.comment || c.primaryKey)) {
        const notes = [c.primaryKey ? 'PK' : '', c.comment || ''].filter(Boolean).join(' · ');
        lines.push(`  /** ${notes} */`);
      }
      lines.push(`  ${fName}${c.nullable ? '?' : ''}: ${tsType}${c.nullable ? ' | null' : ''};`);
    }
    lines.push('}');
    return {
      filename: `${className}.ts`,
      lang,
      code: lines.join('\n'),
      tableName: structure.tableName,
    };
  }

  if (lang === 'java') {
    const pkg = (opts?.packageName || 'com.example.domain').trim() || 'com.example.domain';
    const kinds = cols.map(classifySqlType);
    const imports: string[] = [];
    if (kinds.includes('decimal')) imports.push('import java.math.BigDecimal;');
    if (kinds.includes('datetime')) imports.push('import java.time.LocalDateTime;');

    const lines: string[] = [`package ${pkg};`, ''];
    if (imports.length > 0) {
      lines.push(...imports, '');
    }
    if (includeComments && structure.comment) {
      lines.push(`/**`, ` * ${structure.comment} (${structure.tableName})`, ` */`);
    }
    lines.push(`public class ${className} {`);
    for (const c of cols) {
      const javaType = mapJavaType(classifySqlType(c));
      const fName = fieldNameFor(c.name);
      if (includeComments && (c.comment || c.primaryKey)) {
        lines.push(`    /** ${[c.primaryKey ? 'Primary Key' : '', c.comment || ''].filter(Boolean).join(' - ')} */`);
      }
      lines.push(`    private ${javaType} ${fName};`);
    }
    lines.push('}');
    return {
      filename: `${className}.java`,
      lang,
      code: lines.join('\n'),
      tableName: structure.tableName,
    };
  }

  if (lang === 'go') {
    const kinds = cols.map(classifySqlType);
    const needsTime = kinds.includes('datetime');
    const lines: string[] = ['package model', ''];
    if (needsTime) {
      lines.push('import "time"', '');
    }
    if (includeComments && structure.comment) {
      lines.push(`// ${className} ${structure.comment} (table: ${structure.tableName})`);
    }
    lines.push(`type ${className} struct {`);
    for (const c of cols) {
      const goField = toPascalCase(c.name);
      const goType = mapGoType(classifySqlType(c), c.nullable);
      const jsonKey = fieldNameFor(c.name);
      const pkTag = c.primaryKey ? ';primaryKey' : '';
      const commentSuffix = includeComments && c.comment ? ` // ${c.comment}` : '';
      lines.push(
        `\t${goField} ${goType} \`json:"${jsonKey}" db:"${c.name}" gorm:"column:${c.name}${pkTag}"\`${commentSuffix}`
      );
    }
    lines.push('}');
    return {
      filename: `${structure.tableName.toLowerCase()}.go`,
      lang,
      code: lines.join('\n'),
      tableName: structure.tableName,
    };
  }

  if (lang === 'python') {
    const kinds = cols.map(classifySqlType);
    const lines: string[] = ['from dataclasses import dataclass'];
    const typingImports: string[] = [];
    if (cols.some((c) => c.nullable)) typingImports.push('Optional');
    if (kinds.includes('json')) typingImports.push('Any');
    if (typingImports.length > 0) lines.push(`from typing import ${typingImports.join(', ')}`);
    if (kinds.includes('datetime')) lines.push('from datetime import datetime');
    lines.push('', '@dataclass', `class ${className}:`);
    if (includeComments && structure.comment) {
      lines.push(`    """${structure.comment} (${structure.tableName})"""`);
    }
    if (cols.length === 0) {
      lines.push('    pass');
    } else {
      for (const c of cols) {
        const pyType = mapPythonType(classifySqlType(c));
        const fName = camelCase ? toCamelCase(c.name) : c.name;
        const wrapped = c.nullable ? `Optional[${pyType}] = None` : pyType;
        const suffix = includeComments && c.comment ? `  # ${c.comment}` : '';
        lines.push(`    ${fName}: ${wrapped}${suffix}`);
      }
    }
    return {
      filename: `${structure.tableName.toLowerCase()}.py`,
      lang,
      code: lines.join('\n'),
      tableName: structure.tableName,
    };
  }

  // prisma
  const lines: string[] = [];
  if (includeComments && structure.comment) {
    lines.push(`/// ${structure.comment}`);
  }
  lines.push(`model ${className} {`);
  for (const c of cols) {
    const pType = mapPrismaType(classifySqlType(c));
    const fName = fieldNameFor(c.name);
    const attrs: string[] = [];
    if (c.primaryKey) attrs.push('@id');
    if (c.autoIncrement) attrs.push('@default(autoincrement())');
    if (fName !== c.name) attrs.push(`@map("${c.name}")`);
    const suffix = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
    const commentSuffix = includeComments && c.comment ? ` // ${c.comment}` : '';
    lines.push(`  ${fName} ${pType}${c.nullable ? '?' : ''}${suffix}${commentSuffix}`);
  }
  if (className !== structure.tableName) {
    lines.push('');
    lines.push(`  @@map("${structure.tableName}")`);
  }
  lines.push('}');
  return {
    filename: `${className}.prisma`,
    lang,
    code: lines.join('\n'),
    tableName: structure.tableName,
  };
}
