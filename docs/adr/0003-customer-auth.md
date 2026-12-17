# ADR 0003 — Customer phone OTP login and sessions

- Status: accepted
- Date: 2026-12-18

## Decision

- Customers log in with a Bangladeshi mobile number and a 6-digit SMS code (PRD Q17/Q18). No passwords.
- Codes come from a CSPRNG, are stored as `HMAC-SHA256(challengeId:code, OTP_PEPPER)`, expire after 5 minutes, allow 5 attempts (counter incremented atomically before comparing) and work once.
- Send limits: 1 per 60 s, 5 per hour, 10 per day per phone (checked under a per-phone advisory lock); 20 sends per hour and 10 verifies per 15 minutes per IP.
- Rate-limit counters live in PostgreSQL (`rate_limits`, fixed window) so they hold across app instances. Redis can replace this later behind the same `consumeRateLimit` call.
- Server-side sessions: 256-bit random token in the `__Host-gh_session` cookie (`HttpOnly; Secure; SameSite=Lax`); only `sha256(token)` is stored. Lifetimes per surface follow the security skill (customer 30 days idle / 90 days absolute). Login rotates the session; logout and "log out of all devices" revoke server-side.
- State-changing auth endpoints require our `Origin` (CSRF defence on top of SameSite=Lax). JSON bodies are size-capped and validated with strict Zod schemas.
- Every failure says only "wrong or expired code", so responses do not reveal whether a number has an account or is disabled.
- No SMS gateway is chosen yet. Outside development the API answers 503 instead of pretending a code was sent. In development `SMS_PROVIDER=console` + `DEV_OTP_LOG=true` prints codes to the server log; production refuses to start with `DEV_OTP_LOG=true`.
- Client IP is read from `X-Real-IP` only when `TRUST_PROXY=true` (behind Nginx).

## Not in this step

Staff login (admin, ops, store, support, rider) with TOTP or device binding comes with the RBAC step.

## Endpoints

| Method | Path                       | Purpose                                                               |
| ------ | -------------------------- | --------------------------------------------------------------------- |
| POST   | `/api/v1/auth/otp/request` | `{ phone }` → `{ challengeId, expiresInSeconds, resendAfterSeconds }` |
| POST   | `/api/v1/auth/otp/verify`  | `{ phone, challengeId, code }` → sets session cookie                  |
| GET    | `/api/v1/auth/session`     | Current customer (`phoneMasked`) or `{ user: null }`                  |
| POST   | `/api/v1/auth/logout`      | Revokes this session (`?all=1` all devices)                           |
