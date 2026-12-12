import mysql from 'mysql2/promise';
import { Pool as PgPool, type PoolClient as PgPoolClient } from 'pg';
import { config } from '../config/env';
import { prepareSql, type DbDialect } from './dialect';

export interface ExecuteResult {
  affectedRows: number;
  insertId?: number | string;
}

export interface TransactionConnection {
  query<T>(sql: string, params?: unknown[]): Promise<[T, unknown]>;
  execute(sql: string, params?: unknown[]): Promise<ExecuteResult>;
}

export interface AdvisoryLock {
  acquired: boolean;
  release: () => Promise<void>;
}

let mysqlPool: mysql.Pool | null = null;
let pgPool: PgPool | null = null;

export function getDialect(): DbDialect {
  return config.dbDialect;
}

export function getPool(): mysql.Pool | PgPool {
  if (getDialect() === 'postgres') {
    if (!pgPool) {
      pgPool = new PgPool({
        connectionString: config.databaseUrl,
        ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
        max: config.db.connectionLimit,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      });
    }
    return pgPool;
  }
  if (!mysqlPool) {
    mysqlPool = mysql.createPool({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      database: config.db.database,
      waitForConnections: true,
      connectionLimit: config.db.connectionLimit,
      queueLimit: 0,
      charset: 'utf8mb4_general_ci',
      timezone: 'Z',
      dateStrings: false,
      supportBigNumbers: true,
    });
  }
  return mysqlPool;
}

export async function query<T>(
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (getDialect() === 'postgres') {
    const result = await (getPool() as PgPool).query(prepareSql(sql, 'postgres'), params);
    return result.rows as T[];
  }
  const [rows] = await (getPool() as mysql.Pool).query<mysql.RowDataPacket[]>(sql, params as never);
  return rows as unknown as T[];
}

export async function queryOne<T extends mysql.RowDataPacket>(
  sql: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: unknown[] = []): Promise<ExecuteResult> {
  if (getDialect() === 'postgres') {
    const result = await (getPool() as PgPool).query(prepareSql(sql, 'postgres'), params);
    return { affectedRows: result.rowCount ?? 0 };
  }
  const [result] = await (getPool() as mysql.Pool).execute(sql, params as never);
  const header = result as mysql.ResultSetHeader;
  return { affectedRows: header.affectedRows, insertId: header.insertId };
}

export async function withTransaction<T>(fn: (conn: TransactionConnection) => Promise<T>): Promise<T> {
  if (getDialect() === 'postgres') {
    const client = await (getPool() as PgPool).connect();
    try {
      await client.query('BEGIN');
      const adapter: TransactionConnection = {
        query: async <T>(sql: string, params: unknown[] = []) => {
          const result = await client.query(prepareSql(sql, 'postgres'), params);
          return [result.rows as T, result] as [T, unknown];
        },
        execute: async (sql: string, params: unknown[] = []) => {
          const result = await client.query(prepareSql(sql, 'postgres'), params);
          return { affectedRows: result.rowCount ?? 0 };
        },
      };
      const result = await fn(adapter);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  const conn = await (getPool() as mysql.Pool).getConnection();
  const adapter: TransactionConnection = {
    query: async <T>(sql: string, params: unknown[] = []) =>
      (await conn.query(sql, params as never)) as unknown as [T, unknown],
    execute: async (sql: string, params: unknown[] = []) => {
      const [result] = await conn.execute(sql, params as never);
      const header = result as mysql.ResultSetHeader;
      return { affectedRows: header.affectedRows, insertId: header.insertId };
    },
  };
  try {
    await conn.beginTransaction();
    const result = await fn(adapter);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

export async function pingDatabase(): Promise<void> {
  if (getDialect() === 'postgres') {
    await (getPool() as PgPool).query('SELECT 1');
  } else {
    const conn = await (getPool() as mysql.Pool).getConnection();
    try {
      await conn.ping();
    } finally {
      conn.release();
    }
  }
}

export async function tryAdvisoryLock(key: string): Promise<AdvisoryLock> {
  if (getDialect() !== 'postgres') {
    return { acquired: true, release: async () => undefined };
  }
  const client = await (getPool() as PgPool).connect();
  try {
    const result = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock(hashtext($1)) AS acquired',
      [key],
    );
    if (!result.rows[0]?.acquired) {
      client.release();
      return { acquired: false, release: async () => undefined };
    }
    let released = false;
    return {
      acquired: true,
      release: async () => {
        if (released) return;
        released = true;
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [key]);
        client.release();
      },
    };
  } catch (error) {
    client.release();
    throw error;
  }
}

export async function closePool(): Promise<void> {
  if (mysqlPool) {
    await mysqlPool.end();
    mysqlPool = null;
  }
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
}

/** Parse a JSON column that may be null or already parsed. */
export function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  return value as T;
}
