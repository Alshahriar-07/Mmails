# Page Plan — Compose
Fields: To, expandable Cc/Bcc, Subject, message editor, attachments. Controls: Send, close/minimize, attachment progress and draft status.

Autosave drafts; validate addresses; warn if draft save failed. Send begins a configurable 5–10 second Undo Send delay; only then call Gmail API. This is not recall after delivery. On failure preserve draft. On ambiguous timeout verify Sent state before retry. Mobile uses full-screen compose; desktop uses focused panel/window.
