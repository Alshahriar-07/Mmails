import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne, withTransaction } from '../db/pool';
import { ApiError } from '../lib/errors';
import type { Category, RuleConditionType, RuleRow } from '../lib/types';
import { categorizeRowToRule, classifyMessage, detectAuthSignals, manualReason } from './classify';

export interface ThreadRow extends RowDataPacket {
  id: string;
  account_id: string;
  gmail_thread_id: string;
  subject: string | null;
  snippet: string | null;
  participant_name: string | null;
  participant_email: string | null;
  last_message_at: Date;
  category: Category;
  category_source: string;
  category_reason: string | null;
}

export interface OverrideRow extends RowDataPacket {
  id: string;
  account_id: string;
  thread_id: string;
  scope_message_id: string;
  category: Category;
  previous_category: Category | null;
  reason: string | null;
  rule_id: string | null;
  created_at: Date;
}

interface LatestMessageRow extends RowDataPacket {
  gmail_message_id: string;
  from_name: string | null;
  from_email: string | null;
  subject: string | null;
  snippet: string | null;
  label_ids: unknown;
  to_emails: unknown;
  internal_date: Date;
}

interface RuleDbRow extends RowDataPacket {
  id: string;
  name: string;
  enabled: number;
  position: number;
  condition_type: RuleConditionType;
  condition_value: string;
  target_category: Category;
}

export async function loadRules(accountId: string): Promise<RuleRow[]> {
  const rows = await query<RuleDbRow>(
    `SELECT id, name, enabled, position, condition_type, condition_value, target_category
     FROM category_rules WHERE account_id = ? ORDER BY position ASC, created_at ASC`,
    [accountId],
  );
  return rows.map((row) => categorizeRowToRule(row));
}

function parseStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
    } catch {
      return [];
    }
  }
  return [];
}

export async function getThreadForAccount(accountId: string, threadId: string): Promise<ThreadRow> {
  const row = await queryOne<ThreadRow>(
    `SELECT id, account_id, gmail_thread_id, subject, snippet, participant_name, participant_email,
            last_message_at, category, category_source, category_reason
     FROM mail_threads WHERE id = ? AND account_id = ?`,
    [threadId, accountId],
  );
  if (!row) throw ApiError.notFound('That conversation could not be found.');
  return row;
}

export async function getLatestMessage(threadId: string): Promise<LatestMessageRow | null> {
  return queryOne<LatestMessageRow>(
    `SELECT gmail_message_id, from_name, from_email, subject, snippet, label_ids, to_emails, internal_date
     FROM mail_messages WHERE thread_id = ? ORDER BY internal_date DESC LIMIT 1`,
    [threadId],
  );
}

export async function findOverride(
  accountId: string,
  threadId: string,
  scopeMessageId = '',
): Promise<OverrideRow | null> {
  return queryOne<OverrideRow>(
    `SELECT id, account_id, thread_id, scope_message_id, category, previous_category, reason, rule_id, created_at
     FROM message_category_overrides
     WHERE account_id = ? AND thread_id = ? AND scope_message_id = ?`,
    [accountId, threadId, scopeMessageId],
  );
}

async function loadAccountEmail(accountId: string): Promise<string> {
  const row = await queryOne<RowDataPacket & { email: string }>('SELECT email FROM mail_accounts WHERE id = ?', [
    accountId,
  ]);
  return row?.email ?? '';
}

function ruleConditionForScope(
  scope: 'sender' | 'domain',
  fromEmail: string | null,
  fromName: string | null,
): { type: 'sender' | 'domain'; value: string } {
  if (scope === 'domain') {
    const domain = (fromEmail ?? '').split('@')[1] ?? '';
    if (!domain) throw ApiError.badRequest('This conversation has no sender domain to match.');
    return { type: 'domain', value: domain };
  }
  if (fromEmail) return { type: 'sender', value: fromEmail };
  if (fromName) return { type: 'sender', value: fromName };
  throw ApiError.badRequest('This conversation has no sender to match.');
}

