---
name: gulshanhome-security
description: Production security rules for Gulshan Home - phone OTP authentication, sessions, role-based access control, API and database security, payment verification, input validation, rate limiting, audit logging and OWASP vulnerability prevention. Use when writing or reviewing auth, any API endpoint, database queries, payment callbacks, file uploads, admin/staff features, secrets or deployment config.
---

# Gulshan Home Security

Gulshan Home handles customer phone numbers, home addresses, payments and cash. Treat every endpoint as internet-facing and every client as hostile. Security is part of "done", not a later phase.

Detailed references:
- Roles and permission matrix: [references/rbac-matrix.md](references/rbac-matrix.md)
- OTP and session design: [references/auth-otp-sessions.md](references/auth-otp-sessions.md)
- Vulnerability prevention checklist (OWASP Top 10 mapped): [references/vulnerability-checklist.md](references/vulnerability-checklist.md)

Business flows these rules protect (checkout, payments, order states) are defined in the `gulshanhome-ecommerce` skill.

## Core principles
1. **Deny by default.** Every route declares its required permission; routes without one fail closed.
2. **Authorize on the server, per object.** Check role *and* ownership (a customer only sees their orders; a store only sees its own order lines; a rider only sees assigned deliveries).
3. **Never trust the client** for price, totals, status, role, user id, store id or payment result.
4. **Least privilege** for users, services, database roles and API keys.
5. **Secrets live in environment/secret manager only.** Nothing secret in git, client bundles, logs or error messages.
6. **Log security-relevant actions immutably** and never log secrets, OTPs, full tokens or card data.

## Workflow: adding or reviewing an endpoint
1. Define the input schema (Zod or equivalent) — types, lengths, formats, enums; reject unknown fields.
2. Declare the permission (from the RBAC matrix) and the ownership rule.
3. Apply rate limit tier (table below).
4. Use parameterized queries / ORM only; no string-built SQL.
5. Return minimal data (explicit DTO/select; never return the raw DB row with hashes or internal fields).
6. Errors: generic message to client, detailed log server-side with request id.
7. Write an audit log entry if the action is in the audit list.
8. Add tests for: unauthenticated (401), wrong role (403), other user's object (403/404), invalid input (400), rate limit (429).

## Authentication
- Customers: **phone number + SMS OTP** (BD numbers, E.164 `+8801XXXXXXXXX`). Optional email later.
- Staff (admin, ops, store, support): OTP **plus** a second factor (TOTP authenticator) for admin and ops_manager; staff accounts are created by admins only, never self-signup.
- Riders: phone OTP bound to a registered device; re-auth daily.
- Full OTP and session rules: [references/auth-otp-sessions.md](references/auth-otp-sessions.md). Key points: 6-digit CSPRNG code, stored hashed, 5-minute expiry, max 5 attempts, single use, resend cooldown, generic responses that do not reveal whether a number is registered.

## Sessions
- Server-side sessions (opaque random id, ≥128 bits) in an `HttpOnly; Secure; SameSite=Lax` cookie, `__Host-` prefix. If JWT is used, short-lived access (≤15 min) + rotating refresh token stored hashed with reuse detection.
- Rotate the session id on login and privilege change. Idle timeout: customers 30 days, staff 12 h, admin 8 h with re-auth for sensitive actions.
- Logout and "log out all devices" revoke server-side.

## Authorization (RBAC)
Roles: `customer`, `rider`, `store_staff`, `store_owner`, `support`, `ops_agent`, `ops_manager`, `admin`, `super_admin`. Permissions are strings like `order:read:own`, `order:transition:ops`, `refund:create`. Map roles → permissions in one place; check permissions, not role names, in code. See the matrix.

## API security
- HTTPS only, HSTS (`max-age=31536000; includeSubDomains`).
- CORS: explicit allowlist of our origins; no `*` with credentials.
- CSRF: SameSite cookies + CSRF token (or double-submit) on state-changing cookie-authenticated requests.
- Security headers: CSP (no `unsafe-inline` for scripts; nonces), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (geolocation only on rider/checkout pages), `frame-ancestors 'none'`.
- Request body size limits; pagination caps (`limit ≤ 100`).
- Use non-guessable ids (UUID/ULID) in URLs; human order numbers are display-only and never sufficient for access.
- Internal/admin APIs on a separate route prefix with stricter middleware; consider IP allowlist for super_admin.

