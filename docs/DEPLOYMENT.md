# Deployment — pm2 + nginx, on the NovaHousing server

The Majestic Keys website is deployed the same way as the NovaHousing back
office (`novahousing-front`), on the same server: one `next start` process
under pm2, nginx terminating TLS in front of it, one folder per release behind
a `current` symlink, and a push to `master` that deploys itself once CI passes.

```
browser ──https──▶ nginx :443 ─┬─ app.<novahousing domain> ─▶ pm2 › novahousing-front   127.0.0.1:3000
   │                           └─ majestickeys.ma ───────────▶ pm2 › majestickeys-front  127.0.0.1:3001
   │
   └──────https──▶ api.<novahousing domain>   (contact form, page views, client forms)
```

The launch checklist (placeholder contact data, missing images, translations)
is a separate document: [../DEPLOYMENT.md](../DEPLOYMENT.md). This one covers
only how the site gets onto the server.

## What is shared with the back office, and what is not

Both apps run as the `novahousing` user on one machine. Everything below that
could collide has its own value here.

|                      | NovaHousing back office      | Majestic Keys (this repo)      |
| -------------------- | ---------------------------- | ------------------------------ |
| Folder               | `/srv/novahousing-front`     | `/srv/majestickeys-front`      |
| Port                 | `3000`                       | `3001`                         |
| pm2 process          | `novahousing-front`          | `majestickeys-front`           |
| nginx site           | `novahousing-front.conf`     | `majestickeys-front.conf`      |
| Deploy lock          | its own                      | its own                        |
| GitHub deploy key    | `novahousing-ci`             | `majestickeys-ci` (a new one)  |
| Linux user, nvm, pm2 | `novahousing`, one pm2 daemon, shared | the same              |

Already done on the server by the back office's setup, so **not repeated**:
Node 22 through nvm, `npm install -g pm2`, `pm2 install pm2-logrotate`,
`pm2 startup`, nginx, certbot and `/var/www/certbot`.

The port is set in three places that must agree: `deploy/deploy.sh` and
`deploy/rollback.sh` (`PORT`, default 3001), `ecosystem.config.cjs`, and the
`upstream` in `deploy/nginx/majestickeys-front.conf`.

## Before the first deploy

- **DNS.** `A` records for `majestickeys.ma` and `www.majestickeys.ma` pointing
  at the server. The certificate cannot be issued before they resolve. This
  guide writes `majestickeys.ma` throughout; replace it with the real domain,
  here and in the nginx file.
- **In NovaHousing**, the agency's `websiteUrl` must be `https://majestickeys.ma`.
  The back office builds client form links from it
  (`{websiteUrl}/fiche/{token}`).
- **The agency's public key** (`pk_…`), for `NEXT_PUBLIC_AGENCY_KEY`.
- **The API must be up when a deploy runs.** With an agency key set, the build
  reads the catalogue (listing slugs for the static pages and the sitemap), so
  a build started while the API is down fails. The live site is not touched
  when that happens.

Nothing is needed in the API's `TRUSTED_ORIGINS`: its `/public` routes accept
any origin by design.

## Server setup (once)

As `novahousing` (`sudo -iu novahousing`).

**1. Check the port is free, and closed from outside.**

```bash
ss -ltnp | grep ':3001 ' || echo free
sudo ufw status          # active; 22, 80 and 443 allowed, 3001 not
```

If something holds the port, pick another and change it in the three places
listed above before going on.

The firewall matters here more than for the back office. This site cannot be
started with `--hostname 127.0.0.1` (its locale rewrites break: see the comment
in `ecosystem.config.cjs`), so it listens on every interface, and only the
firewall keeps port 3001 from answering the internet directly, past nginx and
TLS. If `ufw` is inactive, check the hosting provider's firewall instead. After
the first deploy, confirm from your own machine:

```bash
curl -m 5 http://<server-ip>:3001/     # must time out, not answer
```

**2. Folders and the repo.**

```bash
sudo mkdir -p /srv/majestickeys-front/{releases,shared/logs,bin}
sudo chown -R novahousing /srv/majestickeys-front
git clone <repo-url> /srv/majestickeys-front/repo
```

Clone it the way the back office's repo was cloned. If that was a GitHub
**deploy key**, it cannot be reused: GitHub ties a deploy key to one
repository. Make a second one and give it its own host alias:

