# Deploy NIGHT SLIDE

This configuration runs one Node process on a dedicated origin at the domain root. Node serves a snapshot of the built game and accepts WebSocket upgrades at `/network`. The process owns the rooms, active connections and SQLite file. Multiple replicas would partition rooms and sessions. The bundled Caddyfile runs on the same host, outside the container.

## Prepare a release

Use a Linux host with Docker Engine 28 or later, a POSIX shell, curl and OpenSSL. Install Caddy 2 on the host for public HTTPS. The examples below use its systemd service. Start in the directory containing Dockerfile. For a local-only check use the next section. For public access skip to **Public HTTPS and WSS**.

```sh
docker build --pull -t night-slide:release .
```

The build pins Node 24.24.0 and uses the workspace lockfile. The runtime contains the compiled client and server, the root package metadata and ws. It runs as the image's node user. The build excludes local keys, database files and dependencies. Keep a separate private configuration for each database.

## Local container

Create the local configuration once. Shell noclobber protects an existing file. Preserve the key when replacing the container.

```sh
mkdir -p "$HOME/.config/night-slide"
chmod 700 "$HOME/.config/night-slide"
config="$HOME/.config/night-slide/local.env"
if [ ! -e "$config" ]; then
  ( set -eC; umask 077; key=$(openssl rand -hex 32)
    printf 'RECOVERY_KEY=%s\nORIGINS=http://127.0.0.1:8787\n' "$key" > "$config" )
fi
docker volume create night-slide-local
docker run -d --name night-slide-local --read-only --cap-drop=ALL \
  --security-opt=no-new-privileges --env-file "$config" \
  --mount type=volume,source=night-slide-local,target=/app/.data \
  -p 127.0.0.1:8787:8787 night-slide:release
docker logs night-slide-local
curl --retry 10 --retry-connrefused -fsS http://127.0.0.1:8787/healthz
```