## Database security
- App connects with a non-owner role: no DDL, no `SUPERUSER`. Migrations use a separate role.
- Parameterized queries only. Validate sort/filter column names against an allowlist.
- Encrypt in transit (TLS) and at rest. Back up daily with tested restore; backups encrypted.
- Sensitive fields: store OTPs, tokens, delivery OTPs **hashed**; consider column encryption for addresses' free-text notes if required.
- Constraints enforce invariants (non-negative stock, refund ≤ captured, unique provider_payment_id).
- Row-level ownership checks in queries (`WHERE user_id = $currentUser`), even if the API layer already checked.

## Payment verification
- Order becomes paid only after **server-to-server verification** with the gateway; compare amount, currency, order reference.
- Verify webhook/IPN signatures or validate via the gateway's query API; reject unsigned/mismatched calls.
- Idempotent callback handlers with webhook dedupe.
- Gateway credentials in secrets manager; separate sandbox and production keys; never exposed to the browser.
- Never store card numbers or MFS PINs. Refunds require elevated role and are audit logged.

## Input validation and output encoding
- Validate at the boundary with schemas: phone `^\+8801[3-9]\d{8}$`, quantities 1–max, strings trimmed with max length, enums for statuses.
- Normalize Unicode (NFC) for Bangla text before storage and search.
- Encode output by context; rely on the framework's auto-escaping; never use `dangerouslySetInnerHTML` / `v-html` with user content (sanitize with DOMPurify if rich text is unavoidable).
- File uploads (product images, delivery proof): allowlist MIME + magic-byte check, max size, re-encode images, strip EXIF/GPS, random filenames, store in object storage, serve from a separate domain/CDN.

## Rate limiting
| Tier | Example routes | Limit (default) |
|---|---|---|
| OTP send | `/auth/otp/send` | 1 per 60 s per phone; 5 per hour per phone; 20 per hour per IP; daily cap per phone |
| OTP verify | `/auth/otp/verify` | 5 attempts per OTP; 10 per 15 min per IP |
| Auth'd writes | cart, checkout, address | 60/min per user |
| Coupon apply | `/cart/coupon` | 10/min per user (prevents code guessing) |
| Public reads | catalog, search | 300/min per IP |
| Webhooks | payment IPN | allowlist provider IPs where documented + signature |
Use a shared store (Redis) so limits work across instances; return `429` with `Retry-After`. Add bot protection (e.g. Cloudflare Turnstile) on OTP send if abuse appears.

## Audit logging
Append-only `audit_logs` (actor_id, actor_role, action, target_type, target_id, before/after diff with sensitive fields redacted, ip, user_agent, request_id, created_at). Must log:
- Login success/failure, OTP send/verify failures, 2FA changes, session revocation.
- Role/permission changes, staff account create/disable.
- Price, stock, promotion and coupon changes.
- Order status overrides, cancellations, refunds, substitution decisions by staff.
- COD reconciliation and adjustments.
- Data exports and access to customer PII in bulk.
Retain ≥ 1 year; restrict read access to `admin`/`super_admin`; ship to a separate store if possible.

## Secrets and configuration
- `.env` files are git-ignored; commit only `.env.example` with placeholder values.
- Rotate secrets on staff departure or suspected leak.
- Dependencies: lockfile committed, `npm audit`/`pnpm audit` (or equivalent) in CI, Dependabot/Renovate enabled.
- Error pages and logs never show stack traces in production.

## Privacy
- Mask phone numbers in rider/store views (`01XXX-XXX789`); use call masking or show full number only during active delivery.
- Collect only needed data; let customers delete their account (orders retained anonymized for accounting).

## Security definition of done
- [ ] Input schema with strict validation.
- [ ] Permission + ownership checks on server, with tests for 401/403/IDOR.
- [ ] Rate limit tier applied.
- [ ] No secrets in code, logs or client bundle.
- [ ] Audit log for listed actions.
- [ ] Vulnerability checklist reviewed for the change.