```bash
ssh-keygen -t ed25519 -f ~/.ssh/majestickeys_repo -N "" -C "server-read-majestickeys"
cat ~/.ssh/majestickeys_repo.pub   # GitHub → repo → Settings → Deploy keys → Add (read-only)

cat >> ~/.ssh/config <<'EOF'
Host github-majestickeys
  HostName github.com
  User git
  IdentityFile ~/.ssh/majestickeys_repo
  IdentitiesOnly yes
EOF

git clone github-majestickeys:IsmKarim/majesticfrontv2.git /srv/majestickeys-front/repo
```

**3. The environment file.**

```bash
cp /srv/majestickeys-front/repo/.env.example \
   /srv/majestickeys-front/shared/.env.production.local
$EDITOR /srv/majestickeys-front/shared/.env.production.local
```

| Variable                 | Production value                                                     |
| ------------------------ | -------------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`   | `https://majestickeys.ma` — no trailing slash, the apex, not `www`   |
| `NEXT_PUBLIC_API_URL`    | The NovaHousing API origin, `https://api.<domain>`, no path          |
| `NEXT_PUBLIC_AGENCY_KEY` | The agency's `pk_…`. **Empty, the site shows mock listings**         |
| `NEXT_PUBLIC_GA_ID`      | Optional                                                             |

All of them are `NEXT_PUBLIC_` and **inlined at build time**. Changing one
means a redeploy, not a pm2 restart.

**4. First deploy, by hand.** It creates `current` and registers the pm2
process:

```bash
bash /srv/majestickeys-front/repo/deploy/deploy.sh master
pm2 status                                   # majestickeys-front: online
curl -I http://127.0.0.1:3001/about          # 200
```

Layout afterwards:

```
/srv/majestickeys-front/
  repo/                           git clone, used only as a source
  releases/20261206120000-ab12…/  one folder per deploy (newest 5 kept)
  current -> releases/…           what pm2 runs
  shared/.env.production.local    linked into every release
  shared/logs/                    pm2 out/error logs
  bin/ci-deploy.sh                the only thing GitHub's key may run
```

### nginx

The site file refers to a certificate, and nginx refuses to load a site whose
certificate does not exist yet. So get the certificate first, through a
temporary port-80 site:

```bash
sudo tee /etc/nginx/sites-enabled/majestickeys-acme.conf >/dev/null <<'EOF'
server {
    listen 80;
    listen [::]:80;
    server_name majestickeys.ma www.majestickeys.ma;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
}
EOF
sudo nginx -t && sudo systemctl reload nginx

sudo certbot certonly --webroot -w /var/www/certbot \
     -d majestickeys.ma -d www.majestickeys.ma \
     --deploy-hook "systemctl reload nginx"

sudo rm /etc/nginx/sites-enabled/majestickeys-acme.conf
```

Then the real site:

```bash
sudo cp /srv/majestickeys-front/repo/deploy/nginx/majestickeys-front.conf \
        /etc/nginx/sites-available/
sudo ln -s /etc/nginx/sites-available/majestickeys-front.conf /etc/nginx/sites-enabled/
# if the domain is not majestickeys.ma: edit server_name, the redirects and
# the certificate paths in the copy, then:
sudo nginx -t && sudo systemctl reload nginx
```

`nginx -t` checks every site on the machine, the back office's included. Do
not reload on a failed test.

The file redirects HTTP and `www` to `https://majestickeys.ma` and proxies the
rest to port 3001. It adds no headers of its own: HSTS and the other security
headers come from `next.config.ts`.

Check from outside:

```bash
curl -I https://majestickeys.ma/           # 200
curl -I https://www.majestickeys.ma/en     # 301 → https://majestickeys.ma/en
curl -I http://majestickeys.ma/            # 301 → https
```

## Deploying

```bash
bash /srv/majestickeys-front/repo/deploy/deploy.sh           # origin/master
bash /srv/majestickeys-front/repo/deploy/deploy.sh v1.0.0    # a tag
bash /srv/majestickeys-front/repo/deploy/deploy.sh test      # a branch
```

`deploy.sh` exports the ref into a new release folder and runs `npm ci` and
`npm run build`. It then flips `current`, reloads pm2, and polls `/about` for
20 seconds. **If the health check fails, it flips back to the previous release
on its own** and exits non-zero.

A reload is a restart of one process: expect a second or two of 502s.

Deploys and rollbacks of this site share a lock
(`/srv/majestickeys-front/.deploy.lock`): a second one started while one runs
waits for it, up to 30 minutes. The lock is **not** shared with the back
office. Both can build at the same moment, and a build takes around 1–2 GB of
memory; on a small server, avoid pushing to both repos' `master` together.

## Automatic deploys

A push to `master` deploys itself once CI passes on it:

