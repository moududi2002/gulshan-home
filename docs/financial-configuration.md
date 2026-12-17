# Financial ও Operational Configuration — নকশা ও ব্যাখ্যা

- তারিখ: 2026-12-18
- অবস্থা: প্রথম সংস্করণ (database, service ও test)। Super Admin dashboard-এর UI Phase 5-এ আসবে, আর API-তে permission check বসবে RBAC ধাপে।

## ১. মূল নীতি

1. **কোনো টাকার অঙ্ক কোডে লেখা থাকবে না।** Delivery fee, free delivery-র সীমা, small-order fee, COD সীমা, refund approval-এর সীমা আর rider-এর পেমেন্ট সবই PostgreSQL-এর টেবিলে থাকে। কোড শুধু টেবিল পড়ে হিসাব করে।
2. **প্রতিটি পরিবর্তন একটি নতুন "version"।** পুরোনো মান কখনো মুছে বা বদলে ফেলা হয় না। প্রতিটি version-এর একটি কার্যকর সময়সীমা থাকে, `effective_from` থেকে `effective_to` পর্যন্ত।
3. **অর্ডার যে সময় দেওয়া হয়েছে, সেই সময়ের নিয়মই প্রযোজ্য।** প্রতিটি অর্ডারে কোন version ব্যবহার হয়েছে আর তার সব মান একটি অপরিবর্তনীয় snapshot হিসেবে রাখা হয়। পরে fee বদলালেও পুরোনো অর্ডারের হিসাব বদলায় না।
4. **সব হিসাব server-এ, integer paisa-য়।** ৳1 = 100 paisa, তাই float-এর ভুলের সুযোগ নেই।

## ২. Database টেবিল

| টেবিল                | কী রাখে                                                                                                   | Scope                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `zone_pricing_rules` | Delivery fee, free delivery-র ন্যূনতম subtotal, small-order fee ও তার সীমা, ন্যূনতম অর্ডার, COD-এর সর্বোচ্চ সীমা | প্রতিটি zone আলাদা                         |
| `rider_pay_rules`    | প্রতি delivery-র base, কত মিটার base-এ ধরা, প্রতি অতিরিক্ত km-এর allowance, peak-hour সময় ও bonus            | সব zone (zone_id খালি), অথবা নির্দিষ্ট zone |
| `refund_policies`    | কত টাকার বেশি refund-এ ops manager-এর অনুমোদন লাগবে                                                        | পুরো সিস্টেম                                |
| `rider_earnings`     | প্রতিটি সফল delivery-র rider পেমেন্ট: base, distance, peak, bonus, মোট, আর কোন rule version দিয়ে হিসাব      | প্রতি delivery assignment-এ একটি           |

প্রতিটি rule টেবিলে এই কলামগুলোও আছে:

| কলাম                             | কাজ                                                            |
| -------------------------------- | -------------------------------------------------------------- |
| `effective_from`, `effective_to` | কখন থেকে কখন পর্যন্ত কার্যকর (`effective_to` খালি মানে এখনো চলছে) |
| `supersedes_id`                  | এটা কোন আগের version-কে বদলেছে, অর্থাৎ **আগের মান**             |
| `reason`                         | পরিবর্তনের কারণ (বাধ্যতামূলক)                                     |
| `created_by`, `created_at`       | **কে** আর **কখন** বদলেছে                                       |

ফলে history আলাদা টেবিলে রাখতে হয় না। টেবিলটাই পুরো ইতিহাস: আগের মান, নতুন মান, কে, কখন আর কার্যকর তারিখ সবই এখানে পাওয়া যায়। প্রতিটি পরিবর্তন `audit_logs`-এও `before` ও `after` সহ লেখা হয়।

অর্ডার, refund ও rider earning-এ যা যোগ হয়েছে:

- `orders.zone_pricing_rule_id` + `orders.pricing_snapshot`: কোন version ব্যবহার হয়েছে, তার সব মান, আর পুরো breakdown (subtotal, discount, delivery fee, small-order fee, VAT, rounding, মোট)।
- `refunds.refund_policy_id`, `approval_threshold_paisa`, `requires_approval`: refund চাওয়ার সময় কোন নিয়ম ছিল।
- `rider_earnings.pay_rule_id` + `breakdown`: rider কেন এই টাকা পেলেন, তা পরিষ্কারভাবে দেখানো যায়।

আগে fee-র কলামগুলো `service_zones` টেবিলে ছিল, কোনো history ছাড়া। একই তথ্য যাতে দুই জায়গায় না থাকে, সেগুলো সরিয়ে `zone_pricing_rules`-এ আনা হয়েছে। `delivery_personnel.per_delivery_rate_paisa` আর `delivery_assignments.earning_paisa`-ও একই কারণে সরানো হয়েছে।

## ৩. Database নিজে যা আটকায়

