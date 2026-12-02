# Advent Calendar – ABB Technikerschule

## Technical documentation

| Field | Value |
|---|---|
| Version | 1.2 |
| Date | 2 December 2026 |
| System | Advent digital window |
| Status | Operational acceptance and public Wi-Fi security tests passed; updated full-system backup pending |
| Audience | System administrator / project maintainer |

> This document reconstructs the installation from the project discussions and successful tests. It is not a live audit of the Raspberry Pi or repository. Where exact configuration files were not available, examples are explicitly identified. Never commit credentials, private keys or tunnel tokens.

## Revision history

| Version | Date | Changes |
|---|---|---|
| 1.0 | 26 November 2026 | Initial installation and operations documentation |
| 1.1 | 26 November 2026 | Common source code, environment-specific builds, GitHub Pages CI/CD and Raspberry Pi deployment; both targets confirmed working by administrator |

| 1.2 | 2 December 2026 | Public Wi-Fi hardening, dedicated Ethernet recovery, Cloudflare policy verification, reboot acceptance, tested SD-card recovery and physical-security decision |

## 1. Purpose and requirements

The installation displays a digital Advent Calendar through a building window. A Raspberry Pi runs the website locally and displays it in Chromium kiosk mode. The administrator can access the website and maintain the system remotely through Cloudflare without exposing inbound web or SSH ports to the public internet.

- Display operating period: 17:00–23:00 daily (Swiss local time).
- Raspberry Pi and services remain running continuously.
- Website and remote SSH access are restricted to authorised users.
- Calendar and window 4 pictures must be readable from outside.
- Maintain one source code version for GitHub Pages and Raspberry Pi.
- GitHub Pages builds automatically on pushes to main; Raspberry Pi updates are built on Windows and deployed remotely.
- Cloudflare access restrictions apply to the Pi endpoints, not automatically to GitHub Pages; verify Pages visibility separately.
- Retain at most three website backups.

## 2. Architecture

```mermaid
flowchart LR
    PC[Windows PC / VS Code] -->|Git commits and pushes| Git[Private GitHub repository]
    Git -->|Push to main| Actions[GitHub Actions]
    Actions -->|npm run build:github| Pages[GitHub Pages]
    PC -->|deploy.ps1 / npm run build:pi| Dist[Pi production dist folder]
    Dist -->|SCP over SSH| CF[Cloudflare Zero Trust]
    PC -->|HTTPS / SSH| CF
    PC -->|Direct Ethernet / SSH| Pi
    WiFi[Public Wi-Fi clients] -->|Direct SSH and ping blocked| FW[UFW firewall]
    CF -->|Outbound tunnel connection| Pi[Raspberry Pi 5]
    subgraph PiHost[Raspberry Pi OS Desktop]
      Pi --> SSH[OpenSSH]
      Pi --> Tunnel[cloudflared]
      Tunnel --> Web[Nginx Docker container]
      SSH --> Files[Website files]
      Files --> Web
      Web -->|localhost:8080| Browser[Chromium kiosk]
      Display[Resolution management script] --> Browser
    end
    Browser -->|HDMI / Full HD| TV[Hisense 55DM66D]
    Timer[Integrated display timer] --> TV
```

The browser on the Pi accesses the local website directly; it does not depend on Cloudflare or the internet for local rendering. Remote access and deployment do depend on network connectivity and Cloudflare authentication. The display timer operates independently of the Pi.

## 3. Hardware and software inventory

| Component | Configuration |
|---|---|
| Computer | Raspberry Pi 5, approximately 8 GiB RAM; second Pi tested as cold standby |
| Storage | microSD; approximately 58 GiB filesystem observed |
| Operating system | Raspberry Pi OS Desktop, Debian 13 Trixie, ARM64 |
| Desktop compositor | labwc / Wayland |
| Display | Hisense 55DM66D, 55-inch digital signage display |
| TV input | HDMI2 (physical TV input) |
| Display mode | 1920 × 1080 at 60 Hz, scale 1 |
| Web server | nginx:stable-alpine in Docker |
| Frontend | React 19, TypeScript, Vite 6, Tailwind CSS 4 |
| Development | Windows, Visual Studio Code, Node.js/npm, Git/GitHub |
| Remote connectivity | Cloudflare Tunnel and Access, OpenSSH |
| Hostname | advent-pi |
| Linux account | adventadmin |

Exact installed versions can be recorded using:

```bash
cat /etc/os-release
uname -a
sudo docker version
docker compose version
chromium --version
cloudflared --version
```

## 4. Raspberry Pi installation and security

### 4.1 Initial setup

Use Raspberry Pi Imager to install Raspberry Pi OS with Desktop on the microSD card. Configure hostname `advent-pi`, account `adventadmin`, network connectivity and SSH. Use a strong password. Keep physical access available during initial configuration.

```bash
sudo apt update
sudo apt upgrade -y
sudo apt install openssh-server ufw unattended-upgrades -y
sudo systemctl enable --now ssh
sudo dpkg-reconfigure unattended-upgrades
sudo timedatectl set-timezone Europe/Zurich
timedatectl
```

### 4.2 SSH authentication

Generate a key on Windows if one does not already exist (do not overwrite an existing key):

```powershell
ssh-keygen -t ed25519
```

During initial local setup, install the public key on the Pi:

```powershell
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub | ssh adventadmin@advent-pi.local "umask 077; mkdir -p ~/.ssh; cat >> ~/.ssh/authorized_keys"
```

Test a new SSH connection before disabling password authentication. The private key remains on Windows. The Pi stores only the authorised public key.

