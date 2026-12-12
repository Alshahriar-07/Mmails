import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import pg from 'pg';
import { config } from '../config/env';

const MIGRATIONS_DIR = path.resolve(__dirname, '../../migrations');

async function runPostgresMigrations(): Promise<void> {
  if (!config.databaseUrl) throw new Error('DATABASE_URL is required for PostgreSQL migrations.');
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: true } : false,
    max: 1,
    connectionTimeoutMillis: 10_000,
  });
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1))', ['mmails_migrate']);
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const appliedResult = await client.query<{ name: string }>('SELECT name FROM schema_migrations');
    const applied = new Set(appliedResult.rows.map((row) => String(row.name)));
    const migrationDir = path.join(MIGRATIONS_DIR, 'postgres');
    const files = fs.existsSync(migrationDir)
      ? fs.readdirSync(migrationDir).filter((file) => file.endsWith('.sql')).sort()
      : [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(migrationDir, file), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`✓ applied ${file}`);
      } catch (error) {
        await client.query('ROLLBACK');
        console.error(`✗ failed ${file}`);
        throw error;
      }
    }
    console.log(`Migrations up to date (${files.length} file${files.length === 1 ? '' : 's'}).`);
  } finally {
    await client.query('SELECT pg_advisory_unlock(hashtext($1))', ['mmails_migrate']).catch(() => undefined);
    client.release();
    await pool.end();
  }
}

async function ensureDatabase(): Promise<void> {
  const admin = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    timezone: 'Z',
  });
  try {
    await admin.query(
      `CREATE DATABASE IF NOT EXISTS \`${config.db.database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    );
  } finally {
    await admin.end();
  }
}

export async function runMigrations(): Promise<void> {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error(`Migrations directory not found at ${MIGRATIONS_DIR}`);
  }

  if (config.dbDialect === 'postgres') {
    await runPostgresMigrations();
    return;
  }

  await ensureDatabase();

  const connection = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    multipleStatements: true,
    timezone: 'Z',
  });

  try {
    // Prevent two API instances from migrating simultaneously.
    const [lockRows] = await connection.query<mysql.RowDataPacket[]>(
      'SELECT GET_LOCK(?, 30) AS acquired',
      [`mmails_migrate_${config.db.database}`],
    );
    if (Number(lockRows[0]?.acquired) !== 1) {
      throw new Error('Could not acquire migration lock (another migration is running?)');
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name VARCHAR(255) NOT NULL PRIMARY KEY,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [appliedRows] = await connection.query<mysql.RowDataPacket[]>('SELECT name FROM schema_migrations');
    const applied = new Set(appliedRows.map((row) => String(row.name)));

    const files = fs
      .readdirSync(MIGRATIONS_DIR)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      try {
        await connection.query(sql);
        await connection.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
        console.log(`✓ applied ${file}`);
      } catch (error) {
        console.error(`✗ failed ${file}`);
        throw error;
      }
    }

    console.log(`Migrations up to date (${files.length} file${files.length === 1 ? '' : 's'}).`);
  } finally {
    await connection.query('SELECT RELEASE_LOCK(?)', [`mmails_migrate_${config.db.database}`]).catch(() => undefined);
    await connection.end();
  }
}

if (require.main === module) {
  runMigrations()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