export interface MoveInput {
  accountId: string;
  userId: string;
  threadId: string;
  targetCategory: Category;
  scope: 'thread' | 'message' | 'sender' | 'domain';
  gmailMessageId?: string | null;
  createRule?: boolean;
  acknowledgeSecurity?: boolean;
  applyToExistingMail?: boolean;
}

export interface MoveResult {
  threadId: string;
  overrideId: string;
  ruleId: string | null;
  category: Category;
}

/**
 * Manual corrections outrank user rules but not confirmed Auth detection, so a
 * likely security message requires an explicit acknowledgement before leaving Auth.
 */
export async function moveThreadCategory(input: MoveInput): Promise<MoveResult> {
  const thread = await getThreadForAccount(input.accountId, input.threadId);
  const latest = await getLatestMessage(input.threadId);
  const accountEmail = await loadAccountEmail(input.accountId);

  const authSignals = latest
    ? detectAuthSignals({
        accountEmail,
        fromEmail: latest.from_email,
        fromName: latest.from_name,
        subject: latest.subject,
        snippet: latest.snippet,
        labelIds: parseStringArray(latest.label_ids),
      })
    : { isAuth: false, securitySensitive: thread.category === 'auth', reason: null };

  const leavingAuth =
    input.targetCategory !== 'auth' &&
    (thread.category === 'auth' || authSignals.securitySensitive || authSignals.isAuth);

  if (leavingAuth && !input.acknowledgeSecurity) {
    throw new ApiError(
      409,
      'conflict',
      'This looks like a security or verification message. Moving it out of Auth hides it from the OTP experience. Confirm to continue.',
      { details: { securityWarning: true } },
    );
  }

  let ruleId: string | null = null;
  if (input.scope === 'sender' || input.scope === 'domain') {
    const condition = ruleConditionForScope(input.scope, latest?.from_email ?? null, latest?.from_name ?? null);
    ruleId = crypto.randomUUID();
    const maxRow = await queryOne<RowDataPacket & { maxPosition: number | null }>(
      'SELECT MAX(position) AS maxPosition FROM category_rules WHERE account_id = ?',
      [input.accountId],
    );
    const name = `${condition.type === 'domain' ? 'Domain' : 'Sender'} → ${input.targetCategory}: ${condition.value}`;
    await execute(
      `INSERT INTO category_rules
         (id, account_id, user_id, name, enabled, position, condition_type, condition_value, target_category)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [
        ruleId,
        input.accountId,
        input.userId,
        name.slice(0, 120),
        Number(maxRow?.maxPosition ?? -1) + 1,
        condition.type,
        condition.value.slice(0, 320),
        input.targetCategory,
      ],
    );
  } else if (input.createRule) {
    const condition = ruleConditionForScope('sender', latest?.from_email ?? null, latest?.from_name ?? null);
    ruleId = crypto.randomUUID();
    const maxRow = await queryOne<RowDataPacket & { maxPosition: number | null }>(
      'SELECT MAX(position) AS maxPosition FROM category_rules WHERE account_id = ?',
      [input.accountId],
    );
    await execute(
      `INSERT INTO category_rules
         (id, account_id, user_id, name, enabled, position, condition_type, condition_value, target_category)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [
        ruleId,
        input.accountId,
        input.userId,
        `Sender → ${input.targetCategory}: ${condition.value}`.slice(0, 120),
        Number(maxRow?.maxPosition ?? -1) + 1,
        condition.type,
        condition.value.slice(0, 320),
        input.targetCategory,
      ],
    );
  }

  const scopeMessageId = input.scope === 'message' ? input.gmailMessageId ?? '' : '';
  if (input.scope === 'message' && !scopeMessageId) {
    throw ApiError.badRequest('A message must be selected for a message-level move.');
  }

  const overrideId = crypto.randomUUID();
  const reason =
    input.scope === 'sender'
      ? 'You moved mail from this sender manually.'
      : input.scope === 'domain'
        ? 'You moved mail from this sender domain manually.'
        : manualReason(input.targetCategory);

  await withTransaction(async (conn) => {
    await conn.execute(
      `INSERT INTO message_category_overrides
         (id, account_id, thread_id, scope_message_id, category, previous_category, reason, rule_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         category = VALUES(category), reason = VALUES(reason), rule_id = VALUES(rule_id),
         previous_category = COALESCE(previous_category, VALUES(previous_category)), created_at = NOW(3)`,
      [overrideId, input.accountId, input.threadId, scopeMessageId, input.targetCategory, thread.category, reason, ruleId],
    );

    if (input.scope === 'message') {
      await conn.execute(
        `UPDATE mail_messages SET category = ?, category_source = 'manual', category_reason = ?, update_kind = update_kind
         WHERE account_id = ? AND gmail_message_id = ?`,
        [input.targetCategory, reason, input.accountId, scopeMessageId],
      );
      await conn.execute(
        `UPDATE mail_threads SET category = ?, category_source = 'manual', category_reason = ?
         WHERE id = ? AND (SELECT COUNT(*) FROM mail_messages WHERE thread_id = ?) >= 1
           AND ? = (SELECT gmail_message_id FROM mail_messages WHERE thread_id = ? ORDER BY internal_date DESC LIMIT 1)`,
        [input.targetCategory, reason, input.threadId, input.threadId, scopeMessageId, input.threadId],
      );
    } else {
      await conn.execute(
        `UPDATE mail_messages SET category = ?, category_source = 'manual', category_reason = ?
         WHERE account_id = ? AND thread_id = ?`,
        [input.targetCategory, reason, input.accountId, input.threadId],
      );
      await conn.execute(
        `UPDATE mail_threads SET category = ?, category_source = 'manual', category_reason = ?
         WHERE id = ? AND account_id = ?`,
        [input.targetCategory, reason, input.threadId, input.accountId],
      );
    }
  });

  const effectiveThread = await getThreadForAccount(input.accountId, input.threadId);
  return { threadId: input.threadId, overrideId, ruleId, category: effectiveThread.category };
}