Recommended effective SSH settings (verify existing configuration and included drop-ins before editing):

```text
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
```

```bash
sudo sshd -t
sudo sshd -T | grep -E 'pubkeyauthentication|passwordauthentication|kbdinteractiveauthentication|permitrootlogin'
sudo systemctl reload ssh
```

Keep the original SSH session open while testing a second session. Root login was explicitly disabled in `/etc/ssh/sshd_config.d/00-hardening.conf` using `PermitRootLogin no`. Effective public-key, password and keyboard-interactive settings were verified on 2 December 2026. Other drop-in contents were not captured.

### 4.3 Dedicated Ethernet maintenance network

The Pi uses `wlan0` for internet connectivity and Cloudflare, and `eth0` for direct emergency maintenance. No router or switch is needed for the direct cable connection.

| Setting | Raspberry Pi eth0 | Windows Ethernet adapter |
|---|---|---|
| IPv4 | 192.168.250.1 | 192.168.250.2 |
| Subnet mask | /24 | 255.255.255.0 |
| Gateway / DNS | None | None |
| IPv6 | Disabled | Not required |

The existing NetworkManager profile is `netplan-eth0`. Reproduction commands consistent with the verified configuration (run with a working recovery path):

```bash
sudo nmcli connection modify netplan-eth0 ipv4.method manual ipv4.addresses 192.168.250.1/24 ipv4.gateway "" ipv4.dns "" ipv4.never-default yes ipv6.method disabled
sudo nmcli connection up netplan-eth0
sudo netplan get ethernets
ip -br addr show eth0
```

The configuration was verified in Netplan and survived the reboot acceptance test. On Windows use Win+R → `ncpa.cpl` → Ethernet adapter properties → IPv4 properties; enter the address and mask above, leaving gateway and DNS empty. Restore DHCP afterwards if that adapter is needed on another network. Avoid overlapping subnets.

```powershell
ping 192.168.250.1
ssh adventadmin@192.168.250.1
```

### 4.4 UFW firewall – final configuration

