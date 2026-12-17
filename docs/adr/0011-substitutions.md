# ADR 0011: বদলি পণ্য আর দাম বদলের অনুমোদন

তারিখ: 2026-12-18 · অবস্থা: গৃহীত (মালিকের অনুমতিতে আমার সুপারিশ অনুযায়ী, সকালে রিভিউ হবে)

## কে কী করে

- Ops প্রস্তাব দেয় (`order:transition:ops`, নিজের zone এ), দুই রকম:
  - **বদলি পণ্য:** দোকান যে পণ্য পায়নি (`not_found`), তার জায়গায় অন্য পণ্য আর পরিমাণ। দাম হয়
    সেই পণ্যের এখনকার বিক্রয়মূল্য। Order এর zone এর কোনো দোকানে যথেষ্ট stock না থাকলে 409।
  - **দাম বদল:** এখনো pick না হওয়া একই পণ্যের নতুন একক দাম।
- দোকান প্রস্তাব দেয় না, কারণ দোকান বিক্রয়মূল্য দেখে না।

## কখন customer এর অনুমোদন লাগে

| অবস্থা                                            | অনুমোদন                                          |
| ------------------------------------------------ | ----------------------------------------------- |
| দাম কমে                                          | লাগে না, সাথে সাথে প্রযোজ্য                       |
| দাম বাড়ে                                         | লাগে                                            |
| "Best match", line এর দাম ১০% এর বেশি বাড়ে না    | লাগে না (customer আগেই best match বেছেছেন)      |
| "Best match", ১০% এর বেশি বাড়ে                   | লাগে                                            |
| "নির্দিষ্ট পণ্য", customer এর বাছা পণ্যই, সীমার মধ্যে | লাগে না                                         |
| "নির্দিষ্ট পণ্য", অন্য পণ্য                           | লাগে                                            |
| "ফোন করুন"                                        | সবসময় লাগে; ops ফোনে কথা বলে নোটসহ সিদ্ধান্ত লেখে |
| "বদলি চাই না"                                    | প্রস্তাব দেওয়া যায় না; পণ্য বাদ                    |

১০% সীমা settings এর `substitution.bestMatchMaxPriceIncreasePct` থেকে আসে।

## অপেক্ষার সময়

- অনুমোদন লাগলে order `awaiting_customer_approval` এ যায়, `approval_expires_at` বসে
  (`substitution.approvalTimeoutMinutes`, এখন ১০ মিনিট), আর `order.approval_requested` event যায়
  (SMS পরে Phase 6 এ)।
- এই সময়ে দোকান অন্য পণ্য pick করতে পারে।
- সাড়া না এলে worker (`expireSubstitutions`) প্রস্তাব `expired` করে, পণ্য বাদ দেয়, order চলতে থাকে
  (PRD Q13)।
- সব প্রস্তাবের সিদ্ধান্ত হলে order আবার `sourcing` এ যায়।

## সিদ্ধান্তের ফল

- বদলি গ্রহণ: মূল line `substituted`, নতুন line তৈরি হয় (`substitutes_item_id` সহ), stock reserve হয়,
  দোকানের sourcing request এ যোগ হয় (দরকারে নতুন request)। বদলির বদলি হয় না।
- দাম বদল গ্রহণ: line এর দাম বদলায়।
- প্রত্যাখ্যান বা মেয়াদ শেষ: পণ্য বাদ, reservation ফেরত।
- প্রতিবার order এর মোট আবার গোনা হয় (ADR 0010 এর নিয়মে fee বাড়ে না), audit আর event লেখা হয়।

## API

- `POST /api/v1/ops/order-items/[id]/substitutions`
- `POST /api/v1/ops/substitutions/[id]/decision` (`note` বাধ্যতামূলক)
- `GET /api/v1/me/orders/[id]/substitutions` (দোকানের তথ্য বা কেনা দাম নেই)
- `POST /api/v1/me/substitutions/[id]/decision`

## Schema

`order_items.substitute_variant_id` যোগ হলো (migration 0006), checkout এ cart থেকে customer এর বাছা
বদলি পণ্য রাখার জন্য।
