# ADR 0026: Phase 8, VPS এ ডিপ্লয়মেন্ট

- তারিখ: 2026-12-18
- অবস্থা: প্রস্তাবিত (মালিকের রিভিউয়ের অপেক্ষায়)

## সিদ্ধান্ত

- **একটা Ubuntu 24.04 VPS:** Nginx → Next.js (`next start`, শুধু 127.0.0.1) আর আলাদা worker, দুটোই PM2 দিয়ে চলে। PostgreSQL 16 একই সার্ভারে থাকে, বাইরে থেকে বন্ধ। Docker বা Redis এখন লাগছে না (PRD তে লেখা ছিল "প্রয়োজনে"; outbox ও rate limit PostgreSQL এ চলে, ADR 0014)।
- **গোপন তথ্য** থাকে `/etc/gulshan-home/{app,migrate,backup}.env` এ (chmod 640), repository র বাইরে। PM2 এগুলো `node --env-file` দিয়ে পড়ে। অ্যাপ চলে least-privilege `gh_app` role দিয়ে, migration চলে `gh_owner` দিয়ে।
- **Release ফোল্ডার + symlink:** প্রতিবার নতুন ফোল্ডারে build হয়। তারপর ব্যাকআপ, migration, symlink বদল, `pm2 startOrReload` আর `/api/health` যাচাই। ৯০ সেকেন্ডে ঠিক না হলে আগের release নিজে থেকে ফেরত আসে। Migration শুধু সামনের দিকে যায়।
- **ব্যাকআপ:** `pg_dump` (custom format), তারপর `age` দিয়ে public key এ এনক্রিপ্ট। Private key সার্ভারে থাকে না। প্রতিদিন 03:30 (systemd timer) আর প্রতিটা deploy এর আগে নেওয়া হয়, রাখা হয় ১৪ দিন, ইচ্ছা হলে rclone দিয়ে বাইরে কপি যায়। Restore এর আগে লক্ষ্য ডাটাবেসের নাম আবার লিখে নিশ্চিত করতে হয়।
- **Nginx:** HTTPS (Let's Encrypt), www থেকে মূল ডোমেইনে redirect, `/_next/static` এক বছর cache, `X-Real-IP` সবসময় Nginx নিজে বসায়। Rate limit: sign-in এ প্রতি IP মিনিটে 30টি (মোবাইল নেটওয়ার্কে অনেক গ্রাহক এক IP তে থাকেন বলে), API তে সেকেন্ডে 20টি। ভেতরে অ্যাপের নিজের limit আছে। Ubuntu 24.04 এর nginx 1.24 এ চলে।
- **Health:** `/api/health` ডাটাবেস চেক করে, আর দেখে worker ৫ মিনিটের বেশি পিছিয়ে আছে কিনা। uptime monitor এটা দেখবে।

## যাচাই (এই sandbox এ একটা নকল সার্ভার বানিয়ে)

- shellcheck পরিষ্কার; `nginx -t` পাস (bootstrap ও পুরো কনফিগ দুটোই)।
- deploy: build, ব্যাকআপ, ৯টা migration, PM2 চালু, health 200। Nginx দিয়ে HTTPS এ পেজ 200, security header আছে, static ফাইলে immutable cache, http আর www থেকে redirect, sign-in এ Nginx এর 429।
- দ্বিতীয় deploy, তারপর `rollback.sh`: আগের release এ ফিরে health 200।
- ভাঙা release: health check ব্যর্থ, তারপর নিজে থেকে আগের release এ ফেরত।
- worker থামালে health 503 ("behind"), চালু করলে 200।
- ব্যাকআপ ফাইল age এ এনক্রিপ্টেড; ভুল নাম দিলে restore অস্বীকার করে; ঠিক নামে restore হলে ডেটা ও migration মেলে।
- আসল VPS, ডোমেইন, Let's Encrypt, ZendSMS, PayStation বা SMTP দিয়ে পরীক্ষা হয়নি। এগুলো মালিকের সার্ভারে `docs/deployment.md` এর তালিকা ধরে করতে হবে।

## সংযোজন: শেয়ার্ড সার্ভার (2026-12-18)

মালিকের VPS এ আগে থেকেই ~৩০টা অ্যাপ চলে (root এর PM2 আর nvm, সিস্টেম Node 20)। তাই:

- Node 22 শুধু `gulshan` ইউজারের nvm এ; সিস্টেমের Node আর root এর nvm এ হাত দেওয়া হয় না।
  system ইউজারের `.profile` না থাকলে লগইন shell nvm পায় না, তাই `/etc/skel` থেকে কপি করা হয়।
- পোর্ট আর build এর heap সীমা `/etc/gulshan-home/deploy.env` থেকে আসে (`GH_PORT`, `GH_BUILD_MEMORY_MB`)।
  `lib.sh` এখন `GH_PORT` export করে, তাই rollback এও একই পোর্ট থাকে (আগে auto-rollback ডিফল্ট 3000 এ ফিরত)।
- Nginx ফাইল `render-nginx.sh` দিয়ে বানানো হয় (সাবডোমেইনে `www` ব্লক বাদ)।
- মাপা হয়েছে: build এ সব node প্রসেস মিলিয়ে সর্বোচ্চ ~1.2 GB (heap সীমা 1536 MB)।

ধাপগুলো [deployment-shared-server.md](../deployment-shared-server.md) এ।
