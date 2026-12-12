export type DbDialect = 'mysql' | 'postgres';

export function preparePostgresSql(sql: string): string {
  let index = 0;
  let prepared = sql
    .replace(/NOW\s*\(\s*3\s*\)/gi, 'CURRENT_TIMESTAMP')
    .replace(/NOW\s*\(\s*\)/gi, 'CURRENT_TIMESTAMP');

  prepared = prepared.replace(
    /INTERVAL\s+\?\s+(SECOND|MINUTE|HOUR)|\?/gi,
    (match, unit: string | undefined) => {
      index += 1;
      if (unit) {
        const interval = unit.toLowerCase();
        return `($${index} * INTERVAL '1 ${interval}')`;
      }
      return `$${index}`;
    },
  );

  prepared = prepared.replace(/IF\s*\(([^,]+),([^,]+),([^)]*)\)/gi, (_match, condition, ifTrue, ifFalse) =>
    `CASE WHEN ${condition.trim()} THEN ${ifTrue.trim()} ELSE ${ifFalse.trim()} END`,
  );
  prepared = prepared.replace(/VALUES\s*\(\s*([a-zA-Z0_][a-zA-Z0-9_]*)\s*\)/gi, (_match, column) => `EXCLUDED.${column}`);

  if (/ON\s+DUPLICATE\s+KEY\s+UPDATE/i.test(prepared)) {
    const tableMatch = prepared.match(/INSERT\s+INTO\s+([a-zA-Z0_][a-zA-Z0-9_]*)/i);
    const table = tableMatch?.[1]?.toLowerCase();
    const conflictTargets: Record<string, string> = {
      oauth_credentials: 'account_id',
      sync_states: 'account_id',
      mail_threads: 'account_id, gmail_thread_id',
      otp_dismissals: 'account_id, gmail_message_id',
      send_attempts: 'account_id, idempotency_key',
      saved_items: 'account_id, gmail_message_id',
      message_category_overrides: 'account_id, thread_id, scope_message_id',
    };
    const target = table ? conflictTargets[table] : null;
    if (!target) {
      throw new Error(`PostgreSQL upsert target is not configured for table "${table ?? 'unknown'}"`);
    }
    prepared = prepared.replace(
      /ON\s+DUPLICATE\s+KEY\s+UPDATE/gi,
      `ON CONFLICT (${target}) DO UPDATE SET`,
    );
  }

  if (/^\s*INSERT\s+IGNORE\s+INTO/i.test(prepared)) {
    prepared = prepared.replace(/INSERT\s+IGNORE\s+INTO/i, 'INSERT INTO');
    prepared = `${prepared.replace(/;\s*$/, '')} ON CONFLICT DO NOTHING`;
  }

  return prepared.trim();
}

export function prepareSql(sql: string, dialect: DbDialect): string {
  return dialect === 'postgres' ? preparePostgresSql(sql) : sql;
}
