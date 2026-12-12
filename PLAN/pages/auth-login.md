# Page Plan — Authentication & Onboarding
Welcome screen: Mmail identity, tagline, short value proposition, Continue with Google and privacy links. Explain requested access in plain language.

OAuth: supported Google flow, system browser where required, state validation, secure callback. Never collect Google password. Handle cancel, denied access, expired state and network failure.

First sync: progress steps for connecting, syncing recent mail and organizing categories. Do not block app until every old message is loaded. Let user review initial categories and enter app once usable. Multi-account is not MVP, but data model should not prevent it.
