# Mmail — Product Plan
**Modern mail for Gen Z | Eagox Studio | Md Al Shahriar Sowan**

## Vision
A Gmail-connected email client that makes email feel as approachable as messaging. Each sender's related mail is presented as conversations; messages are automatically categorized; recent OTPs are easy to copy.

## Core promises
1. Conversation-first inbox.
2. Automatic, explainable categorization.
3. One-tap access to recent verification codes.
4. Safe, comfortable email reading.
5. User control through rules, corrections, undo and customization.

## Navigation
Bottom navigation: Home, Compose, Updates, Profile.
Home capsules: Inbox, Auth, Channels, GitHub, Others.
Updates is a separate feed destination, not a Home capsule.

## Categories
- Inbox: personal and business mail.
- Auth: OTP, verification, password reset, login/security alerts.
- Channels: newsletters and company/product communications (NASA, NVIDIA, Emergent etc.).
- GitHub: GitHub-originated mail not classified as Auth.
- Others: remaining mail.
- Updates: separate social/promotional/newsletter feed.

Every message has one primary Mmail category. Prefer Gmail thread identity; sender grouping is a presentation layer and must not merge unrelated threads.

## Classification priority
Recommended: confirmed OTP/Auth detection → explicit manual message correction → ordered user rules → default rules.
Default order: GitHub → Social/Updates → Channels → Inbox → Others.
Warn before moving likely security messages out of Auth. User can knowingly override.

## MVP
- Google OAuth and Gmail connection.
- Initial and incremental Gmail sync.
- Sender/conversation list and reader.
- Category engine, capsules, counts and user correction.
- Conservative OTP detection and copy popup.
- Search, reply, compose, drafts and attachments.
- Core settings, responsive web UI, privacy-safe rendering.

## Later
- Gmail watch + Pub/Sub push.
- Android FCM and native notification copy.
- Multiple accounts, advanced bulk actions and feed personalization.

## Non-goals for MVP
New mail provider, full offline archive, AI auto-replies, storing full message bodies, blind script-based send fallback.

## Roadmap
0. Branding, repo, environments, OAuth review, schema.
1. Login, fetch last 30 days, pagination, conversations, read/archive, sync.
2. Categories, rules, move/correction, undo, “Why here?”.
3. OTP detection, recent popup, duplicate suppression.
4. Reader, reply, compose, drafts, attachments, delayed-send undo.
5. Updates, settings, themes, accessibility, private beta.
6. Capacitor Android, native sign-in, FCM, real-device testing.

## Success criteria
A personal beta user can use Mmail for routine email for a week; sync creates no duplicates; categories are explainable/correctable; OTP false positives are rare; sending reports reliable status; no tokens, OTPs or message bodies leak into logs.

## Risks
Google OAuth verification and restricted-scope requirements; Gmail quota/rate limits; expired historyId; duplicate sends after timeouts; malicious email HTML; Android background limits; Mmail name/trademark availability. Verify current Google requirements before public launch.
