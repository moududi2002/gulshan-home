# Gulshan Home: ডিপ্লয়মেন্ট গাইড (Phase 8)

একটা Ubuntu 24.04 VPS এ সাইট চালু করা, আপডেট দেওয়া, ব্যাকআপ রাখা আর সমস্যা হলে আগের অবস্থায় ফেরার ধাপগুলো এখানে আছে। কমান্ডগুলো সার্ভারে চালাতে হবে। প্রতিটি কমান্ডের আগে বাংলায় লেখা আছে সেটা কী করে।

গঠন:

```
ইন্টারনেট → Nginx (443, SSL, rate limit) → Next.js (127.0.0.1:3000, PM2: gh-web)
                                          → Worker (PM2: gh-worker: SMS, email, পেমেন্ট যাচাই, টাইমার)
                                          → PostgreSQL 16 (একই সার্ভারে, বাইরে থেকে বন্ধ)
প্রতিদিন 03:30 → এনক্রিপ্টেড ব্যাকআপ (age) → সার্ভারে ১৪ দিন + ইচ্ছা হলে বাইরের স্টোরেজে কপি
```

ফাইল:

| ফাইল                                           | কাজ                                                                                           |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `ecosystem.config.cjs`                         | PM2: `gh-web` আর `gh-worker`, দুটোই `/etc/gulshan-home/app.env` থেকে গোপন তথ্য পড়ে              |
| `deploy/nginx/*.conf`                          | Nginx সাইট, proxy header, TLS, আর প্রথম সার্টিফিকেটের জন্য bootstrap                             |
| `deploy/scripts/deploy.sh`                     | নতুন release: build → ব্যাকআপ → migration → চালু → health check, ব্যর্থ হলে নিজে থেকে আগেরটায় ফেরে |
| `deploy/scripts/rollback.sh`                   | আগের release এ ফেরা                                                                           |
| `deploy/scripts/backup-db.sh`, `restore-db.sh` | এনক্রিপ্টেড ব্যাকআপ ও restore                                                                    |
| `deploy/scripts/render-nginx.sh`               | ডোমেইন আর পোর্ট দিয়ে Nginx সাইট ফাইল বানায় (`--www`, `--bootstrap`)                            |
| `deploy/scripts/preflight.sh`                  | সার্ভার ঠিকমতো সাজানো কিনা যাচাই (গোপন মান দেখায় না)                                           |
| `deploy/systemd/gulshan-backup.*`              | দৈনিক ব্যাকআপের timer                                                                          |
| `deploy/env/*.env.example`                     | env ফাইলের নমুনা (`deploy.env`: পোর্ট আর build মেমরি, গোপন কিছু নেই)                             |
| `/api/health`                                  | uptime monitor এর জন্য: ডাটাবেস চলছে আর worker পিছিয়ে নেই হলে 200, না হলে 503                  |

> সার্ভারে আগে থেকেই অন্য অ্যাপ চললে আগে [deployment-shared-server.md](deployment-shared-server.md) দেখুন: কোন ধাপ বাদ দিতে হবে আর কোনটা আলাদা করতে হবে, সেখানে লেখা আছে।

## ১. যা লাগবে

- VPS: Ubuntu 24.04, কমপক্ষে 2 vCPU, 4 GB RAM, 40 GB SSD। বাংলাদেশের কাছাকাছি (সিঙ্গাপুর বা মুম্বাই) ডেটা সেন্টার হলে গতি ভালো।
- ডোমেইন, যার DNS এ `A` রেকর্ড (আর থাকলে `AAAA`) VPS এর IP তে। `www` ও একই IP তে।
- GitHub এ repository পড়ার জন্য একটা **read-only deploy key**।
- ZendSMS, PayStation, SMTP মেইলবক্স আর Google Maps এর key। এগুলো শুধু সার্ভারের env ফাইলে থাকবে, কোথাও চ্যাটে বা কোডে নয়।

## ২. সার্ভার প্রস্তুত করা (একবার)

প্যাকেজ আপডেট, ফায়ারওয়াল আর দরকারি টুল বসানো:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y nginx postgresql-16 certbot age curl git ufw fail2ban unattended-upgrades
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

