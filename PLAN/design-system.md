# Mmail — Design System

## Visual language
Premium, calm, precise. Apple-inspired clarity and typography; Telegram-inspired conversation usability; Gmail-familiar blue/white colors. Do not copy their exact layouts or branding. Avoid neon, excessive gradients, heavy glass effects and clutter.

## Light tokens
- Background `#F5F7FA`; surface `#FFFFFF`; secondary surface `#F0F3F8`
- Primary text `#202124`; secondary `#5F6368`; muted `#80868B`
- Border `#E4E8EF`; primary blue `#1A73E8`; hover `#1765CC`; blue-soft `#E8F0FE`
- Success `#188038`; warning `#F9AB00`; danger `#D93025`

## Dark tokens
- Background `#111318`; surface `#1A1D24`; secondary `#222631`
- Primary text `#F1F3F4`; secondary `#BDC1C6`; muted `#9299A5`
- Border `#303642`; primary blue `#8AB4F8`; blue-soft `#26364D`
- Success `#81C995`; warning `#FDD663`; danger `#F28B82`

Use semantic CSS variables and verify contrast. Gmail blue is the starting accent; allow curated accessible accent choices later.

## Type and spacing
System UI / Inter / SF Pro where available. Body 14–16px; metadata 12–13px; page titles 24–30px desktop, 22–26px mobile. 8px spacing scale. Mobile padding 16px; desktop 24–32px. 12–18px card radius; capsule full pill.

## Components
Search field, settings icon button, category capsule rail, conversation row, message bubble/card, OTP dialog, bottom navigation, desktop sidebar, toast, skeleton and empty states. Lucide icons with consistent stroke.

## Motion
150–220ms, ease-out entry/ease-in exit. Animate navigation, modal and category indicator only when useful. Respect reduced-motion. Never delay core actions.

## Responsive
Mobile: single column, scrollable capsules, fixed bottom nav. Desktop: sidebar + conversation list + reader pane. Tablet adapts rather than squeezing columns.

## Accessibility
Keyboard navigation, visible focus, screen-reader labels, 44px touch targets, contrast, non-color status cues and reduced-motion support.