Keep both authorised SSH sessions open when changing rules. Add the Ethernet exception before deleting the old unrestricted rule. Cloudflare reaches SSH through localhost and uses an outbound tunnel; no inbound Wi-Fi SSH exception is required.

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw default deny routed
sudo ufw allow in on eth0 from 192.168.250.2 to any port 22 proto tcp
sudo ufw delete allow 22/tcp
sudo ufw status verbose
```

The delete command applies when the previous unrestricted rule exists. UFW is active, logging is low, and the only displayed user allow rule is TCP 22 on eth0 from 192.168.250.2. No unrestricted IPv4 or IPv6 SSH rule remains. Do not expose ports 22 or 8080 through the router. On a fresh installation enable UFW only after confirming the recovery path and required rules.

### 4.5 Block incoming Wi-Fi ping (IPv4 and IPv6)

Back up the files before editing (do not overwrite the original backups on subsequent changes):

```bash
sudo cp /etc/ufw/before.rules /etc/ufw/before.rules.bak
sudo cp /etc/ufw/before6.rules /etc/ufw/before6.rules.bak
```

In `/etc/ufw/before.rules`, insert the DROP rule immediately before the existing general echo-request ACCEPT rule:

```text
-A ufw-before-input -i wlan0 -p icmp --icmp-type echo-request -j DROP
-A ufw-before-input -p icmp --icmp-type echo-request -j ACCEPT
```

In `/etc/ufw/before6.rules` use the corresponding ordering:

```text
-A ufw6-before-input -i wlan0 -p icmpv6 --icmpv6-type echo-request -j DROP
-A ufw6-before-input -p icmpv6 --icmpv6-type echo-request -j ACCEPT
```

Preserve essential ICMP rules, including IPv6 neighbour discovery. Validate and reload:

```bash
sudo iptables-restore --test /etc/ufw/before.rules
sudo ip6tables-restore --test /etc/ufw/before6.rules
sudo ufw reload
sudo iptables -L ufw-before-input -n -v
sudo ip6tables -L ufw6-before-input -n -v
```

Both rules were observed active; IPv4 DROP counter increased and Windows ping timed out. IPv6 DROP rule was installed but a separate IPv6 ping test was not documented. These rules are not shown by `ufw status`. Existing connection-tracking accept rules precede these rules; the observed test confirms blocking of new IPv4 echo requests. The Pi remains discoverable through ARP or IPv6 neighbour discovery.

Recovery if needed, using the original backups:

```bash
sudo cp /etc/ufw/before.rules.bak /etc/ufw/before.rules
sudo cp /etc/ufw/before6.rules.bak /etc/ufw/before6.rules
sudo ufw reload
```

### 4.6 Disable unnecessary services

Reverse systemd dependencies were reviewed and no NFS mounts were present. Avahi and RPCBind were disabled, not uninstalled:

```bash
sudo systemctl disable --now avahi-daemon.service avahi-daemon.socket
findmnt -t nfs,nfs4
sudo systemctl disable --now rpcbind.socket rpcbind.service
systemctl is-active avahi-daemon.service avahi-daemon.socket rpcbind.service rpcbind.socket
systemctl is-enabled avahi-daemon.service avahi-daemon.socket rpcbind.service rpcbind.socket
sudo ss -tulnp
```

Expected: four inactive and four disabled results; no listeners on UDP 5353 or TCP/UDP 111. If a socket remains active, stop it and its service explicitly. `advent-pi.local` discovery is no longer expected to work; use the static Ethernet address or Cloudflare alias. Dependency checks do not prove absence of runtime consumers; the application was tested successfully after disabling both services.

Recovery if required:

```bash
sudo systemctl enable --now avahi-daemon.service avahi-daemon.socket
sudo systemctl enable --now rpcbind.service rpcbind.socket
```

### 4.7 Verified network exposure

| Service | Binding / port | Status |
|---|---|---|
| SSH | All IPv4/IPv6 interfaces, TCP 22 | UFW restricts direct access to maintenance PC |
| Nginx Docker proxy | 127.0.0.1:8080 | Local only |
| Cloudflared metrics | 127.0.0.1:20241 (observed) | Local only |
| Containerd | 127.0.0.1, dynamic TCP port | Local only |
| Cloudflared tunnel | Dynamic UDP sockets | Operational; no inbound allow rule needed |
| Avahi / RPCBind | 5353 / 111 | No listeners observed |

The administrator confirmed final public Wi-Fi connectivity and reboot acceptance. No live external port scan or independent IPv6 ping test was performed.

## 5. Development repository and build process

Repository folder: `Badenhackt2026-ABB-Adventsfenster`.

Typical source layout (inspect the repository for the complete tree):

```text
Badenhackt2026-ABB-Adventsfenster/
├── src/
│   └── App.tsx
├── public/                  # Static assets
│   └── img/
├── .github/
│   └── workflows/
│       └── jekyll-gh-pages.yml
├── package.json
├── package-lock.json        # If present
├── vite.config.ts
├── deploy.ps1
└── dist/                    # Generated production output
```

| Item | Purpose |
|---|---|
| App.tsx | React UI, calendar doors, picture display and Santa animation |
| CSS / Tailwind classes | Layout, colours, sizing and animations |
| package.json | Dependencies and npm scripts |
| vite.config.ts | Vite build configuration |
| dist/ | Browser-ready HTML, JavaScript, CSS and static images |
| deploy.ps1 | Windows deployment automation |

### 5.1 Environment-specific Vite configuration

The previous fixed GitHub Pages base `/Adventsfenster/` caused asset 404 errors on the Pi. The fixed root base `/` solved the Pi problem but was unsuitable for GitHub Pages. The common source now selects the base using the Vite build mode. In `vite.config.ts`, retain the existing plugins and other settings and use:

```ts
base: mode === 'github' ? '/Adventsfenster/' : '/',
```

| Target | Mode | Base path |
|---|---|---|
| Local development | development | `/` |
| Raspberry Pi | production | `/` |
| GitHub Pages | github | `/Adventsfenster/` |

### 5.2 npm scripts

The updated `package.json` scripts section (other dependencies unchanged):

```json
"scripts": {
  "dev": "vite --port=3000 --host=0.0.0.0",
  "build": "vite build",
  "build:pi": "vite build --mode production",
  "build:github": "vite build --mode github",
  "preview": "vite preview",
  "clean": "rm -rf dist",
  "lint": "tsc --noEmit"
}
```

The original `build` remains compatible with the Pi. On Windows:

```powershell
npm.cmd ci       # When a valid package-lock.json exists
npm.cmd run dev  # Local development
npm.cmd run build:pi
npm.cmd run preview
```

Use `npm.cmd install` instead of `ci` if no lockfile exists. The `.cmd` form avoids the PowerShell npm.ps1 execution-policy issue. Node.js is not needed on the Pi to serve the built website. Both build commands overwrite `dist`; do not transfer a GitHub build to the Pi.

### 5.3 Static image paths

The inspected `src/App.tsx` already uses Vite's base URL. No image-path changes were needed:

```tsx
const base = import.meta.env.BASE_URL;
const images = [
  `${base}img/image1.png`,
  `${base}img/image2.png`,
  `${base}img/image3.png`,
  `${base}img/image4.png`,
  `${base}img/image5.png`,
];
```

The start page uses `backgroundImage: ` followed by the template literal below:

```tsx
backgroundImage: `url("${import.meta.env.BASE_URL}img/start-bg.png")`,
```

Keep images in `public/img/`. Avoid hard-coded root-relative image URLs in React. Santa and reindeer are emojis and do not require image paths. The inspected application opens door 4, cycles through five pictures, and uses a 5-second start page, 5-second calendar view, 1.5-second opening animation and 20-second picture display (approximately 31.5 seconds per automatic cycle). Some comments in the source are outdated.

### 5.4 GitHub Actions CI/CD

Workflow: `.github/workflows/jekyll-gh-pages.yml`. The only required workflow change was replacing `npm run build` with `npm run build:github`. The following is the supplied workflow with that change applied; the final repository file was not independently fetched.

```yaml
name: Deploy Vite App to GitHub Pages

on:
  push:
    branches: ["main"]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: "pages"
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Setup Node
        uses: actions/setup-node@v4
        with:
          node-version: 20
          #cache: 'npm'

      - name: Install dependencies
        run: npm install

      - name: Build
        run: npm run build:github
        env:
          GEMINI_API_KEY: ${{ secrets.GEMINI_API_KEY }}

      - name: Setup Pages
        uses: actions/configure-pages@v5

      - name: Upload artifact
        uses: actions/upload-pages-artifact@v3
        with:
          path: './dist'

  deploy:
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    runs-on: ubuntu-latest
    needs: build
    steps:
      - name: Deploy to GitHub Pages
        id: deployment
        uses: actions/deploy-pages@v5
