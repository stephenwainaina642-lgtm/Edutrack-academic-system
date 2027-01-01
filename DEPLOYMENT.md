# Deploying EduTrack

There are two ways. **Render** (option A) is the easier start: you click through a website, and Render runs the
app and database for you. **Your own server** (option B, further down) costs about the same but you look after it.

> **Read this first.** The Docker setup and `render.yaml` were written without being able to deploy them from
> here. GitHub's automatic check (`.github/workflows/ci.yml`) builds the real production image, starts it against
> a database, and signs in. Wait for it to be green before relying on any of this, and do a trial with made-up
> data before a real school uses it.

## Option A: Render

One Render web service serves both the web pages and the API, with a Render PostgreSQL database beside it.

**What it costs** (Render's published prices, checked on 2026-12-24, so confirm them on the pricing page):
web service `0.5c-512mb` about USD 7 a month, database `0.1c-256mb` about USD 6 a month.

**Do not use the free plans for real schools.** A free web service goes to sleep after 15 minutes without visits
and takes about a minute to wake. A free database **expires after 30 days and is then deleted**, and has no
backups. A free web service also cannot send email (outbound SMTP is blocked).

### A1. Put the database migrations on GitHub (once)

Render builds the database tables from your `migrations` folder, and it is **not on GitHub yet**. The service
will refuse to start without it. On your laptop, in `C:\Users\manag\Edutrack-academic-system`:

```powershell
git pull
npm run db:migrate -w apps/api -- --name all_new_modules
git add apps/api/prisma/migrations
git commit -m "Add database migrations"
git push
```

(Skip the second line if you already ran every migration.) Then open the repository's **Actions** tab on GitHub
and wait for the latest run to show a green tick.

### A2. Create the service

1. Create an account at render.com and choose **Connect GitHub** when asked. Give it access to the EduTrack repository.
2. Click **New**, then **Blueprint**, then pick the repository and the `main` branch.
3. Render reads `render.yaml` and shows a database (`edutrack-db`) and a web service (`edutrack`) in the Frankfurt
   region. Frankfurt is probably the closest Render region to Kenya, but I have not measured it. Click **Apply**.
4. Wait for the first build (several minutes). When the service shows **Live**, open its `onrender.com` address.

### A3. Create your platform administrator

Production never loads the demo accounts, so you create your own sign-in:

1. Open the service in Render, then **Environment**, then add two variables:
   `SUPERADMIN_EMAIL` (your email) and `SUPERADMIN_PASSWORD` (at least 12 characters, not used anywhere else).
2. Save. Render restarts the service, and on that start it creates the account **only if it does not exist yet**.
3. Sign in at your address, then **delete both variables** and save again, so the password is not left lying
   in your settings. The account stays.

### A4. Optional features

Add these in **Environment** the same way. Leave them out to keep a feature off.

| Feature | Variables |
|---|---|
| School assistant | `ANTHROPIC_API_KEY`. Questions and the school data needed to answer them go to Anthropic, so tell schools. |
| SMS (results, fee reminders) | `AT_USERNAME`, `AT_API_KEY`, `AT_SENDER_ID` from Africa's Talking |
| SMS delivery receipts | `AT_WEBHOOK_SECRET` (long random string), then set Africa's Talking's delivery-report URL to `https://YOUR-ADDRESS/api/webhooks/sms-delivery/<that string>` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` |

### A5. Your own domain

In Render, open the service, **Settings**, **Custom Domains**, add `app.yourcompany.co.ke`, and create the DNS
record Render tells you to. HTTPS is issued automatically. Render's `onrender.com` address works until then.

### A6. Updates and rollback

- With `autoDeployTrigger: checksPass`, every push to `main` redeploys **only after the GitHub checks pass**.
  Database migrations are applied automatically when the service starts.
- To roll back, open the service in Render, **Events** or **Deploys**, and redeploy an earlier deploy. A migration
  that already ran is not undone by older code.

### A7. Backups

Check the **Recovery** or **Backups** tab of the database in Render to see what your plan keeps, because I could
not confirm the retention period. In addition, take your own copy now and then. On your laptop, copy the
database's **External Database URL** from Render (it contains the password, so keep it private). The database
only accepts connections from the EduTrack service, so first add your own address under the database's **Networking**
settings in Render (search "what is my IP" to find it), and remove it again afterwards. Then run:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" "PASTE-THE-EXTERNAL-URL-HERE" --format=custom --file=edutrack-backup.dump
```

Keep the file somewhere other than that one laptop. Practise restoring one on a test database before you need it.

## Option B: your own server

This puts EduTrack on one small Linux server with automatic HTTPS, a private database and nightly backups.
Everything runs in Docker, so the server only needs Docker.

## What you need

- A server running Ubuntu 22.04 or newer. 2 CPUs and 2 GB of memory is enough for a first school or two.
- A domain name, for example `app.yourcompany.co.ke`, with a DNS **A record** pointing at the server's address.
- Ports **80** and **443** open to the internet. Do **not** open 5432 (the database) or 4000 (the API).
- A computer where you already run EduTrack, to create the database migrations (step 1).

## 1. Commit the database migrations (once, on your own computer)

The server builds its tables from the migrations folder. It is not in the repository yet. From
`C:\Users\manag\Edutrack-academic-system`:

```powershell
git pull
npm run db:migrate -w apps/api -- --name notifications_and_bursar
git add apps/api/prisma/migrations
git commit -m "Add database migrations"
git push
```

If you have already run every migration, skip the first command. The API refuses to start on the server
without these, and tells you so.

## 2. Prepare the server

```bash
# install Docker (official script), then let your user run it
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER      # log out and back in afterwards

# allow only web traffic and SSH
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw enable
```

## 3. Get the code and set the secrets

```bash
git clone https://github.com/stephenwainaina642-lgtm/edutrack-academic-system.git
cd edutrack-academic-system
cp deploy/env.production.example .env
nano .env
```

Fill in at least `DOMAIN`, `DB_PASSWORD` and `JWT_SECRET`. Generate the two secrets on the server:

```bash
openssl rand -hex 24      # DB_PASSWORD
openssl rand -base64 48   # JWT_SECRET
```

The API refuses to start in production with a short or example secret, a `localhost` address, or the demo
seed switched on. The reason is printed in `docker compose logs api`.

## 4. Start it

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f api
```

The first build takes several minutes. When the log says `EduTrack API listening`, open
`https://your-domain`. The first visit can take a moment while the certificate is issued.

## 5. Create your platform administrator

Production never loads the demo accounts. Create your own platform admin once:

```bash
docker compose -f docker-compose.prod.yml exec \
  -e SUPERADMIN_EMAIL=you@yourcompany.co.ke \
  -e SUPERADMIN_PASSWORD='a-long-password-of-12-or-more-characters' \
  api npm run create-superadmin:prod
```

Sign in, open **Platform**, and onboard your first school. The same command resets that password later.

## 6. Backups

```bash
./deploy/backup.sh             # one backup now, saved in ./backups
```

Schedule it every night at 02:00 (`crontab -e`):

```
0 2 * * * cd /home/YOUR-USER/edutrack-academic-system && ./deploy/backup.sh >> backups/backup.log 2>&1
```

Each backup is checked by reading it back, and backups older than 14 days are deleted
(`KEEP_DAYS=30 ./deploy/backup.sh` keeps longer).

**A backup on the same server is not enough.** If the server is lost, so are its backups. Copy `./backups`
somewhere else every day (another server, or cloud storage with a tool such as `rclone`). Then, once, try a
restore on a test server so you know it works:

```bash
./deploy/restore.sh backups/edutrack-YYYYMMDD-HHMMSS.dump
```

Restoring replaces everything currently in the database.

## 7. Updating

```bash
cd edutrack-academic-system
./deploy/backup.sh                                   # always back up first
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

New database migrations are applied automatically when the API starts. If something goes wrong:

```bash
git log --oneline -5
git checkout <the previous commit>
docker compose -f docker-compose.prod.yml up -d --build
```

A migration that already ran is not undone by going back to older code. Restore the backup from before the
update if you need the old data shape.

## Settings for optional features

| Feature | Settings in `.env` |
|---|---|
| School assistant | `ANTHROPIC_API_KEY`. Questions and the school data needed to answer them go to Anthropic, so tell schools. |
| SMS (results, fee reminders) | `AT_USERNAME`, `AT_API_KEY`, `AT_SENDER_ID` from Africa's Talking |
| SMS delivery receipts | `AT_WEBHOOK_SECRET`, then set the delivery-report URL in Africa's Talking to `https://YOUR-DOMAIN/api/webhooks/sms-delivery/<that secret>` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` |

After changing `.env`, run `docker compose -f docker-compose.prod.yml up -d` to apply it.

## Before a real school signs up

- Use the school's own legal agreement and a data-protection notice. EduTrack holds minors' records, so
  register as a data controller or processor with the Office of the Data Protection Commissioner as the law
  requires, and decide who answers a parent's request to see or delete a record.
- Not done yet: a Content-Security-Policy header (it needs testing against every screen), two-step sign-in,
  an automated off-site backup, and monitoring that alerts you when the server is down. A free uptime check
  on `https://your-domain/api/health` covers the last one in minutes.
- The demo accounts and their public password must never exist on a production server. The API will not
  load them when `NODE_ENV=production`.

## Independent teachers and M-Pesa payments

Anyone can open `/teacher-signup`, start a free trial and get a personal workspace (one user, no staff,
with the school-only modules off). When the trial ends the workspace turns read-only: records can still be
opened and downloaded, but nothing can be added until they pay for a term.

Set these in your host's environment (never in the repository). Payments stay off until the price is set.

| Variable | Meaning |
| --- | --- |
| `TEACHER_TERM_PRICE_KES` | Price of one term in shillings. Required before the Pay button works. |
| `TEACHER_TRIAL_DAYS` | Free trial length. Default 14. |
| `TEACHER_TERM_DAYS` | Days of access one payment buys. Default 90. |
| `MPESA_ENV` | `sandbox` while testing, then `production`. |
| `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET` | From your app on the Safaricom Daraja portal. |
| `MPESA_SHORTCODE`, `MPESA_PASSKEY` | Your paybill or till number and its Lipa na M-Pesa passkey. |
| `MPESA_TRANSACTION_TYPE`, `MPESA_PARTY_B` | Only for a till: `CustomerBuyGoodsOnline` and the till number. |
| `MPESA_CALLBACK_SECRET` | A long random string. Safaricom reports each payment to `https://YOUR-SITE/api/webhooks/mpesa/<that string>`. |

How a payment is protected: the callback address contains the secret; the checkout id must match a payment the
server started; the amount paid must equal the price asked; each M-Pesa receipt can be used once; and if the
callback is late the server asks Safaricom directly.

Test in the Daraja sandbox first. The platform console shows each independent teacher with their trial or paid
days, and **Add days** gives time for a cash or bank payment or a goodwill extension.
