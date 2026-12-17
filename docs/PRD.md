# Gulshan Home — PRD ও System Architecture

Dec 17, 2026 · @Moududi

## সারসংক্ষেপ

Gulshan Home শুরু হবে managed sourcing ও delivery ব্যবসা হিসেবে। প্রযুক্তি হবে একটি Next.js modular monolith, সঙ্গে PostgreSQL ও একটি background worker। প্রথম দিন থেকেই প্রতিটি পণ্য, stock ও অর্ডার একটি দোকানের সঙ্গে যুক্ত থাকবে। ফলে পরে marketplace-এ যেতে নতুন করে লিখতে হবে না।

**PRD অনুমোদিত (১৭ ডিসেম্বর ২০২৬)।** অংশ ২-এর সব সুপারিশ গৃহীত হয়েছে, ORM হিসেবে Drizzle। চূড়ান্ত সিদ্ধান্ত:

| বিষয় | সিদ্ধান্ত |
| --- | --- |
| Operating hours | সকাল ৮টা থেকে রাত ১০টা, admin থেকে বদলানো যাবে |
| Delivery মডেল | Scheduled ১ ঘণ্টার slot প্রধান, rider থাকলে ASAP |
| Delivery fee ও free threshold | Zone-ভিত্তিক configurable, অঙ্ক পরে admin থেকে ঠিক হবে |
| Small-order fee ও COD সীমা | থাকবে, configurable |
| Rider | নিজস্ব rider, প্রতি delivery-র হিসাব system-এ, earnings মডেল পরে |
| Sourcing | আমাদের staff/rider ও দোকানের staff, দুটোই সমর্থিত |
| এক অর্ডারে দোকান | একই zone-এ সর্বোচ্চ ২–৩টি |
| Hub/dark store | এখন নয়, schema-তে `hub` type থাকবে |
| দাম | প্রতি পণ্যে admin selling price ঠিক করবে, cost price আলাদা |
| Launch payment | COD + bKash, পরে Nagad ও SSLCommerz |
| Refund | Original method-এ, নির্দিষ্ট অঙ্কের উপরে ops manager অনুমোদন |
| Substitution approval | ১০ মিনিট, সাড়া না এলে item বাদ |
| Pharmacy | শুধু OTC ও wellness পণ্য |
| Customer login | শুধু phone OTP, guest browse ও cart, checkout-এ OTP বাধ্যতামূলক |
| ORM | Drizzle |

এখনো খোলা: delivery fee-র অঙ্ক, rider earnings মডেল, SMS provider, VAT/invoice শর্ত (Q14) ও launch catalog (Q16)।

কাজ চলবে ধাপে ধাপে, patch আকারে। আপনি GitHub-এ upload করবেন, আমি repo দেখে পরের patch বানাব। প্রথম patch হবে এই ডকুমেন্টটাই, `docs/PRD.md` হিসেবে।

## ১. Business model বিশ্লেষণ

Gulshan Home শুরুতে একটি **managed sourcing ও delivery** ব্যবসা, পুরোপুরি marketplace নয়। Customer আমাদের কাছ থেকে কেনেন। আমাদের operations টিম স্থানীয় দোকান থেকে পণ্য সংগ্রহ করে, যাচাই করে, প্যাক করে এবং নিজেদের rider দিয়ে পৌঁছে দেয়। তাই customer-এর কাছে মান, দাম ও সময়ের দায় আমাদের। দোকানের নয়।

### কীভাবে আয় হবে (revenue streams)

| উৎস | কীভাবে কাজ করে | MVP-তে? |
| --- | --- | --- |
| Product margin | দোকানের cost price-এর ওপর আমাদের selling price। পার্থক্যটাই gross margin | হ্যাঁ, মূল আয় |
| Delivery fee | Zone ও slot অনুযায়ী fee, একটা নির্দিষ্ট অঙ্কের বেশি অর্ডারে free | হ্যাঁ |
| Small-order fee | নির্দিষ্ট অঙ্কের কম অর্ডারে অতিরিক্ত চার্জ | হ্যাঁ (configurable) |
| Store commission | পরে marketplace mode-এ দোকান নিজে দাম ঠিক করবে, আমরা commission নেব | না, Phase পরে |
| Brand placement / sponsored listing | Brand বা দোকান টাকা দিয়ে উপরে দেখাবে | না, পরে |
| Subscription (যেমন free delivery pass) | মাসিক ফি, বারবার অর্ডারকারীদের জন্য | না, পরে |

### কোথায় খরচ হবে (cost drivers)

- **Rider খরচ:** বেতন বা প্রতি delivery-তে টাকা, জ্বালানি, মোবাইল ডেটা। প্রতি অর্ডারে সবচেয়ে বড় variable cost এটাই।
- **Sourcing labour:** দোকানে গিয়ে পণ্য খোঁজা, ওজন করা, প্যাক করা।
- **Payment gateway fee:** bKash, Nagad ও card-এ প্রতি লেনদেনে শতাংশ হারে কাটে। হার provider-এর সঙ্গে চুক্তির ওপর নির্ভর করে।
- **SMS খরচ:** OTP ও order আপডেটে।
- **Packaging, wastage ও refund:** তাজা পণ্যে নষ্ট হওয়া, ভুল পণ্য, ফেরত।
- **Infrastructure:** VPS, database backup, object storage, monitoring।

### Unit economics: প্রতিটা অর্ডারে লাভ হচ্ছে কি না

একটা অর্ডারের contribution margin এভাবে মাপা হবে:

```latex
\text{Contribution} = (\text{Selling} - \text{Cost}) + \text{Delivery fee} - \text{Rider cost} - \text{Sourcing cost} - \text{Gateway fee} - \text{Packaging} - \text{Refund/wastage}
```

আমার কাছে আপনার আসল margin, rider বেতন বা গড় অর্ডার মূল্য নেই। তাই এখানে কোনো সংখ্যা বসাইনি। Platform-টা এমনভাবে বানানো হবে যাতে প্রতিটা অর্ডারে cost price, selling price, delivery cost ও gateway fee সংরক্ষিত থাকে। তাহলে প্রথম মাস থেকেই প্রতি অর্ডার, প্রতি zone ও প্রতি দোকানের আসল লাভ দেখা যাবে।

