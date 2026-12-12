import crypto from 'node:crypto';
import type { RowDataPacket } from 'mysql2';
import { execute, query, queryOne, withTransaction } from '../db/pool';
import { ApiError } from '../lib/errors';
import type { Category, RuleConditionType, RuleRow } from '../lib/types';
import { categorizeRowToRule } from './classify';
import { applyRulesToExisting } from './category-service';

export interface RuleInput {
  name: string;
  enabled?: boolean;
  conditionType: RuleConditionType;
  conditionValue: string;
  targetCategory: Category;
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

export async function listRules(accountId: string): Promise<RuleRow[]> {
  const rows = await query<RuleDbRow>(
    `SELECT id, name, enabled, position, condition_type, condition_value, target_category
     FROM category_rules WHERE account_id = ? ORDER BY position ASC, created_at ASC`,
    [accountId],
  );
  return rows.map((row) => categorizeRowToRule(row));
}

export async function createRule(accountId: string, userId: string, input: RuleInput): Promise<RuleRow> {
  const maxRow = await queryOne<RowDataPacket & { maxPosition: number | null }>(
    'SELECT MAX(position) AS maxPosition FROM category_rules WHERE account_id = ?',
    [accountId],
  );
  const id = crypto.randomUUID();
  const position = Number(maxRow?.maxPosition ?? -1) + 1;

  await execute(
    `INSERT INTO category_rules
       (id, account_id, user_id, name, enabled, position, condition_type, condition_value, target_category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      accountId,
      userId,
      input.name.trim().slice(0, 120),
      input.enabled === false ? 0 : 1,
      position,
      input.conditionType,
      input.conditionValue.trim().slice(0, 320),
      input.targetCategory,
    ],
  );

  const created = await getRule(accountId, id);
  if (!created) throw new ApiError(500, 'internal_error', 'Could not save that rule.');
  return created;
}

export async function getRule(accountId: string, ruleId: string): Promise<RuleRow | null> {
  const row = await queryOne<RuleDbRow>(
    `SELECT id, name, enabled, position, condition_type, condition_value, target_category
     FROM category_rules WHERE id = ? AND account_id = ?`,
    [ruleId, accountId],
  );
  return row ? categorizeRowToRule(row) : null;
}

export async function updateRule(
  accountId: string,
  ruleId: string,
  patch: Partial<RuleInput>,
): Promise<RuleRow> {
  const existing = await getRule(accountId, ruleId);
  if (!existing) throw ApiError.notFound('That rule no longer exists.');

  const fields: string[] = [];
  const values: unknown[] = [];
  if (patch.name !== undefined) {
    fields.push('name = ?');
    values.push(patch.name.trim().slice(0, 120));
  }
  if (patch.enabled !== undefined) {
    fields.push('enabled = ?');
    values.push(patch.enabled ? 1 : 0);
  }
  if (patch.conditionType !== undefined) {
    fields.push('condition_type = ?');
    values.push(patch.conditionType);
  }
  if (patch.conditionValue !== undefined) {
    fields.push('condition_value = ?');
    values.push(patch.conditionValue.trim().slice(0, 320));
  }
  if (patch.targetCategory !== undefined) {
    fields.push('target_category = ?');
    values.push(patch.targetCategory);
  }

  if (fields.length > 0) {
    values.push(ruleId, accountId);
    await execute(`UPDATE category_rules SET ${fields.join(', ')} WHERE id = ? AND account_id = ?`, values);
  }

  const updated = await getRule(accountId, ruleId);
  if (!updated) throw ApiError.notFound('That rule no longer exists.');
  return updated;
}

export async function deleteRule(accountId: string, ruleId: string): Promise<void> {
  const result = await execute('DELETE FROM category_rules WHERE id = ? AND account_id = ?', [ruleId, accountId]);
  if (result.affectedRows === 0) throw ApiError.notFound('That rule no longer exists.');
}

export async function reorderRules(accountId: string, orderedIds: string[]): Promise<RuleRow[]> {
  const existing = await listRules(accountId);
  const existingIds = new Set(existing.map((rule) => rule.id));
  if (orderedIds.some((id) => !existingIds.has(id))) {
    throw ApiError.badRequest('One or more rules no longer exist. Refresh and try again.');
  }

  await withTransaction(async (conn) => {
    let position = 0;
    const seen = new Set<string>();
    for (const id of orderedIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      await conn.execute('UPDATE category_rules SET position = ? WHERE id = ? AND account_id = ?', [
        position,
        id,
        accountId,
      ]);
      position += 1;
    }
    for (const rule of existing) {
      if (seen.has(rule.id)) continue;
      await conn.execute('UPDATE category_rules SET position = ? WHERE id = ? AND account_id = ?', [
        position,
        rule.id,
        accountId,
      ]);
      position += 1;
    }
  });

  return listRules(accountId);
}

export interface RuleTestResult {
  rule: Pick<RuleInput, 'conditionType' | 'conditionValue' | 'targetCategory'>;
  sampleSize: number;
  matches: Array<{
    threadId: string;
    subject: string | null;
    sender: string | null;
    previousCategory: Category;
  }>;
}

export async function testRule(
  accountId: string,
  rule: Pick<RuleInput, 'conditionType' | 'conditionValue' | 'targetCategory'>,
): Promise<RuleTestResult> {
  const value = rule.conditionValue.trim().toLowerCase();
  const rows = await query<
    RowDataPacket & {
      id: string;
      subject: string | null;
      from_name: string | null;
      from_email: string | null;
      category: Category;
      label_ids: unknown;
    }
  >(
    `SELECT t.id, t.subject, m.from_name, m.from_email, t.category, m.label_ids
     FROM mail_threads t
     JOIN mail_messages m ON m.thread_id = t.id
     WHERE t.account_id = ? AND m.internal_date = (
       SELECT MAX(m2.internal_date) FROM mail_messages m2 WHERE m2.thread_id = t.id
     )
     ORDER BY t.last_message_at DESC LIMIT 50`,
    [accountId],
  );

  const matches = rows.filter((row) => {
    if (!value) return false;
    switch (rule.conditionType) {
      case 'sender':
        return (row.from_email ?? '').toLowerCase() === value || (row.from_name ?? '').toLowerCase().includes(value);
      case 'domain': {
        const domain = (row.from_email ?? '').split('@')[1]?.toLowerCase() ?? '';
        const clean = value.replace(/^@/, '');
        return domain === clean || domain.endsWith(`.${clean}`);
      }
      case 'subject':
        return (row.subject ?? '').toLowerCase().includes(value);
      case 'gmail_label': {
        const labels = Array.isArray(row.label_ids)
          ? row.label_ids
          : typeof row.label_ids === 'string'
            ? (JSON.parse(row.label_ids) as unknown)
            : [];
        return Array.isArray(labels) && labels.some((label) => String(label).toLowerCase() === value);
      }
      default:
        return false;
    }
  });

  return {
    rule,
    sampleSize: rows.length,
    matches: matches.slice(0, 10).map((row) => ({
      threadId: row.id,
      subject: row.subject,
      sender: row.from_email,
      previousCategory: row.category,
    })),
  };
}

export async function applyRule(accountId: string): Promise<{ updated: number }> {
  return applyRulesToExisting(accountId);
}
