# ADR 0005: Catalog API

তারিখ: 2026-12-17 · অবস্থা: গৃহীত

## প্রেক্ষাপট

Customer site এ category, product list, search ও product page দরকার। Admin কে product,
variant (সাইজ/প্যাক), দাম ও ছবি সম্পাদনা করতে হবে। দাম ও খরচ (cost price) নিরাপদ রাখতে হবে।

## সিদ্ধান্ত

**Public API** (login লাগে না, `src/app/api/v1/catalog`):

- `GET /catalog/categories`: সক্রিয় category tree। Inactive parent এর নিচের category ও লুকানো থাকে।
- `GET /catalog/products?category=&q=&zone=&page=&limit=`: category দিলে তার sub-category ও
  আসে। `q` ইংরেজি নাম, বাংলা নাম ও `search_terms` (যেমন "masur") এ খোঁজে, LIKE wildcard
  escape করা হয়, আর pg_trgm `word_similarity` দিয়ে ছোট বানান ভুলও ধরে। Search প্রতি IP
  তে মিনিটে ৬০ বার।
- `GET /catalog/products/{slug}?zone=`: সব ছবি ও variant সহ একটি product।
- `zone` (zone code) দিলে প্রতিটি variant এ `available` আসে: ওই zone এর কোনো active store এ
  `stock_qty - reserved_qty > 0` আছে কি না। Store এর নাম, stock সংখ্যা বা cost price কখনো
  public response এ যায় না।
- অজানা query parameter হলে 400।

**Admin API** (`src/app/api/v1/admin/catalog`, admin surface, 2FA ও same-origin বাধ্যতামূলক):

- Category: `GET`, `POST`, `PATCH /{id}`। Product: `GET` (inactive সহ), `POST` (variant ও ছবি
  সহ), `PATCH /{id}`। Variant: `POST /products/{id}/variants`, `PATCH /variants/{id}`।
  ছবি: `POST /products/{id}/images`, `DELETE /images/{id}`।
- `catalog:write` লাগে। দাম তৈরি বা বদলাতে আলাদা করে `price:write` ও লাগে, যাতে পরে
  দুটো ভিন্ন role কে দেওয়া যায়।
- প্রতিটি পরিবর্তন একই transaction এ audit log এ যায়, শুধু বদলানো field এর আগের ও নতুন মান
  সহ। দাম বদলালে action হয় `catalog.variant.price_changed`।
- PATCH schema তে কোনো default নেই, তাই না পাঠানো field কখনো নিজে থেকে বদলায় না।
- Duplicate slug/SKU/barcode হলে 409, category ৩ স্তরের বেশি গভীর হলে বা compare-at দাম
  বিক্রয় দামের নিচে হলে 400।
- ছবি আপাতত শুধু HTTPS URL (photo credit সহ)। সরাসরি upload আসবে Phase 6 এ।

## ফলাফল

- পুরনো order এ কোনো প্রভাব নেই, কারণ order line নিজের snapshot রাখে।
- Store offer (stock ও cost price) সম্পাদনার API আসবে ops/store portal এর PR এ।