### এই model-এর শক্তি

- **কম মূলধনে শুরু:** নিজস্ব warehouse লাগে না, দোকানের stock-ই আমাদের stock।
- **ছোট, ঘনবসতিপূর্ণ এলাকা:** Gulshan 1, Gulshan 2 ও Banani কাছাকাছি। তাই একজন rider এক ঘণ্টায় একাধিক delivery করতে পারেন।
- **বেশি ক্রয়ক্ষমতা:** এই এলাকার customer সময় বাঁচাতে delivery fee দিতে রাজি থাকেন। মানের বিষয়েও তাঁরা সংবেদনশীল।

### প্রধান ঝুঁকি ও সমাধান

| ঝুঁকি | কেন গুরুত্বপূর্ণ | Platform-এ সমাধান |
| --- | --- | --- |
| দোকানের stock-এর সঠিক তথ্য নেই | Customer অর্ডার দেন, পরে পণ্য পাওয়া যায় না | Availability confirmation, substitution workflow, দোকানভিত্তিক stock update |
| দোকানে দাম বদলায় | আমাদের margin কমে যায় বা customer-কে বেশি চার্জ করতে হয় | Sourcing-এর সময় price verification, material change-এ customer approval |
| ওজনে বিক্রি হওয়া পণ্য (মাছ, মাংস, সবজি) | আসল ওজন অনুমানের চেয়ে কম-বেশি হয় | Estimated weight, tolerance (যেমন ±10%), চূড়ান্ত দাম delivery-র আগে জানানো |
| COD-এর নগদ টাকা | Rider-এর কাছে নগদ টাকা থাকে, হিসাব মিলাতে হয় | প্রতি shift-এ COD reconciliation, audit log |
| Pharmacy পণ্য | বাংলাদেশে ওষুধ বিক্রি আইন দিয়ে নিয়ন্ত্রিত | শুরুতে শুধু OTC ও wellness পণ্য, নিচে প্রশ্ন দেখুন |
| এক দোকানের ওপর নির্ভরতা | দোকান বন্ধ থাকলে অর্ডার আটকে যায় | প্রতিটা পণ্য একাধিক দোকানে map করা (store\_offers) |

### Marketplace-এ যাওয়ার পথ

প্রথম দিন থেকেই প্রতিটা পণ্যের অফার, stock ও order line একটা `store_id`-র সঙ্গে যুক্ত থাকবে। পরে marketplace mode চালু করতে কোড নতুন করে লিখতে হবে না। শুধু দোকানকে নিজে দাম ঠিক করার অনুমতি, commission ও settlement যোগ করলেই হবে।

## ২. Missing requirements ও business সিদ্ধান্ত

Brief-এ কী বানাতে হবে তা স্পষ্ট আছে। কিন্তু ব্যবসা কীভাবে চলবে তার ১৮টি সিদ্ধান্ত এখনো নেওয়া হয়নি। নিচের প্রতিটি প্রশ্নের পাশে আমার সুপারিশ দিয়েছি। আপনি শুধু "সুপারিশ ঠিক আছে" বা নিজের উত্তর লিখে দিলেই হবে। **★ চিহ্নিত প্রশ্নগুলোর উত্তর ছাড়া database ও checkout ডিজাইন চূড়ান্ত করা যাবে না।**

### ক. Operations ও delivery

| # | প্রশ্ন | আমার সুপারিশ |
| --- | --- | --- |
| Q1 ★ | Operating hours কী? (যেমন সকাল ৮টা থেকে রাত ১১টা) | সকাল ৮টা থেকে রাত ১০টা, admin থেকে বদলানো যাবে |
| Q2 ★ | Delivery মডেল: শুধু ASAP (৩০–৬০ মিনিট), শুধু scheduled slot, নাকি দুটোই? | দুটোই। তবে launch-এ scheduled ১ ঘণ্টার slot প্রধান, ASAP শুধু rider থাকলে |
| Q3 ★ | Delivery fee কত, আর কত টাকার উপরে free? | Zone-ভিত্তিক configurable। সংখ্যাগুলো আপনি ঠিক করবেন |
| Q4 | সর্বনিম্ন অর্ডার মূল্য বা small-order fee থাকবে কি? | হ্যাঁ, configurable small-order fee |
| Q5 ★ | Rider কারা: নিজস্ব বেতনভুক্ত, প্রতি delivery-তে টাকা, নাকি তৃতীয় পক্ষ (Pathao/Paperfly)? | নিজস্ব rider, প্রতি delivery-র হিসাব system-এ। Earnings মডেল আপনি জানাবেন |
| Q6 | Sourcing কে করবে: আমাদের staff দোকানে গিয়ে, নাকি দোকানের staff প্যাক করে দেবে? | দুটোই সমর্থন করা। Launch-এ আমাদের sourcing staff বা rider দোকান থেকে তুলবে |
| Q7 | একটা অর্ডার একাধিক দোকান থেকে নেওয়া যাবে কি? | হ্যাঁ। একই zone-এর মধ্যে সর্বোচ্চ ২–৩টি দোকান |
| Q8 | নিজস্ব ছোট hub বা dark store আছে বা হবে? | এখন না। তবে schema-তে `hub` ধরনের store রাখা |

### খ. দাম, পেমেন্ট ও refund

| # | প্রশ্ন | আমার সুপারিশ |
| --- | --- | --- |
| Q9 ★ | দাম কীভাবে ঠিক হবে: দোকানের দামের উপর নির্দিষ্ট markup, নাকি প্রতি পণ্যে আলাদা? | প্রতি পণ্যে selling price admin ঠিক করবে। cost price আলাদা রাখা হবে |
| Q10 ★ | Launch-এ কোন payment method? bKash/Nagad merchant account আছে কি? | COD + bKash দিয়ে শুরু। Nagad ও SSLCommerz merchant account পেলে যোগ হবে |
| Q11 | COD-তে সর্বোচ্চ অর্ডার মূল্য সীমা থাকবে? নতুন customer-এর জন্য? | হ্যাঁ, configurable সীমা |
| Q12 ★ | Refund কীভাবে: bKash-এ ফেরত, নাকি wallet credit? Refund কে অনুমোদন দেবে? | Original method-এ ফেরত। নির্দিষ্ট অঙ্কের উপরে ops manager অনুমোদন দেবে। Wallet পরে |
| Q13 | Substitution-এ দাম বাড়লে customer-এর অনুমোদন কতক্ষণ অপেক্ষা? | ১০ মিনিট। সাড়া না এলে item বাদ, অর্ডার চলবে |
| Q14 | VAT বা invoice-এ কোনো আইনগত শর্ত আছে? (trade license, BIN) | আপনার accountant-এর সঙ্গে নিশ্চিত করুন। আমি invoice-এ VAT field রাখব |

