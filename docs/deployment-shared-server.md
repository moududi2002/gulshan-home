# শেয়ার্ড সার্ভারে Gulshan Home চালু করা

এই গাইড সেই VPS এর জন্য, যেখানে আগে থেকেই অন্য অ্যাপ চলছে। প্রজেক্টটা ঠিক সেই সার্ভারের ধরন আর ভার্সন মেনে বানানো, যাতে অন্য অ্যাপগুলো যেভাবে চলে Gulshan Home ও সেভাবে চলে:

| জিনিস      | সার্ভারে যা আছে                          | Gulshan Home যা ব্যবহার করে                                 |
| ---------- | --------------------------------------- | ---------------------------------------------------------- |
| OS         | Ubuntu 24.04                            | একই                                                        |
| Node.js    | root এর nvm, v24                        | একই (প্রজেক্ট এখন Node 24 এ, `.nvmrc` = 24, CI ও Node 24 এ)  |
| PM2        | root এর PM2 6.x (`pm2-root` সার্ভিস)     | একই। `pm2 list` এ বাকি অ্যাপের পাশে `gh-web` আর `gh-worker` |
| PostgreSQL | 16                                      | একই, নিজের ডাটাবেস `gulshan_home`                          |
| Nginx      | 1.24, `sites-enabled` এ এক সাইট এক ফাইল | একই, ফাইল `gulshan-home.conf`                              |
| SSL        | certbot (Let's Encrypt)                 | একই                                                        |

শুধু একটা জিনিস আলাদা, নিরাপত্তার জন্য: PM2 root এ চলে, কিন্তু Gulshan Home এর প্রসেস দুটো চলে `gulshan` নামের সাধারণ ইউজার হিসেবে (PM2 এর `uid`)। এই ইউজারের লগইন বা sudo নেই। তাই অ্যাপে কখনো কোনো দুর্বলতা পাওয়া গেলেও সেটা দিয়ে সার্ভার বা অন্য অ্যাপে ঢোকা যাবে না। অ্যাপ শুধু নিজের `.next` ফোল্ডারে লিখতে পারে।

**অন্য অ্যাপে হাত দেওয়া হয় না:** কোনো `apt upgrade` নেই, Node বা PM2 বদলানো হয় না, firewall এ নতুন নিয়ম নেই, `default` সাইট মোছা হয় না। Nginx এ শুধু নতুন ফাইল যোগ হয়, আর প্রতিবার reload এর আগে `nginx -t` চলে।

নিচের সব কমান্ড **root** হিসেবে চালাবেন, যেভাবে অন্য অ্যাপের জন্য চালান। ডোমেইন `gulshan.moududibd.cloud`, পোর্ট `3200`।

## ০. আগে যাচাই (কিছু বদলায় না)

```bash
# Node 24, pnpm 10, PM2 6 আছে কিনা
node -v; pnpm -v; pm2 -v
# পোর্ট 3200 খালি কিনা: কিছু না দেখালে খালি
ss -ltn | grep ':3200 '
# ডোমেইন এই সার্ভারের IP তে যাচ্ছে কিনা (72.60.41.54)
getent hosts gulshan.moududibd.cloud
# সার্ভার রিস্টার্টে root এর PM2 নিজে চালু হয় কিনা: "enabled" দেখাবে
systemctl is-enabled pm2-root
# আগে কোনো gulshan সাইট, ইউজার বা ডাটাবেস নেই তো (সব ফাঁকা আসবে)
ls /etc/nginx/sites-enabled | grep -i gulshan; id gulshan; sudo -u postgres psql -Atc "select 1 from pg_database where datname='gulshan_home'"
```

`pnpm -v` 10 এর কম হলে: `npm install -g pnpm@10`।

## ১. ব্যাকআপের টুল

ব্যাকআপ এনক্রিপ্ট করার জন্য শুধু `age` লাগবে (`certbot`, git আগেই আছে):

```bash
apt update && apt install -y age
```

## ২. অ্যাপের ইউজার আর ফোল্ডার

```bash
# লগইন ছাড়া সাধারণ ইউজার, শুধু অ্যাপ চালানোর জন্য
adduser --system --group --no-create-home --home /srv/gulshan-home gulshan
mkdir -p /srv/gulshan-home/releases /etc/gulshan-home /var/backups/gulshan-home /var/www/certbot
chown gulshan:gulshan /var/backups/gulshan-home
chown root:gulshan /etc/gulshan-home && chmod 750 /etc/gulshan-home
```

## ৩. কোড আনা

GitHub থেকে পড়ার জন্য শুধু এই repository এর একটা read-only key। আপনার আগের GitHub key বা `~/.ssh/config` এর কিছু বদলায় না, কারণ নতুন key টা `github-gulshan` নামের আলাদা host এ বসে:

```bash
ssh-keygen -t ed25519 -f /root/.ssh/gulshan_home_deploy -N "" -C gulshan-home-deploy
cat /root/.ssh/gulshan_home_deploy.pub    # এটা GitHub → repo → Settings → Deploy keys এ দিন (Allow write বন্ধ)
printf '\nHost github-gulshan\n  HostName github.com\n  User git\n  IdentityFile /root/.ssh/gulshan_home_deploy\n  IdentitiesOnly yes\n' >> /root/.ssh/config
git clone git@github-gulshan:moududi2002/gulshan-home.git /srv/gulshan-home/source
```

## ৪. ডাটাবেস

মূল গাইড [deployment.md](deployment.md) এর **ধাপ ৩** হুবহু। আপনি root, তাই `sudo` ছাড়াই চালাতে পারেন। এতে দুটো role তৈরি হয়: `gh_owner` (migration এর জন্য) আর `gh_app` (অ্যাপের জন্য, কম ক্ষমতা)। অন্য অ্যাপের ডাটাবেসে এদের কোনো অনুমতি নেই।

## ৫. env ফাইল

মূল গাইডের **ধাপ ৪** (`app.env`, `migrate.env`, `backup.env`)। `app.env` এ `NEXT_PUBLIC_SITE_URL=https://gulshan.moududibd.cloud` দিন।

এর সাথে `deploy.env` যোগ করুন। এতে গোপন কিছু নেই, শুধু এই সার্ভারের সেটিং:

```bash
cat > /etc/gulshan-home/deploy.env <<'EOF'
GH_PORT=3200
GH_BUILD_MEMORY_MB=1536
GH_RUN_AS=gulshan
EOF
chown root:gulshan /etc/gulshan-home/*.env && chmod 640 /etc/gulshan-home/*.env
```

- `GH_PORT`: অ্যাপ শুধু `127.0.0.1:3200` এ শোনে। বাইরে থেকে শুধু Nginx দিয়ে ঢোকা যায়।
- `GH_BUILD_MEMORY_MB`: build এ সব মিলিয়ে ~1.2 GB লাগে। এই সীমা থাকলে build এর সময় অন্য অ্যাপের মেমরিতে টান পড়ে না।
- `GH_RUN_AS`: PM2 প্রসেস দুটো `gulshan` হিসেবে চালায়।

## ৬. প্রথম deploy

```bash
/srv/gulshan-home/source/deploy/scripts/preflight.sh   # সব ok হলে এগোন (অ্যাপ এখনো চলছে না, প্রথমবার এটা স্বাভাবিক)
/srv/gulshan-home/source/deploy/scripts/deploy.sh main
```

শেষে `healthy` আর `done` লেখা আসবে। `pm2 list` এ `gh-web` আর `gh-worker` দেখা যাবে, দুটোই `online`। `deploy.sh` নিজেই `pm2 save` করে, তাই সার্ভার রিস্টার্ট হলে `pm2-root` এগুলোও চালু করবে।

শুধু প্রথমবার: মূল তথ্য (এলাকা, ফি, ক্যাটাগরি, role) আর প্রথম Super Admin। নম্বর আর নাম আপনার নিজের দেবেন:

```bash
cd /srv/gulshan-home/current
set -a; . /etc/gulshan-home/migrate.env; set +a
DATABASE_URL=$MIGRATION_DATABASE_URL pnpm db:seed
DATABASE_URL=$MIGRATION_DATABASE_URL pnpm admin:create-super-admin 017XXXXXXXX "Your name"
```

লগ যাতে ডিস্ক না ভরায়: `pm2 ls` এর নিচে Module অংশে `pm2-logrotate` আগে থেকে থাকলে কিছু করতে হবে না। না থাকলে `pm2 install pm2-logrotate`। এটা সব অ্যাপের লগের জন্যই ভালো।

## ৭. Nginx আর SSL

ফাইলের নাম (`gulshan-home*`), rate-limit zone (`gh_auth`, `gh_api`) আর upstream (`gh_web`): কোনোটার নাম অন্য সাইটের সাথে মেলে না। `nginx -t` ব্যর্থ হলে reload হয় না, তাই চলতে থাকা সাইটগুলোর কিছু হয় না।

```bash
SRC=/srv/gulshan-home/current
cp $SRC/deploy/nginx/gulshan-home-proxy.conf $SRC/deploy/nginx/gulshan-home-tls.conf /etc/nginx/snippets/

# ক) সার্টিফিকেটের আগে: পোর্ট 80 এ শুধু certbot এর ফাইল
$SRC/deploy/scripts/render-nginx.sh gulshan.moududibd.cloud 3200 --bootstrap > /etc/nginx/sites-available/gulshan-home.conf
ln -sf /etc/nginx/sites-available/gulshan-home.conf /etc/nginx/sites-enabled/gulshan-home.conf
nginx -t && systemctl reload nginx

# খ) সার্টিফিকেট (শুধু এই সাবডোমেইনের)
certbot certonly --webroot -w /var/www/certbot -d gulshan.moududibd.cloud

# গ) পুরো সাইট (HTTPS, rate limit, cache)
$SRC/deploy/scripts/render-nginx.sh gulshan.moududibd.cloud 3200 > /etc/nginx/sites-available/gulshan-home.conf
nginx -t && systemctl reload nginx
curl -sI https://gulshan.moududibd.cloud | head -1     # HTTP/2 200
```

নবায়নের পরে Nginx reload হয় কিনা দেখুন: `ls /etc/letsencrypt/renewal-hooks/deploy/`। খালি হলে মূল গাইডের ধাপ ৬ এর শেষ লাইনটা চালান। এটা সব সাইটের জন্যই নিরাপদ।

## ৮. দৈনিক ব্যাকআপ

মূল গাইডের **ধাপ ৭** হুবহু। টাইমার চলে `gulshan` ইউজার হিসেবে, প্রতিদিন রাত 03:30 এ।

## আপডেট দেওয়া আর আগের অবস্থায় ফেরা

```bash
/srv/gulshan-home/source/deploy/scripts/deploy.sh main    # নতুন কোড; সমস্যা হলে নিজে থেকেই আগেরটায় ফেরে
/srv/gulshan-home/source/deploy/scripts/rollback.sh       # হাতে আগের release এ ফেরা
pm2 logs gh-web --lines 100                               # লগ
```

মনিটরিং, চালু করার আগের তালিকা আর জরুরি অবস্থার জন্য মূল গাইডের ধাপ ৮, ১০ আর ১১ দেখুন।

## পুরোটা সরিয়ে ফেলা (দরকার হলে)

এতে অন্য কোনো অ্যাপে হাত পড়ে না। কিন্তু ডাটাবেস মুছে যায়, তাই আগে একটা ব্যাকআপ নিয়ে রাখুন:

```bash
rm /etc/nginx/sites-enabled/gulshan-home.conf && nginx -t && systemctl reload nginx
pm2 delete gh-web gh-worker && pm2 save
systemctl disable --now gulshan-backup.timer
sudo -u postgres psql -c "drop database gulshan_home" -c "drop role gh_app" -c "drop role gh_owner"
```