```

The build job checks out the source, installs Node.js 20 and dependencies, builds the GitHub-specific assets and uploads `dist` as a Pages artifact. The deploy job publishes that artifact after a successful build. The workflow runs on pushes to `main` or manually via workflow dispatch. Configure GitHub Pages to use GitHub Actions as its source.

To verify: open the repository → Actions → latest workflow run; both `build` and `deploy` must be successful. Open Settings → Pages → Visit site and test the published calendar. GitHub deployment does not automatically update the Raspberry Pi.

**Deferred security review:** the workflow still supplies `GEMINI_API_KEY` and the Vite configuration defines `process.env.GEMINI_API_KEY`. `App.tsx` does not use Gemini, but other source files have not been checked. A secret referenced by client-side code may become public in the bundle. Review all source files, remove unused Gemini configuration and rotate any exposed key. Until reviewed, avoid supplying a real secret to the frontend build. This review was postponed at the administrator's request.

### 5.5 Local build verification

```powershell
npm.cmd run build:github
Get-Content dist/index.html
npm.cmd run preview -- --mode github
```

Open `http://localhost:4173/Adventsfenster/` (use the actual preview port). Verify background, all 24 doors, Santa/reindeer, automatic opening of door 4, all five images and loop restart. Stop preview with Ctrl+C before the next build.

```powershell
npm.cmd run build:pi
Get-Content dist/index.html
npm.cmd run preview
```

Open `http://localhost:4173/`. Expected asset prefixes: `/Adventsfenster/assets/` for GitHub and `/assets/` for Pi. The administrator confirmed the local GitHub preview and both published deployment targets worked on 26 November 2026.

Observed output:

```text
dist/
├── index.html
├── assets/
│   ├── index-<hash>.js
│   └── index-<hash>.css
└── img/
    ├── image1.png ... image5.png
    └── start-bg.png
```

Hashed asset filenames change with content. Do not hard-code them. Keep source files and deployment scripts under version control; do not commit secrets or generated dependencies.

## 6. Raspberry Pi application files

```text
/opt/advent-calendar/
├── compose.yaml
├── compose.yaml.backup       # Original configuration backup, if retained
├── site/                     # Live production website
│   ├── index.html
│   ├── assets/
│   └── img/
├── releases/
│   └── dist/                 # Staging directory for uploads
├── site-backup-YYYYMMDD-HHMMSS/  # Up to three backups
└── scripts/
    ├── status.sh
    └── display.sh
```

The live site remains a normal directory, not a symbolic link. The proposed versioned-release architecture and automatic rollback were deliberately not implemented. An unused `nginx.conf` may remain from the earlier experiment; it is not needed by the original Compose configuration.

For a fresh installation:

```bash
sudo mkdir -p /opt/advent-calendar/{site,releases,scripts}
sudo chown -R adventadmin:adventadmin /opt/advent-calendar
chmod 755 /opt/advent-calendar /opt/advent-calendar/site
```

## 7. Docker and Nginx

```bash
sudo apt install docker.io docker-compose -y
sudo systemctl enable --now docker
sudo docker run --rm hello-world
docker compose version
```

If the distribution no longer provides the Compose v2 command with these packages, install the appropriate Compose plugin for that distribution.

`/opt/advent-calendar/compose.yaml` (working original configuration):

```yaml
services:
  advent-web:
    image: nginx:stable-alpine
    container_name: advent-calendar
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:80"
    volumes:
      - ./site:/usr/share/nginx/html:ro
    read_only: true
    tmpfs:
      - /var/cache/nginx
      - /var/run
      - /tmp
    security_opt:
      - no-new-privileges:true
```

```bash
cd /opt/advent-calendar
sudo docker compose config
sudo docker compose up -d
sudo docker ps
curl -I http://localhost:8080
```

Expected HTTP status: `200 OK` once the site is populated. Nginx serves static files. The container's port 80 maps to the Pi's loopback port 8080. Docker administration requires sudo in this installation; do not grant Docker group membership merely to avoid typing sudo, as that grants root-equivalent privileges.

## 8. Cloudflare Zero Trust

| Hostname | Origin | Purpose |
|---|---|---|
| advent.abbtsif.ch | http://localhost:8080 | Private website preview |
| ssh-advent.abbtsif.ch | ssh://localhost:22 | Remote SSH |

### 8.1 Tunnel setup

In the Cloudflare Zero Trust dashboard, create a remotely managed Cloudflared tunnel. Select Debian/Linux ARM64 and use the generated installation commands on the Pi. Install the connector as a service using the dashboard-provided token. Never store the actual token in this document.

```bash
sudo cloudflared service install <TUNNEL_TOKEN>
systemctl is-active cloudflared
sudo journalctl -u cloudflared -n 50 --no-pager
```

The placeholder must be replaced with the secret supplied by Cloudflare. Do not run the installation command again on a working connector. Confirm the tunnel is Healthy in the dashboard.

Add the two published application routes shown above. Configure self-hosted Access applications for both hostnames, with Allow policies restricted to the authorised administrator identity and an appropriate login method. Verify unauthorised users cannot reach either service. The website Access application was verified on 2 December 2026: entire `advent.abbtsif.ch` hostname, one Allow policy named `Cedric`, one individual email identity, 24-hour session duration, no Bypass policy shown and browser rendering disabled. The administrator also confirmed the SSH Access policy is correct. The shared policy is used by seven applications; avoid changing it globally without reviewing the impact. MFA and the exact identity provider were not independently verified. GitHub Pages visibility remains a separate matter.

### 8.2 Windows SSH client

Install cloudflared on Windows and ensure it is on PATH. A representative OpenSSH configuration in `%USERPROFILE%\.ssh\config` is:

```sshconfig
Host advent-remote
    HostName ssh-advent.abbtsif.ch
    User adventadmin
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    ProxyCommand cloudflared access ssh --hostname %h
```

Adjust the executable and key paths to match the actual Windows installation. The alias `advent-remote` is confirmed working; the exact client configuration was not captured.

