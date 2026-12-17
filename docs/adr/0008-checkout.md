# ADR 0008: Checkout ও order তৈরি

তারিখ: 2026-12-17 · অবস্থা: গৃহীত

## প্রবাহ (`POST /api/v1/checkout`)

Login করা customer এর cart থেকে **একটি transaction এ** order তৈরি হয়। মাঝপথে কিছু ব্যর্থ হলে
সব ফিরে যায়: slot, stock reservation বা order কিছুই থেকে যায় না।

1. **Idempotency:** client প্রতি চেষ্টায় একটি `idempotencyKey` (UUID) পাঠায়। একই key দিয়ে আবার
   পাঠালে একই order ফেরত আসে (200)। একসাথে দুটো request এলেও order একটাই হয়, unique index ও cart
   row lock এর কারণে।
2. **Cart যাচাই:** খালি cart, লুকানো পণ্য বা সীমার বেশি পরিমাণ থাকলে 409 `cart_invalid`।
3. **ঠিকানা:** customer এর নিজের ঠিকানা হতে হবে। সেই ঠিকানার এলাকাই order এর এলাকা।
4. **সময়:** scheduled হলে slot row lock করে `booked + 1` করা হয়। Slot পূর্ণ হলে 409 `slot_full`,
   cutoff পেরোলে 409 `slot_closed`। ASAP চলে শুধু `asapEnabled` হলে, খোলার সময়ের মধ্যে, আর
   `asapTargetMinutes` এর মধ্যে বন্ধ হওয়ার সময় না পেরোলে।
5. **দোকান ও stock:** ওই এলাকার সক্রিয় দোকানের offer গুলো lock করে line ভাগ করা হয়
   (`allocation.ts`):
   - এক দোকানেই সব পাওয়া গেলে সেই দোকান (একাধিক হলে কম খরচের টি)।
   - না পাওয়া গেলে যে দোকান সবচেয়ে বেশি line দিতে পারে সেখান থেকে, `sourcing.maxStoresPerOrder` পর্যন্ত।
   - একটি line কখনো দুই দোকানে ভাগ হয় না।
   - কোনো line না মিললে 409 `out_of_stock`।
   - বাছাই করা offer এ `reserved_qty` বাড়ে।
6. **দাম:** `priceOrder()` (PR 7) এখনকার zone pricing version দিয়ে হিসাব করে।
   - Minimum এর নিচে হলে 400 `below_min_order`।
   - COD সীমা ছাড়ালে 400 `cod_limit_exceeded`।
   - Server এর মোট customer এর দেখা মোট (`expectedTotalPaisa`) থেকে আলাদা হলে 409 `total_changed`,
     নতুন মোট ও ভাঙা হিসাবসহ। Customer না দেখে বেশি টাকা কখনো দেন না।
7. **লেখা হয়:**
   - `orders`: status COD হলে `placed`, online হলে `pending_payment`। সাথে address snapshot ও
     immutable pricing snapshot। নম্বর `GH-YYMMDD-NNNN`, Dhaka তারিখ অনুযায়ী।
   - দোকান প্রতি একটি `sourcing_requests`, SLA `sla_timers.storeAcceptMinutes`।
   - `order_items`: নাম, দাম ও cost এর snapshot।
   - `order_status_history`, `payments` (COD: `pending`), `outbox_events` (`order.placed`) ও audit log।
8. Cart খালি হয়, একই transaction এ।

## Online payment

bKash, Nagad ও SSLCommerz এর integration আসবে Phase 6 এ। তার আগে online method বাছলে 503 আসে,
"Online payment is not available yet"। কোনো payment ভান করে সফল দেখানো হয় না।

## Customer এর order দেখা

- `GET /api/v1/me/orders`: নতুন থেকে পুরনো, `before` cursor দিয়ে পাতা।
- `GET /api/v1/me/orders/{id}`: line, মোটের ভাঙা হিসাব ও status timeline। অন্যের order হলে 404।
- Cost price বা দোকানের তথ্য কখনো দেখানো হয় না।

## যা পরে আসবে

- Coupon এর হিসাব (pricing এ জায়গা আছে, `discountPaisa` এখন 0)।
- Order state machine (confirm, cancel ও reservation ছেড়ে দেওয়া), পরের PR এ।
- ASAP এর জন্য rider খালি আছে কি না যাচাই, rider module এর সাথে।