### গ. Catalog ও নিয়ন্ত্রিত পণ্য

| # | প্রশ্ন | আমার সুপারিশ |
| --- | --- | --- |
| Q15 ★ | Pharmacy-তে কী থাকবে? Prescription ওষুধ বিক্রি হবে কি? | Launch-এ শুধু OTC ও wellness পণ্য। Prescription ওষুধ লাগলে licensed pharmacy partner ও আইনি পরামর্শ লাগবে |
| Q16 | Launch-এ কতগুলো পণ্য ও কতগুলো partner দোকান? পণ্যের ছবি কোথা থেকে আসবে? | ৩০০–৮০০ SKU, ৩–৬টি দোকান। আসল ছবি তুলতে হবে বা brand থেকে নিতে হবে |

### ঘ. Customer ও account

| # | প্রশ্ন | আমার সুপারিশ |
| --- | --- | --- |
| Q17 | Login: শুধু phone OTP, নাকি password-ও? | Customer-এর জন্য শুধু phone OTP (brief-এ password আছে, তবে বাংলাদেশে OTP বেশি কার্যকর)। Staff-এর জন্য OTP + authenticator |
| Q18 | Guest checkout চলবে, নাকি login বাধ্যতামূলক? | Browse ও cart guest হিসেবে, checkout-এ OTP login বাধ্যতামূলক |

### Brief-এ নেই কিন্তু production-এ লাগবে এমন requirements

- **SMS provider:** OTP ও অর্ডার আপডেটের জন্য একটি বাংলাদেশি SMS gateway (যেমন SSL Wireless, BulkSMSBD)। কোনটা নেবেন তা আপনার সিদ্ধান্ত।
- **Map ও address:** Gulshan-Banani-তে road/house নম্বর অনেক সময় অস্পষ্ট। Map pin + landmark + rider-এর জন্য নোট লাগবে। Google Maps-এর খরচ আছে, OpenStreetMap ফ্রি তবে কম নির্ভুল।
- **Notification:** কোন ঘটনায় SMS, কোনটায় শুধু in-app বা email, তার তালিকা।
- **Customer support channel:** Phone, WhatsApp নাকি in-app ticket। Brief-এ ticket আছে, কিন্তু phone number ও সময় নির্ধারণ বাকি।
- **Legal pages:** Privacy Policy, Terms, Refund Policy-র লেখা আপনাকে দিতে হবে বা আইনজীবী দিয়ে যাচাই করাতে হবে। আমি শুধু কাঠামো দিতে পারি।
- **Data retention ও account delete:** Customer account মুছলে অর্ডারের হিসাব anonymized রেখে দিতে হবে।
- **Backup ও disaster recovery:** দৈনিক encrypted backup, restore পরীক্ষা।
- **Analytics ও tracking:** কোন metric দেখবেন (conversion, average order value, delivery সময়)।
- **Accessibility ও Bangla localization:** UI ইংরেজিতে, তবে প্রতিটি text প্রথম দিন থেকেই translation key দিয়ে।

## ৩. Product Requirements Document (PRD)

### লক্ষ্য

Gulshan 1, Gulshan 2 ও Banani-র পরিবার যেন ৫ মিনিটে দৈনন্দিন বাজার অর্ডার করতে পারেন। ভরসা থাকবে যে সঠিক পণ্য, স্বচ্ছ দামে, কথা দেওয়া সময়ে পৌঁছাবে। কোনো পণ্য না পাওয়া গেলে বা দাম বদলালে customer আগেই জানবেন এবং অনুমোদন দেবেন।

### সাফল্যের মাপকাঠি (launch-এর পর প্রথম ৯০ দিন)

লক্ষ্যমাত্রার সংখ্যা আপনি ঠিক করবেন। Platform এগুলো মাপবে:

- On-time delivery হার (কথা দেওয়া slot-এর মধ্যে)
- Order fill rate (অর্ডারের কত শতাংশ item আসলে পাওয়া গেছে)
- Substitution approval হার ও substitution-এর পর বাতিল
- Average order value ও প্রতি অর্ডারে contribution margin
- Repeat customer হার (৩০ দিনে আবার অর্ডার)
- Checkout conversion (cart থেকে অর্ডার)
- COD reconciliation-এ গরমিল (লক্ষ্য শূন্য)

### Scope: MVP বনাম পরে

| Surface | MVP (launch) | পরের phase |
| --- | --- | --- |
| Customer website (mobile-first) | Location/zone যাচাই, home, category, search (English + Bangla), product page, cart, checkout, OTP login, address + map pin, COD + bKash, order tracking, substitution approval, order history, wishlist, legal pages | Review/rating, newsletter, referral, wallet, subscription, Bangla UI, PWA push |
| Operations panel | Live order board, store allocation, availability ও price confirm, substitution, rider assign, SLA alert, cancel/issue handling, COD reconciliation | Auto-allocation, auto rider assignment, route optimization |
| Store portal | Pick list, item-ভিত্তিক available/not found/price changed, preparation status, stock/price update (অনুমতি থাকলে), order history | Store self-onboarding, settlement report |
| Rider app (mobile web) | Assigned delivery, masked customer phone, Google Maps link, pickup confirm, delivery OTP, failed delivery reason, COD সংগ্রহ, earnings ইতিহাস | Live GPS tracking, offline mode |
| Admin dashboard | KPI, catalog, category, store, zone, delivery fee, coupon, staff ও role, customer, report (CSV export), audit log, settings | Advanced analytics, promotion engine (BOGO, bundle) |
| Support | Customer ও order খোঁজা (masked data), ticket, নোট, escalation, ছোট refund | WhatsApp integration |

