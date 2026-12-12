import crypto from 'node:crypto';
import fs from 'node:fs';
import type { RowDataPacket } from 'mysql2';
import { execute, query, pool } from './src/db/pool';

async function main() {
  const seed = JSON.parse(fs.readFileSync('../.visual-check/seed.json', 'utf8')) as {
    userId: string;
    accountId: string;
  };
  const threads = await query<RowDataPacket & {
    id: string;
    gmail_thread_id: string;
    subject: string;
    snippet: string;
    participant_name: string;
    participant_email: string;
    last_message_at: Date;
    unread_count: number;
    has_attachments: number;
  }>(
    `SELECT id, gmail_thread_id, subject, snippet, participant_name, participant_email,
            last_message_at, unread_count, has_attachments
     FROM mail_threads WHERE account_id = ? ORDER BY last_message_at DESC LIMIT 6`,
    [seed.accountId],
  );

  let index = 0;
  for (const thread of threads) {
    const count = Math.min(2, Math.max(1, Number(thread.unread_count) + 1));
    for (let part = 0; part < count; part += 1) {
      await execute(
        `INSERT INTO mail_messages
          (id, account_id, thread_id, gmail_message_id, gmail_thread_id, from_name, from_email,
           to_emails, cc_emails, subject, snippet, internal_date, label_ids, is_unread,
           has_attachments, attachments, size_estimate, category, category_source, category_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, 2400, 'inbox', 'default',
                 'Sorted by the inbox rules')`,
        [
          crypto.randomUUID(),
          seed.accountId,
          thread.id,
          `visual-msg-${index}-${part}`,
          thread.gmail_thread_id,
          thread.participant_name,
          thread.participant_email,
          JSON.stringify(['ui-check@example.invalid']),
          thread.subject,
          part === 0
            ? thread.snippet
            : 'One more thought before this goes to print: the quieter version is the right one.',
          new Date(new Date(thread.last_message_at).getTime() - (count - part - 1) * 3600_000),
          JSON.stringify(['INBOX']),
          part === 0 ? Math.min(1, Number(thread.unread_count)) : 0,
          part === 0 ? thread.has_attachments : 0,
          part === 0 && Number(thread.has_attachments)
            ? JSON.stringify([
                {
                  attachmentId: 'visual-attachment',
                  filename: 'september-proof.pdf',
                  mimeType: 'application/pdf',
                  size: 482_000,
                },
              ])
            : '[]',
        ],
      );
      index += 1;
    }
  }
  console.log(`Seeded messages for ${threads.length} threads`);
  const mod = await import('./src/db/pool');
  void mod;
  process.exit(0);
}

void main();