```
push to master → CI (.github/workflows/ci.yml)
  → passes → Deploy (.github/workflows/deploy.yml)
    → [approval, if the environment requires one]
    → ssh novahousing@server "<sha>"  → bin/ci-deploy.sh → deploy/deploy.sh <sha>
```

- It deploys the exact commit CI tested. A commit whose CI was cancelled by a
  newer push is skipped, and the newer one deploys.
- Deploys queue and are never cancelled halfway.
- GitHub's key may run this site's `ci-deploy.sh` and nothing else. It accepts
  only a full sha that is on `origin/master`.
- **Anything on master goes live.** Unfinished work stays on `test` or another
  branch.
- CI runs install, typecheck and build. It does not lint yet: `npm run lint`
  reports 9 errors in existing files, and a failing CI would block every
  deploy. Add the step to `ci.yml` once they are fixed.

| Task                    | How                                                            |
| ----------------------- | -------------------------------------------------------------- |
| Deploy by hand          | Actions → Deploy → Run workflow (branch: master)               |
| Pause automatic deploys | Actions → Deploy → ⋯ → Disable workflow                        |
| Require approval        | Settings → Environments → prd → Required reviewers             |
| Roll back               | on the server, `rollback.sh` as below; the next push redeploys |

### Setup (once)

**1. A new key, for this repo only.** Make it on your machine. The back
office's `novahousing-ci` key cannot be reused: on the server each key is tied
to one script, and that one deploys the back office.

```bash
ssh-keygen -t ed25519 -f majestickeys-ci -N "" -C "github-actions-deploy-majestickeys"
```

**2. On the server**, as `novahousing`:

```bash
cp /srv/majestickeys-front/repo/deploy/ci-deploy.sh /srv/majestickeys-front/bin/
chmod 755 /srv/majestickeys-front/bin/ci-deploy.sh
```

The wrapper lives outside the repo on purpose: the checkout it performs
rewrites the repo's files, and bash reads a script while it runs. **After
changing `deploy/ci-deploy.sh`, copy it there again.**

Append ONE line to `~/.ssh/authorized_keys`, below the back office's line and
without touching it: the options, then the contents of `majestickeys-ci.pub`:

```
restrict,command="/srv/majestickeys-front/bin/ci-deploy.sh" ssh-ed25519 AAAA… github-actions-deploy-majestickeys
```

**3. The server's host key.** GitHub secrets cannot be read back, so the value
used for the back office has to be produced again:

```bash
ssh-keyscan -p 22 -t ed25519 <server-ip>            # from your machine
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub     # on the server
```

Before you use the `ssh-keyscan` line, check that both commands show the same
fingerprint. To see the fingerprint of the scanned line, run
`ssh-keyscan … | ssh-keygen -lf -`.

**4. GitHub**: in **this** repo (`majesticfrontv2`), go to Settings →
Environments → New environment `prd`.

- Secrets:
  - `DEPLOY_HOST`: the server IP (the same as the back office's)
  - `DEPLOY_PORT`: optional, defaults to 22
  - `DEPLOY_SSH_KEY`: the whole private key file `majestickeys-ci`
  - `DEPLOY_KNOWN_HOSTS`: the `ssh-keyscan` line
- Deployment branches: `master` only.
- Optional: Required reviewers. With it on, every deploy waits for an Approve
  click.

**5. Check it.**

- `ssh -i majestickeys-ci novahousing@<ip>` must print
  `✖ expected a commit sha` and close, with no shell.
- Then go to Actions → Deploy → Run workflow and watch for `✓ live: …`.
- `pm2 status` on the server still shows `novahousing-front` online and
  untouched.

Then delete `majestickeys-ci` from your machine. Only GitHub needs it.

## Rolling back

```bash
bash /srv/majestickeys-front/repo/deploy/rollback.sh                 # previous release
bash /srv/majestickeys-front/repo/deploy/rollback.sh <release-folder>
```

No rebuild, so it takes seconds.

## Operating

```bash
pm2 status
pm2 logs majestickeys-front --lines 200
pm2 reload majestickeys-front       # restart the current build
ls -1t /srv/majestickeys-front/releases
```

Always name the process. `pm2 reload all`, `pm2 delete all` and `pm2 kill`
also hit the back office.

Listings are cached in the process's memory (hours for lists, days for a
single listing). A reload or a deploy empties that cache, which is the quick
way to make a catalogue change show at once.

Server-side errors land in `/srv/majestickeys-front/shared/logs/error.log`,
nginx's in `/var/log/nginx/majestickeys-front.error.log`.

Monitor `https://majestickeys.ma/` with an uptime checker.