### প্রধান feature requirements

1. **Service area:** Admin zone তৈরি করবে (polygon বা area নাম)। Checkout-এ server address-এর zone যাচাই করবে। Zone-এর বাইরে হলে অর্ডার নেওয়া হবে না এবং "আপনার এলাকায় চালু হলে জানান" অপশন থাকবে।
2. **Catalog:** Category tree (৩ স্তর পর্যন্ত), product + variant (যেমন ৫০০ g, ১ kg), weight-ভিত্তিক পণ্য, English ও Bangla নাম, একাধিক ছবি, pharmacy পণ্যে `regulated` flag।
3. **Availability:** একটি variant তখনই কেনা যাবে যখন customer-এর zone-এর অন্তত একটি সক্রিয় দোকানে stock আছে।
4. **Cart:** Guest cart, login-এর পর merge। প্রতি item-এ substitution preference (best match, নির্দিষ্ট পণ্য, বদল নয়, ফোন করুন)। প্রতিবার cart খুললে দাম ও stock পুনঃযাচাই।
5. **Checkout:** Server-এ দাম হিসাব, coupon যাচাই, slot capacity, idempotency (দুবার ক্লিকে দুটো অর্ডার হবে না)।
6. **Order lifecycle:** Brief-এর সব status একটি state machine দিয়ে চলবে (বিস্তারিত user journey অংশে)। প্রতিটি পরিবর্তনের ইতিহাস `order_status_history`-তে থাকবে।
7. **Substitution ও price change:** মোট দাম বাড়লে customer SMS link পাবেন, অনুমোদন না দিলে item বাদ যাবে। Prepaid অর্ডারে পার্থক্য refund হবে।
8. **Payments:** Provider adapter (bKash, Nagad, SSLCommerz, COD)। Server-to-server verification ছাড়া কোনো অর্ডার paid হবে না। Webhook dedupe ও idempotency।
9. **Delivery:** Rider assignment, pickup confirm, delivery OTP বা ছবি প্রমাণ, failed delivery ও re-attempt।
10. **Notification:** Domain event থেকে SMS, email ও in-app notification।
11. **Admin ও audit:** প্রতিটি দাম, stock, role, refund ও status override audit log-এ যাবে।

### Non-functional requirements

| বিষয় | লক্ষ্য |
| --- | --- |
| Performance | Mobile-এ LCP ≤ 2.5 s, catalog API p95 ≤ 300 ms, checkout p95 ≤ 800 ms |
| Availability | ব্যবসার সময়ে ৯৯.৫% uptime, দৈনিক backup, পরীক্ষিত restore |
| Security | OWASP Top 10 প্রতিরোধ, RBAC, OTP rate limit, audit log, secret শুধু environment-এ |
| Privacy | Rider ও store শুধু masked phone দেখবে, PII bulk export শুধু admin |
| Accessibility | WCAG 2.2 AA |
| Localization | সব UI text translation key দিয়ে, Bangla পরে চালু |
| Scalability | নতুন zone, দোকান ও category যোগ হবে কোড না বদলে, শুধু admin থেকে |
| Observability | Structured log, error tracking, uptime monitor, request id |

## ৪. User journeys

চারটি ভূমিকার journey একটাই order state machine ঘিরে চলে। প্রথমে state machine, তারপর প্রতিটি ভূমিকার ধাপ।

### Order state machine

Brief-এর ১৭টি status দুই ভাগে রাখার প্রস্তাব দিচ্ছি। মূল `order.status` অর্ডারের ধাপ বোঝাবে। আর “Partially available”, “Substitution required”, “Customer approval required” প্রতিটি item-এর `fulfilment_status` ও একটা `needs_customer_approval` flag হিসেবে থাকবে। এতে status-এর সংখ্যা কমে, অথচ customer ও ops দুজনেই প্রতিটি অবস্থা দেখতে পান।

```mermaid
stateDiagram-v2
    [*] --> pending_payment: Online payment
    [*] --> placed: COD
    pending_payment --> placed: Payment verified
    pending_payment --> payment_failed
    placed --> confirmed: Ops/auto confirm
    confirmed --> sourcing: Store allocated
    sourcing --> awaiting_customer_approval: Price up / substitution
    awaiting_customer_approval --> sourcing: Approved / timeout
    sourcing --> availability_confirmed: All lines resolved
    availability_confirmed --> packed
    packed --> delivery_assigned
    delivery_assigned --> picked_up
    picked_up --> out_for_delivery
    out_for_delivery --> delivered: OTP/photo proof
    out_for_delivery --> delivery_failed
    delivery_failed --> out_for_delivery: Re-attempt
    delivery_failed --> returned
    placed --> cancelled
    confirmed --> cancelled
    sourcing --> cancelled
    cancelled --> refund_pending: Prepaid
    returned --> refund_pending: Prepaid
    refund_pending --> refunded
    delivered --> [*]
```

Payment-এর নিজস্ব status (`initiated`, `succeeded`, `failed`, `refunded`, `partially_refunded`) আলাদা টেবিলে থাকবে, যাতে অর্ডারের ধাপ আর টাকার হিসাব মিশে না যায়।

### Customer journey

1. সাইটে ঢুকে এলাকা বেছে নেন বা map-এ pin দেন। Zone-এর বাইরে হলে অপেক্ষা তালিকায় নাম দিতে পারেন।
2. Category বা search (“aloo”, "আলু", “potato”) দিয়ে পণ্য খোঁজেন, cart-এ যোগ করেন, প্রতিটি item-এ substitution preference বাছেন।
3. Checkout-এ phone OTP দিয়ে login করেন, address ও delivery slot বাছেন, coupon দেন।
4. COD বা bKash বাছেন। bKash হলে gateway-তে যান, server verify করার পর অর্ডার নিশ্চিত হয়।
5. Order confirmation page ও SMS পান। Tracking page-এ প্রতিটি ধাপ দেখেন।
6. কোনো item না পাওয়া গেলে বা দাম বাড়লে SMS link পান, ১০ মিনিটের মধ্যে approve বা reject করেন।
7. Rider রওনা হলে SMS-এ delivery OTP পান, rider-কে OTP দিয়ে পণ্য বুঝে নেন।
8. চূড়ান্ত invoice দেখেন, রেটিং দেন, প্রয়োজনে support ticket খোলেন।

