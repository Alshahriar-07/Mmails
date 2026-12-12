# Page Plan — OTP Experience
On app launch, inspect recent high-confidence OTP messages received within five minutes. While app is open, show an in-app alert for newly detected OTP. Web cannot promise system popup when browser is closed.

Dialog: issuer/sender, received time, code, Copy Code and Close. Multiple codes newest first. No recent code means no dialog. Uncertain extraction stays in Auth without popup. Keep code in short-lived memory only; never persist/log/send in push. Deduplicate by message ID and suppress after dismiss/copy.
