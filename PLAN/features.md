# Mmail — Feature Specification

## Account
Google OAuth 2.0; server-side token exchange; encrypted tokens at rest; account status, reconnect, disconnect and revoke. Request minimum scopes. Never expose refresh tokens to browser.

## Home and conversations
Sender-oriented conversation list with avatar, name, latest subject/snippet, timestamp, unread count and attachment indicator. Prefer Gmail threadId; do not merge unrelated threads from one sender. Sort by latest activity. Support read/unread, archive and move.

## Categories
Inbox, Auth, Channels, GitHub, Others; Updates is separate bottom-nav feed. Classification uses sender/domain, subject, Gmail labels/categories and conservative content signals. Show “Why here?” explanation.

## Rules and corrections
Move this message / sender / domain. Conditions: sender, domain, subject contains, Gmail label. Create/edit/disable/delete/reorder rules. Choose whether rule applies to old mail. Undo category moves. Manual correction wins for that message; protect likely OTPs unless user explicitly overrides.

## OTP
Detect numeric/alphanumeric codes using context + pattern, not digits alone. Recent window defaults to five minutes. Popup on app open for recent high-confidence OTP and in-app prompt for new OTP while open. Newest first; one-tap copy; dismiss and deduplicate. Uncertain messages remain in Auth without popup. Never persist or log extracted OTP values.

## Reader
Safe plain text/HTML, sender/recipient/date/subject, attachments and actions. Sanitize HTML, isolate rendering, block remote images by default, never execute scripts or active content.

## Compose
To, expandable Cc/Bcc, subject, body, attachments, autosaved drafts, reply/reply-all/forward. Gmail API is the initial sender. Undo Send is a 5–10 second delay before API send, not recall after delivery. On ambiguous timeout, verify send state before retrying.

## Updates
Editorial-style cards for selected social/promotional/newsletter mail: sender, date, title, preview, optional safe image; Open, Save, Archive. Newest first initially.

## Search
Search sender, recipient, subject and supported body text via Gmail. Filters: category, unread, date, attachment, sender. Results open same reader.

## Notifications
In-app and browser notifications with explicit permission. Android push later via backend/FCM. Never include OTP code or full email body in push payload.

## Settings
Theme, accent, text size, density, category order/visibility, page size, OTP popup, notifications, remote image policy, sync status, account controls, privacy and about.

## Data controls
Explain metadata stored. Do not store full body or OTP code in app database.
