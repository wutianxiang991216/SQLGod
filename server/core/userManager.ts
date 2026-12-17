import { isDmEngine, isMysqlFamily, isOracleFamily, isPostgresFamily } from '../../shared/engines';
import type { DatabaseEngine, DbUserInfo } from '../../shared/types';
import type { DatabaseDriver } from '../drivers/types';
import { escapeSqlString, quoteIdent } from './dialect';

export interface UserActionPayload {
  username: string;
  host?: string;
  password?: string;
  privileges?: string[];
  database?: string;
}

export async function listDbUsers(
  driver: DatabaseDriver
): Promise<{ supported: boolean; note?: string; users: DbUserInfo[] }> {
  const engine = driver.engine;

  if (engine === 'sqlite') {
    return {
      supported: false,
      note: 'SQLite 为单文件嵌入式数据库，权限由操作系统文件访问控制管理。',
      users: [
        {
          username: 'local_file_owner',
          host: 'localhost',
          roles: ['ALL PRIVILEGES (OS File Access)'],
          isSuperuser: true,
          privileges: ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'DDL', 'PRAGMA'],
        },
      ],
    };
  }

  if (isMysqlFamily(engine)) {
    const res = await driver.executeSql(
      'mysql',
      `SELECT User AS username, Host AS host,
              IF(Super_priv='Y', 1, 0) AS is_super,
              IF(account_locked='Y', 1, 0) AS locked
       FROM mysql.user ORDER BY User, Host`
    );
    const users: DbUserInfo[] = (res[0]?.rows || []).map((r) => ({
      username: String(r.username),
      host: String(r.host || '%'),
      roles: Number(r.is_super) === 1 ? ['DBA / SUPER'] : ['STANDARD'],
      isSuperuser: Number(r.is_super) === 1,
      locked: Number(r.locked) === 1,
      privileges: Number(r.is_super) === 1 ? ['ALL PRIVILEGES'] : ['USAGE'],
    }));
    return { supported: true, users };
  }

  if (isPostgresFamily(engine)) {
    const res = await driver.executeSql(
      'postgres',
      `SELECT rolname AS username, rolsuper AS is_super, NOT rolcanlogin AS locked
       FROM pg_roles WHERE rolname NOT LIKE 'pg_%' ORDER BY rolname`
    );
    const users: DbUserInfo[] = (res[0]?.rows || []).map((r) => ({
      username: String(r.username),
      host: '*',
      roles: r.is_super ? ['SUPERUSER'] : ['ROLE'],
      isSuperuser: Boolean(r.is_super),
      locked: Boolean(r.locked),
      privileges: r.is_super ? ['SUPERUSER', 'CREATEDB'] : ['LOGIN'],
    }));
    return { supported: true, users };
  }

  if (engine === 'mssql') {
    const res = await driver.executeSql(
      'master',
      `SELECT name AS username, is_disabled AS locked FROM sys.server_principals WHERE type IN ('S','U') ORDER BY name`
    );
    const users: DbUserInfo[] = (res[0]?.rows || []).map((r) => ({
      username: String(r.username),
      host: '*',
      roles: ['SERVER PRINCIPAL'],
      locked: Boolean(r.locked),
      privileges: ['CONNECT SQL'],
    }));
    return { supported: true, users };
  }

  if (isOracleFamily(engine) || isDmEngine(engine)) {
    const res = await driver.executeSql(
      isDmEngine(engine) ? 'SYSDBA' : 'SYSTEM',
      `SELECT USERNAME AS username, ACCOUNT_STATUS AS status FROM ALL_USERS ORDER BY USERNAME`
    );
    const roleLabel = isDmEngine(engine) ? 'DM USER' : 'ORACLE USER';
    const users: DbUserInfo[] = (res[0]?.rows || []).map((r) => ({
      username: String(r.username ?? r.USERNAME ?? ''),
      roles: [roleLabel],
      locked: String(r.status ?? r.STATUS ?? '').includes('LOCKED'),
      privileges: ['CONNECT'],
    }));
    return { supported: true, users };
  }

  return {
    supported: false,
    note: `${engine} 引擎暂请通过命令行或控制台管理用户。`,
    users: [],
  };
}