```powershell
ssh advent-remote
```

Cloudflare Access authenticates the user before forwarding the SSH connection; OpenSSH then authenticates the user with the private key. Browser-based SSH was considered but the chosen workflow is Windows OpenSSH with the local private key. Access from another PC requires separate authorised key provisioning and Access authentication.

## 9. Chromium kiosk and desktop startup

Enable desktop autologin using `sudo raspi-config` (System Options / Boot or Auto Login; menu labels vary). Confirm graphical startup:

```bash
systemctl get-default
pgrep -a labwc
```

Expected target: `graphical.target`. Autologin is a deliberate physical-security trade-off for unattended operation. Protect access to the Pi, keyboard and USB ports. On 2 December 2026 the administrator explicitly accepted the existing `adventadmin` desktop autologin because the installation is accessible only to a restricted group of people. Exiting Chromium (e.g. Alt+F4 with a keyboard) does not require authentication and may expose the administrator desktop. A separate unprivileged kiosk account, shortcut restrictions and automatic Chromium restart were considered but deliberately deferred. Kiosk mode is not a security boundary.

The working autostart file is `~/.config/labwc/autostart`:

```sh
/opt/advent-calendar/scripts/display.sh >> /tmp/display.log 2>&1 &
chromium --kiosk --no-first-run --no-default-browser-check --password-store=basic http://localhost:8080 &
```

The password-store flag avoids the login keyring prompt in this dedicated kiosk. Do not use this browser profile for personal credentials. The ampersands allow background execution. Do not replace the existing autostart file without preserving other necessary desktop commands.

Install the emoji font used to improve Santa and reindeer rendering:

```bash
sudo apt install fonts-noto-color-emoji -y
fc-cache -f
```

Santa and the sleigh use emoji glyphs in React, not the calendar PNG images. Their positioning was adjusted in App.tsx; the final exact CSS values were not captured. Use the current Git repository as the source of truth.

## 10. Hisense display and schedule

The integrated timer on the Hisense 55DM66D is the chosen power-management solution. Configure the display itself for daily startup at 17:00 and shutdown at 23:00, with HDMI2 as the startup source. Verify the display's clock, time zone and recurrence. The exact saved menu values were not exported.

The display's preferred mode is 3840 × 2160 at 30 Hz. This made the calendar too small. Full HD at 60 Hz was visually tested and both the calendar and window 4 pictures looked correct without further CSS changes.

HDMI-CEC was investigated: `/dev/cec0` detected the TV and successfully queried its power state, but standby and wake commands did not reliably control power. No CEC timers are required. Do not confuse the TV's physical HDMI2 input with Linux output or CEC interface numbering.

## 11. Automatic resolution management

The TV can renegotiate 4K when it wakes. Linux output names HDMI-A-1 and HDMI-A-2 were both observed during the project. The script detects the connected HDMI output and restores Full HD every ten seconds if needed.

`/opt/advent-calendar/scripts/display.sh` (final working script):

```sh
#!/bin/sh

while true
do
    OUTPUT=$(wlr-randr)
    HDMI=$(echo "$OUTPUT" | grep '^HDMI-A-' | head -n 1 | cut -d ' ' -f 1)
    CURRENT=$(echo "$OUTPUT" | grep '(.*current.*)')

    if [ -n "$HDMI" ] && [ -n "$CURRENT" ]; then
        case "$CURRENT" in
            *"1920x1080 px, 60.000000 Hz"*)
                ;;
            *)
                echo "$(date): Restoring Full HD on $HDMI"
                wlr-randr --output "$HDMI" --mode 1920x1080@60Hz
                ;;
        esac
    fi
    sleep 10
done
```

```bash
chmod +x /opt/advent-calendar/scripts/display.sh
sh -n /opt/advent-calendar/scripts/display.sh
```

The script starts from labwc autostart, inheriting the graphical session environment. The earlier Bash `[[ ... ]]` syntax failed when executed under `/bin/sh`; the final `case` statement fixes this. This implementation assumes one connected display, English `wlr-randr` output and the advertised 60 Hz mode. It does not guarantee recovery if the graphical session itself crashes.

Diagnostics:

```bash
wlr-randr
wlr-randr | grep current
pgrep -af display.sh
tail -n 30 /tmp/display.log
```

Manual recovery (choose the actual connected output from `wlr-randr`):

```bash
wlr-randr --output HDMI-A-1 --mode 1920x1080@60Hz
```

Use HDMI-A-2 instead if applicable. The log is temporary and is not a persistent audit trail.

## 12. Deployment and backup management

Normal workflow on Windows, from the repository root:

```powershell
.\deploy.ps1
```

The confirmed workflow uses the Pi-specific build (`npm.cmd run build:pi`), prepares the Pi staging directory, uploads dist using SCP, backs up the live site, copies new files and checks the HTTP response. Three backups remain after cleanup. The complete original PowerShell file was not available for inspection; the following is a **reconstruction for recovery**, not a verified byte-for-byte copy. Prefer the working repository script. Review and test this example before replacing it.

