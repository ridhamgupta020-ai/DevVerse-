# Deploy DevVerse API on Ubuntu

The API launches one Docker container per code run. It needs Docker daemon access through `/var/run/docker.sock`; Vercel cannot provide that runtime capability. Use a VPS running Ubuntu 22.04 or 24.04.

Replace `YOUR_VPS_IP`, `YOUR_DOMAIN`, and `YOUR_SSH_PUBLIC_KEY` with your values.

## 1. Create a non-root deploy user and enable the firewall

Connect as the provider's initial sudo user:

```sh
ssh ubuntu@YOUR_VPS_IP
sudo adduser --disabled-password --gecos "" devverse
sudo usermod -aG sudo devverse
sudo install -d -m 700 -o devverse -g devverse /home/devverse/.ssh
echo 'YOUR_SSH_PUBLIC_KEY' | sudo tee /home/devverse/.ssh/authorized_keys >/dev/null
sudo chown devverse:devverse /home/devverse/.ssh/authorized_keys
sudo chmod 600 /home/devverse/.ssh/authorized_keys

sudo apt update
sudo apt install -y ufw
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable
sudo ufw status
```

Keep SSH on port 22 allowed before enabling UFW. Open ports 80 and 443 in the VPS provider firewall too. Do not expose port 5000 or the Docker API port.

Reconnect as the new user:

```sh
ssh devverse@YOUR_VPS_IP
```

## 2. Install Docker Engine and Compose plugin

These commands use Docker's official Ubuntu apt repository, which supports Ubuntu 22.04 and 24.04:

```sh
sudo apt update
sudo apt install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo usermod -aG docker devverse
```

Log out and reconnect so the group membership applies. The docker group grants root-equivalent access on the VPS. Compose also adds the host Docker socket's group ID to the API container so its unprivileged `node` user can use the socket.

## 3. Clone, configure, and start DevVerse

```sh
sudo mkdir -p /opt/devverse
sudo chown devverse:devverse /opt/devverse
git clone YOUR_GIT_REPO_URL /opt/devverse
cd /opt/devverse
cp server/.env.example server/.env
nano server/.env
```

Set `ALLOWED_ORIGINS=https://dev-verse-opal.vercel.app,http://localhost:5173` and keep `PORT=5000`. Do not commit `server/.env`.

Build each language image, then start the API:

```sh
export DOCKER_GID="$(getent group docker | cut -d: -f3)"
bash deploy/build-runners.sh
docker compose -f deploy/docker-compose.prod.yml up -d --build
docker compose -f deploy/docker-compose.prod.yml ps
curl -i http://127.0.0.1:5000/api/v1/health
```

The API should return HTTP 200 with `{"status":"ok"}`. The runner build creates Python 3.13, Node 22, Java 21, GCC 14, G++ 14, Go 1.23, Rust 1.83, PHP 8.4, Ruby 3.4, and Bash 5.2 images.

## 4. Add Nginx and HTTPS with a domain

Create an A record for `api.YOUR_DOMAIN` pointing to `YOUR_VPS_IP`. Wait for DNS to resolve, then install Nginx and Certbot:

```sh
sudo apt install -y nginx certbot python3-certbot-nginx
sudo cp deploy/nginx.conf /etc/nginx/sites-available/devverse-api
DOMAIN=example.com
sudo sed -i "s/api.example.com/api.$DOMAIN/" /etc/nginx/sites-available/devverse-api
sudo ln -sf /etc/nginx/sites-available/devverse-api /etc/nginx/sites-enabled/devverse-api
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d "api.$DOMAIN"
sudo certbot renew --dry-run
```

Certbot configures HTTPS and installs a renewal timer. Verify:

```sh
curl -i "https://api.$DOMAIN/api/v1/health"
```

## Alternative: temporary HTTPS without owning a domain

Cloudflare Quick Tunnels provide a temporary `trycloudflare.com` URL without a Cloudflare account or domain. [Cloudflare documents Quick Tunnels as temporary and suitable for testing](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). Install cloudflared from [Cloudflare's stable apt repository](https://pkg.cloudflare.com/), then run this in a persistent terminal:

```sh
sudo mkdir -p --mode=0755 /usr/share/keyrings
curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg | sudo tee /usr/share/keyrings/cloudflare-main.gpg >/dev/null
echo 'deb [signed-by=/usr/share/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
sudo apt-get update
sudo apt-get install -y cloudflared
cloudflared tunnel --url http://127.0.0.1:5000
```

Copy the generated `https://....trycloudflare.com` URL. It is temporary, stops working when the process stops, and changes when restarted. Keep the process running (for example in `tmux`) and use that URL for the client API setting. For a stable URL, use a domain and the Nginx/Certbot setup above.

## 5. Connect the Vercel client and check CORS

In the Vercel **client** project, set this Production environment variable, replacing the example host:

```text
VITE_API_URL=https://api.example.com/api/v1
```

Use one slash in `https://`, keep `/api/v1`, and do not add a trailing slash. Redeploy the client **without build cache**, because Vite embeds `VITE_API_URL` during the build.

The client normalizes the base URL in `client/src/config.ts`, then calls `${API_BASE_URL}/languages` and `${API_BASE_URL}/execute`; with the value above these become `https://api.example.com/api/v1/languages` and `https://api.example.com/api/v1/execute` without duplicate slashes.

In the deployed browser, open DevTools → **Network**, run a server language, and inspect the request to `/api/v1/execute`. Confirm its host is your API domain and its status is 200. If the console reports CORS, confirm `server/.env` contains the exact client origin `https://dev-verse-opal.vercel.app`, with no path or trailing slash, then restart the API. CORS does not authenticate users.

## 6. Final order of operations

1. Create the VPS user and firewall rules.
2. Install Docker/Compose and configure the repository and `server/.env`.
3. Build runner images, then start and health-check the API.
4. Configure DNS plus Nginx/Certbot, or start a Quick Tunnel temporarily.
5. Set Vercel `VITE_API_URL` to `https://<api-host>/api/v1` and redeploy without cache.
6. Run the checks in [`TESTING.md`](./TESTING.md) and inspect browser Network/CORS behavior.

## Update, logs, and disk maintenance

```sh
cd /opt/devverse
git pull
export DOCKER_GID="$(getent group docker | cut -d: -f3)"
bash deploy/build-runners.sh
docker compose -f deploy/docker-compose.prod.yml up -d --build
docker compose -f deploy/docker-compose.prod.yml logs -f api
docker system df
```

Remove stopped containers and dangling images with:

```sh
docker container prune
docker image prune
```

To remove unused runner images too, first verify no running build depends on them, then use `docker image prune -a`. This removes all unused images and may require the runner build script to download them again. Monitor free space with `df -h` and `docker system df`.

## Security

- Mounting `/var/run/docker.sock` gives the API process root-equivalent control of the VPS. The API runs as the unprivileged `node` user, but Docker socket access defeats normal container isolation if the API is compromised.
- Never publish the Docker API TCP port. The socket should be available only to this API service.
- CORS is an origin allowlist, not authentication. Rate limiting is not authentication either. If this API must be private, add an authentication layer or restrict access at the reverse proxy/firewall before exposing it publicly.
- Runner containers use no network, a read-only root, bounded memory/CPU/PIDs, dropped capabilities, a non-root UID, and writable tmpfs mounts only for their workspace and temporary files. Their output and execution time are bounded.
