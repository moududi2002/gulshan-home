# ADR 0015: Rider এর কাজের ধারা আর COD হিসাব

তারিখ: 2026-12-18 · অবস্থা: গৃহীত (মালিকের অনুমতিতে আমার সুপারিশ অনুযায়ী, সকালে রিভিউ হবে)

## ধাপ

| কে    | API                                                        | Order এর status                       |
| ----- | ---------------------------------------------------------- | ------------------------------------- |
| Ops   | `POST /api/v1/ops/orders/[id]/assign-rider`                | packed → delivery_assigned            |
| Rider | `POST /api/v1/rider/assignments/[id]/accept`               | (একই)                                 |
| Rider | `.../pickup` (সব দোকানের ব্যাগ ready হলে)                   | → picked_up                           |
| Rider | `.../start`                                                | → out_for_delivery                    |
| Rider | `.../deliver` (customer এর ৪ অঙ্কের code, COD হলে নগদ টাকা) | → delivered                           |
| Rider | `.../fail` (কারণসহ)                                        | → delivery_failed                     |
| Ops   | আবার `assign-rider` (দ্বিতীয় চেষ্টা, নতুন code)               | rider `start` দিলে → out_for_delivery |

- Rider শুধু নিজের zone এর আর নিজের delivery দেখে ও বদলায়; অন্যের হলে 404।
- Order এর status প্রতিটি ধাপে state machine দিয়েই বদলায়, একই transaction এ।

## Delivery code

- Rider assign হলে ৪ অঙ্কের নতুন code তৈরি হয়, শুধু customer পান (এখন in-app; SMS provider ঠিক হলে
  SMS)। Database এ শুধু HMAC hash থাকে; rider বা ops code দেখেন না।
- ৫ বার ভুল হলে আটকে যায় (429), তখন ops সামলাবে। দ্বিতীয় চেষ্টায় আগের code আর কাজ করে না।
- ছবি দিয়ে প্রমাণ (schema তে আছে) আসবে file upload তৈরি হলে।

## গোপনীয়তা

- Rider এর তালিকায় customer এর নাম আর ঠিকানা থাকে শুধু চলতি delivery তে। ফোন নম্বর পুরোটা দেখা
  যায় শুধু ব্যাগ হাতে নেওয়ার পর (picked_up, out_for_delivery); তার আগে `+880171****678`।
- শেষ হওয়া delivery তে customer এর কোনো তথ্য থাকে না।

## টাকা

- COD: rider যত টাকা পেয়েছেন বলেন তা `cod_collections` এ লেখা হয়, payment `succeeded` হয়।
- Shift শেষে ops_manager (`cod:reconcile`) মিলিয়ে নেন; গরমিল থাকলে কারণ লিখতেই হবে, বা dispute।
- Delivery হলেই rider এর আয় (৳30 base + দূরত্ব + peak, delivery এর সময়ের rule অনুযায়ী) লেখা হয়।
  Rider `GET /api/v1/rider/earnings` এ দেখেন। বাতিল বা ব্যর্থ delivery তে আয় হয় না (আপনার সিদ্ধান্ত)।