### Operations Manager journey

1. Live order board-এ নতুন অর্ডার আসে (zone ও slot অনুযায়ী সাজানো)।
2. System প্রস্তাবিত দোকান allocation দেখে নিশ্চিত করেন বা বদলান।
3. দোকান ৫ মিনিটে সাড়া না দিলে alert পান, অন্য দোকানে সরান।
4. দোকান “not found” বা “price changed” দিলে substitution প্রস্তাব করেন বা customer-কে ফোন করেন।
5. সব item নিশ্চিত হলে অর্ডার packed করান, rider assign করেন।
6. Delivery map-এ নজর রাখেন, failed delivery-তে re-attempt বা return ঠিক করেন।
7. Shift শেষে প্রতিটি rider-এর COD মিলিয়ে নেন, গরমিল কারণসহ লিখে রাখেন।

### Delivery Personnel journey

1. Registered phone-এ OTP দিয়ে login করেন, “Available” চাপেন।
2. নতুন assignment পান: দোকানের ঠিকানা, ব্যাগ সংখ্যা, customer-এর এলাকা।
3. প্রতিটি দোকানে গিয়ে pickup confirm করেন।
4. Customer-এর ঠিকানা Google Maps-এ খোলেন। ফোন করলে masked নম্বর দেখা যায়।
5. পৌঁছে delivery OTP নেন। COD হলে টাকা নিয়ে অ্যাপে অঙ্ক লেখেন।
6. Customer না পেলে কারণ বাছেন (unreachable, wrong address, refused)।
7. দিনের শেষে আয় ও COD জমার হিসাব দেখেন।

### Admin journey

1. Dashboard-এ আজকের revenue, pending order, active delivery, low-stock alert দেখেন।
2. Catalog-এ পণ্য, variant, ছবি ও দাম যোগ বা বদলান (প্রতিটি দাম পরিবর্তন audit log-এ যায়)।
3. দোকান যোগ করেন, opening hours ও কোন পণ্য কোন দোকানে আছে তা map করেন।
4. Zone, delivery fee, slot ও coupon ঠিক করেন।
5. Staff account তৈরি করেন ও role দেন (শুধু Super Admin admin role দিতে পারেন)।
6. Report দেখেন ও CSV export করেন। Export নিজেও audit log-এ যায়।

### Store/Supplier ও Support (সংক্ষেপে)

- **Store staff:** Pick list পান, প্রতিটি item-এ available, not found বা নতুন দাম দেন, “Ready” চাপেন।
- **Support:** Phone নম্বর বা order number দিয়ে খোঁজেন, ticket খোলেন, নির্দিষ্ট অঙ্ক পর্যন্ত refund দেন, বড় বিষয় ops manager-এর কাছে পাঠান।

## ৫. System architecture

আমার সুপারিশ একটি **modular monolith**: একটাই Next.js অ্যাপ, যার ভেতরে customer site, admin, ops, store portal ও rider app আলাদা route group হিসেবে থাকবে। পাশে থাকবে একটি background worker। শুরুতে microservices দরকার নেই। তাতে খরচ ও জটিলতা বাড়ে, অথচ এই আকারের ব্যবসায় কোনো লাভ নেই। Domain module (order, catalog, payment ইত্যাদি) আলাদা রাখা হবে, যাতে পরে দরকার হলে যেকোনো একটাকে আলাদা service বানানো যায়।

```mermaid
flowchart TB
    subgraph Clients
        C[Customer website<br/>mobile-first]
        A[Admin dashboard]
        O[Operations panel]
        S[Store portal]
        R[Rider app<br/>mobile web]
    end
    subgraph VPS
        N[Nginx<br/>SSL, rate limit, static cache]
        subgraph App[Next.js app - PM2]
            UI[Server components and pages]
            API[Route handlers and server actions<br/>Zod validation, RBAC]
            DOM[Domain services<br/>catalog, cart, order state machine,<br/>sourcing, payment, delivery]
        end
        W[Worker - PM2<br/>outbox, SMS, SLA timers,<br/>payment re-query, reports]
        PG[(PostgreSQL)]
        RD[(Redis<br/>rate limit, job queue)]
    end
    subgraph External
        PAY[bKash / Nagad / SSLCommerz]
        SMS[SMS gateway]
        MAP[Maps API]
        OBJ[Object storage<br/>product images, delivery proof]
        MON[Error tracking and uptime]
    end
    C & A & O & S & R --> N --> UI --> API --> DOM
    DOM --> PG
    DOM --> RD
    DOM -- outbox events --> PG
    W --> PG
    W --> RD
    W --> SMS
    DOM --> PAY
    PAY -- webhook / IPN --> N
    UI --> MAP
    DOM --> OBJ
    App --> MON
```

### প্রযুক্তি সিদ্ধান্ত

| স্তর | পছন্দ | কেন |
| --- | --- | --- |
| Framework | Next.js (App Router) + TypeScript | Brief-এর পছন্দ। SEO-র জন্য server rendering, একই codebase-এ API |
| UI | Tailwind CSS + shadcn/ui + Motion + Lucide | Brief-এর পছন্দ। design-system skill-এর token Tailwind theme-এ বসবে |
| Database | PostgreSQL 16 | Transaction, row lock, CHECK constraint, full-text ও trigram search, PostGIS দিয়ে zone polygon |
| ORM | **Drizzle** (সুপারিশ) | SQL-এর কাছাকাছি। `SELECT ... FOR UPDATE`, CHECK constraint ও partial index সহজে লেখা যায়, যা order ও stock-এর জন্য জরুরি। Prisma-ও চলবে, তবে এসব কাজে raw SQL বেশি লাগে। চূড়ান্ত সিদ্ধান্ত আপনার |
| Validation | Zod | Client ও server একই schema |
| Auth | নিজস্ব phone OTP + server-side session (database-এ) | বাংলাদেশি phone OTP ও staff-এর 2FA-র জন্য তৈরি auth library-র চেয়ে নিজস্ব হালকা সমাধান বেশি নিয়ন্ত্রণযোগ্য। security skill-এর নিয়ম মেনে |
| Queue ও rate limit | Redis + BullMQ | একাধিক process-এ একই rate limit, retry সহ background job |
| Domain events | Transactional outbox (PostgreSQL টেবিল) | Order বদলের সঙ্গে একই transaction-এ event লেখা, যাতে SMS বা refund কখনো হারিয়ে না যায় |
| File storage | S3-compatible object storage (যেমন Cloudflare R2) | VPS disk-এ ছবি রাখলে backup ও CDN কঠিন হয় |
| Testing | Vitest (unit) + Playwright (E2E) + axe | quality-check skill অনুযায়ী |
| Deployment | VPS-এ Nginx + PM2, প্রয়োজনে Docker শুধু PostgreSQL ও Redis-এর জন্য | Brief-এর deployment phase অনুযায়ী। অন্য hosted অ্যাপে হাত দেওয়া হবে না |
| Observability | Pino structured log, Sentry (বা self-hosted GlitchTip), uptime monitor | Production-এ সমস্যা দ্রুত ধরা |

