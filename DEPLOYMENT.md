# Deploying EduTrack

This puts EduTrack on one small Linux server with automatic HTTPS, a private database and nightly backups.
Everything runs in Docker, so the server only needs Docker.

> **Read this first.** The Docker files here were written without being able to build them, and the API has
> not yet run against a live database outside your own computer. The first push to GitHub runs a check
> (`.github/workflows/ci.yml`) that builds the app, applies the database tables and signs in as the demo users.
> Wait for it to be green before you rely on any of this, and do a full trial on a test server before a real
> school uses it.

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
