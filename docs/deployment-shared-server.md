# শেয়ার্ড সার্ভারে Gulshan Home চালু করা

যে VPS এ আগে থেকেই অন্য অ্যাপ চলছে (root এর PM2, root এর nvm, আরও অনেক Nginx সাইট), সেখানে কীভাবে চালু করবেন তা এখানে আছে। মূল গাইড [deployment.md](deployment.md)। এই ফাইলে শুধু যেখানে আলাদা করতে হবে সেটুকু আছে। বাকি ধাপের জন্য মূল গাইডের নম্বর দেওয়া আছে।

মূল নিয়ম: **অন্য অ্যাপের কিছুতে হাত দেওয়া যাবে না।** তাই:

| মূল গাইডে                        | শেয়ার্ড সার্ভারে                                             | কারণ                                                               |
| ------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------ |
| `apt upgrade`                   | **চালাবেন না**। শুধু `age` বসাবেন                            | অন্য অ্যাপের প্যাকেজ বদলে যেতে পারে                                   |
| NodeSource দিয়ে সিস্টেম Node 22  | **না।** শুধু `gulshan` ইউজারের ভেতরে nvm দিয়ে Node 22        | `/usr/bin/node` বদলালে অন্য অ্যাপ ভাঙতে পারে                         |
| `ufw enable`, নতুন firewall নিয়ম | **কিছু বদলাবেন না**                                         | 80/443 আগেই খোলা; অ্যাপ শুধু 127.0.0.1 এ শোনে, বাইরে থেকে দেখা যায় না |
| পোর্ট 3000                       | খালি একটা পোর্ট, যেমন 3200 (`/etc/gulshan-home/deploy.env`) | 3000 অন্য অ্যাপের                                                    |
| `rm sites-enabled/default`      | **করবেন না**                                               | অন্য সাইটের ব্যাপার                                                  |
| Nginx ফাইলে হাতে `sed`          | `deploy/scripts/render-nginx.sh` দিয়ে বানানো               | সাবডোমেইনে `www` লাগে না, পোর্টও আলাদা                              |
| build এ যত খুশি মেমরি            | `GH_BUILD_MEMORY_MB=1536`                                  | build এর সময় অন্য অ্যাপের জায়গা যেন না কমে                           |

Gulshan Home চলবে আলাদা লিনাক্স ইউজার `gulshan` এর **নিজস্ব PM2** তে (`pm2-gulshan` systemd সার্ভিস)। root এর `pm2 list` এ এটা দেখা যাবে না, আর root এর PM2 তেও কিছু বদলাবে না।

নিচের উদাহরণে ডোমেইন `gulshan.moududibd.cloud` আর পোর্ট `3200`। অন্য কিছু হলে সেটা বসাবেন।

## ০. আগে যাচাই (কিছু বদলায় না)

```bash
# পোর্ট 3200 খালি কিনা: কিছু না দেখালে খালি
ss -ltn | grep ':3200 '
# ডোমেইন এই সার্ভারের IP তে যাচ্ছে কিনা
getent hosts gulshan.moududibd.cloud
# আগে কোনো gulshan সাইট, ইউজার বা ডাটাবেস নেই তো
ls /etc/nginx/sites-enabled | grep -i gulshan; id gulshan; sudo -u postgres psql -Atc "select 1 from pg_database where datname='gulshan_home'"
# মেমরি: build এর সময় ~1.2 GB লাগে, "available" এর চেয়ে বেশি থাকা ভালো
free -h
```

## ১. শুধু দরকারি প্যাকেজ

`certbot`, Nginx, PostgreSQL 16 আর git আগেই আছে। ব্যাকআপ এনক্রিপ্ট করার জন্য শুধু `age` লাগবে:

```bash
sudo apt update && sudo apt install -y age
```

## ২. ইউজার, ফোল্ডার আর Node 22

ইউজার আর ফোল্ডার মূল গাইডের মতোই:

```bash
sudo adduser --system --group --home /srv/gulshan-home --shell /bin/bash gulshan
sudo mkdir -p /srv/gulshan-home/releases /etc/gulshan-home /var/backups/gulshan-home /var/www/certbot
sudo chown -R gulshan:gulshan /srv/gulshan-home /var/backups/gulshan-home
sudo chown root:gulshan /etc/gulshan-home && sudo chmod 750 /etc/gulshan-home
# system ইউজারের shell ফাইল থাকে না; এগুলো ছাড়া লগইন করলে nvm এর Node পাওয়া যায় না, সিস্টেমের Node 20 চলে আসে
sudo -u gulshan cp /etc/skel/.profile /etc/skel/.bashrc /srv/gulshan-home/
```

এবার `gulshan` হয়ে nvm, Node 22, pnpm আর PM2 বসান। সব কিছু `/srv/gulshan-home/.nvm` এর ভেতরে থাকবে, root এর nvm এ কিছু হবে না:

```bash
sudo -iu gulshan
export NVM_DIR="$HOME/.nvm"
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
. "$NVM_DIR/nvm.sh"
nvm install 22 && nvm alias default 22
npm install -g pnpm@10 pm2
exit
```

