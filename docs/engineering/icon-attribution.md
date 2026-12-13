# Brand icon attribution

The MMails sender-icon library bundles 557 distinct brand marks as
local SVG files in `client/public/icons/brands/`.

- **Source:** [simple-icons](https://simple-icons.org) — a community project that
  publishes brand marks as SVG paths.
- **License of the source files:** CC0-1.0 (public-domain dedication of the SVG
  data by the simple-icons project).
- **Trademarks:** every brand mark and name is a trademark of its owner. The
  marks are used only to identify the organisation that sent an email. MMails
  does not claim endorsement, partnership or ownership.
- **No remote loading:** icons are served from the application bundle. No icon
  request leaves the device.
- **Domain mapping:** only domains listed in `scripts/icons/catalogue.mjs`
  resolve to a brand. 291 brands have trusted domain mappings
  (384 domains in total). Other brands are available for explicit use
  but never match a sender automatically.
- **Fallback:** an unmatched sender gets a generated initials avatar, never a
  guessed logo.

Regenerate with:

```bash
node scripts/icons/build-icon-library.mjs
node scripts/icons/validate-icon-library.mjs
```
