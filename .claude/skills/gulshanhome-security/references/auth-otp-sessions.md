# OTP Authentication and Sessions

## OTP send (`POST /auth/otp/send`)
1. Validate and normalize phone to E.164 (`+8801[3-9]XXXXXXXX`). Reject others with a generic error.
2. Check rate limits (per phone, per IP, per device fingerprint, daily cap). On limit: `429` + `Retry-After`.
3. Optional bot challenge (Turnstile) if risk signals are high.
4. Generate 6-digit code with a CSPRNG (`crypto.randomInt(0, 1_000_000)`, zero-padded).
5. Store `otp_challenges` row: `id`, `phone`, `code_hash` (HMAC-SHA256 with server pepper, or bcrypt), `purpose` (`login`, `checkout_cod`, `phone_change`), `expires_at = now + 5 min`, `attempts = 0`, `consumed_at = null`, `ip`, `user_agent`. Invalidate any previous active challenge for the same phone+purpose.
6. Send via SMS provider (credentials from env). Message: `Your Gulshan Home code is 123456. Valid 5 min. Do not share it.` Include the domain-bound format `@gulshanhome.com #123456` if WebOTP autofill is used.
7. Response is identical whether or not the number is registered: `{ challengeId, resendAfter: 60 }`.

## OTP verify (`POST /auth/otp/verify`)
1. Load challenge by `challengeId` + phone. If missing, expired or consumed → generic `invalid_or_expired`.
2. Increment `attempts` atomically **before** comparing. If `attempts > 5` → lock challenge.
3. Compare hashes with constant-time comparison.
4. On success: set `consumed_at`, find or create user, rotate/create session, write audit log `auth.login_success`.
5. On failure: audit `auth.otp_failed` (no code in log), generic error.

## Rules
- Never log or return the OTP. In local development, print it only when `NODE_ENV=development` **and** a `DEV_OTP_LOG=true` flag is set; CI checks this flag is never set in production config.
- No universal/master OTP codes in production. Test numbers for app-store review must be an allowlisted config, disabled by default.
- SMS pumping protection: daily cap per phone and per country prefix (only `+880` allowed), monitor send volume, alert on spikes.

## Sessions
| Setting | Customer | Rider | Staff | Admin / super_admin |
|---|---|---|---|---|
| Idle timeout | 30 days | 24 h | 12 h | 8 h |
| Absolute timeout | 90 days | 7 days | 7 days | 24 h |
| 2FA | — | device binding | TOTP for ops_manager | TOTP required |
| Re-auth for sensitive action | change phone | — | refunds > limit | role change, export, settings |

Cookie: `__Host-gh_session=<opaque>; Path=/; Secure; HttpOnly; SameSite=Lax`. Store `session_id_hash`, `user_id`, `created_at`, `last_seen_at`, `ip`, `user_agent`, `revoked_at` server-side.

Rotate the session id at login, at 2FA completion and on role change. Provide "log out of all devices". Revoke all sessions on phone number change and on staff disable.

## Delivery OTP (proof of delivery)
- 4-digit code generated when the order goes `out_for_delivery`, sent to the customer by SMS, stored hashed on `deliveries`.
- Rider enters it in the app; 5 attempts max, then fallback to photo proof + ops approval.
- Never shown in the rider app or ops panel.