### গুরুত্বপূর্ণ নকশার নিয়ম

- **টাকা সবসময় integer paisa-য়।** কখনো float নয়।
- **দাম সবসময় server হিসাব করে।** Client শুধু `variant_id` ও `quantity` পাঠায়।
- **Order status বদলায় শুধু state machine service দিয়ে।** প্রতিটি পরিবর্তন history ও outbox-এ লেখা হয়।
- **Stock order-এর সময় reserve হয়, পিক হলে commit হয়, cancel হলে release হয়।**
- **প্রতিটি retry-যোগ্য কাজ idempotent:** checkout, payment callback, status change।
- **Database-এ UTC, দেখানো হয় Asia/Dhaka সময়ে।**
- **প্রতিটি surface আলাদা route prefix ও middleware-এ চলে।** Admin ও ops route-এ কঠোর RBAC।

## ৬. Database ER diagram

Brief-এর ৩২টি entity-র সবগুলোই আছে, সঙ্গে production-এর জন্য দরকারি কয়েকটি টেবিল যোগ করেছি (`otp_codes`, `sessions`, `delivery_slots`, `payment_events`, `cod_collections`, `outbox_events`, `coupon_redemptions`)। বোঝার সুবিধার জন্য diagram তিন ভাগে। প্রতিটি টেবিলে `id` (UUID v7), `created_at`, `updated_at` আছে, diagram-এ শুধু মূল field দেখিয়েছি। Brief-এর `Inventory`-কে আমি `store_offers` নাম দিয়েছি, কারণ একই পণ্য একাধিক দোকানে আলাদা দাম ও stock-এ থাকে।

### ক. পরিচয়, ভূমিকা ও এলাকা

```mermaid
erDiagram
    users ||--o{ user_roles : has
    roles ||--o{ user_roles : grants
    roles ||--o{ role_permissions : has
    permissions ||--o{ role_permissions : in
    users ||--o| customer_profiles : has
    users ||--o{ addresses : saves
    users ||--o{ sessions : has
    service_zones ||--o{ addresses : contains
    service_zones ||--o{ stores : contains
    service_zones ||--o{ delivery_slots : offers
    stores ||--o{ store_staff : employs
    users ||--o{ store_staff : is
    users ||--o| delivery_personnel : is
    users {
        uuid id PK
        text phone UK "E.164"
        text name
        text email
        text status
        timestamptz deleted_at
    }
    service_zones {
        uuid id PK
        text code UK "GULSHAN_1"
        text name_en
        text name_bn
        geometry polygon
        bigint base_delivery_fee_paisa
        bool is_active
    }
    addresses {
        uuid id PK
        uuid user_id FK
        uuid zone_id FK
        text house_road_flat
        text landmark
        float lat
        float lng
        bool is_default
    }
    stores {
        uuid id PK
        uuid zone_id FK
        text name
        text type "partner or hub"
        jsonb opening_hours
        int prep_time_min
        text status
    }
    delivery_slots {
        uuid id PK
        uuid zone_id FK
        timestamptz starts_at
        int capacity
        int booked
    }
```

### খ. Catalog, stock ও cart

```mermaid
erDiagram
    categories ||--o{ categories : parent
    categories ||--o{ products : contains
    brands ||--o{ products : makes
    products ||--o{ product_images : has
    products ||--o{ product_variants : has
    product_variants ||--o{ store_offers : "stocked as"
    stores ||--o{ store_offers : sells
    users ||--o| carts : owns
    carts ||--o{ cart_items : has
    product_variants ||--o{ cart_items : in
    products ||--o{ reviews : receives
    promotions }o--o{ product_variants : applies
    product_variants {
        uuid id PK
        uuid product_id FK
        text sku UK
        text label "500 g"
        text sold_by "unit or weight"
        bigint price_paisa
        bigint compare_at_paisa
        int max_per_order
        bool is_regulated
    }
    store_offers {
        uuid id PK
        uuid store_id FK
        uuid variant_id FK
        bigint cost_price_paisa
        int stock_qty
        int reserved_qty "CHECK stock >= reserved"
        bool is_active
    }
    cart_items {
        uuid cart_id FK
        uuid variant_id FK
        int quantity
        text substitution_preference
    }
```

### গ. Order, sourcing, payment ও delivery