```powershell
$ErrorActionPreference = 'Stop'
$Remote = 'advent-remote'
Push-Location $PSScriptRoot
try {
    Write-Host 'Building Advent Calendar...'
    npm.cmd run build:pi
    if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
    if (!(Test-Path 'dist/index.html')) { throw 'Missing build output' }

    Write-Host 'Preparing Raspberry Pi...'
    ssh $Remote 'mkdir -p /opt/advent-calendar/releases && rm -rf /opt/advent-calendar/releases/dist'
    if ($LASTEXITCODE -ne 0) { throw 'Staging preparation failed' }

    Write-Host 'Transferring files...'
    scp -r dist "${Remote}:/opt/advent-calendar/releases/"
    if ($LASTEXITCODE -ne 0) { throw 'File transfer failed' }

    $DeployCommands = @'
set -eu
cd /opt/advent-calendar
test -s releases/dist/index.html
test -d site
BACKUP="site-backup-$(date +%Y%m%d-%H%M%S)"
test ! -e "$BACKUP"
cp -a site "$BACKUP"
find . -maxdepth 1 -type d -name 'site-backup-*' -printf '%f\n' | sort -r | tail -n +4 |
while IFS= read -r OLD_BACKUP; do
    rm -rf -- "./$OLD_BACKUP"
done
find releases/dist -type d -exec chmod 755 {} \;
find releases/dist -type f -exec chmod 644 {} \;
find site -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp -a releases/dist/. site/
chmod 755 site
curl -fsS --max-time 10 http://localhost:8080/ >/dev/null
echo 'Deployment completed successfully.'
'@
    # Encode as Base64 to preserve Linux line endings across PowerShell versions.
    $LinuxScript = ($DeployCommands -replace "`r", '') + "`n"
    $Encoded = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($LinuxScript))
    ssh $Remote "printf '%s' '$Encoded' | base64 -d | bash -se"
    if ($LASTEXITCODE -ne 0) { throw 'Remote deployment failed' }
    Write-Host 'Advent Calendar deployed successfully!'
    Write-Host 'https://advent.abbtsif.ch'
} finally {
    Pop-Location
}
```

The reconstructed example uses Base64 for reliable line-ending transport; the actual working script used carriage-return removal and `bash -se`. Do not paste Markdown fence markers into script files. Deploy only one version at a time. This deployment is not atomic; the website can briefly be unavailable, and failed deployment requires manual recovery. An HTTP 200 check does not validate every asset or browser animation. Chromium may need a reload to display the new version.

### 12.1 Verify backups

```bash
cd /opt/advent-calendar
ls -d site-backup-* | sort -r
find . -maxdepth 1 -type d -name 'site-backup-*' | wc -l
```

Expected count: three after at least three successful backup creations. Backups are sorted by timestamp in the directory name, not file modification time. Local backups protect against bad deployments, not microSD failure; maintain a separate repository and offline configuration backup.

### 12.2 Manual rollback

Identify a known-good backup and replace the example name below. Preserve the existing live directory contents separately before clearing them. Do not move or replace the live `site` directory itself because Docker bind-mounts that directory.

```bash
cd /opt/advent-calendar
BACKUP=site-backup-YYYYMMDD-HHMMSS
# Verify before continuing:
ls -l "$BACKUP/index.html"
```

Only if the file exists and the backup is correct:

```bash
cp -a site "recovery-$(date +%Y%m%d-%H%M%S)"
find site -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp -a "$BACKUP"/. site/
find site -type d -exec chmod 755 {} \;
find site -type f -exec chmod 644 {} \;
curl -I http://localhost:8080
```

Reload Chromium and verify the website through Cloudflare. Recovery directories are not automatically removed by the three-backup cleanup; remove them manually when no longer needed.

## 13. Remote monitoring

`/opt/advent-calendar/scripts/status.sh` (script used in the successful monitoring test):

```bash
#!/bin/bash
echo '===================================='
echo ' ADVENT CALENDAR - SYSTEM STATUS'
echo '===================================='
echo
echo '1. Raspberry Pi'
echo "Uptime: $(uptime -p)"
echo 'CPU temperature:'
vcgencmd measure_temp
echo
echo '2. Docker / Nginx'
if systemctl is-active --quiet docker; then
    echo 'Docker service: RUNNING'
else
    echo 'Docker service: NOT RUNNING'
fi
if [ "$(sudo docker inspect -f '{{.State.Running}}' advent-calendar 2>/dev/null)" = 'true' ]; then
    echo 'Nginx container: RUNNING'
else
    echo 'Nginx container: NOT RUNNING'
fi
echo
echo '3. Advent Calendar Website'
HTTP_CODE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://localhost:8080/)
if [ "$HTTP_CODE" = '200' ]; then
    echo 'Website: OK (HTTP 200)'
else
    echo "Website: ERROR (HTTP $HTTP_CODE)"
fi
echo
echo '4. Chromium Kiosk'
if pgrep -f 'chromium.*--kiosk' >/dev/null; then
    echo 'Chromium kiosk: RUNNING'
else
    echo 'Chromium kiosk: NOT RUNNING'
fi
echo
echo '5. Cloudflare Tunnel'
if systemctl is-active --quiet cloudflared; then
    echo 'Cloudflare Tunnel: RUNNING'
else
    echo 'Cloudflare Tunnel: NOT RUNNING'
fi
echo
echo '6. Resources'
free -h
df -h /opt/advent-calendar
echo '===================================='
```

```bash
chmod +x /opt/advent-calendar/scripts/status.sh
```

From Windows:

```powershell
ssh advent-remote /opt/advent-calendar/scripts/status.sh
```

The remote test succeeded without a sudo prompt. If permissions change, a failed Docker inspect can be reported as NOT RUNNING even when the container is healthy; verify with an interactive sudo command. The script checks process/service presence, not end-to-end tunnel health or actual TV output.

Observed baseline: CPU 58.7°C, 1.4 GiB RAM used of 7.9 GiB, 15% disk used, HTTP 200 and all monitored services running. On 2 December 2026 after service hardening: CPU 60.4°C, 1.3 GiB RAM used of 7.9 GiB, 16% disk used, HTTP 200 and all monitored services running. These are historical readings, not guaranteed operating values.

