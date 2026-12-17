# Bug Report Template

## Severity levels
| Severity | Meaning | Examples | Release |
|---|---|---|---|
| **Critical** | Money, security or data loss; core flow down | Order marked paid without payment; IDOR exposes addresses; checkout fails for all | Blocks release, fix immediately |
| **High** | Core journey broken for some users, no workaround | COD fails on iPhone Safari; rider can't mark delivered | Blocks release |
| **Medium** | Feature partly broken, workaround exists | Coupon error message wrong; filter resets on back | Fix before next release |
| **Low** | Cosmetic / minor | 2px misalignment, typo | Backlog |

## Template
```markdown
### [Severity] <Short title: what is broken, where>

**Surface:** customer / admin / ops / store / rider / API
**Environment:** local / staging — commit <sha> — browser + device + width
**Area / suspected file:** <e.g. services/checkout.ts>
**Related journey:** <J-03 Checkout COD>

**Steps to reproduce**
1. …
2. …
3. …

**Expected:** …
**Actual:** …

**Evidence:** screenshot / Playwright trace path / log excerpt (secrets, OTPs, tokens and full phone numbers removed)
**Frequency:** always / intermittent (x of y)
**Impact:** who is affected and how
**Proposed fix (optional):** …
**Regression test added:** yes (path) / pending
```

## Rules
- One bug per report. Title states the symptom, not the guess.
- Reproduce before filing; if intermittent, say so with the rate.
- Never paste real customer data; use seeded test data.
- When fixed: link the fix and the test that now covers it.
