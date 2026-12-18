# ADR 0023: Phase 7, টেস্টিং, নিরাপত্তা শক্ত করা ও পারফরম্যান্স

- তারিখ: 2026-12-18
- অবস্থা: প্রস্তাবিত (মালিকের রিভিউয়ের অপেক্ষায়)

## প্রেক্ষাপট

Phase 3–6 এ unit ও DB test ছিল, কিন্তু ব্রাউজারের পুরো journey গুলো এতদিন শুধু হাতে চালানো Playwright script দিয়ে দেখা হতো, যা রিপোজিটরিতে ছিল না। Phase 7 এর লক্ষ্য: যাচাইগুলো স্থায়ী করা, CI তে চালানো, আর যা ভাঙা পাওয়া যায় তা ঠিক করা।

## সিদ্ধান্ত

### End-to-end test (`e2e/`, `pnpm e2e`)

- `@playwright/test` + `@axe-core/playwright` (শুধু devDependency)। `next dev` এর বিরুদ্ধে চলে, কারণ শুধু development এ sign-in কোড server log এ আসে (`SMS_PROVIDER=console`)। Production এ এটা চালু করা যায় না (env guard)।
- প্রতিবার আলাদা ডাটাবেস (`E2E_DATABASE_URL`, নামে `e2e`/`test` না থাকলে reset করতে অস্বীকার করে) নতুন করে বানানো হয়: migration, reference data, demo catalogue ও demo staff।
- Journey: J-01 sign-in (ভুল কোড বাতিল, cookie `HttpOnly; Secure; SameSite=Lax`), J-02 category/search (ইংরেজি ও বাংলা)/product, J-03 COD অর্ডার (double-click এ একটাই অর্ডার), S-01/O-02/R-01 ops → store → rider → ভুল delivery code বাতিল → সঠিক কোডে delivered, J-09 timeline।
- নিরাপত্তা: security header, sign-in ছাড়া 401, অন্য গ্রাহকের অর্ডার (IDOR) 404, HTML/script লেখা গ্রাহক ও ops দুই পেজেই শুধু লেখা হিসেবে দেখায় (stored XSS), অজানা field (দাম পাঠানো) 400, অন্য সাইট থেকে লেখা (CSRF) 403, গ্রাহক/রাইডার session দিয়ে staff API বা অন্য panel খোলে না।
- Accessibility: axe (WCAG 2.2 AA নিয়ম) ১৫টি পেজে ফোন ও ডেস্কটপ মাপে, serious/critical শূন্য; কিবোর্ড দিয়ে প্রতিটি ধাপে focus দেখা যায় আর "Add" চাপা যায়।
- Responsive: 360, 768, 1024, 1440 px এ ৮টি পেজে পাশে স্ক্রল নেই; ফোনে কোনো বোতাম/লিংক 24px এর ছোট নয়।
- CI তে আলাদা `e2e` job (Postgres service + Chromium), ব্যর্থ হলে report, trace ও server log artifact হিসেবে থাকে।

### নিরাপত্তা

- সব response এ header: CSP, `X-Frame-Options: DENY`/`frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (location শুধু নিজের সাইটে), COOP, production এ HSTS; `X-Powered-By` বন্ধ।
- CSP তে script এর জন্য `'unsafe-inline'` রাখতে হয়েছে: Next এর নিজের inline script আছে, আর prerender করা পেজে প্রতি request এ nonce দেওয়া যায় না। তবু script শুধু নিজের সাইট ও Google Maps থেকে, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`।
- Staff panel (`/ops`, `/store`, `/rider`, `/admin`): session cookie না থাকলে `src/proxy.ts` পেজ render এর আগেই sign-in পেজে পাঠায়। আসল যাচাই (session, panel, role) আগের মতোই সার্ভারে প্রতিটি পেজ ও API তে।
- `pnpm audit`: production dependency তে ০টি। drizzle-kit এর ভেতরের পুরনো esbuild (শুধু dev, GHSA-67mh-4wv8-2f99) override করে 0.25 এ তোলা হয়েছে; `db:check`/`db:generate` ঠিক চলে।

