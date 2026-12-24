# Single service deployment

The root `Dockerfile` builds the client and API together. Express serves `client/dist` and the `/api/v1` routes on the same host. No Vercel server project or `VITE_API_URL` is required.

## Render or Railway

1. Create one Web Service from the repository, with the repository root as its build context and the root `Dockerfile` selected.
2. Set `EXEC_MODE=docker`, `NODE_ENV=production`, and `PORT` to the platform-provided port. Build and run the runner images on a host with Docker access; do not use local mode for a public untrusted-code service because it cannot guarantee network isolation. Set `ALLOWED_ORIGINS` to the exact frontend origin and optionally set a long random `ACCESS_KEY`.
3. Deploy, then open the service URL. It should show the editor. Check `https://<service-host>/api/v1/health` for `{"status":"ok"}`.

No Vercel client project settings are needed. If a custom domain currently points to Vercel, move its DNS to the unified service only after it passes the tests. Retire the old Vercel server and client projects after migration is verified.

**Local mode has weaker isolation.** It uses an unprivileged runner account, limits, temporary directories and process-group timeouts, but does not create per-run containers or guarantee network isolation. Do not expose it to hostile users where network/filesystem isolation is required.

## Ubuntu VPS with Docker mode

The following supports Ubuntu 22.04/24.04 and uses Docker's official apt repository ([installation docs](https://docs.docker.com/engine/install/ubuntu/)). Replace the placeholders. Open only SSH, HTTP and HTTPS in the provider firewall.

```sh
sudo adduser --disabled-password --gecos "" devverse
sudo usermod -aG sudo devverse
sudo apt update
sudo apt install -y ca-certificates curl ufw
sudo ufw allow 22/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw --force enable

sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
sudo tee /etc/apt/sources.list.d/docker.sources >/dev/null <<EOF
Types: deb
URIs: https://download.docker.com/linux/ubuntu
Suites: $(. /etc/os-release && echo "\${UBUNTU_CODENAME:-$VERSION_CODENAME}")
Components: stable
Architectures: $(dpkg --print-architecture)
Signed-By: /etc/apt/keyrings/docker.asc
EOF
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin nginx certbot python3-certbot-nginx git
sudo usermod -aG docker devverse
```

Log out and SSH back in as `devverse`, then:

```sh
sudo mkdir -p /opt/devverse
sudo chown devverse:devverse /opt/devverse
git clone YOUR_REPO_URL /opt/devverse
cd /opt/devverse
cp server/.env.example server/.env
nano server/.env  # set EXEC_MODE=docker, PORT=5001, NODE_ENV=production, ACCESS_KEY
export DOCKER_GID="$(getent group docker | cut -d: -f3)"
bash deploy/build-runners.sh
docker compose --profile docker up -d --build app-docker
curl -i http://127.0.0.1:5001/api/v1/health
```

The Docker socket mount gives the API root-equivalent control of the VPS. The API runs as `app` and gets only the host Docker group as a supplemental group; never publish the Docker API on TCP. Runner containers still have the per-run Docker restrictions. Keep the app bound to loopback behind Nginx.

Create an A record for `api.example.com` pointing at the VPS IP, then install the provided proxy config and obtain HTTPS:

```sh
sudo cp deploy/nginx.conf /etc/nginx/sites-available/devverse
sudo sed -i 's/api.example.com/api.YOUR_DOMAIN/' /etc/nginx/sites-available/devverse
sudo ln -sf /etc/nginx/sites-available/devverse /etc/nginx/sites-enabled/devverse
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.YOUR_DOMAIN
sudo certbot renew --dry-run
```

For updates, from the repo run `git pull`, `bash deploy/build-runners.sh`, then `docker compose --profile docker up -d --build app-docker`. View logs with `docker compose --profile docker logs -f app-docker`; inspect disk with `df -h` and `docker system df`. Clean stopped containers and dangling images with `docker container prune` and `docker image prune`. Use `docker image prune -a` only after checking that it will not remove runner images you need.

Set `ACCESS_KEY` in `server/.env` if you want an execution password. It is required only for execution requests; CORS is not access control. If you embed a key in client build variables, visitors can read it, so the UI prompts for the key instead. Protect the host at the firewall/reverse proxy too if it should be private.