Node.js 24 (NodeSource), pnpm আর PM2 বসানো:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
sudo corepack enable && corepack prepare pnpm@10 --activate
sudo npm install -g pm2
```

অ্যাপের জন্য আলাদা ব্যবহারকারী `gulshan` (root দিয়ে অ্যাপ চলবে না) আর ফোল্ডার:

```bash
sudo adduser --system --group --home /srv/gulshan-home --shell /bin/bash gulshan
sudo mkdir -p /srv/gulshan-home/releases /etc/gulshan-home /var/backups/gulshan-home /var/www/certbot
sudo chown -R gulshan:gulshan /srv/gulshan-home /var/backups/gulshan-home
sudo chown root:gulshan /etc/gulshan-home && sudo chmod 750 /etc/gulshan-home
```

## ৩. ডাটাবেস

PostgreSQL শুধু সার্ভারের ভেতর থেকে চলে (ডিফল্টে বাইরে বন্ধ, এভাবেই রাখুন)। দুটো role:
`gh_owner` টেবিল বানায় (migration), আর `gh_app` শুধু ডেটা পড়ে-লেখে (অ্যাপ এটা দিয়ে চলে)।

```bash
# শক্ত পাসওয়ার্ড বানানো (দুটো আলাদা), কোথাও লিখে রাখুন password manager এ
openssl rand -hex 24
sudo -u postgres psql -c "create role gh_owner login password '<owner-password>'"
sudo -u postgres psql -c "create database gulshan_home owner gh_owner"
```

প্রথম deploy এর **আগে** app role বানান। তাহলে migration যেসব টেবিল বানাবে, সেগুলোতেও অ্যাপ নিজে থেকে অনুমতি পাবে:

```bash
sudo -u postgres psql -d gulshan_home -v app_password="'<app-password>'" -v owner_role=gh_owner \
  -f /srv/gulshan-home/source/scripts/db/app-role.sql
