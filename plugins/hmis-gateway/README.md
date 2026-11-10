# Punjab HMIS Standalone Gateway (`hmis-gateway`)

A portable, plug-and-play **Dockerized Headless Chromium & REST/WebSocket Microservice** for automating the Punjab HMIS Radiology Portal (`https://hmis.punjab.gov.pk`) with:
- **Strict Clinical Safety (`STRICT_DRAFT_ONLY`)**: Hard-locks final submission and rejection at DOM, network, and controller layers—only draft saves (`save('save')`) and virgin-state reverts are permitted.
- **Constant-Time API Key Security (`API_SECRET_KEY`)**: Protects all REST (`/api/*`) and WebSocket (`ws://`) endpoints using `crypto.timingSafeEqual`.
- **Outside-Pakistan Geo-Fence Bypass (`Proxifly` + `ProxyScrape`)**: Automatically harvests 5-minute refreshed Pakistan (`PK`) proxies (`http`, `https`, `socks4`, `socks5`), pre-verifies end-to-end TLS tunnels against `hmis.punjab.gov.pk:443` (`rejectUnauthorized: true` to prevent MITM), ranks by lowest latency, and transparently fails over if a proxy drops.

---

## 1. Quick Start (Plug-and-Play Docker Deployment)

### Step 1: Configure `.env`
```bash
cp .env.example .env
```
Edit `.env` and set your `API_SECRET_KEY` (use the exact same `API_SECRET_KEY` in Rad Suite's `.env`):
```env
PORT=3788
API_SECRET_KEY=your-strong-256-bit-secret-key
REQUIRE_API_KEY=true
PROXY_MODE=auto
PROXY_COUNTRY=PK
```

### Step 2: Launch Container
```bash
docker compose up -d --build
```

### Step 3: Verify Health & Proxy Pool
```bash
# Public healthcheck (used by Docker HEALTHCHECK)
curl http://localhost:3788/health

# Protected proxy pool telemetry
curl -H "x-api-key: your-strong-256-bit-secret-key" http://localhost:3788/api/proxy/status
```
Interactive Swagger UI documentation is available at `http://localhost:3788/api/docs` (click **Authorize** to enter your `x-api-key`).

---

## 2. Connecting Rad Suite to the Docker Service

In your Rad Suite `.env`, point `HMIS_GATEWAY_URL` and `API_SECRET_KEY` to the running container:
```env
HMIS_GATEWAY_URL=http://localhost:3788
API_SECRET_KEY=your-strong-256-bit-secret-key
```
*(If Rad Suite and `hmis-gateway` run on separate machines, replace `localhost` with the gateway host's internal/VPN IP or HTTPS reverse-proxy domain.)*

---

## 3. Outside-Pakistan Proxy Modes (`PROXY_MODE`)

Because PITB geo-fences `hmis.punjab.gov.pk` to Pakistani IP addresses, `hmis-gateway` includes an automated **Pakistan (`PK`) Proxy Harvester & Prober** (`src/core/proxy-manager.js` & `src/core/proxy-prober.js`):

| `PROXY_MODE` | Behavior | Best For |
| :--- | :--- | :--- |
| **`auto`** *(Default)* | Probes direct reachability to `https://hmis.punjab.gov.pk/login` (3.5s timeout). If reachable (hosted in Pakistan), uses direct connection. If geo-blocked (hosted on EU/US VPS), automatically activates the **Proxifly + ProxyScrape `PK` proxy pool**. | Universal plug-and-play (works both inside and outside Pakistan). |
| **`proxifly`** / **`pool`** | Always routes HMIS browser sessions through the verified lowest-latency `PK` proxy pool (`Proxifly` CDN + `ProxyScrape v4` API, refreshed every 5 minutes). | Dedicated international VPS deployments. |
| **`custom`** | Uses a static proxy URL configured in `HMIS_PROXY_URL` (e.g., `socks5://user:pass@ip:port`). Automatically falls back to the `PK` free pool if `PROXY_FALLBACK_POOL=true`. | Dedicated Pakistani residential/clinic proxy with automatic backup. |
| **`direct`** | Disables proxy routing completely. | On-premise Pakistani hospital/clinic PCs. |

---

## 4. How Updates Work in Docker (Code Changes & Bug Fixes)

When you modify `hmis-gateway` code or fix bugs in the REST API (`src/*`), choose the workflow that matches your environment:

### Workflow A: Local Development with Instant Hot-Reload (< 1 second)
When actively coding or debugging locally, run with `docker-compose.dev.yml`:
```bash
npm run docker:dev
# or: docker compose -f docker-compose.yml -f docker-compose.dev.yml up
```
- Bind-mounts `./src` directly into `/usr/src/app/src` inside the container and runs `node --watch src/server.js`.
- **Every time you save a file in `src/`, the server reloads inside Docker in < 1 second without rebuilding the image.**

### Workflow B: Production VPS Fast Rebuild (~2–4 seconds)
Because the [`Dockerfile`](./Dockerfile) caches the 1.5GB Playwright base image and `npm ci` dependency layer separately from `COPY src/ ./src/`, code changes only rebuild the tiny final layer.

Run the 1-command update script:
- **Linux / VPS**:
  ```bash
  bash ./scripts/update-gateway.sh
  ```
- **Windows PowerShell**:
  ```powershell
  .\scripts\update-gateway.ps1
  ```
- **Or manually**:
  ```bash
  git pull && docker compose up -d --build
  ```

---

## 5. Running Unit Tests
```bash
npm test
```