```mermaid
erDiagram
    users ||--o{ orders : places
    service_zones ||--o{ orders : in
    delivery_slots ||--o{ orders : booked
    coupons ||--o{ coupon_redemptions : used
    orders ||--o| coupon_redemptions : uses
    orders ||--o{ order_items : has
    orders ||--o{ order_status_history : logs
    orders ||--o{ sourcing_requests : creates
    stores ||--o{ sourcing_requests : receives
    sourcing_requests ||--o{ order_items : covers
    order_items ||--o{ product_substitutions : may_have
    orders ||--o{ payments : paid_by
    payments ||--o{ payment_events : receives
    payments ||--o{ refunds : refunded_by
    orders ||--o{ delivery_assignments : delivered_by
    delivery_personnel ||--o{ delivery_assignments : takes
    delivery_assignments ||--o{ delivery_tracking : pings
    delivery_assignments ||--o| cod_collections : collects
    orders {
        uuid id PK
        text order_no UK "GH-261217-0042"
        uuid user_id FK
        jsonb address_snapshot
        text status
        bigint subtotal_paisa
        bigint discount_paisa
        bigint delivery_fee_paisa
        bigint grand_total_paisa
        text idempotency_key UK
    }
    order_items {
        uuid id PK
        uuid order_id FK
        uuid variant_id FK
        uuid store_id FK
        text name_snapshot
        bigint unit_price_paisa
        int quantity
        int final_weight_g
        text fulfilment_status
    }
    product_substitutions {
        uuid id PK
        uuid order_item_id FK
        uuid replacement_variant_id FK
        bigint price_diff_paisa
        text status "proposed accepted rejected expired"
        uuid decided_by FK
    }
    payments {
        uuid id PK
        uuid order_id FK
        text provider
        bigint amount_paisa
        text status
        text provider_payment_id UK
    }
    refunds {
        uuid id PK
        uuid payment_id FK
        bigint amount_paisa "sum <= captured"
        text status
        uuid approved_by FK
    }
```

### ঘ. বাকি সহায়ক টেবিল

| টেবিল | কাজ | মূল নিয়ম |
| --- | --- | --- |
| `otp_codes` | OTP-র hash, মেয়াদ, চেষ্টার সংখ্যা | ৫ মিনিট মেয়াদ, ৫ বার চেষ্টা, একবার ব্যবহার |
| `notifications` | SMS, email ও in-app বার্তা | পাঠানো হয়েছে কিনা, retry সংখ্যা |
| `support_tickets` (+ `ticket_messages`) | Customer-এর অভিযোগ ও কথোপকথন | order-এর সঙ্গে যুক্ত, escalation level |
| `audit_logs` | কে, কখন, কী বদলেছে | শুধু append, PII redacted, ১ বছর রাখা |
| `outbox_events` | Domain event, worker পাঠায় | order পরিবর্তনের একই transaction-এ লেখা |
| `system_settings` | Operating hours, fee, SLA timer | key-value, পরিবর্তন audit log-এ যায় |

**প্রথম দিন থেকেই index:** `orders (user_id, created_at desc)`, `orders (status, slot_id)`, `order_items (store_id, fulfilment_status)`, `store_offers (variant_id) where is_active`, `delivery_assignments (rider_id, status)`, পণ্যের নামে trigram index (English ও Bangla)।

## ৭. Frontend ও backend folder structure

একটাই repository, একটাই Next.js অ্যাপ। Frontend আর backend একই codebase-এ, তবে কঠোরভাবে আলাদা স্তরে। `app/` শুধু page ও route, ব্যবসার নিয়ম থাকে `server/modules/`-এ। UI component কখনো সরাসরি database ছোঁয় না।

```
gulshan-home/
├── .claude/skills/            # ৪টি project skill
├── docs/                      # PRD, ADR (architecture decision record), runbook
├── e2e/                       # Playwright test, প্রতি journey-তে একটি spec
├── drizzle/                   # migration file
├── public/                    # font, static asset
├── scripts/                   # seed, backup, one-off script
├── src/
│   ├── app/
│   │   ├── (shop)/            # customer site: home, category, product, cart, checkout, account
│   │   ├── (auth)/            # login, OTP
│   │   ├── admin/             # admin dashboard
│   │   ├── ops/               # operations panel
│   │   ├── store/             # store portal
│   │   ├── rider/             # rider app (mobile web)
│   │   ├── support/           # support desk
│   │   └── api/
│   │       ├── webhooks/      # bKash, Nagad, SSLCommerz callback
│   │       └── v1/            # দরকারি REST endpoint (পরে mobile app-এর জন্যও)
│   ├── components/
│   │   ├── ui/                # shadcn/ui base component (token দিয়ে সাজানো)
│   │   ├── shop/              # ProductCard, CartDrawer, AddToCartStepper
│   │   ├── panel/             # DataTable, StatusChip, FilterBar (internal surface)
│   │   └── motion/            # reusable Motion wrapper, reduced-motion সহ
│   ├── server/
│   │   ├── db/                # Drizzle schema, client, transaction helper
│   │   ├── auth/              # OTP, session, permissions.ts (RBAC matrix)
│   │   ├── modules/
│   │   │   ├── catalog/       # service, repository, schema (Zod), test
│   │   │   ├── cart/
│   │   │   ├── checkout/      # pricing, coupon, idempotency
│   │   │   ├── orders/        # state machine, status history
│   │   │   ├── sourcing/      # store allocation, substitution
│   │   │   ├── payments/      # provider adapter: bkash, nagad, sslcommerz, cod
│   │   │   ├── delivery/      # rider, assignment, OTP proof, COD
│   │   │   ├── zones/
│   │   │   ├── notifications/ # SMS/email adapter, template
│   │   │   ├── support/
│   │   │   └── audit/
│   │   ├── events/            # outbox writer ও event type
│   │   └── lib/               # rate limit, logger, error, money (paisa) helper
│   ├── worker/                # PM2-তে আলাদা process: outbox consumer, SLA timer, payment re-query
│   ├── lib/                   # client-side utility, format (৳), date (Asia/Dhaka)
│   ├── i18n/                  # en.json, (পরে) bn.json
│   ├── styles/                # tokens.css, globals.css
│   └── middleware.ts          # surface অনুযায়ী auth ও security header
├── .env.example               # শুধু placeholder, আসল secret কখনো নয়
├── drizzle.config.ts
├── next.config.ts
├── playwright.config.ts
└── ecosystem.config.js        # PM2: web + worker
```

প্রতিটি module-এর ভেতরের গঠন একই থাকবে: `*.service.ts` (ব্যবসার নিয়ম), `*.repo.ts` (database query), `*.schema.ts` (Zod), `*.test.ts`। ফলে নতুন developer যেকোনো module খুললেই জানবেন কোথায় কী আছে।

## ৮. Development roadmap

