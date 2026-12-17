# ADR 0007: এলাকা, ঠিকানা ও delivery slot

তারিখ: 2026-12-17 · অবস্থা: গৃহীত (slot capacity এর সংখ্যা owner এর সিদ্ধান্তের অপেক্ষায়)

## এলাকা (zone)

- `GET /api/v1/zones`: সক্রিয় এলাকার তালিকা।
- `GET /api/v1/zones/locate?lat=&lng=`: map pin কোন এলাকায় পড়ে। এলাকার boundary আঁকা না
  থাকলে বা pin বাইরে হলে `zone: null`। প্রতি IP তে মিনিটে ৬০ বার।
- Boundary (native `polygon`) admin পরে আঁকবেন। তার আগে customer তালিকা থেকে এলাকা বাছবেন।

## ঠিকানা (`/api/v1/me/addresses`)

- শুধু login করা customer, শুধু নিজের ঠিকানা (`address:write` own)। অন্যের ঠিকানায় 404।
- ফোন নম্বর যেকোনো প্রচলিত বাংলাদেশি ফরম্যাটে নেওয়া হয় (বাংলা সংখ্যাসহ), রাখা হয় `+8801XXXXXXXXX` হিসেবে।
- এলাকার boundary থাকলে map pin সেই এলাকার ভেতরে হতে হবে।
- প্রথম ঠিকানা নিজে থেকেই default হয়। একজনের একটিই default থাকে (DB unique index)।
- একজন customer সর্বোচ্চ ২০টি ঠিকানা রাখতে পারেন। মুছলে soft delete হয়, পুরনো order নিজের কপি রাখে।

## Delivery slot (`GET /api/v1/zones/{code}/slots`)

- Slot এর সারি দরকার হলে তৈরি হয় (idempotent): আজ থেকে `bookingDaysAhead` দিন,
  `operating_hours` এর open থেকে close পর্যন্ত, `scheduledSlotMinutes` ধাপে (Asia/Dhaka, UTC+6)।
- প্রতিটি slot এর capacity আসে `delivery_modes.slotCapacityPerZone` থেকে। শুরুর প্রস্তাব ৮,
  owner এর উত্তরের অপেক্ষায়। Admin পরে কোনো একটি slot এর capacity আলাদা করে বদলাতে পারবেন।
- `slotCutoffMinutes` (৪৫) এর কম সময় বাকি থাকলে slot আর দেখানো হয় না। Customer শুধু
  `available` (হ্যাঁ/না) দেখেন, booked বা capacity সংখ্যা নয়।
- Slot book করা হবে checkout এর transaction এ (পরের PR)।

## Settings

- Seed এখন পুরনো setting row এ নতুন field যোগ করে, কিন্তু admin যে মান বদলেছেন তা রেখে দেয়।
