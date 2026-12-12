# Mmail — Technical Architecture

## Stack
React + TypeScript + Vite; Tailwind; Framer Motion; Lucide; Node.js + Express + TypeScript; MySQL; Google OAuth 2.0 + Gmail API; Capacitor; FCM and native Kotlin only when needed.

## Flow
Web/Android client → Mmail API → Gmail API.
Mmail API → MySQL for account metadata, encrypted credentials, settings, rules, sync cursor and minimal message metadata.
Later: Gmail watch → Google Pub/Sub → backend → FCM.

## OAuth
Use supported server-side Authorization Code flow; validate state and PKCE where applicable. Encrypt refresh tokens at rest with managed key material. Never send refresh tokens to browser. Request minimum scopes; assess current Google verification/restricted-scope/security-assessment requirements before public launch.

## Initial sync
Fetch last 30 days with pagination. Older mail loads on demand. Store minimal metadata: Gmail messageId/threadId, sender, recipients as needed, subject, snippet if needed, date, labels, unread state, attachment metadata and category. Do not store full body or OTP code. Fetch body on demand.

## Incremental sync
Persist historyId. Early MVP polls `users.history.list` about every 30 seconds. Process all pages before advancing cursor. Handle message add/delete, labels and read state. On expired historyId/404, perform controlled full resync. Use unique IDs, idempotent updates, exponential backoff and quota-aware retries. Later use `users.watch` + Pub/Sub, renew watch before expiry and reconcile on app open.

## Conversations
Use Gmail threadId as canonical thread. Sender grouping is visual only. Keep separate threads distinct.

## Category engine
Deterministic rule pipeline. Inputs: sender/domain, subject, Gmail labels/categories, safe text signals and user rules. Save category and matched rule/reason. Suggested priority: confirmed Auth/OTP → manual correction → ordered user rules → defaults. Warn before moving likely security messages out of Auth.

## OTP
Extract in memory only. No code in database, logs, analytics, crash reports or push payload. Conservative confidence threshold, issuer/context checks, messageId deduplication, dismissal suppression and five-minute time calculation from Gmail internal date.

## Sending
Gmail API only in MVP. Undo Send is a client delay before API call. On timeout, verify Sent state before retry; never blindly fallback to another sender.

## Rendering
Sanitize HTML; isolate in sandboxed iframe with restrictive CSP where possible; block remote images by default; never execute scripts/forms/active content. Validate attachment types/sizes and safe filenames.

## Suggested tables
users, mail_accounts, oauth_credentials (encrypted), mail_messages (metadata), mail_threads, category_rules, message_category_overrides, user_settings, sync_states, notification_preferences, saved_items. Use migrations, indexes and unique constraints.

## Android
Capacitor after web MVP. Google sign-in through system browser/native-supported flow, not embedded WebView. Background path: Gmail watch → Pub/Sub → backend → FCM. Push contains opaque reference/generic text only. Tap fetches current message. Direct notification copy requires native Kotlin and real-device tests.