Visit [the game](http://127.0.0.1:8787/) using that exact origin. Stop and remove this container before using port 8787 for another instance. The named volume survives the following commands.

```sh
docker stop night-slide-local
docker rm night-slide-local
```

## Public HTTPS and WSS

Use a dedicated DNS hostname. Point its A record and any AAAA record at the host. Allow inbound TCP 80 and 443 to Caddy. Keep 8787 private. This setup assumes a dedicated Caddy service with no existing sites. For a shared proxy, merge the site block into its managed configuration and preserve the other sites. Caddy must retain its certificate storage across upgrades.

Enter the real hostname in lowercase without a scheme, port, slash or path. The following commands preserve an existing recovery key. Run them in one shell.

```sh
set -e
printf 'Game hostname: '
read -r NIGHT_DOMAIN
export NIGHT_DOMAIN
printf '%s\n' "$NIGHT_DOMAIN" | grep -Eq '^[a-z0-9][a-z0-9.-]*[.][a-z]{2,}$'
mkdir -p "$HOME/.config/night-slide"
chmod 700 "$HOME/.config/night-slide"
config="$HOME/.config/night-slide/production.env"
if [ ! -e "$config" ]; then
  ( set -eC; umask 077; key=$(openssl rand -hex 32)
    printf 'RECOVERY_KEY=%s\nORIGINS=https://%s\nTRUST_PROXY=1\n' "$key" "$NIGHT_DOMAIN" > "$config" )
fi
grep -Fxq "ORIGINS=https://$NIGHT_DOMAIN" "$config"
docker volume create night-slide-db
docker network inspect night-slide-private >/dev/null 2>&1 || docker network create night-slide-private
docker run -d --name night-slide --restart unless-stopped --network night-slide-private \
  --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  --env-file "$config" --mount type=volume,source=night-slide-db,target=/app/.data \
  -p 127.0.0.1:8787:8787 night-slide:release
curl --retry 10 --retry-connrefused -fsS http://127.0.0.1:8787/healthz
caddy validate --config ./Caddyfile --adapter caddyfile
sed "s/{\$NIGHT_DOMAIN}/$NIGHT_DOMAIN/g" Caddyfile > "$HOME/.config/night-slide/Caddyfile"
sudo install -m 0644 "$HOME/.config/night-slide/Caddyfile" /etc/caddy/Caddyfile
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

Caddy handles certificate issuance, renewal, HTTP redirects and WebSocket upgrades. The installed file contains the actual hostname so systemd does not need your shell environment. Caddy passes the external Origin through to Node. Keep the public WebSocket URL on the page origin, with its path unchanged. The client chooses WSS for HTTPS pages. A proxy reload can disconnect an active room. Schedule maintenance accordingly.

### Configuration

| Variable | Meaning |
| --- | --- |
| RECOVERY_KEY | Required in production. Supply 64 hex characters generated from 32 random bytes. Keep the exact string, including case, with your private backups. Changing it invalidates issued recovery codes. |
| ORIGINS | Required in production. Comma-separated canonical HTTPS origins. HTTP is accepted for localhost, 127.0.0.1 and [::1] only. Include a nondefault port if used. Omit trailing slashes. |
| BIND | Defaults to 127.0.0.1 for native Node. Docker uses 0.0.0.0 inside the container with host publication restricted to loopback. |
| PORT | Defaults to 8787. Adjust the container mapping and Caddy upstream together if changed. |
| TRUST_PROXY | Defaults off. Set to 1 only when a single trusted proxy controls access and appends or replaces the forwarding chain. Node uses the final IP for account request limits. Keep other containers off that network. |

The service refuses missing production credentials. Avoid placing environment files under the public asset directory. Only the local development launcher generates keys. Node loads a project-root .env when present. Environment variables already set by the process take precedence.

### Smoke checks

```sh
curl -fsSI "http://$NIGHT_DOMAIN/"
curl -fsS "https://$NIGHT_DOMAIN/healthz"
curl -fsSI "https://$NIGHT_DOMAIN/sw.js"
docker inspect --format '{{.State.Health.Status}}' night-slide
docker logs --tail 20 night-slide
```

Expect a redirect to HTTPS, then `ok`, JavaScript content with revalidation, and a healthy container after the first probe. Confirm the page loads without certificate warnings. Open Online in two separate browser windows, choose guest play and join the same public room. Check the browser network panel for a successful WSS upgrade at `/network`, movement and removal of the other car on exit. Verify an offline reload after worker activation. A 403 during upgrade calls for checking ORIGINS and socket capacity. A 502 calls for checking the loopback health endpoint and container logs.

## Backups, upgrades and rollback

Use one writer. Stop the service before copying SQLite and any journal files. Keep the matching environment file in separate encrypted storage. Protect backups as account data and apply a retention policy covering deletions. The commands below create a new private backup and restart the service.

```sh
backup=$(mktemp -d "$HOME/night-slide-backup.XXXXXXXX")
docker stop night-slide
docker cp night-slide:/app/.data/. "$backup/"
docker start night-slide
test -s "$backup/night.sqlite"
```

For a restore, keep the old volume intact. Choose a new volume name, restore while no writer is using it and set ownership before starting a replacement container.

```sh
restore="night-slide-restore-$(date +%s)"
docker volume create "$restore"
docker run --rm --user 0:0 --entrypoint sh \
  --mount type=bind,source="$backup",target=/backup,readonly \
  --mount type=volume,source="$restore",target=/app/.data night-slide:release \
  -ec 'cp -a /backup/. /app/.data/ && chown -R node:node /app/.data && chmod 700 /app/.data'
```

To upgrade, tag the current image with `docker image tag night-slide:release night-slide:previous`, build the new release, back up data and stop the old container. Rename it with `docker rename night-slide night-slide-previous`. Repeat the public run command with the same environment file and volume. Check health, account access, guest rooms and offline assets. Close all game tabs to let the new worker activate. For rollback, stop and remove only the replacement container, rename the previous container back and start it. If data needs restoring, create a replacement from the previous image using the new volume in place of night-slide-db and its matching key. Reconcile any deletions since the backup before restoring public access.

## References

- [Official Node image tags](https://github.com/docker-library/official-images/blob/master/library/node)
- [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/) and [persistent volumes](https://docs.docker.com/engine/storage/volumes/)
- [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https) and [reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)
- [Service worker lifecycle](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers)
