# ADR 0013: Coupon

তারিখ: 2026-12-18 · অবস্থা: গৃহীত (মালিকের অনুমতিতে আমার সুপারিশ অনুযায়ী, সকালে রিভিউ হবে)

## ধরন

| ধরন             | কী হয়                                                              |
| --------------- | ------------------------------------------------------------------ |
| `flat`          | নির্দিষ্ট টাকা ছাড়, পণ্যের মোটের বেশি নয়                              |
| `percent`       | শতাংশ ছাড় (নিচে round), চাইলে সর্বোচ্চ সীমা (`maxDiscountPaisa`)     |
| `free_delivery` | delivery fee মাফ; small-order fee থাকে (আপনার আগের সিদ্ধান্ত অনুযায়ী) |

নিয়ম: শুরু ও শেষের সময়, ন্যূনতম পণ্যের মোট, মোট ব্যবহারের সীমা, প্রতি customer এর সীমা (default ১),
শুধু প্রথম order, আর নির্দিষ্ট zone। সব মান admin ঠিক করেন, code এ কোনো টাকার অঙ্ক নেই।

## Checkout

- এক order এ একটি coupon। Checkout এর transaction এর ভেতরে coupon row lock করে আবার যাচাই হয়,
  তাই শেষ ব্যবহারটি দুটো order একসাথে নিতে পারে না।
- ভুল হলে 400, সাথে কারণ: `coupon_invalid`, `coupon_expired`, `coupon_zone`, `coupon_min_order`,
  `coupon_used_up`, `coupon_first_order`।
- Coupon এর তথ্য order এর pricing snapshot এ থাকে, আর `coupon_redemptions` এ ব্যবহার লেখা হয়।
- Order বাতিল হলে ব্যবহার ফেরত যায় (`voided_at`)।
- পণ্য কম পেলে ছাড় নতুন পণ্যের মোটের বেশি হয় না; free delivery coupon এর delivery মাফ থাকে।
  Order এর পরে ন্যূনতম মোটের শর্ত আর যাচাই হয় না, যাতে আমাদের ঘাটতির জন্য customer ছাড় না হারান।

## API

- Admin (`promotion:write`, admin surface, 2FA): `GET/POST /api/v1/admin/coupons`,
  `PATCH /api/v1/admin/coupons/[id]` (শুধু বিবরণ, শেষের সময়, চালু/বন্ধ, মোট সীমা; ছাড়ের মান
  প্রকাশের পর বদলায় না)। সব পরিবর্তন audit log এ।
- Customer: `POST /api/v1/me/coupons/check` বর্তমান cart এ কত ছাড় হবে দেখায় (১০ মিনিটে ২০ বার,
  code অনুমান ঠেকাতে)। Checkout এ `couponCode`।
