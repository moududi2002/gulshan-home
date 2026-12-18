# ADR 0018: Staff প্যানেল: ops, store, rider, admin (Phase 5)

- তারিখ: 2026-12-18
- অবস্থা: প্রস্তাবিত (মালিকের রিভিউয়ের অপেক্ষায়)

## সিদ্ধান্ত

- চারটি আলাদা প্যানেল, প্রতিটির নিজের sign-in: `/ops`, `/store`, `/rider`, `/admin`। Session একটি surface এর জন্য, তাই একজন একই সময়ে একটি প্যানেলে থাকেন (Phase 3 এর নিয়ম)। Admin আর ops manager এর জন্য authenticator app (TOTP) বাধ্যতামূলক; প্রথমবার sign-in এ key একবারই দেখানো হয়।
- **পড়া** server component থেকে সরাসরি service দিয়ে, API এর মতো একই অনুমতি ও scope চেক (`getStaffState`, `loadPrincipal`)। **লেখা** সবসময় বিদ্যমান API দিয়ে, যাতে CSRF, audit, version check একই থাকে।
- Sign-in না থাকলে প্যানেলের layout client এ sign-in পেজে পাঠায় (server redirect দিলে Next 16 এর instant-navigation যাচাই ভেঙে যায়)।
- **Ops**: অর্ডার বোর্ড (status filter, soonest delivery first), অর্ডার পেজে পরের ধাপের বোতাম (`TRANSITIONS` + ops এর অনুমতি থেকে, বাতিলে কারণ বাধ্যতামূলক), প্রতি আইটেমে replacement প্রস্তাব / দাম বাড়া / বাদ দেওয়া, ফোনে পাওয়া গ্রাহকের উত্তর নোটসহ রেকর্ড, rider assign, refund শুরু/অনুমোদন/সম্পন্ন, rider এর নগদ মেলানো (শুধু ops manager)। গ্রাহকের ফোন-ঠিকানা শুধু `customer:read_pii` থাকলে।
- **Store**: শুধু নিজের দোকানের pick list; গ্রাহকের নাম, ফোন, ঠিকানা, বিক্রয়মূল্য দেখায় না। Accept/turn down, প্রতি আইটেম Picked/Not available (ওজনের পণ্যে আসল ওজন), সব শেষে ব্যাগ সংখ্যা দিয়ে "Ready for rider"।
- **Rider** (মোবাইল, বড় বোতাম): shift চালু/বন্ধ, দোকানের ঠিকানা ও ব্যাগ, গ্রাহকের ঠিকানা + Google Maps লিংক, ফোন নম্বর পুরোটা শুধু ব্যাগ নেওয়ার পর, কত নগদ নিতে হবে, গ্রাহকের ৪ অঙ্কের কোড দিয়ে delivered, ব্যর্থ হলে কারণ, আয়ের হিসাব।
- **গ্রাহকের অর্ডার পেজ**: rider রওনা দিলে ৪ অঙ্কের delivery code দেখায় (SMS provider ঠিক না হওয়া পর্যন্ত এটাই একমাত্র পথ)।
- **Admin**: overview (আজকের অর্ডার, delivered মূল্য, খোলা অর্ডার, চলমান delivery, অনুমোদনের অপেক্ষায় refund, কম স্টক, গ্রাহক, পণ্য), সব সংখ্যা সরাসরি database থেকে, কোনো বানানো সংখ্যা নেই। কুপন তৈরি ও pause। ফি ও সীমা: সবাই দেখতে পারে, বদলাতে পারে শুধু Super Admin (নতুন dated version, ইতিহাস থাকে)।

## Dev এর demo staff

`ALLOW_DEMO_SEED=true pnpm db:seed:demo` পাঁচটি demo staff বানায়: +8801700000001 ops agent, …02 store staff, …03 rider, …04 admin, …05 ops manager। শুধু লোকাল, production এ চলে না। Admin/ops manager এর জন্য `.env.local` এ `TOTP_ENC_KEY` লাগে।

## যাচাই

Playwright দিয়ে একটি অর্ডারের পুরো জীবন: গ্রাহক অর্ডার → ops confirm → store accept, দুটি picked, একটি not available → ops replacement প্রস্তাব (দাম বেশি, তাই গ্রাহকের অনুমতি লাগবে) → গ্রাহক Accept → store নতুন আইটেম pick, ready → ops packed, rider assign → গ্রাহকের পেজে কোড → rider accept, pickup, start, কোড দিয়ে delivered → rider এর আয় ৳30 → ops manager (TOTP) নগদ মেলালেন। Admin (TOTP সেটআপ সহ) overview, কুপন তৈরি; সেই কুপন দিয়ে গ্রাহকের checkout এক ক্লিকে। নতুন DB টেস্ট: ops এর scope (অন্য এলাকার agent 404), delivery code শুধু নিজের অর্ডারে, admin overview এর গণনা।

ব্রাউজারে বাকি: refund অনুমোদন/সম্পন্ন (API টেস্টে পাস), Super Admin এর ফি বদলের ফর্ম, ব্যর্থ delivery এর ফর্ম (API টেস্টে পাস)।
