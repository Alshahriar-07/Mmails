import mysql from 'mysql2/promise';
import type { RowDataPacket } from 'mysql2';
import pg from 'pg';

const TABLES = [
  'users',
  'sessions',
  'mail_accounts',
  'oauth_credentials',
  'oauth_states',
  'oauth_handoffs',
  'mail_threads',
  'category_rules',
  'mail_messages',
  'message_category_overrides',
  'user_settings',
  'sync_states',
  'saved_items',
  'otp_dismissals',
  'send_attempts',
] as const;

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required for MySQL-to-PostgreSQL migration.`);
  return value;
}

function pgValue(value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date) && !Buffer.isBuffer(value)) {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return JSON.stringify(value);
  return value;
}

async function main(): Promise<void> {
  if (process.argv.includes('--help')) {
    console.log('Copies existing MySQL rows into PostgreSQL. Existing PostgreSQL rows are never overwritten or removed.');
    return;
  }

  const databaseUrl = requireEnv('DATABASE_URL');
  const source = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: requireEnv('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: requireEnv('DB_NAME'),
    timezone: 'Z',
  });
  const databaseSsl = (process.env.DATABASE_SSL ?? 'true').toLowerCase() !== 'false';
  const target = new pg.Pool({
    connectionString: databaseUrl,
    ssl: databaseSsl ? { rejectUnauthorized: true } : false,
  });

  try {
    for (const table of TABLES) {
      const [columnRows] = await source.query<Array<{ Field: string } & RowDataPacket>>(
        `SHOW COLUMNS FROM \`${table}\``,
      );
      if (columnRows.length === 0) throw new Error(`Source table "${table}" has no readable columns.`);
      const columns = columnRows.map((row) => row.Field);
      let offset = 0;
      let copied = 0;

      while (true) {
        const [rows] = await source.query<Array<Record<string, unknown> & RowDataPacket>>(
          `SELECT * FROM \`${table}\` LIMIT ? OFFSET ?`,
          [500, offset],
        );
        if (rows.length === 0) break;

        const client = await target.connect();
        try {
          await client.query('BEGIN');
          for (const row of rows) {
            const presentColumns = columns.filter((column) => Object.prototype.hasOwnProperty.call(row, column));
            if (presentColumns.length === 0) continue;
            const values = presentColumns.map((column) => pgValue(row[column]));
            const placeholders = presentColumns.map((_column, index) => `$${index + 1}`).join(', ');
            const quotedColumns = presentColumns.map((column) => `"${column.replace(/"/g, '""')}"`).join(', ');
            await client.query(
              `INSERT INTO "${table}" (${quotedColumns}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
              values,
            );
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }

        copied += rows.length;
        offset += rows.length;
      }
      console.log(`copied ${table}: ${copied} source rows (existing target rows left unchanged)`);
    }
  } finally {
    await source.end();
    await target.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Migration failed.');
  process.exit(1);
});