export async function undoCorrection(accountId: string, overrideId: string): Promise<void> {
  const override = await queryOne<OverrideRow>(
    `SELECT id, account_id, thread_id, scope_message_id, category, previous_category, reason, rule_id, created_at
     FROM message_category_overrides WHERE id = ? AND account_id = ?`,
    [overrideId, accountId],
  );
  if (!override) throw ApiError.notFound('That change could not be found. It may already be undone.');

  await withTransaction(async (conn) => {
    await conn.execute('DELETE FROM message_category_overrides WHERE id = ?', [overrideId]);
    if (override.rule_id) {
      await conn.execute('DELETE FROM category_rules WHERE id = ? AND account_id = ?', [override.rule_id, accountId]);
    }
    if (override.scope_message_id) {
      // Restore the message to its detected default; the thread is recalculated below.
      await conn.execute(
        `UPDATE mail_messages SET category = 'inbox', category_source = 'default', category_reason = NULL
         WHERE account_id = ? AND gmail_message_id = ?`,
        [accountId, override.scope_message_id],
      );
    }
  });

  await recalculateThreadCategory(accountId, override.thread_id);
}

/** Recomputes a thread category from its latest message and current rules. */
export async function recalculateThreadCategory(accountId: string, threadId: string): Promise<void> {
  const thread = await queryOne<ThreadRow>(
    'SELECT id, account_id, gmail_thread_id, subject, snippet, participant_name, participant_email, last_message_at, category, category_source, category_reason FROM mail_threads WHERE id = ?',
    [threadId],
  );
  if (!thread) return;

  const override = await findOverride(accountId, threadId, '');
  if (override) {
    await execute(
      `UPDATE mail_threads SET category = ?, category_source = 'manual', category_reason = ? WHERE id = ?`,
      [override.category, manualReason(override.category), threadId],
    );
    return;
  }

  const latest = await getLatestMessage(threadId);
  if (!latest) return;

  const rules = await loadRules(accountId);
  const accountEmail = await loadAccountEmail(accountId);
  const classification = classifyMessage(
    {
      accountEmail,
      fromEmail: latest.from_email,
      fromName: latest.from_name,
      subject: latest.subject,
      snippet: latest.snippet,
      labelIds: parseStringArray(latest.label_ids),
      headers: {},
      toEmails: parseStringArray(latest.to_emails),
    } as never,
    rules,
  );

  await execute(
    `UPDATE mail_threads SET category = ?, category_source = ?, category_reason = ?, matched_rule_id = ?
     WHERE id = ?`,
    [
      classification.category,
      classification.source,
      classification.reason,
      classification.matchedRuleId,
      threadId,
    ],
  );
  await execute(
    `UPDATE mail_messages SET category = ?, category_source = ?, category_reason = ?
     WHERE thread_id = ? AND category_source <> 'manual'`,
    [classification.category, classification.source, classification.reason, threadId],
  );
}

