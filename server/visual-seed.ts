import crypto from 'node:crypto';
import fs from 'node:fs';
import { execute, pool } from './src/db/pool';
import { createSession } from './src/services/sessions';

const userId = crypto.randomUUID();
const accountId = crypto.randomUUID();
const email = 'ui-check@example.invalid';

const senders = [
  ['Maya Chen', 'maya@fieldnotes.example', 'inbox', 'Field notes from the September issue', 'The new print run is ready, and I would like your read on the opening essay before Friday.'],
  ['Linear', 'notifications@linear.example', 'inbox', 'Three issues moved to In Review', 'ENG-412, ENG-418 and DES-77 were updated by Priya. Two are waiting on your review.'],
  ['Stripe', 'receipts@stripe.example', 'auth', 'Your receipt from Eagox Studio', 'Payment of $24.00 to Eagox Studio was successful. Your next invoice is due on 14 January.'],
  ['GitHub', 'notifications@github.example', 'github', 'Security alert for an old personal access token', 'A token you created in 2024 has not been used recently. Review it and revoke it if it is no longer needed.'],
  ['Apple', 'no_reply@apple.example', 'auth', 'Your Apple ID verification code', 'Use the code below to finish signing in. It expires in ten minutes.'],
  ['Substack', 'hello@substack.example', 'channels', 'The Sunday dispatch: small rooms, long tables', 'This week: a studio in Lisbon, a bookshop that only sells one subject, and the return of the reading chair.'],
  ['Figma', 'team@figma.example', 'inbox', 'Dana shared “Mmails — reader spacing” with you', 'There are twelve new comments on the desktop reader and two open questions in the sidebar thread.'],
  ['Notion', 'calendar@notion.example', 'others', 'Your week ahead', 'Six meetings, two focus blocks, and one deadline on Thursday afternoon.'],
  ['Vercel', 'notifications@vercel.example', 'channels', 'Production deployment completed', 'The deployment for mmails-web finished in 42 seconds. All checks passed.'],
  ['Aesop', 'news@aesop.example', 'others', 'A quieter routine', 'New formulations for the change of season, and a note on the pleasure of using less.'],
  ['Monzo', 'updates@monzo.example', 'inbox', 'Your monthly spending summary', 'You spent 8% less than last month. The largest category was groceries.'],
  ['The Browser', 'editor@thebrowser.example', 'channels', 'Five pieces worth your attention', 'On archives, type design, and the quiet economics of running a small publication.'],
  ['Dana Whitfield', 'dana@studio.example', 'inbox', 'Re: cover direction for issue four', 'I agree with the warmer direction. The paper stock sample should arrive tomorrow morning.'],
  ['GitHub', 'actions@github.example', 'github', 'Workflow run failed on main', 'The typecheck job failed after the dependency update. View the run for the first failing step.'],
  ['Amazon', 'shipment@amazon.example', 'others', 'Arriving tomorrow: two items', 'Your order has shipped. Track the delivery from your account.'],
  ['Figma', 'team@figma.example', 'inbox', 'Weekly design digest', 'Your team shipped 18 frames and resolved 34 comments this week.'],
  ['Maya Chen', 'maya@fieldnotes.example', 'inbox', 'Re: Field notes from the September issue', 'One more thought on the closing paragraph — it lands better without the final sentence.'],
  ['Bank', 'security@bank.example', 'auth', 'A new device signed in', 'If this was you, no action is needed. Otherwise, secure your account now.'],
];

const sent = [
  ['Dana Whitfield', 'dana@studio.example', 'Re: cover direction for issue four', 'Warm direction it is. I will send the revised type sample before lunch.'],
  ['Maya Chen', 'maya@fieldnotes.example', 'Re: Field notes from the September issue', 'Read it twice. The opening is strong; I would cut the second paragraph.'],
  ['Accountant', 'books@studio.example', 'Q4 receipts', 'Attached are the receipts for October and November. Let me know if anything is missing.'],
];

