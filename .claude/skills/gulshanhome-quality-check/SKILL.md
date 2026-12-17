---
name: gulshanhome-quality-check
description: Quality gate for every Gulshan Home feature - functional, Playwright browser, responsive, API, database, security, accessibility, performance and regression testing, plus bug reporting. Use after implementing or changing any feature, before marking work done, before a release, or when the user asks to test, verify, QA or review something.
---

# Gulshan Home Quality Check

No feature is "done" until it passes this quality gate. Run the relevant sections, record results honestly, and report failures with evidence. Never mark a check as passed without running it.

Detailed references:
- Playwright setup, conventions and example tests: [references/playwright-guide.md](references/playwright-guide.md)
- Bug report template and severity levels: [references/bug-report-template.md](references/bug-report-template.md)
- Critical user journeys for regression: [references/critical-journeys.md](references/critical-journeys.md)

The rules being tested come from the other project skills: UI rules from `gulshanhome-design-system`, business rules from `gulshanhome-ecommerce`, security rules from `gulshanhome-security`. This skill defines **how to verify** them, not the rules themselves.

## Workflow

1. **Scope** — list what changed (files, endpoints, screens, tables) and which critical journeys it touches.
2. **Pick checks** using the matrix below.
3. **Run automated checks** (lint, type check, unit, integration, Playwright).
4. **Run manual/visual checks** for UI changes (screenshots at the four widths).
5. **Record results** in the Quality Report format (end of this file).
6. **File bugs** for every failure using the bug template; fix or explicitly defer with the user's agreement.
7. **Re-run only what failed** after each fix; run the full regression suite before a release.

### Which checks to run

| Change type | Functional | Playwright | Responsive | API | DB | Security | A11y | Perf | Regression |
|---|---|---|---|---|---|---|---|---|---|
| UI component / page | ✓ | ✓ | ✓ | | | | ✓ | ✓ | journeys touched |
| API endpoint | ✓ | | | ✓ | ✓ | ✓ | | ✓ | journeys touched |
| Schema / migration | ✓ | | | ✓ | ✓ | | | ✓ | full |
| Auth, payments, RBAC | ✓ | ✓ | | ✓ | ✓ | ✓ (full) | | | full |
| Release candidate | all | all | all | all | all | all | all | all | full |

## 1. Functional testing
- [ ] Happy path works end to end as specified.
- [ ] Edge cases: empty, zero, max quantity, out of stock, inactive product, out-of-zone address, expired coupon, closed slot.
- [ ] Error paths show human-readable messages and recover.
- [ ] Unit tests for pure logic (pricing, state machine transitions, coupon rules) — every allowed and disallowed transition.
- [ ] Bangla and English content displays correctly.

## 2. Playwright browser testing
- E2E tests live in `e2e/` (or `tests/e2e/`), one spec per journey, using page objects and `data-testid` / role selectors (prefer `getByRole`).
- Run on Chromium, WebKit (Safari, common on iPhone in Gulshan) and a mobile device profile.
- Use seeded test data and sandbox payments; never hit production.
- Capture trace, screenshot and video on failure.
- See [references/playwright-guide.md](references/playwright-guide.md).

## 3. Responsive testing
Check at **360×800, 768×1024, 1024×768, 1440×900** (plus 390×844 iPhone):
- [ ] No horizontal scroll, overlapping or clipped text (including long Bangla strings).
- [ ] Touch targets ≥ 44px (rider ≥ 56px).
- [ ] Sticky bars don't cover content or the keyboard on mobile forms.
- [ ] Tables become cards below 768px in panels.
- [ ] Images keep aspect ratio and load the right size.
Use Playwright `toHaveScreenshot()` for key pages; review diffs, don't blindly update snapshots.

## 4. API testing
For every endpoint touched:
- [ ] 200/201 with correct schema (validate response against the shared schema).
- [ ] 400 on invalid input (missing, wrong type, too long, unknown fields).
- [ ] 401 unauthenticated, 403 wrong role, 403/404 other owner's object.
- [ ] 409 for invalid state transitions and idempotency conflicts.
- [ ] 429 when rate limited.
- [ ] Idempotency: same key twice → one effect.
- [ ] Pagination, filtering and sorting limits.
- [ ] No sensitive fields in responses (hashes, cost price to customers, full phone to riders).

## 5. Database validation
- [ ] Migrations run forward cleanly on an empty DB and on a copy of seeded data; rollback (or forward-fix plan) documented.
- [ ] Constraints exist for invariants (stock ≥ 0, refunds ≤ captured, unique keys).
- [ ] After a checkout test: order, lines, events, payment and reservations rows are all consistent; totals = sum of components.
- [ ] After cancel: reservations released, refund row created when prepaid.
- [ ] Indexes used for hot queries (`EXPLAIN` the order list, product search, rider tasks).
- [ ] No N+1 queries in list endpoints.

## 6. Security checks
Run the rows of `gulshanhome-security` → `references/vulnerability-checklist.md` relevant to the change. Minimum for any endpoint: IDOR test with a second account, XSS payload in every text input rendered anywhere, price/quantity tampering, rate limit test. Plus automated: dependency audit (no high/critical), secret scan, security headers check.

## 7. Accessibility testing
- [ ] Automated: `@axe-core/playwright` on every key page → zero serious/critical violations.
- [ ] Keyboard-only walk-through of the changed flow (tab order, focus visible, no traps, Esc closes dialogs).
- [ ] Screen reader spot check (NVDA on Windows or VoiceOver) for forms, cart updates and order status.
- [ ] Contrast and zoom (200%) per the design-system checklist.

## 8. Performance checks
Budgets (mobile, throttled "Fast 4G", mid-range Android):
| Metric | Budget |
|---|---|
| LCP | ≤ 2.5 s |
| INP | ≤ 200 ms |
| CLS | ≤ 0.1 |
| JS per route (gzip) | ≤ 170 KB initial |
| API p95 (catalog/cart) | ≤ 300 ms |
| API p95 (checkout) | ≤ 800 ms |
- [ ] Lighthouse CI on home, category, product, cart, checkout: performance ≥ 90, accessibility ≥ 95.
- [ ] Images optimized (WebP/AVIF, `srcset`, lazy below the fold).
- [ ] For checkout and order endpoints, a simple load test (k6 or autocannon) at expected peak × 3 without errors.

## 9. Regression testing
- Critical journeys in [references/critical-journeys.md](references/critical-journeys.md) must always pass.
- Every fixed bug gets a test that would have caught it.
- Run the full suite in CI on every pull request; block merge on failure.
- Never skip, disable or delete a failing test to get green; fix the cause or file a bug and tell the user.

## 10. Bug reporting
Use [references/bug-report-template.md](references/bug-report-template.md). Every bug needs: title, severity, environment, steps, expected vs actual, evidence (screenshot/trace/log with secrets removed), suspected area.

## Quality Report (output format)
At the end of a check, report in this shape:

```
## Quality Report — <feature> — <date Asia/Dhaka>
Scope: <what changed>
| Area | Result | Notes |
|---|---|---|
| Functional | ✅ / ❌ / ⏭ skipped (why) | |
| Playwright | | x passed, y failed |
| Responsive | | widths checked |
| API | | |
| Database | | |
| Security | | |
| Accessibility | | axe violations |
| Performance | | LCP/INP/CLS |
| Regression | | |
Bugs filed: <list with severity>
Verdict: READY / NOT READY (blocking: ...)
```
A release is **NOT READY** while any Critical or High bug is open.
