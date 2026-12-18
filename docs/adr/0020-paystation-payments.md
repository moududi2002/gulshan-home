# ADR 0020: PayStation দিয়ে অনলাইন পেমেন্ট (Phase 6)

- তারিখ: 2026-12-18
- অবস্থা: প্রস্তাবিত (মালিকের রিভিউয়ের অপেক্ষায়)

## প্রেক্ষাপট

মালিক আলাদা bKash integration এর বদলে PayStation বেছে নিয়েছেন (একটি gateway, এর পেজে mobile banking ও card)। প্রকল্পের নিয়ম: production এ ভুয়া সফল পেমেন্ট নয়; server-side যাচাই, transaction reference, webhook যাচাই, idempotency; merchant credential না আসা পর্যন্ত configurable।

## PayStation API (paystation.com.bd/documentation)

- `POST /initiate-payment` (form): merchantId, password, invoice_number, payment_amount (পূর্ণ টাকা), pay_with_charge, cust_name/phone/email, callback_url → `payment_url`।
- `POST /transaction-status` (header merchantId, form invoice_number) → trx_status (processing/success/failed/refund), trx_id, payment_amount।
- IPN: শুধু সফল পেমেন্টে JSON POST, **signature নেই**। Browser redirect এও signature নেই।

## সিদ্ধান্ত

1. **Redirect আর IPN কে বিশ্বাস করা হয় না।** দুটোই শুধু "দেখে নাও" সংকেত। প্রতিবার আমাদের server PayStation এর status API তে invoice দিয়ে জিজ্ঞেস করে, তারপর invoice, status = success, আর টাকার অঙ্ক (ঠিক সমান; charge গ্রাহক দিলে কম নয়) মিলিয়ে তবেই payment `succeeded` (verified_at, trx_id সহ) আর অর্ডার `pending_payment → placed`। ভুয়া "Success" IPN এ কিছুই বদলায় না (টেস্ট আছে)।
2. **Idempotency**: payment সারি lock করে একবারই প্রয়োগ; একই IPN বারবার, redirect আর worker একসাথে এলেও অর্ডার একবার placed, event একবার। প্রতিটি IPN `payment_events` এ payload hash দিয়ে dedupe হয়ে থাকে (ফোন নম্বর বাদে)।
3. **Invoice নম্বর** `<অর্ডার নং>-P<n>`: প্রতিটি চেষ্টায় নতুন, তাই "duplicate invoice" হয় না। পেমেন্ট ব্যর্থ হলে গ্রাহক "Try again" চাপতে পারেন; পুরনো পেজে পরে টাকা দিলেও তা ধরা পড়ে। একই পেজ ১০ মিনিট পর্যন্ত আবার খোলা যায়।
4. **পূর্ণ টাকা**: PayStation শুধু পূর্ণ টাকা নেয়, তাই অনলাইন অর্ডারের মোট টাকা নিকটতম টাকায় round হয়, আলাদা "Rounding" লাইন হিসেবে (COD এর মতো)। অঙ্কটা checkout এর মোটেই, gateway এ আলাদা কিছু নয়।
5. **কে charge দেবে** setting এ: `payments.gatewayChargePaidBy` = `merchant` (ডিফল্ট, আমাদের খরচ) বা `customer`। কোডে কোনো অঙ্ক নেই।
6. **Credential শুধু env এ**: `PAYSTATION_MODE` (sandbox/live), `PAYSTATION_MERCHANT_ID`, `PAYSTATION_PASSWORD`, `PAYSTATION_DEFAULT_EMAIL` (গ্রাহকের email না থাকলে PayStation এর বাধ্যতামূলক email ঘরে দোকানের email)। Mode না থাকলে checkout এ অনলাইন অপশন দেখায়ই না। `NODE_ENV=production` এ `sandbox` দিলে app চালু হয় না, তাই test পেমেন্টে কোনো আসল অর্ডার placed হতে পারে না।
7. **Admin চালু করলেই নয়**: checkout এ পদ্ধতি দেখায় শুধু যদি admin setting এ চালু থাকে **এবং** credential থাকে। Migration 0007 লঞ্চের অপরিবর্তিত ডিফল্ট `["cod","bkash"]` কে `["cod","paystation"]` করে।
8. **হারানো IPN**: worker প্রতি পাসে খোলা PayStation পেমেন্টগুলো status API তে দেখে নেয়, unpaid timeout এর **আগে**, তাই টাকা দেওয়া অর্ডার কখনো timeout হয় না।
9. **দেরিতে টাকা** (অর্ডার বাতিল বা timeout হওয়ার পর): টাকা `succeeded` হিসেবে রেকর্ড হয়, অর্ডার আবার খোলে না, ops এর অর্ডার পেজে লাল নোট "refund it in full", event ও audit থাকে।
10. **Refund**: PayStation এর প্রকাশ্য API তে refund call নেই। তাই ops PayStation merchant panel থেকে টাকা ফেরত পাঠিয়ে সেই reference এখানে লিখে refund সম্পন্ন করেন (COD এর মতো, অনুমোদনের নিয়ম একই)। Prepaid অর্ডারে refund এর সীমা = যা পাওয়া গেছে তা থেকে যা ফেরত গেছে।
11. **Delivery এর পর মোট কমলে** (ওজন কম, আইটেম নেই): ops পেজে "Paid ৳X more than the final total: refund the difference" দেখায়। Rider prepaid অর্ডারে কোনো নগদ নেন না।

12. **Prepaid অর্ডারের মোট কখনো বাড়ে না** (মালিকের সিদ্ধান্ত, 2026-12-18): অনলাইনে টাকা দেওয়া অর্ডারে শুধু সমান বা কম দামের বদলি; দাম বাড়ানো বা বেশি দামের replacement প্রস্তাব 409 `prepaid_no_increase`। ওজনের পণ্যে বাড়তি ওজনের tolerance prepaid এ শূন্য: যত অর্ডার করা, তার বেশি নয়।

## মালিকের সিদ্ধান্ত লাগবে

- মোট কমলে refund স্বয়ংক্রিয় request হবে, না ops হাতে করবে (এখন হাতে, ops পেজে লাল নোট)।

## যাচাই

Unit: initiate form এর ঘর, পূর্ণ টাকা ছাড়া প্রত্যাখ্যান, status পড়া, payer এর ফোন বাদ, error এ password না আসা। DB (নকল gateway দিয়ে, শুধু টেস্টে): অর্ডার pending_payment আর round, শুধু মালিক পেজ খুলতে পারেন, একই পেজ আবার, ভুয়া IPN এ কিছু না, অঙ্ক না মিললে আটকে রাখা, একবারই placed, ব্যর্থের পর আবার চেষ্টা, worker হারানো IPN ধরে, দেরির টাকা ও হাতে refund, পেমেন্ট SMS। ব্রাউজারে: checkout এ দুই অপশন, "Place order and pay" → অর্ডার pending_payment; sandbox এ এই sandbox থেকে যাওয়া যায় না, তাই "We could not open the payment page" + Try again দেখায় (সঠিক আচরণ)। ভুয়া IPN এ 503 retry, অর্ডার অপরিবর্তিত।

**আসল sandbox/live credential দিয়ে PayStation এর পেজ খোলা ও টাকা দেওয়া এখনও পরীক্ষা হয়নি।** Credential আসার পর sandbox এ একটি পুরো পেমেন্ট করে দেখতে হবে, বিশেষ করে redirect এ PayStation কী query দেয় আর status API এর আসল উত্তর।
