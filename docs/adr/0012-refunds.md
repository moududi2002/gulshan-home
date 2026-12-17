# ADR 0012: Refund এর ops API

তারিখ: 2026-12-18 · অবস্থা: গৃহীত (মালিকের অনুমতিতে আমার সুপারিশ অনুযায়ী, সকালে রিভিউ হবে)

## ধাপ

1. **অনুরোধ** `POST /api/v1/ops/orders/[id]/refunds` (`refund:create`, ops agent নিজের zone এ)।
   Order এর যে payment এর টাকা আসলেই এসেছে (`succeeded` বা `partially_refunded`), সেখান থেকে।
   বাকি থাকা টাকার বেশি চাইলে 400, সাথে কত ফেরত দেওয়া যায়। Idempotency key প্রতি order এ আলাদা।
2. **অনুমোদন** (৳1,000 এর বেশি হলে, refund policy থেকে): `.../refunds/[id]/approve`
   (`refund:approve`, ops_manager বা super_admin), যিনি অনুরোধ করেছেন তিনি ছাড়া অন্য কেউ।
   `.../reject` কারণসহ।
3. **টাকা ফেরত লেখা** `.../refunds/[id]/complete` রেফারেন্সসহ (নগদ রসিদ বা transfer এর trx id)।
   Payment `refunded` বা `partially_refunded` হয়, `refund.succeeded` event যায়।

## Order এর status

- বাতিল বা ফেরত আসা order এ refund খুললে order `refund_pending` হয়।
- সব refund শেষ হলে order `refunded` হয়।
- Delivered order এ আংশিক refund (যেমন নষ্ট পণ্য) হলে order `delivered` ই থাকে।

## যা ইচ্ছা করে করা হয়নি

- bKash, Nagad, SSLCommerz এর refund হাতে "সফল" লেখা যায় না: 503 `gateway_not_connected`। এগুলো
  gateway এর refund API দিয়ে যাবে (Phase 6)। নাহলে টাকা না গিয়েও system এ "ফেরত হয়েছে" দেখাত।
- Prepaid order এ পণ্য কম পেলে পার্থক্য ফেরত স্বয়ংক্রিয় হবে gateway যুক্ত হলে।
- সব ধাপ audit log এ যায়। Database trigger refund এর মোট payment এর বেশি হতে দেয় না।
