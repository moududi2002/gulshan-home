# ADR 0014: Background worker (outbox ও সময়ভিত্তিক কাজ)

তারিখ: 2026-12-18 · অবস্থা: গৃহীত (মালিকের অনুমতিতে আমার সুপারিশ অনুযায়ী, সকালে রিভিউ হবে)

## সিদ্ধান্ত: আপাতত Redis/BullMQ নয়, PostgreSQL দিয়েই

PRD তে Redis/BullMQ এর প্রস্তাব ছিল। শুরুর আকারে (তিনটি এলাকা, ঘণ্টায় কয়েক ডজন order) PostgreSQL এর
`FOR UPDATE SKIP LOCKED` দিয়ে queue যথেষ্ট, নতুন কোনো service বা dependency লাগে না, আর backup ও
monitoring একটাই থাকে। Event বাড়লে বা অনেক ধরনের queue লাগলে BullMQ এ যাওয়া যাবে; handler গুলো
একই থাকবে।

## কী চলে (`pnpm worker`, প্রতি ৫ সেকেন্ডে)

| কাজ                               | কী করে                                                      |
| --------------------------------- | ----------------------------------------------------------- |
| Outbox                            | ব্যবসার পরিবর্তনের সাথে একই transaction এ লেখা event পৌঁছে দেয় |
| বদলির অনুমোদনের মেয়াদ              | ১০ মিনিট পার হলে পণ্য বাদ, order চলতে থাকে (ADR 0011)        |
| Online payment এর মেয়াদ           | সময়ের মধ্যে টাকা না এলে order `payment_failed`               |
| আটকে থাকা event                   | worker বন্ধ হয়ে গেলে ৫ মিনিট পর event আবার queue তে ফেরে     |
| পুরনো guest cart (১০ মিনিটে একবার) | মেয়াদ শেষ হওয়া guest cart মুছে ফেলে                          |

- একাধিক worker একসাথে চালানো নিরাপদ: একই event দুজন নেয় না (test করা)।
- ব্যর্থ হলে আবার চেষ্টা: ৩০ সেকেন্ড, ১ মিনিট, ২ মিনিট … সর্বোচ্চ ১ ঘণ্টা পর পর; ৮ বারের পর `failed`
  (ops dashboard এ দেখানো হবে Phase 5 এ)।
- একটি কাজ ভেঙে গেলে বাকিগুলো চলতে থাকে।
- SIGTERM পেলে চলতি কাজ শেষ করে থামে (PM2 এর জন্য)।

## Notification

এখন customer এর জন্য in-app notification তৈরি হয়: order placed, গুরুত্বপূর্ণ status বদল, মোট দাম বদল,
বদলির অনুমোদন চাওয়া, refund। প্রতিটি event এ একটিই (dedupe key = event id)। SMS ও email আসবে SMS
provider ঠিক হলে (Phase 6); তার আগে কিছু "পাঠানো হয়েছে" দেখানো হয় না।