## 14. Troubleshooting reference

| Symptom | Diagnostic / resolution |
|---|---|
| Nginx 403 Forbidden | Check directory permissions 755 and file permissions 644 under site. |
| White page / JS or CSS 404 | Check the target-specific build and base path; rebuild and redeploy; inspect browser console and network requests. |
| GitHub Actions build failed | Open Actions → build → failed step; verify package scripts, dependencies and workflow command. |
| GitHub Pages deploy failed | Inspect deploy job logs and Pages source/permissions; confirm build artifact exists. |
| Pictures missing on GitHub | Verify public/img files and import.meta.env.BASE_URL; check case-sensitive filenames and actual Pages URL. |
| Docker permission denied | Use `sudo docker compose ...`. |
| SSH alias not found | Check Windows `.ssh/config`, filename and Host alias; run `ssh -G advent-remote`. |
| SSH public key denied | Verify correct username, key, authorised_keys permissions and effective sshd configuration. |
| Ethernet SSH timeout | Check cable, static IPs, `ip -br addr show eth0`, Windows `Test-NetConnection 192.168.250.1 -Port 22` and UFW logs. Do not reopen Wi-Fi SSH. |
| Wi-Fi ping times out | Expected after hardening; use Ethernet or Cloudflare for health checks. |
| `.local` hostname fails | Expected after Avahi is disabled; use static Ethernet IP or Cloudflare alias. |
| Deployment `$'\\r'` errors | Windows CRLF transported into Linux Bash; normalise line endings. |
| PowerShell error at triple backticks | Remove Markdown fences from deploy.ps1. |
| Deployment claims success despite errors | Check native command exit codes and use `bash -se`. |
| Santa/reindeer rendering differs | Install Noto Color Emoji; check React positioning and layering. |
| Keyring authentication popup | Verify kiosk password-store flag and existing adventadmin autologin profile. |
| Calendar too small | Check current mode; restore 1920x1080 at 60 Hz. |
| `[[ : not found` / `[[: not found` | Use the POSIX shell version of display.sh. |
| Resolution script fails | Inspect `/tmp/display.log`, process, current output and graphical environment. |
| TV does not wake via CEC | Use integrated Hisense timer, not the unsuccessful CEC approach. |
| Cloudflare inaccessible | Check network, Access policy, tunnel health and cloudflared logs. |
| Website OK but TV blank | Check display power, HDMI input, cable, desktop session and Chromium. |

Useful commands:

```bash
sudo docker logs --tail 50 advent-calendar
sudo systemctl status docker cloudflared ssh
sudo journalctl -u cloudflared -n 50 --no-pager
sudo ufw status verbose
curl -I http://localhost:8080
wlr-randr
pgrep -af chromium
pgrep -af display.sh
```

## 15. Operations and recovery

### Daily operation

The Hisense timer switches the display on and off. The Pi remains running. Check the remote status and website as needed. Physical display verification remains necessary; remote screenshots have not been implemented.

### Updating the website

1. Create a Git branch if appropriate; edit and test locally with `npm.cmd run dev`.
2. Test the GitHub-specific build and preview if changing paths or build configuration.
3. Commit and push source changes using GitHub Desktop; merge into main after validation. Do not commit generated dist, node_modules, secrets or private keys.
4. Verify both GitHub Actions jobs and the published Pages website.
5. Run `./deploy.ps1` in PowerShell from the same source revision. The script builds the Pi version before transfer.
6. Verify HTTPS preview, local HTTP status and kiosk content.
7. Confirm backup count and reload kiosk if required. Record the deployed commit for troubleshooting. No manual base-path changes are necessary.

### Restarting services

```bash
cd /opt/advent-calendar
sudo docker compose up -d
sudo systemctl restart cloudflared
sudo reboot
```

These are separate recovery options, not a routine sequence. Restarting cloudflared or rebooting interrupts remote access temporarily. Avoid doing so without a recovery path.

### Full-system SD card backup and cold standby

A complete SD card image was successfully created with Win32 Disk Imager on Windows and restored to another card. The administrator confirmed operation on two different Raspberry Pis. This backup predates the 2 December security hardening; refreshing it is explicitly deferred.

Procedure for the next backup:

1. Shut down the primary Pi cleanly (`sudo poweroff`), wait for shutdown, disconnect power and remove the microSD card.
2. Insert the card into the Windows reader. Cancel any Windows request to format Linux partitions.
3. Open Win32 Disk Imager; select the correct card drive letter and a new `.img` output path (e.g. `C:\backup\Advent-Pi-2026-12-02.img`). Check free disk space for the entire card.
4. Leave Read Only Allocated Partitions unchecked for a full-device image. Click Read (German UI: Lesen). Wait for success.
5. Safely remove the source card and return it to the primary Pi. Insert the spare card, select its correct drive letter and the saved image. The target must have at least the same actual capacity in bytes.
6. Click Write (German UI: Schreiben). **This overwrites the selected device.** Verify the drive letter carefully. Use Verify Only if available after writing.
7. Shut down the primary Pi before booting the cloned standby. Test local display, Ethernet SSH, Cloudflare SSH, website and firewall settings. Power off the standby afterwards and return the primary to service.

Keep the previous known-good image until the new image and spare card are tested. Store images securely: they contain Wi-Fi credentials, SSH host keys, authorised keys, tunnel credentials and other system data. Do not upload them to GitHub. The cloned Pi is a cold standby, not a concurrent replica: identical tunnel credentials, host keys and static maintenance IP can cause identity or routing conflicts if both run together. The tested backup provides a recovery path but does not yet contain the latest security settings.

