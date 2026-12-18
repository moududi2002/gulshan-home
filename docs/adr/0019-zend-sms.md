# ADR 0019: ZendSMS দিয়ে SMS (Phase 6)

- তারিখ: 2026-12-18
- অবস্থা: প্রস্তাবিত (মালিকের রিভিউয়ের অপেক্ষায়)

## প্রেক্ষাপট

মালিক SMS provider হিসেবে ZendSMS বেছে নিয়েছেন। এখন পর্যন্ত OTP শুধু dev console এ দেখা যেত, আর delivery code শুধু অ্যাপের ভেতরে।

## সিদ্ধান্ত

- **API** (developer.zendsms.com): `POST https://api.zendsms.com/api/v1/send-sms`, `Authorization: Bearer <key>`, body `{ recipient: "8801XXXXXXXXX", sender_id, message, client_ref }`। আমাদের `client_ref` = notification id, যাতে ZendSMS এর দিকেও খুঁজে পাওয়া যায়।
- **কনফিগারেশন শুধু env এ**: `SMS_PROVIDER=zend`, `ZENDSMS_API_KEY`, `ZENDSMS_SENDER_ID` (ঐচ্ছিক `ZENDSMS_BASE_URL`)। key ছাড়া `zend` দিলে app চালুই হয় না। Key কখনো log বা client এ যায় না; error এ শুধু HTTP status আর ZendSMS এর code।
- **OTP** সরাসরি পাঠানো হয় (গ্রাহক অপেক্ষা করছেন)। পাঠানো না গেলে কোডটি বাতিল হয় আর গ্রাহক "আবার চেষ্টা করুন" দেখেন।
- **অর্ডারের SMS কিউ দিয়ে**: যে transaction এ পরিবর্তন হয়, সেখানেই `notifications` এ `channel = sms, status = queued` সারি লেখা হয়; worker পাঠায়।
  - প্রতি event এ একটিই SMS (dedupe key), worker আবার চললেও দ্বিতীয়বার নয়।
  - ZendSMS ব্যস্ত/rate limit/নেটওয়ার্ক সমস্যা হলে 30s, 1m, 2m, 4m পরে আবার; ৫ বারের পর `failed`। ভুল key বা অনুমোদনহীন sender হলে সাথে সাথে `failed`।
  - ৩০ মিনিটের বেশি পুরনো বার্তা আর পাঠানো হয় না (গতকালের delivery code কারো কাজে আসে না)।
  - Gateway সেট না থাকলে সারিগুলো `failed: sms_not_configured` হয়ে যায়, পরে হঠাৎ একসাথে পাঠানো হয় না, আর কিছু "পাঠানো হয়েছে" ভানও করা হয় না।
- **কখন SMS যায়** (খরচ মাথায় রেখে, শুধু দরকারি মুহূর্তে): অর্ডার placed (COD), অনলাইন পেমেন্ট পাওয়া গেছে, গ্রাহকের উত্তর দরকার (substitution), রওনা দিয়েছে, delivery code, delivery ব্যর্থ, ops বাতিল করেছে, refund সম্পন্ন। গ্রাহক নিজে বাতিল করলে SMS যায় না।
- লেখা ইংরেজি ASCII, "৳" এর বদলে "Tk", যাতে প্রতিটি বার্তা ১৬০ অক্ষরের এক SMS এ ধরে (Unicode হলে ৭০ অক্ষরে এক ভাগ, খরচ দ্বিগুণ)। বাংলা SMS পরে চাইলে template বদলালেই হবে।

## যা এখনও বাকি

- ZendSMS এর delivery report (DLR) webhook এর ফরম্যাট ও signature প্রকাশ্য ডকুমেন্টে নেই, তাই এখন `sent` মানে "ZendSMS গ্রহণ করেছে", ফোনে পৌঁছেছে নয়।
- আসল key দিয়ে পরীক্ষা হয়নি (key আসেনি)। Key আসার পর একবার নিজের নম্বরে OTP পাঠিয়ে দেখতে হবে।

## যাচাই

Unit: request এর আকার, Bearer key, নম্বরের ফরম্যাট, error এ key না আসা, retry/permanent ভাগ। DB: একবারই পাঠানো, backoff, শেষ চেষ্টার পর failed, permanent error, not configured, পুরনো বার্তা বাদ, অজানা template প্রত্যাখ্যান; পেমেন্ট event থেকে SMS কিউ হওয়া।