কাজ চলবে ছোট ছোট patch-এ। প্রতিটি patch-এ কয়েকটা ফাইল থাকবে, আর সঙ্গে থাকবে বাংলায় ব্যাখ্যা ও পরীক্ষার পদ্ধতি। আপনি patch GitHub-এ upload করবেন, তারপর আমি repo দেখে পরের patch বানাব। প্রতিটি phase-এর শেষে একটা gate আছে: আপনার অনুমোদন ও পরীক্ষার ফল ছাড়া পরের phase শুরু হবে না। সময়ের হিসাব দিইনি, কারণ টিমের আকার আর Q1–Q18-এর উত্তরের ওপর তা নির্ভর করে।

```mermaid
flowchart LR
    P1[1. Planning] --> G1{PRD অনুমোদন}
    G1 --> P2[2. Design system] --> G2{Design অনুমোদন}
    G2 --> P3[3. DB ও backend core] --> G3{Checkout ও state machine test পাস}
    G3 --> P4[4. Customer site] --> G4{Customer journey E2E পাস}
    G4 --> P5[5. Ops, store, rider, admin] --> G5{পুরো order cycle E2E পাস}
    G5 --> P6[6. Integrations] --> G6{Sandbox payment ও SMS পাস}
    G6 --> P7[7. QA ও optimization] --> G7{Quality report সবুজ}
    G7 --> P8[8. Deployment] --> L((Soft launch))
```

| Phase | প্রধান patch | Gate (পরের ধাপে যাওয়ার শর্ত) |
| --- | --- | --- |
| 1. Discovery ও planning | `docs/PRD.md`, `docs/architecture.md`, `docs/adr/` | আপনি PRD অনুমোদন করবেন ও Q1–Q18-এর উত্তর দেবেন |
| 2. UI/UX ও design system | Project setup (Next.js, Tailwind, shadcn/ui, lint, CI), design tokens, base components, homepage ও product card-এর design | ৪টি screen width-এ screenshot দেখে আপনার অনুমোদন |
| 3. Database ও backend core | Drizzle schema ও migration, seed data, OTP auth ও session, RBAC, catalog, cart, pricing, checkout, order state machine, outbox | Pricing, state machine ও checkout-এর unit ও integration test পাস |
| 4. Customer frontend | Home, category, search, product, cart, checkout, tracking, account | Customer journey-র Playwright test (mobile ও desktop) পাস |
| 5. Administration | Ops board, store portal, rider app, admin dashboard, support desk | Order থেকে delivery পর্যন্ত পুরো cycle-এর E2E test পাস |
| 6. Integrations | bKash, Nagad, SSLCommerz (sandbox), SMS gateway, maps, object storage, email | Sandbox-এ success, failure, duplicate callback ও amount mismatch test পাস |
| 7. Testing ও optimization | Security review, performance budget, accessibility (axe), load test | quality-check skill-এর Quality Report-এ কোনো critical সমস্যা নেই |
| 8. Deployment | VPS inspection, Nginx, SSL, PM2, environment, backup, monitoring, runbook | Staging-এ পুরো cycle চলবে, backup থেকে restore পরীক্ষা হবে, তারপর soft launch |

**Soft launch-এর প্রস্তাব:** প্রথমে একটি zone (যেমন Gulshan 2), সীমিত সংখ্যক পরিচিত customer ও ২–৩টি দোকান নিয়ে শুরু। ২–৪ সপ্তাহ ধরে fill rate ও delivery সময় দেখার পর বাকি zone চালু।

## ৯. Claude skills ও MCP integrations

### Project skills

| Skill | অবস্থা | কখন ব্যবহার হবে |
| --- | --- | --- |
| `gulshanhome-design-system` | তৈরি আছে | প্রতিটি UI কাজ, token, component, motion, accessibility |
| `gulshanhome-ecommerce` | তৈরি আছে | Catalog, cart, checkout, order state machine, sourcing, payment |
| `gulshanhome-security` | তৈরি আছে | Auth, OTP, RBAC, API, payment verification, audit log |
| `gulshanhome-quality-check` | তৈরি আছে | প্রতিটি feature শেষে test ও Quality Report |
| `gulshanhome-deployment` | **নতুন, প্রস্তাবিত** | VPS inspection, Nginx, PM2, SSL, migration, backup, rollback runbook। Phase 8-এর আগে বানানো |
| `gulshanhome-operations-playbook` | **নতুন, প্রস্তাবিত (ঐচ্ছিক)** | Q1–Q18-এর উত্তর থেকে ব্যবসার নিয়ম (fee, SLA, refund policy) এক জায়গায়, যাতে কোড আর নীতি না মেলার সমস্যা না হয় |

এই PRD অনুমোদনের পর ecommerce skill-এর order lifecycle অংশ আপডেট করতে হবে। কারণ skill-এ ৯টি status আছে, আর brief-এ ১৭টি। প্রস্তাবিত মিল উপরের state machine-এ দেওয়া আছে।

সাধারণ skill-এর মধ্যে `frontend-design`, `code-review`, `security-review` ও `simplify` প্রতিটি patch-এর আগে কাজে লাগবে।

### MCP integrations

| Integration | কাজ | অবস্থা |
| --- | --- | --- |
| GitHub | Repo পড়া, branch, PR, CI দেখা | আপনি repo দিলে যুক্ত করব |
| Playwright / browser | E2E test, screenshot, responsive যাচাই | Built-in browser ও Playwright দিয়ে সম্ভব |
| PostgreSQL MCP (শুধু development, read-only) | Schema ও query যাচাই | Phase 3-এ, production database-এ কখনো নয় |
| Hostinger connector | VPS, domain, DNS দেখা | এই project-এ যুক্ত আছে। আপনার VPS Hostinger-এ কিনা জানাবেন |
| Sentry (বা GlitchTip) | Production error দেখা ও debug | Phase 7–8 |
| Google Sheets / Drive | দোকান থেকে পাওয়া পণ্য তালিকা import | যুক্ত আছে, catalog seed-এ কাজে লাগবে |
| Canva | Banner, social media ও marketing ছবি | যুক্ত আছে, ঐচ্ছিক |
| Context7 বা অফিসিয়াল docs | Next.js, Drizzle ও bKash-এর সর্বশেষ documentation | Implementation-এর সময় web search দিয়েও চলবে |

Payment gateway (bKash, Nagad, SSLCommerz) ও SMS gateway MCP নয়। এগুলো code-এ adapter হিসেবে থাকবে, credential থাকবে শুধু environment variable-এ।