আবার ঢুকে যাচাই করুন। `node` এর পথ `/srv/gulshan-home/.nvm/...` হতে হবে, `/usr/bin/node` বা `/root/...` নয়:

```bash
sudo -iu gulshan
which node pnpm pm2 && node -v     # v22.x
exit
```

## ৩. ডাটাবেস

মূল গাইডের **ধাপ ৩** হুবহু। নাম `gulshan_home`, role `gh_owner` আর `gh_app`। এই নামে সার্ভারে আর কিছু নেই। অন্য অ্যাপের ডাটাবেসে কোনো অনুমতি দেওয়া হয় না।

## ৪. env ফাইল

মূল গাইডের **ধাপ ৪**, সাথে আরও একটা ফাইল `deploy.env` (এতে গোপন কিছু নেই):

```bash
sudo tee /etc/gulshan-home/deploy.env >/dev/null <<'EOF'
GH_PORT=3200
GH_BUILD_MEMORY_MB=1536
EOF
sudo chown root:gulshan /etc/gulshan-home/*.env && sudo chmod 640 /etc/gulshan-home/*.env
```

`app.env` এ `NEXT_PUBLIC_SITE_URL=https://gulshan.moududibd.cloud` দিন।

## ৫. কোড আনা আর প্রথম deploy

মূল গাইডের **ধাপ ৫** হুবহু। deploy শেষে লেখা আসবে `healthy` আর `127.0.0.1:3200` এ অ্যাপ চলবে।

`pm2 startup systemd -u gulshan --hp /srv/gulshan-home` যে কমান্ড দেখাবে (`sudo env PATH=...` দিয়ে শুরু), সেটা `exit` করে root হিসেবে চালান। এতে `pm2-gulshan` নামে আলাদা systemd সার্ভিস হয়। root এর `pm2-root` সার্ভিস যেমন আছে তেমনই থাকে।

## ৬. Nginx আর SSL

অন্য সাইটের সাথে নাম মিলবে না: ফাইলগুলোর নাম `gulshan-home*`, rate-limit zone এর নাম `gh_auth`/`gh_api`, upstream `gh_web`।
`nginx -t` ব্যর্থ হলে **reload করবেন না**। তাহলে চলতে থাকা সাইটগুলোর কিছু হবে না।

```bash
SRC=/srv/gulshan-home/current
sudo cp $SRC/deploy/nginx/gulshan-home-proxy.conf $SRC/deploy/nginx/gulshan-home-tls.conf /etc/nginx/snippets/

# ক) সার্টিফিকেটের আগে: শুধু পোর্ট 80 এ certbot এর ফাইল
sudo -u gulshan $SRC/deploy/scripts/render-nginx.sh gulshan.moududibd.cloud 3200 --bootstrap \
  | sudo tee /etc/nginx/sites-available/gulshan-home.conf >/dev/null
sudo ln -sf /etc/nginx/sites-available/gulshan-home.conf /etc/nginx/sites-enabled/gulshan-home.conf
sudo nginx -t && sudo systemctl reload nginx

# খ) সার্টিফিকেট (শুধু এই সাবডোমেইনের, www ছাড়া)
sudo certbot certonly --webroot -w /var/www/certbot -d gulshan.moududibd.cloud

# গ) পুরো সাইট (HTTPS, rate limit, cache)
sudo -u gulshan $SRC/deploy/scripts/render-nginx.sh gulshan.moududibd.cloud 3200 \
  | sudo tee /etc/nginx/sites-available/gulshan-home.conf >/dev/null
sudo nginx -t && sudo systemctl reload nginx
curl -sI https://gulshan.moududibd.cloud | head -1     # HTTP/2 200
```

সার্টিফিকেট নবায়নের পর Nginx reload এর hook আগে থেকে আছে কিনা দেখুন: `ls /etc/letsencrypt/renewal-hooks/deploy/`। না থাকলে মূল গাইডের ধাপ ৬ এর শেষ লাইন চালান। এটা সব সাইটের জন্যই নিরাপদ।

## ৭ থেকে ১১

ব্যাকআপ, মনিটরিং, আপডেট, চেকলিস্ট আর জরুরি অবস্থা: মূল গাইডের মতোই। আপডেট দিতে `sudo -iu gulshan` হয়ে `deploy.sh main` চালান। পোর্ট আর মেমরির সীমা `deploy.env` থেকে নিজে থেকেই আসে।

## পুরোটা সরিয়ে ফেলা (দরকার হলে)

এটা অন্য কোনো অ্যাপে হাত দেয় না। কিন্তু ডাটাবেস মুছে যায়, তাই আগে একটা ব্যাকআপ নিয়ে রাখুন:

```bash
sudo rm /etc/nginx/sites-enabled/gulshan-home.conf && sudo nginx -t && sudo systemctl reload nginx
sudo -iu gulshan pm2 delete gh-web gh-worker
sudo systemctl disable --now pm2-gulshan gulshan-backup.timer
sudo -u postgres psql -c "drop database gulshan_home" -c "drop role gh_app" -c "drop role gh_owner"
```