export function previewUserSql(
  engine: DatabaseEngine,
  action: 'create' | 'grant' | 'drop',
  payload: UserActionPayload
): string[] {
  const user = payload.username.trim();
  const host = payload.host?.trim() || '%';
  const db = payload.database?.trim() || '*';
  const privs = (payload.privileges && payload.privileges.length > 0
    ? payload.privileges
    : ['SELECT', 'INSERT', 'UPDATE']
  ).join(', ');

  if (isMysqlFamily(engine)) {
    const target = `${escapeSqlString(engine, user)}@${escapeSqlString(engine, host)}`;
    if (action === 'create') {
      const stmts = [
        `CREATE USER ${target} IDENTIFIED BY ${escapeSqlString(engine, payload.password || '')};`,
      ];
      if (payload.privileges && payload.privileges.length > 0) {
        const scope = db === '*' ? '*.*' : `${quoteIdent(engine, db)}.*`;
        stmts.push(`GRANT ${privs} ON ${scope} TO ${target};`);
        stmts.push('FLUSH PRIVILEGES;');
      }
      return stmts;
    }
    if (action === 'grant') {
      const scope = db === '*' ? '*.*' : `${quoteIdent(engine, db)}.*`;
      return [`GRANT ${privs} ON ${scope} TO ${target};`, 'FLUSH PRIVILEGES;'];
    }
    return [`DROP USER IF EXISTS ${target};`, 'FLUSH PRIVILEGES;'];
  }

  if (isPostgresFamily(engine)) {
    const qUser = quoteIdent(engine, user);
    if (action === 'create') {
      return [
        `CREATE ROLE ${qUser} WITH LOGIN PASSWORD ${escapeSqlString(engine, payload.password || '')};`,
      ];
    }
    if (action === 'grant') {
      const qDb = quoteIdent(engine, db === '*' ? 'postgres' : db);
      return [`GRANT ALL PRIVILEGES ON DATABASE ${qDb} TO ${qUser};`];
    }
    return [`DROP ROLE IF EXISTS ${qUser};`];
  }

  if (engine === 'mssql') {
    const qUser = quoteIdent('mssql', user);
    if (action === 'create') {
      return [
        `CREATE LOGIN ${qUser} WITH PASSWORD = ${escapeSqlString('mssql', payload.password || '')};`,
      ];
    }
    if (action === 'drop') {
      return [`DROP LOGIN ${qUser};`];
    }
  }

  if (isOracleFamily(engine) || isDmEngine(engine)) {
    const qUser = quoteIdent(engine, user);
    if (action === 'create') {
      return [
        `CREATE USER ${qUser} IDENTIFIED BY ${escapeSqlString(engine, payload.password || '')};`,
      ];
    }
    if (action === 'grant') {
      return [`GRANT ${privs} TO ${qUser};`];
    }
    if (action === 'drop') {
      return [`DROP USER ${qUser} CASCADE;`];
    }
  }

  return [`-- ${engine} 用户操作 ${action}: ${user}`];
}

export async function applyUserChange(
  driver: DatabaseDriver,
  action: 'create' | 'grant' | 'drop',
  payload: UserActionPayload
): Promise<{ statements: string[] }> {
  if (
    driver.engine === 'sqlite' ||
    driver.engine === 'mongodb' ||
    driver.engine === 'redis' ||
    driver.engine === 'elasticsearch'
  ) {
    throw new Error(`${driver.engine} 不支持 SQL 用户授权语句`);
  }
  const statements = previewUserSql(driver.engine, action, payload);
  const sysDb = isMysqlFamily(driver.engine)
    ? 'mysql'
    : isPostgresFamily(driver.engine)
      ? 'postgres'
      : isDmEngine(driver.engine)
        ? 'SYSDBA'
        : isOracleFamily(driver.engine)
          ? 'SYSTEM'
          : 'master';
  for (const s of statements) {
    const res = await driver.executeSql(sysDb, s);
    const err = res.find((r) => r.error)?.error;
    if (err) throw new Error(err);
  }
  return { statements };
}