### যা ভাঙা পাওয়া গেল ও ঠিক করা হলো

- লোগো লিংকের accessible name দেখা লেখার সাথে মিলত না (WCAG 2.5.3)।
- দামের তালিকায় `<dl>` এর ভেতরে ভুল গঠন (মোট লাইনের বাড়তি `div`, cart এ `<p>`)। তিনটি জায়গার একই `Row` এখন একটি `SummaryRow` component।
- Sold-out বোতামের label দেখা লেখা "Sold out" ধারণ করত না।
- সার্চ বক্স ও checkout এর নোট বক্সে focus প্রায় দেখা যেত না; input এর focus ring ২৫% স্বচ্ছ ছিল।
- "See all", "Change", breadcrumb লিংক ফোনে খুব ছোট ছিল (এখন ৪৪px উঁচু); "See all" এখন কোন সেকশনের তা screen reader কে বলে।
- পাওয়া না গেলে Next এর ব্র্যান্ডহীন "404" দেখাত; এখন দোকানের নিজের "We could not find that page" পেজ।
- Staff panel এ সাইন-আউট অবস্থায় dev mode এ Next এর "instant navigation" error আসত (proxy redirect দিয়ে মিটেছে)।

### পারফরম্যান্স (production build, localhost, ফোনের মাপ, CPU 4x ধীর)

| নেটওয়ার্ক                    | হোম LCP | অন্য পেজ LCP | CLS     | মোট blocking |
| --------------------------- | ------- | ----------- | ------- | ------------ |
| Fast 4G                     | 0.49s   | 0.38–0.43s  | 0–0.001 | 80–180ms     |
| Slow 4G (Lighthouse mobile) | 2.7s    | 0.8s        | 0–0.03  | 90–180ms     |

- ফন্ট: প্রথম লোডে ২৩৩KB থেকে ৮৫KB (বাংলা ফন্ট আর preload হয় না, শুধু বাংলা অক্ষর বা ৳ থাকলে দরকারি weight আসে; latin অংশ বাদ)। ছবি AVIF আগে।
- JavaScript: প্রতি পেজে ~২০৩KB (gzip)। এর মধ্যে React + Next নিজেই ~১১৬KB, Motion ~২৫KB। বাজেট ১৭০KB এর বেশি। Motion বাদ দিয়ে CSS animation করলে বাজেটে আসে, কিন্তু Motion প্রজেক্টের নির্দেশে থাকা stack, তাই মালিকের সিদ্ধান্ত ছাড়া বদলানো হয়নি।
- Database: ৬০,০০০ অর্ডার দিয়ে ops এর অর্ডার তালিকা পেজ ৫০–৯০ms, API ৩০–৮০ms। দরকারি index আগেই আছে (zone+status, user+placed_at, trigram search, queue এর partial index)।

## যা এখনও বাকি / পরীক্ষা হয়নি

- শুধু Chromium; Safari (WebKit), আসল ফোন আর screen reader দিয়ে পরীক্ষা হয়নি (এই পরিবেশে WebKit নেই)।
- Lighthouse score নিজে চালানো হয়নি; উপরের সংখ্যা একই শর্তে Playwright দিয়ে মাপা, আর server localhost এ ছিল (আসল সার্ভারে network latency যোগ হবে)।
- Delivery area গুলোর ম্যাপ-সীমানা (polygon) ডাটাবেসে এখনো নেই, তাই "এই পিন কোন এলাকায়" যাচাই সবসময় "কোনোটিতে না" বলে। মালিক/ops কে এলাকার সীমানা দিতে হবে।
- প্রজেক্টের পেজ তালিকার কিছু পেজ এখনো বানানো হয়নি: About, FAQ, Contact, Privacy Policy, Terms, Offers, Wishlist, Reviews, Support tickets।
- Load test (একসাথে অনেক checkout) করা হয়নি।
