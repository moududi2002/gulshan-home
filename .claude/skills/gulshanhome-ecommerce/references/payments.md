# Payments (Bangladesh)

Gateway APIs change. **Before implementing or changing a gateway integration, check the provider's current official developer documentation** (bKash Tokenized Checkout, Nagad merchant API, SSLCommerz) and use sandbox credentials from environment variables. Never hard-code keys.

## Supported methods
| Method | Flow type | Notes |
|---|---|---|
| bKash | Redirect / tokenized checkout (create → execute → query) | Most used in Dhaka |
| Nagad | Redirect (initialize → complete → verify) | |
| Cards, other MFS, net banking | Aggregator (e.g. SSLCommerz) with IPN + validation API | |
| Cash on Delivery (COD) | No gateway; rider collects | Order is `confirmed` immediately; may require phone OTP-verified account and an order value limit |

## Provider-agnostic interface
```ts
interface PaymentProvider {
  createPayment(input: { orderId; amountPaisa; idempotencyKey; callbackUrl }): Promise<{ providerPaymentId; redirectUrl }>;
  verifyPayment(providerPaymentId): Promise<{ status: 'succeeded'|'failed'|'pending'; amountPaisa; raw }>;
  refund(input: { providerPaymentId; amountPaisa; reason }): Promise<{ providerRefundId; status }>;
}
```
Each provider is an adapter. Business code never calls a gateway SDK directly.

## Online payment flow
1. Checkout creates order (`pending_payment`) and `payments` row (`initiated`) with an idempotency key.
2. Server calls `createPayment`, stores `provider_payment_id`, returns `redirectUrl`.
3. Customer pays on gateway page.
4. Gateway redirects browser to `/payments/{provider}/return` **and/or** calls the IPN/webhook.
5. In both handlers: look up payment by `provider_payment_id`, then call `verifyPayment` server-to-server. Only if the verified status is `succeeded` **and** amount and currency equal the stored amount, mark payment `succeeded` and transition order to `confirmed`.
6. Handlers are idempotent: if already `succeeded`, return success without side effects. Dedupe webhooks via `payment_events.payload_hash`.
7. A background job re-queries `pending` payments every few minutes until resolved or 30 min timeout.

## Refunds
- Triggered by cancellation, removed lines, substitution price reductions, or weight adjustments down.
- Partial refunds are allowed; sum of refunds ≤ captured amount (DB check).
- Refunds require role `admin` or `ops_manager` above a configurable amount and are audit logged.

## COD reconciliation
- Rider marks the collected amount at delivery; must equal `grand_total` unless ops records an adjustment with a reason.
- End of shift: rider hands over cash; ops confirms per `cod_collections` row; discrepancies flagged.

## Testing
- Use each provider's sandbox. Test success, failure, user-cancel, timeout, duplicate callback, amount mismatch, and late webhook after timeout.
- Security requirements for payments are in the `gulshanhome-security` skill (signature checks, secret storage, tampering).