| নিয়ম                                                                                    | কীভাবে                                        |
| --------------------------------------------------------------------------------------- | --------------------------------------------- |
| একই scope-এ দুটি version একই সময়ে কার্যকর হতে পারবে না                                    | Exclusion constraint (`btree_gist`)           |
| কোনো version-এর মান বদলানো বা মুছে ফেলা যাবে না                                          | Trigger। শুধু ভবিষ্যতের `effective_to` সরানো যায় |
| অর্ডারের pricing snapshot বদলানো যাবে না                                                 | Trigger                                       |
| Rider earning শুধু `delivered` assignment-এর জন্য, একবারই                                  | Trigger + unique index                        |
| Earning-এর টাকার অঙ্ক পরে বদলানো বা মুছে ফেলা যাবে না (শুধু status: approved, paid, voided) | Trigger                                       |
| Earning-এর মোট = base + distance + peak + bonus                                         | CHECK                                         |
| ৳1,000-এর বেশি refund অনুমোদন ছাড়া processing-এ যাবে না                                  | CHECK                                         |

## ৪. প্রথম মান (আপনার সিদ্ধান্ত, seed-এ বসানো)

| বিষয়                                        | মান                                                                                                                                        |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Delivery fee (Gulshan 1, Gulshan 2, Banani) | ৳60                                                                                                                                        |
| Free delivery                               | Item subtotal ৳1,500 বা তার বেশি হলে                                                                                                       |
| Small-order fee                             | Item subtotal ৳500-এর কম হলে ৳30, free delivery থাকলেও                                                                                     |
| COD সর্বোচ্চ                                  | মোট ৳5,000। এর বেশি হলে online payment লাগবে                                                                                               |
| Refund approval                             | ৳1,000-এর বেশি হলে ops manager-এর অনুমোদন, যিনি অনুরোধকারী নন                                                                                |
| Rider                                       | প্রতিটি সফল delivery-তে base ৳30। Distance allowance, peak bonus ও অন্য bonus শুরুতে ০, admin ঠিক করবেন। Cancelled delivery-তে কোনো পেমেন্ট নেই |

Free delivery আর small-order fee-র সীমা coupon-এর **আগের** item subtotal ধরে হিসাব হয়। চাইলে এটা বদলানো যাবে।

## ৫. কোড কোথায়

| ফাইল                                                                    | কাজ                                                                                      |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/server/db/schema/finance.ts`                                       | Rule টেবিল                                                                               |
| `drizzle/0003_financial_config.sql`, `0004_financial_config_guards.sql` | Migration, constraint ও trigger                                                          |
| `src/server/modules/finance/pricing.ts`                                 | অর্ডারের মোট হিসাব (pure function, unit test সহ)                                          |
| `src/server/modules/finance/rider-earnings.ts`                          | Rider পেমেন্ট হিসাব, Asia/Dhaka সময়ে peak hour                                            |
| `src/server/modules/finance/refund-policy.ts`                           | অনুমোদন লাগবে কি না                                                                       |
| `src/server/modules/finance/config.service.ts`                          | কোন সময়ে কোন version কার্যকর তা পড়া, নতুন version schedule করা, ভবিষ্যতের version বাতিল করা |
| `src/server/modules/finance/finance.service.ts`                         | `priceOrder` (checkout-এর জন্য), `recordRiderEarning`, `requestRefund`, `approveRefund`   |

## ৬. পরিবর্তন কীভাবে কাজ করে (উদাহরণ)

1. Super Admin লেখেন: "১ জানুয়ারি থেকে Gulshan 1-এর delivery fee ৳70, কারণ: জ্বালানির দাম"।
2. `scheduleZonePricing` একটি নতুন version তৈরি করে, যেখানে `effective_from` = ১ জানুয়ারি। বর্তমান version-এর `effective_to` = ১ জানুয়ারি বসে যায়।
3. ৩১ ডিসেম্বরের অর্ডারে ৳60, ১ জানুয়ারির অর্ডারে ৳70 লাগে। ডিসেম্বরের অর্ডারের snapshot-এ ৳60-ই থেকে যায়।
4. ১ জানুয়ারির আগে মত বদলালে `cancelScheduledZonePricing` দিয়ে বাতিল করা যায়। তখন আগের ৳60 version আবার খোলা-শেষ হয়ে যায়। কার্যকর হয়ে যাওয়া version বাতিল করা যায় না, শুধু নতুন version দিয়ে বদলানো যায়।
5. অতীতের তারিখ দেওয়া যায় না, কারণ সেটা ইতিহাস বদলে দেবে।

## ৭. ভবিষ্যতের জন্য প্রস্তুত

- **Zone-ভিত্তিক দাম:** এখনই প্রতিটি zone-এর আলাদা version আছে।
- **Distance-ভিত্তিক charge:** Rider-এর জন্য আছে। Customer-এর delivery fee-তে distance চাইলে `zone_pricing_rules`-এ কলাম যোগ করে নতুন version দিলেই হবে।
- **Peak-hour incentive:** `rider_pay_rules.peak_windows` (দিন ও সময়, Asia/Dhaka)।
- **Promotional delivery discount:** `free_delivery` coupon ইতিমধ্যে delivery fee মাফ করে (small-order fee নয়)।

## ৮. বাকি কাজ

- Super Admin dashboard-এর screen (Phase 5)।
- API endpoint ও permission (`settings:write`, `refund:create`, `refund:approve`) RBAC ধাপে।
- Checkout service `priceOrder` ব্যবহার করবে (checkout ধাপে)।