```

(`source` ফোল্ডার ধাপ ৫ এ আসবে। চাইলে আগে ধাপ ৫ এর clone করে নিয়ে তারপর এটা চালান।)

## ৪. env ফাইল (গোপন তথ্য)

`deploy/env/` এর তিনটা নমুনা দেখে সার্ভারে লিখুন, তারপর অনুমতি ঠিক করুন:

```bash
sudo nano /etc/gulshan-home/app.env       # app.env.example দেখে
sudo nano /etc/gulshan-home/migrate.env   # migrate.env.example দেখে
sudo nano /etc/gulshan-home/backup.env    # backup.env.example দেখে
sudo chown root:gulshan /etc/gulshan-home/*.env && sudo chmod 640 /etc/gulshan-home/*.env
```

- `OTP_PEPPER` আর `TOTP_ENC_KEY`: `openssl rand -base64 32` দিয়ে বানান। **একবার চালু হওয়ার পর বদলাবেন না**: `TOTP_ENC_KEY` বদলালে স্টাফদের authenticator আবার সেট করতে হবে।
- ব্যাকআপের চাবি: **আপনার নিজের কম্পিউটারে** `age-keygen -o gulshan-backup-key.txt` চালান। ফাইলে `# public key: age1...` লাইনটা `BACKUP_AGE_RECIPIENT` এ দিন। চাবির ফাইলটা সার্ভারে রাখবেন না। এটা অফলাইনে দুই জায়গায় রাখুন (যেমন পাসওয়ার্ড ম্যানেজার আর USB)। এটা হারালে ব্যাকআপ আর খোলা যাবে না।

## ৫. কোড আনা আর প্রথম deploy

```bash
sudo -iu gulshan
ssh-keygen -t ed25519 -f ~/.ssh/github_deploy -N ""     # public key টা GitHub → Settings → Deploy keys এ দিন (read-only)
printf 'Host github.com\n  IdentityFile ~/.ssh/github_deploy\n' >> ~/.ssh/config
git clone git@github.com:moududi2002/gulshan-home.git /srv/gulshan-home/source
/srv/gulshan-home/source/deploy/scripts/preflight.sh     # সব ok হলে এগোন (app চলছে না, এটা প্রথমবার স্বাভাবিক)
/srv/gulshan-home/source/deploy/scripts/deploy.sh main
```

প্রথমবার শুধু, মূল তথ্য (এলাকা, ফি, ক্যাটাগরি, role) আর প্রথম Super Admin:

```bash
cd /srv/gulshan-home/current
set -a; . /etc/gulshan-home/migrate.env; set +a
DATABASE_URL=$MIGRATION_DATABASE_URL pnpm db:seed
DATABASE_URL=$MIGRATION_DATABASE_URL pnpm admin:create-super-admin 017XXXXXXXX "Your name"
```

সার্ভার রিস্টার্ট হলেও PM2 যাতে অ্যাপ চালু করে, আর লগ যাতে ডিস্ক না ভরায়:

```bash
pm2 startup systemd -u gulshan --hp /srv/gulshan-home   # যে কমান্ড দেখায় সেটা sudo দিয়ে চালান
pm2 save
pm2 install pm2-logrotate && pm2 set pm2-logrotate:max_size 20M && pm2 set pm2-logrotate:retain 14
```

## ৬. Nginx আর SSL

```bash
sudo cp /srv/gulshan-home/current/deploy/nginx/gulshan-home-proxy.conf /etc/nginx/snippets/
sudo cp /srv/gulshan-home/current/deploy/nginx/gulshan-home-tls.conf /etc/nginx/snippets/
sudo cp /srv/gulshan-home/current/deploy/nginx/gulshan-home.conf /etc/nginx/sites-available/
sudo sed -i 's/example.com/your-domain/g' /etc/nginx/sites-available/gulshan-home.conf
```

প্রথম সার্টিফিকেট পাওয়ার আগে পুরো কনফিগ চলবে না, কারণ ওটা সার্টিফিকেট ফাইল খোঁজে। তাই প্রথমবার একটা ছোট কনফিগ দিয়ে শুধু port 80 চালু রাখি, সার্টিফিকেট নিই, তারপর পুরোটা চালু করি:

```bash
sudo rm -f /etc/nginx/sites-enabled/default
sudo sed 's/example.com/your-domain/g' /srv/gulshan-home/current/deploy/nginx/gulshan-home-bootstrap.conf \
  | sudo tee /etc/nginx/sites-enabled/gulshan-home.conf >/dev/null
sudo nginx -t && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/certbot -d your-domain -d www.your-domain \
  --non-interactive --agree-tos -m you@your-domain
sudo ln -sf /etc/nginx/sites-available/gulshan-home.conf /etc/nginx/sites-enabled/gulshan-home.conf
sudo nginx -t && sudo systemctl reload nginx
```

certbot নিজে থেকে নবায়ন করে (`systemctl list-timers | grep certbot`)। নবায়নের পরে Nginx reload করার জন্য:
`echo 'systemctl reload nginx' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh && sudo chmod +x $_`

যাচাই: `https://your-domain/api/health` খুললে `{"ok":true,...}` দেখাবে।

## ৭. দৈনিক ব্যাকআপ

```bash
sudo cp /srv/gulshan-home/current/deploy/systemd/gulshan-backup.* /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now gulshan-backup.timer
sudo systemctl start gulshan-backup.service && journalctl -u gulshan-backup -n 5   # এখনই একটা নিয়ে দেখা
```

- সার্ভারে শেষ ১৪ দিনের ব্যাকআপ থাকে। প্রতিটা deploy এর আগেও একটা নেওয়া হয়।
- সার্ভার নষ্ট হলে ব্যাকআপও যায়, তাই **বাইরের কপি জরুরি**। Cloudflare R2 বা Backblaze B2 তে একটা bucket বানান (versioning চালু রাখুন)। তারপর `rclone config` দিয়ে remote যোগ করে `BACKUP_RCLONE_REMOTE` এ দিন।
- **প্রতি মাসে একবার restore পরীক্ষা** করুন (না করলে ব্যাকআপ কাজ করবে কিনা জানা যায় না):

```bash
sudo -u postgres psql -c "create database gulshan_home_restore_test owner gh_owner"
# চাবির ফাইলটা অল্প সময়ের জন্য সার্ভারে আনুন, পরীক্ষা শেষে মুছে দিন
RESTORE_CONFIRM=gulshan_home_restore_test /srv/gulshan-home/current/deploy/scripts/restore-db.sh \
  /var/backups/gulshan-home/<file>.dump.age ~/gulshan-backup-key.txt \
  postgres://gh_owner:<owner-password>@127.0.0.1:5432/gulshan_home_restore_test
shred -u ~/gulshan-backup-key.txt
sudo -u postgres psql -c "drop database gulshan_home_restore_test"
```

## ৮. মনিটরিং

- **Uptime:** UptimeRobot বা Better Stack (দুটোরই ফ্রি প্ল্যান আছে) দিয়ে প্রতি ১ মিনিটে `https://your-domain/api/health` দেখান, আর বন্ধ হলে SMS/ইমেইল সতর্কতা চালু রাখুন। 503 মানে হয় ডাটাবেস বন্ধ, নয়তো worker ৫ মিনিটের বেশি পিছিয়ে আছে (তখন SMS আর পেমেন্ট যাচাই আটকে থাকে)।
- **লগ:** `pm2 logs gh-web`, `pm2 logs gh-worker`, `/var/log/nginx/gulshan-home.error.log`।
- **অবস্থা:** `pm2 status` (restart এর সংখ্যা বাড়তে থাকলে সমস্যা), `df -h` (ডিস্ক ৮০% পার হলে পুরোনো ব্যাকআপ বা লগ দেখুন)।
- অ্যাপের ভেতরের সতর্কতা (দেরিতে আসা পেমেন্ট, টাকার অমিল, নতুন সাপোর্ট টিকেট) যায় `STAFF_ALERT_EMAIL` এ।

## ৯. আপডেট দেওয়া, আর আগের অবস্থায় ফেরা

```bash
sudo -iu gulshan
/srv/gulshan-home/current/deploy/scripts/deploy.sh main        # বা একটা tag, যেমন v1.2.0
/srv/gulshan-home/current/deploy/scripts/rollback.sh           # আগের release এ ফেরা
```

- deploy নতুন ফোল্ডারে build করে, তারপর ব্যাকআপ, migration, চালু আর health check হয়। নতুনটা ঠিকমতো না চললে আগেরটা নিজে থেকে ফেরত আসে। শেষ ৫টা release রাখা থাকে।
- **Migration শুধু সামনের দিকে যায়।** rollback কোড ফেরায়, ডাটাবেসের গঠন নয়। আমরা migration এমনভাবে লিখি যাতে পুরোনো কোডও নতুন গঠনে চলে (শুধু নতুন কলাম বা টেবিল যোগ হয়)। কোনো migration এ কিছু মুছতে হলে সেটা আলাদা release এ, আগে জানিয়ে করা হবে।
- ব্যবসার সময়ে বড় আপডেট না দিয়ে রাতে (10 pm এর পরে) দেওয়া ভালো।

## ১০. চালু করার আগের তালিকা

- [ ] `preflight.sh` এ কোনো FAIL নেই।
- [ ] নিজের ফোনে লগইন কোড SMS এ আসে (ZendSMS sender id অনুমোদিত)।
- [ ] SMTP: অ্যাকাউন্টে ইমেইল যোগ করলে যাচাইয়ের লিংক আসে।
- [ ] PayStation: আগে আলাদা staging সার্ভারে `PAYSTATION_MODE=sandbox` দিয়ে একটা পেমেন্ট আর একটা বাতিল পরীক্ষা করুন, তারপর production এ `live`। Return/IPN URL PayStation এ নিবন্ধন করুন (`.env.example` এ লেখা আছে)।
- [ ] Google Maps key শুধু আপনার ডোমেইন আর Maps JavaScript API তে সীমাবদ্ধ।
- [ ] Admin → Business details পূরণ করা; Privacy ও Terms আইনজীবী দেখেছেন।
- [ ] প্রতিটি এলাকায় অন্তত একটা দোকান, পণ্য, স্টক আর রাইডার আছে; ফি ঠিক আছে (Admin → Fees and limits)।
- [ ] স্টাফ অ্যাকাউন্ট তৈরি, অ্যাডমিনদের authenticator চালু।
- [ ] ব্যাকআপ timer চলছে, বাইরের কপি যাচ্ছে, একবার restore পরীক্ষা করা হয়েছে।
- [ ] Uptime monitor চালু।
- [ ] একটা আসল COD অর্ডার শুরু থেকে শেষ পর্যন্ত (ops → store → rider → ডেলিভারি কোড) করে দেখা।

## ১১. জরুরি অবস্থায়

| সমস্যা                       | কী করবেন                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| সাইট খোলে না                | `pm2 status`; বন্ধ থাকলে `pm2 logs gh-web --lines 100`, তারপর `pm2 restart gh-web`। নতুন deploy এর পরে হলে `rollback.sh`।                                                                            |
| health 503, "worker behind" | `pm2 logs gh-worker --lines 100`, তারপর `pm2 restart gh-worker`।                                                                                                                                   |
| health 503, "database down" | `sudo systemctl status postgresql`, তারপর `df -h` (ডিস্ক ভরে গেলে ডাটাবেস থেমে যায়)।                                                                                                                |
| ডেটা নষ্ট বা ভুল করে মোছা     | সাইট বন্ধ করুন (`pm2 stop all`), আগে এখনকার অবস্থার একটা ব্যাকআপ নিন, তারপর `restore-db.sh` দিয়ে শেষ ভালো ব্যাকআপ ফেরান, `app-role.sql` আবার চালান, `pm2 start all`।                                    |
| গোপন তথ্য ফাঁস হয়েছে মনে হলে  | সংশ্লিষ্ট key বদলান (ZendSMS, PayStation, SMTP, DB password), `app.env` আপডেট করে `pm2 reload ecosystem.config.cjs --update-env`। `OTP_PEPPER` বদলালে চলমান লগইন কোডগুলো বাতিল হয়, এর বেশি কিছু হয় না। |
