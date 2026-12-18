# ADR 0024: তথ্যের পেজ, সাপোর্ট টিকেট, Wishlist ও Offers

- তারিখ: 2026-12-18
- অবস্থা: প্রস্তাবিত (মালিকের রিভিউয়ের অপেক্ষায়)

## প্রেক্ষাপট

প্রজেক্টের পেজ তালিকার About, FAQ, Privacy, Terms, Contact, Wishlist ও Offers বাকি ছিল, আর Customer Support রোলের কোনো কাজের জায়গা ছিল না। নিয়ম: কোনো বানানো দাবি, পরিসংখ্যান বা ঠিকানা দেখানো যাবে না; আর্থিক সংখ্যা হার্ডকোড করা যাবে না।

## সিদ্ধান্ত

### ব্যবসার তথ্য (`system_settings.business_profile`)

- trade name, registered name, ঠিকানা, trade licence, support phone/WhatsApp/email, policy রিভিউয়ের তারিখ। শুধু trade name দিয়ে শুরু; বাকিগুলো মালিক Admin → Business details থেকে দেবেন। যা সেট নেই তা পেজে দেখানো হয় না (আন্দাজে কিছু বসানো হয় না)।
- লেখা `settings:write` (ops_manager, admin, super_admin), প্রতি পরিবর্তন audit log এ আগে/পরে সহ।

### About, FAQ, Privacy, Terms

- ফি, ফ্রি ডেলিভারির সীমা, COD সীমা, সময়, এলাকা, স্লট, substitution অপেক্ষার সময়, tracking কতদিন রাখা হয়, কোন পেমেন্ট চালু: সব ডাটাবেসের বর্তমান নিয়ম থেকে পড়া হয় (`src/server/web/help-info.ts`)। অ্যাডমিন ফি বদলালে পেজও বদলায়।
- Privacy পেজ আসল data flow থেকে লেখা (store গ্রাহকের নাম/নম্বর দেখে না, rider pickup এর পরে নম্বর দেখে, analytics নেই, ২টি দরকারি cookie)। **Privacy ও Terms আইনজীবীকে দিয়ে রিভিউ করাতে হবে**; রিভিউয়ের তারিখ Business details এ দিলে দুই পেজে দেখায়।

### সাপোর্ট টিকেট

- গ্রাহক: `/contact` (sign-in লাগে, নিজের অর্ডার বেছে নেওয়া যায়), `/account/support`, `/account/support/[id]`; অর্ডার পেজে "Get help with this order"। ঘণ্টায় ৫টি টিকেট, ৩০টি reply।
- স্টাফ: নতুন `/support` প্যানেল (support রোল) আর `/ops/support` (ops_manager; ops_agent এর `support:manage` নেই)। Reply, internal note (গ্রাহক কখনো দেখে না), status, priority, escalation (লেভেল ৩ পর্যন্ত)। প্রতিটি লেখা audit হয়।
- টিকেট নম্বর `T-` + ৭টি অক্ষর (0/O, 1/I/L বাদ, ফোনে পড়তে সুবিধা), unique conflict হলে আবার চেষ্টা।
- নোটিফিকেশন outbox দিয়ে: নতুন টিকেটে `STAFF_ALERT_EMAIL` এ মেইল (সেট থাকলে), স্টাফ reply তে গ্রাহককে SMS `support_reply` (একবারই, dedupe)। গ্রাহক স্টাফের নাম দেখে না, দেখে "Gulshan Home support"।
- নতুন permission: `support:request`, `wishlist:write` (customer, own)।

### Wishlist

- `wishlist_items` টেবিল আগেই ছিল। API `GET /api/v1/me/wishlist`, `PUT/DELETE /api/v1/me/wishlist/{productId}` (দুবার চাপলেও সমস্যা নেই), সর্বোচ্চ ২০০টি। পণ্য পেজে "Save to wishlist" (অতিথিকে sign-in এ পাঠায়), `/account/wishlist`। লুকানো বা মুছে ফেলা পণ্য তালিকা থেকে বাদ যায়।
- পণ্য কার্ডে হার্ট বোতাম এখনো নেই (প্রতিটি কার্ডে সেভ অবস্থা জানতে আলাদা লোড লাগবে)।

### Offers

- শুধু আসল অফার: যে variant এর দাম অ্যাডমিনের দেওয়া "আগের দাম" (`compare_at`) এর চেয়ে কম, আর যে কুপন অ্যাডমিন "Show on the Offers page" চালু করেছেন (migration 0008, `coupons.show_on_offers`, ডিফল্ট বন্ধ, যাতে SMS এ পাঠানো গোপন কোড প্রকাশ না হয়)। শেষ হয়ে যাওয়া বা পুরো ব্যবহার হয়ে যাওয়া কুপন দেখায় না।
- `promotions` টেবিল এখনো দামে প্রয়োগ হয় না, তাই সেগুলো Offers এ দেখানো হয় না।

## ফলাফল

- unit 113, DB 154, e2e 25 (নতুন: সাপোর্ট ফ্লো গ্রাহক → সাপোর্ট ডেস্ক → গ্রাহক, wishlist, business details), axe এ নতুন ১০টি পেজ।
- বাকি: Reviews ও ratings, Account settings (নাম বদল), পণ্য কার্ডে wishlist হার্ট।