### Recovering from microSD failure

Reinstall Raspberry Pi OS Desktop; restore SSH/security, Docker, Compose, desktop autologin, scripts and Cloudflare connector. Restore source from GitHub and deploy the built website. Recreate or securely reissue tunnel credentials through Cloudflare if needed. Test display resolution and timer. Preserve an offline backup of the configuration and a tested recovery key; do not store private keys in Git.

## 16. Final acceptance checklist

Confirmed during the project: website, deployment, three-backup retention, remote SSH, remote monitoring, kiosk startup, display timer and corrected resolution script. The administrator confirmed the reboot acceptance checklist, Cloudflare SSH policy and final public Wi-Fi tests on 2 December 2026. Additional specialised display scenarios below remain separate unless explicitly confirmed.

- [x] Local GitHub-specific preview passed all six functional checks.
- [x] Published GitHub Pages and Raspberry Pi deployments confirmed working by administrator.
- [x] Direct Ethernet SSH and ping successful; Cloudflare SSH successful.
- [x] Direct IPv4 Wi-Fi SSH and ping blocked (Windows Test-NetConnection).
- [x] IPv6 Wi-Fi echo-request DROP rule installed; independent IPv6 ping test not recorded.
- [x] SSH password and root login disabled; Avahi and RPCBind disabled.
- [x] Cloudflare website and SSH Access policies confirmed.
- [x] Reboot acceptance checklist passed, including kiosk startup and service inactivity.
- [x] Final public Wi-Fi connectivity tested successfully.
- [x] Original full SD card image restored and tested on second Pi.
- [ ] Refresh full SD card image with hardened configuration and retest standby (deferred by administrator).
- [ ] Review Gemini API key exposure and GitHub Pages visibility.
- [ ] Pi reboot while TV is on: Chromium and Full HD restored.
- [ ] TV off/on while Pi stays running: Full HD restored within the polling interval after the display becomes available.
- [ ] Scheduled TV shutdown and next startup: correct HDMI input and content.
- [ ] Pi reboot while TV is off: kiosk works after TV wakes.
- [ ] Website and SSH accessible while TV is off.
- [ ] Independently test denial using an unauthorised identity (policies reviewed; negative identity test not separately documented).
- [ ] Deployment and backup count verified after final content update.
- [ ] Calendar door 4 opens and all pictures display correctly.
- [ ] Check date, time zone and intended Advent opening date (4 December); verify application behaviour before and after that date.
- [ ] Manual rollback procedure tested with a known-good backup.
- [ ] Offline recovery configuration stored securely.

## 17. Optional improvements and limitations

- Remote screenshots to inspect actual graphical output; cannot prove physical TV power or visibility.
- Automatic Chromium recovery after crashes; not currently implemented. Separate restricted kiosk user and keyboard shortcut hardening deliberately deferred due to restricted physical access.
- Automatic alerts and historical monitoring; current status check is on demand only.
- Atomic deployments and automatic rollback; deliberately deferred in favour of simple three-backup retention.
- Persistent display profiles (e.g. Kanshi) if the current resolution script proves unreliable.
- Pin and periodically review the Nginx image version for reproducible rebuilds.
- Separate backup media and documented recovery testing.

## 18. Quick reference

| Task | Command / location |
|---|---|
| GitHub build | Windows: `npm.cmd run build:github` |
| Pi build | Windows: `npm.cmd run build:pi` |
| GitHub deployment | Push to main; verify Actions and Settings → Pages |
| Deploy website | Windows: `./deploy.ps1` |
| Remote shell | Windows: `ssh advent-remote` |
| Local emergency shell | Windows: `ssh adventadmin@192.168.250.1` (direct Ethernet) |
| Firewall verification | `sudo ufw status verbose` plus IPv4/IPv6 before-input chains |
| Disabled services | `systemctl is-active avahi-daemon.service avahi-daemon.socket rpcbind.service rpcbind.socket` |
| Remote status | Windows: `ssh advent-remote /opt/advent-calendar/scripts/status.sh` |
| Website preview | https://advent.abbtsif.ch |
| Local website | http://localhost:8080 |
| Live files | `/opt/advent-calendar/site` |
| Compose configuration | `/opt/advent-calendar/compose.yaml` |
| Kiosk startup | `~/.config/labwc/autostart` |
| Display log | `/tmp/display.log` |
| Current resolution | `wlr-randr` |
| TV schedule | Hisense integrated timer, 17:00–23:00 |

## 19. References and source of truth

This document is based on the project conversation and observed command outputs through 2 December 2026. Version 1.2 incorporates administrator confirmations and screenshots of network settings, firewall rules, SSH settings, service listeners, monitoring and Cloudflare website policy. Version 1.1 also uses the supplied package.json, jekyll-gh-pages.yml and App.tsx, the agreed configuration changes and the administrator’s successful deployment tests. The actual Git repository, Raspberry Pi configuration and Cloudflare dashboard take precedence over reconstructed examples.

Useful upstream documentation (reference links, not independently revalidated for this edition):

- Raspberry Pi: https://www.raspberrypi.com/documentation/
- Docker Compose: https://docs.docker.com/compose/
- Nginx: https://nginx.org/en/docs/
- Vite: https://vite.dev/guide/
- GitHub Actions: https://docs.github.com/en/actions
- GitHub Pages: https://docs.github.com/en/pages
- Cloudflare Tunnel: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/
- Hisense DM66 series manual: https://www.hisense-b2b.com/en/Attachment/DownloadFile?downloadId=1040

