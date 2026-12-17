# Critical User Journeys (Regression Suite)

These must pass on every pull request once the related feature exists. Add a journey here when a new core flow ships. IDs are stable; reference them in bugs and tests.

## Customer
| ID | Journey | Key assertions |
|---|---|---|
| J-01 | Sign in with phone OTP | Wrong OTP rejected; 6th attempt locked; session cookie flags correct |
| J-02 | Browse category, search (English + Bangla), view product, choose variant | Correct price per variant; out-of-stock disabled |
| J-03 | Add to cart → checkout → Cash on Delivery | Order created once (double-click safe); totals match server |
| J-04 | Checkout → bKash/Nagad/SSLCommerz sandbox success | Order `confirmed` only after verification |
| J-05 | Online payment fails / cancelled | Order `payment_failed`; stock released; can retry |
| J-06 | Out-of-zone address | Checkout blocked with waitlist message |
| J-07 | Apply valid / invalid / expired coupon | Correct discount; clear errors |
| J-08 | Substitution approval (price higher) | Accept updates total; timeout removes line |
| J-09 | Track order and see status updates | Timeline matches `order_events` |
| J-10 | Cancel order before sourcing | Refund created if prepaid |

## Store portal
| ID | Journey | Key assertions |
|---|---|---|
| S-01 | Accept allocation, pick items, mark not-found | Only own store's lines visible |
| S-02 | Update stock | Audit log written; cannot go negative |

## Operations
| ID | Journey | Key assertions |
|---|---|---|
| O-01 | Live order board, reassign store line | Transition rules enforced |
| O-02 | Assign rider | Only riders in zone and available |
| O-03 | Status override with reason | Requires ops_manager; audit logged |
| O-04 | COD reconciliation | Discrepancy flagged |

## Rider
| ID | Journey | Key assertions |
|---|---|---|
| R-01 | Accept task, pick up, deliver with customer OTP | Wrong OTP rejected; delivered only with proof |
| R-02 | Delivery failed (customer unreachable) | Reason required; ops notified |

## Admin
| ID | Journey | Key assertions |
|---|---|---|
| A-01 | Create product with variants and Bangla name | Appears in catalog and search |
| A-02 | Change price | Existing orders unchanged (snapshot) |
| A-03 | Create staff user and assign role | Only super_admin can assign admin |
| A-04 | Issue refund above limit | Needs ops_manager/admin; audit logged |

## Cross-cutting
| ID | Check |
|---|---|
| X-01 | Every role blocked from every other role's panel (403) |
| X-02 | Home, category, product, cart, checkout meet performance budgets |
| X-03 | axe: zero serious/critical on all key pages |
