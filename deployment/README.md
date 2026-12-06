# Server deployment

The Ubuntu server runs Node.js 24, Nginx and a dedicated systemd service.

- Application: `/opt/it-lab-resource-management/current` (symlink to a versioned release).
- Persistent SQLite data: `/var/lib/it-lab-resource-management/labinventory.db`.
- Service account: `it-lab`.
- Node listens on `127.0.0.1:3000`; Nginx serves HTTPS on port 443 and redirects HTTP on port 80 to the domain.
- Optional environment overrides: `/etc/it-lab-resource-management.env`.
- The service is enabled at boot and restarts after a failure.

Useful commands after `ssh it-lab-resource-management`:

```sh
sudo systemctl status it-lab-resource-management --no-pager
sudo journalctl -u it-lab-resource-management -n 50 --no-pager
sudo systemctl restart it-lab-resource-management
curl https://it-lab.hassanouammou.com/api/health
```

For updates, copy the source into a new directory under `releases/`, run `npm ci --omit=dev` and `npm test` in that directory, update the `current` symlink, then restart the service. Keep the persistent database outside releases; never replace it during routine updates.

`it-lab-resource-management.service` and `nginx.conf` are the installed configuration templates. The configured domain is `it-lab.hassanouammou.com`; HTTPS and HTTP redirection are enabled. The application requires authentication and supports admin, manager, student and teacher roles. The initial admin uses the same credentials as the local admin approved for migration; other local accounts were not copied.

## Current release

- Public URL: https://it-lab.hassanouammou.com
- Release: `/opt/it-lab-resource-management/releases/20261205T225206`
- Previous release: `/opt/it-lab-resource-management/releases/20261205T180156Z`
- Database backup before migration: `/var/lib/it-lab-resource-management/backups/predeploy-20261205T225206.db`
- The 179 existing equipment records were retained. The 178 CSV products were classified into 16 categories. Local databases and local borrower accounts were not uploaded.
- Validation: 35 server tests, migration on an isolated database copy, authenticated API checks, public login/registration, FR/EN and dark theme, mobile layout and access restrictions.

The database schema changed from the old inventory-only version. A rollback to that release may require restoring the corresponding database backup while the service is stopped; restoring a backup discards later production changes. Keep the current release and database together unless performing a deliberate rollback.

## HTTPS and certificate renewal

- Cloudflare DNS: `A it-lab -> 3.89.244.113`, DNS only during setup. If proxying through Cloudflare later, use SSL/TLS **Full (strict)**.
- AWS security group permits TCP 80 and 443. Port 80 also serves the certificate validation path before redirecting all other requests to the canonical HTTPS domain.
- Certificate: `/etc/letsencrypt/live/it-lab.hassanouammou.com/`, issued by Let’s Encrypt.
- Renewal: `certbot.timer` with webroot `/var/www/letsencrypt`; `/etc/letsencrypt/renewal-hooks/deploy/it-lab-nginx` validates and reloads Nginx after renewal.
- Nginx configuration: `/etc/nginx/sites-available/it-lab-resource-management`, matching the repository template. TLS 1.2/1.3 and HSTS are enabled.
- `/etc/it-lab-resource-management.env` sets `COOKIE_SECURE=true`.

```sh
sudo certbot renew --dry-run --run-deploy-hooks --no-random-sleep-on-renew
sudo systemctl list-timers certbot.timer
sudo nginx -t
curl -I http://it-lab.hassanouammou.com
curl https://it-lab.hassanouammou.com/api/health
```

The EC2 instance currently uses its automatically assigned public IPv4 address. If that address changes after a stop/start, update the Cloudflare A record accordingly.
