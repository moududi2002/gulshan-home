# ADR 0009: Order state machine

তারিখ: 2026-12-17 · অবস্থা: গৃহীত

## নিয়ম

- Order এর status বদলায় শুধু `transitionOrder()` দিয়ে। এর বাইরে কোনো code এ
  `update orders set status` চলবে না।
- কোন status থেকে কোন status এ যাওয়া যায়, তার তালিকা `order-state.ts` এর `TRANSITIONS` এ আছে,
  PRD এর diagram অনুযায়ী। তালিকার বাইরে কিছু চাইলে 409 `invalid_transition`।
- কে কী করতে পারে:

| কে                                                  | কী করতে পারে                                                                                                                                         |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Customer                                            | `pending_payment`, `placed` বা `confirmed` অবস্থায় নিজের order বাতিল (sourcing শুরুর আগে)                                                               |
| Ops (`order:transition:ops`, agent শুধু নিজের zone এ) | confirm, sourcing, availability নিশ্চিত, packed, rider assign, ব্যর্থ delivery থেকে আবার চেষ্টা বা ফেরত, আর packed এর আগে বাতিল (কারণসহ, `order:cancel`) |
| Rider (rider app, পরে)                              | picked_up, out_for_delivery, delivered বা delivery_failed, প্রমাণসহ                                                                                   |
| System                                              | verified payment এর পর `placed`, payment timeout, refund এর ধাপ                                                                                      |
| Ops manager override (`order:override_status`)      | তালিকার যেকোনো ধাপ, কমপক্ষে ১০ অক্ষরের কারণসহ। আলাদা audit action হয়।                                                                                  |

- **Guard:**
  - `pending_payment → placed` চলে শুধু verified ও succeeded payment থাকলে।
  - `confirmed → sourcing` চলে প্রতিটি item এর দোকান ঠিক হলে।
  - `availability_confirmed` চলে কোনো item অমীমাংসিত না থাকলে এবং কোনো substitution প্রস্তাব খোলা না থাকলে।
- **Optimistic lock:** ops কে `expectedVersion` পাঠাতে হয়। অন্য কেউ আগেই বদলে থাকলে 409 `stale_version`।

## একই transaction এ যা ঘটে

- **`cancelled` বা `payment_failed`:**
  - আলাদা রাখা stock ফেরত যায়।
  - Slot এর জায়গা খালি হয়।
  - দোকানের sourcing request বাতিল হয়, খোলা substitution প্রস্তাবও বাতিল হয়।
  - টাকা না দেওয়া payment `cancelled` হয়। Verified online payment যেমন আছে তেমন থাকে, refund flow সেটা সামলাবে।
- **`delivered`:** আলাদা রাখা stock বিক্রি হওয়া stock হয়ে যায় (`stock_qty` ও `reserved_qty` দুটোই কমে)।
  Store pick API এলে এই কাজ pick এর সময় হবে।
- **সময় লেখা হয়:** `confirmedAt`, `deliveredAt`, `cancelledAt` ও বাতিলের কারণ।
- **প্রতিবার লেখা হয়:**
  - `order_status_history`, actor ও কারণসহ।
  - `outbox_events` এ `order.status_changed` (SMS ও notification পরে worker পাঠাবে)।
  - Staff বা customer হলে audit log।

## API

- `POST /api/v1/me/orders/{id}/cancel` (customer)
- `GET /api/v1/ops/orders?status=&zone=&page=` (ops board। agent শুধু নিজের zone দেখেন, customer এর ফোন বা ঠিকানা থাকে না)
- `POST /api/v1/ops/orders/{id}/transition` `{ to, expectedVersion, reason?, override? }`

## Worker এর কাজ (function তৈরি, worker process পরে)

- `expireUnpaidOrders()`: `sla_timers.onlinePaymentPendingMinutes` (৩০ মিনিট) পেরোনো unpaid
  online order কে `payment_failed` করে, ফলে stock ও slot ছাড়া পায়।
