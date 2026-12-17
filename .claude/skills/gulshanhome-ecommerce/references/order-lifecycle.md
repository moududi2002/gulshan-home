# Order and Delivery Lifecycle

## Order status state machine

```
                ┌──────────── payment_failed (terminal; may retry → new payment)
                │
pending_payment ┼──► confirmed ──► sourcing ──► packing ──► ready_for_pickup ──► out_for_delivery ──► delivered
                │        │             │           │               │                    │
                └────────┴─────────────┴───────────┴───────────────┴──► cancelled       └──► delivery_failed ──► returned
```

### Allowed transitions

| From | To | Who | Guard |
|---|---|---|---|
| pending_payment | confirmed | system (payment verified) | payment status = succeeded |
| pending_payment | payment_failed | system | gateway verify = failed, or timeout 30 min |
| pending_payment | cancelled | customer, system | — |
| confirmed | sourcing | system / ops | all lines allocated to a store |
| confirmed | cancelled | customer (before sourcing), ops, admin | reason required for staff |
| sourcing | packing | store_staff / ops | every line is picked, substituted or removed |
| sourcing | cancelled | ops, admin | reason required; triggers refund |
| packing | ready_for_pickup | store_staff / ops | bags counted |
| ready_for_pickup | out_for_delivery | rider | rider assigned and confirmed pickup at all stores |
| out_for_delivery | delivered | rider | proof captured (delivery OTP matches or photo); COD amount recorded |
| out_for_delivery | delivery_failed | rider | reason (`customer_unreachable`, `wrong_address`, `refused`) + attempt log |
| delivery_failed | out_for_delivery | ops | re-attempt scheduled |
| delivery_failed | returned | ops | items returned to store/hub; refund if prepaid |

Anything not in the table is rejected with `409 INVALID_TRANSITION`.

### Implementation pattern
```ts
// services/order-state.ts
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = { /* table above */ };

async function transitionOrder(orderId, to, actor, reason?) {
  return db.transaction(async (tx) => {
    const order = await tx.orders.lockForUpdate(orderId);          // SELECT ... FOR UPDATE
    if (!TRANSITIONS[order.status].includes(to)) throw new InvalidTransition(order.status, to);
    assertActorAllowed(actor, order.status, to);                    // RBAC + ownership
    await runGuards(tx, order, to);                                 // payment verified, proof, etc.
    await tx.orders.update(orderId, { status: to });
    await tx.orderEvents.insert({ orderId, from: order.status, to, actor, reason });
    await outbox.enqueue(tx, 'order.status_changed', { orderId, from: order.status, to }); // transactional outbox
  });
}
```
Side effects (SMS, push, rider assignment, refunds) run from the outbox consumer, not inside the request.

## Side effects per transition

| Transition | Effects |
|---|---|
| → confirmed | Allocate stores, notify stores, SMS to customer "Order confirmed" |
| → sourcing | Start store acceptance SLA timer |
| → packing | Calculate final weights, recompute totals, notify customer of changes |
| → ready_for_pickup | Auto-assign or prompt ops to assign rider |
| → out_for_delivery | Generate 4-digit delivery OTP (hash stored), SMS to customer with OTP + rider name |
| → delivered | Commit inventory, mark COD collection, request rating |
| → cancelled | Release reservations, refund if prepaid, notify stores and customer |
| → payment_failed | Release reservations after grace period |

## Delivery slots
- `ASAP` (target 30–45 min, only during operating hours and if rider capacity allows) and scheduled 1-hour slots.
- Slot capacity table per zone per slot; checkout decrements capacity in the same transaction.
- Cut-off: a slot closes 45 min before its start.

## SLA and escalation timers (defaults, configurable)
| Timer | Default | On breach |
|---|---|---|
| Store accepts allocation | 5 min | Escalate to ops, suggest reassignment |
| Picking complete | 20 min | Ops alert |
| Substitution approval | 10 min | Remove line, continue |
| Rider pickup after ready | 10 min | Reassign rider |
| Online payment pending | 30 min | `payment_failed` |