export interface WhyHereResult {
  threadId: string;
  currentCategory: Category;
  currentSource: string;
  reason: string | null;
  detected: {
    category: Category;
    reason: string;
    source: string;
    updateKind: string | null;
  } | null;
  overrides: Array<{ id: string; category: Category; scope: string; reason: string | null }>;
  securitySensitive: boolean;
  matchedRule: { id: string; name: string; condition: string } | null;
}

export async function explainThread(accountId: string, threadId: string): Promise<WhyHereResult> {
  const thread = await getThreadForAccount(accountId, threadId);
  const latest = await getLatestMessage(threadId);
  const rules = await loadRules(accountId);
  const accountEmail = await loadAccountEmail(accountId);

  let detected: WhyHereResult['detected'] = null;
  let securitySensitive = thread.category === 'auth';
  let matchedRule: WhyHereResult['matchedRule'] = null;
  if (latest) {
    const classification = classifyMessage(
      {
        accountEmail,
        fromEmail: latest.from_email,
        fromName: latest.from_name,
        subject: latest.subject,
        snippet: latest.snippet,
        labelIds: parseStringArray(latest.label_ids),
        headers: {},
        toEmails: parseStringArray(latest.to_emails),
      } as never,
      rules,
    );
    detected = {
      category: classification.category,
      reason: classification.reason,
      source: classification.source,
      updateKind: classification.updateKind,
    };
    securitySensitive = classification.securitySensitive;

    if (classification.matchedRuleId) {
      const rule = rules.find((candidate) => candidate.id === classification.matchedRuleId);
      if (rule) {
        matchedRule = {
          id: rule.id,
          name: rule.name,
          condition: `${rule.conditionType}: ${rule.conditionValue}`,
        };
      }
    }
  }

  const overrides = await query<OverrideRow>(
    `SELECT id, account_id, thread_id, scope_message_id, category, previous_category, reason, rule_id, created_at
     FROM message_category_overrides WHERE account_id = ? AND thread_id = ? ORDER BY created_at DESC`,
    [accountId, threadId],
  );

  return {
    threadId,
    currentCategory: thread.category,
    currentSource: thread.category_source,
    reason: thread.category_reason,
    detected,
    overrides: overrides.map((override) => ({
      id: override.id,
      category: override.category,
      scope: override.scope_message_id ? 'message' : 'thread',
      reason: override.reason,
    })),
    securitySensitive,
    matchedRule,
  };
}

/** Applies current rules to existing threads that have no manual correction. */
export async function applyRulesToExisting(accountId: string): Promise<{ updated: number }> {
  const threads = await query<RowDataPacket & { id: string }>(
    `SELECT t.id FROM mail_threads t
     WHERE t.account_id = ?
       AND NOT EXISTS (
         SELECT 1 FROM message_category_overrides o WHERE o.thread_id = t.id AND o.scope_message_id = ''
       )
     ORDER BY t.last_message_at DESC LIMIT 500`,
    [accountId],
  );

  for (const thread of threads) {
    await recalculateThreadCategory(accountId, thread.id);
  }
  return { updated: threads.length };
}