const now = Date.now();
const rows: Array<{
  id: string;
  gmail: string;
  name: string;
  address: string;
  category: string;
  subject: string;
  snippet: string;
  minutesAgo: number;
  unread: number;
  starred: number;
  attachments: number;
  archived: number;
  labels: string[];
  updateKind: string | null;
}> = [];

for (const [index, entry] of senders.entries()) {
  const [name, address, category, subject, snippet] = entry;
  rows.push({
    id: crypto.randomUUID(),
    gmail: `visual-thread-${index}`,
    name,
    address,
    category,
    subject,
    snippet,
    minutesAgo: (index + 1) * 37,
    unread: index < 6 ? 1 : 0,
    starred: index === 0 || index === 2 || index === 5 || index === 12 ? 1 : 0,
    attachments: index === 0 || index === 6 ? 1 : 0,
    archived: 0,
    labels: ['INBOX', 'UNREAD'],
    updateKind:
      category === 'channels' ? 'newsletters' : index === 14 ? 'promotions' : index === 5 ? 'social' : null,
  });
}

for (const [index, entry] of sent.entries()) {
  const [name, address, subject, snippet] = entry;
  rows.push({
    id: crypto.randomUUID(),
    gmail: `visual-sent-${index}`,
    name,
    address,
    category: 'inbox',
    subject,
    snippet,
    minutesAgo: 120 + index * 240,
    unread: 0,
    starred: 0,
    attachments: index === 2 ? 1 : 0,
    archived: 1,
    labels: ['SENT'],
    updateKind: null,
  });
}

async function main() {
  await execute(
    `INSERT INTO users (id, google_sub, email, name) VALUES (?, ?, ?, ?)`,
    [userId, 'visual-check-sub', email, 'Visual Check'],
  );

  await execute(
    `INSERT INTO mail_accounts (id, user_id, provider, email, google_sub, display_name, status)
     VALUES (?, ?, 'gmail', ?, ?, ?, 'connected')`,
    [accountId, userId, email, 'visual-check-sub', 'Visual Check'],
  );

  await execute(
    `INSERT INTO user_settings (user_id, theme, accent, density, page_size, default_category)
     VALUES (?, 'light', 'blue', 'comfortable', 25, 'inbox')`,
    [userId],
  );

  await execute(
    `INSERT INTO sync_states (account_id, initial_sync_completed_at, last_sync_completed_at, sync_status)
     VALUES (?, NOW(3), NOW(3), 'idle')`,
    [accountId],
  );

  for (const row of rows) {
    await execute(
    `INSERT INTO mail_threads
      (id, account_id, gmail_thread_id, subject, snippet, participants, participant_name, participant_email,
       last_message_at, message_count, unread_count, has_attachments, category, category_source, category_reason,
       update_kind, is_archived, is_trashed, is_starred, labels)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'default', 'Sorted by the inbox rules', ?, ?, 0, ?, ?)`,
    [
      row.id,
      accountId,
      row.gmail,
      row.subject,
      row.snippet,
      JSON.stringify([{ name: row.name, email: row.address }]),
      row.name,
      row.address,
      new Date(now - row.minutesAgo * 60 * 1000),
      row.gmail.includes('sent') ? 1 : 2,
      row.unread,
      row.attachments,
      row.category,
      row.updateKind,
      row.archived,
      row.starred,
      JSON.stringify(row.labels),
      ],
    );
  }

  const session = await createSession(userId, { userAgent: 'visual-check', ip: null });
  fs.mkdirSync('../.visual-check', { recursive: true });
  fs.writeFileSync('../.visual-check/session.txt', session.token);
  fs.writeFileSync('../.visual-check/seed.json', JSON.stringify({ userId, accountId, email }, null, 2));

  console.log(`Seeded ${rows.length} threads for ${email}`);
  await pool.end();
}

void main();
