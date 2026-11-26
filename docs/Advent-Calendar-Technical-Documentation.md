# Advent Calendar – ABB Technikerschule

## Technical documentation

| Field | Value |
|---|---|
| Version | 1.0 |
| Date | 26 November 2026 |
| System | Advent digital window |
| Status | Working configuration; final unattended acceptance tests recommended |
| Audience | System administrator / project maintainer |

> This document reconstructs the installation from the project discussions and successful tests. It is not a live audit of the Raspberry Pi or repository. Where exact configuration files were not available, examples are explicitly identified. Never commit credentials, private keys or tunnel tokens.

## 1. Purpose and requirements

The installation displays a digital Advent Calendar through a building window. A Raspberry Pi runs the website locally and displays it in Chromium kiosk mode. The administrator can access the website and maintain the system remotely through Cloudflare without exposing inbound web or SSH ports to the public internet.

- Display operating period: 17:00–23:00 daily (Swiss local time).
- Raspberry Pi and services remain running continuously.
- Website and remote SSH access are restricted to authorised users.
- Calendar and window 4 pictures must be readable from outside.
- Website updates are built on Windows and deployed remotely.
- Retain at most three website backups.

## 2. Architecture

```mermaid
flowchart LR
    PC[Windows PC / VS Code] -->|Git commits and pushes| Git[Private GitHub repository]
    PC -->|npm build| Dist[Production dist folder]
    Dist -->|SCP over SSH| CF[Cloudflare Zero Trust]
    PC -->|HTTPS / SSH| CF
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
| Computer | Raspberry Pi 5, approximately 8 GiB RAM |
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

Keep the original SSH session open while testing a second session. The exact current SSH drop-in file was not captured.

### 4.3 Firewall

The installation previously allowed SSH on TCP 22 from any source at the Pi firewall because the local administrator IP changes. No router port forwarding is required. Verify the current rules:

```bash
sudo ufw status verbose
```

Initial configuration, if rebuilding:

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 22/tcp
sudo ufw enable
```

Restrict direct LAN SSH further if practical, after testing Cloudflare SSH and preserving a recovery path. Do not expose TCP 8080 or 22 through the internet router. Docker publishes the web port only on loopback.

## 5. Development repository and build process

Repository folder: `Badenhackt2026-ABB-Adventsfenster`.

Typical source layout (inspect the repository for the complete tree):

```text
Badenhackt2026-ABB-Adventsfenster/
├── src/
│   └── App.tsx
├── public/                  # Static assets, if using Vite's default layout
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

The Vite configuration uses `base: '/'` for the dedicated web hostname. The former GitHub Pages base `/Adventsfenster/` caused asset 404 errors on the Pi. Preserve other Vite settings when changing the base.

```powershell
npm.cmd ci       # When a valid package-lock.json exists
npm.cmd run dev  # Local development
npm.cmd run build
npm.cmd run preview
```

Use `npm.cmd install` instead of `ci` if no lockfile exists. The `.cmd` form avoids the PowerShell npm.ps1 execution-policy issue. The build transforms TypeScript/React into optimised browser assets; it does not install a server on the Pi. Node.js is not needed on the Pi to serve the built website.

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

Add the two published application routes shown above. Configure self-hosted Access applications for both hostnames, with Allow policies restricted to the authorised administrator identity and an appropriate login method. Verify unauthorised users cannot reach either service. Exact policy names, identity provider and session durations were not captured; inspect the dashboard rather than assuming these settings.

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

Expected target: `graphical.target`. Autologin is a deliberate physical-security trade-off for unattended operation. Protect access to the Pi, keyboard and USB ports.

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

The confirmed workflow builds the site, prepares the Pi staging directory, uploads dist using SCP, backs up the live site, copies new files and checks the HTTP response. Three backups remain after cleanup. The complete original PowerShell file was not available for inspection; the following is a **reconstruction for recovery**, not a verified byte-for-byte copy. Prefer the working repository script. Review and test this example before replacing it.

```powershell
$ErrorActionPreference = 'Stop'
$Remote = 'advent-remote'
Push-Location $PSScriptRoot
try {
    Write-Host 'Building Advent Calendar...'
    npm.cmd run build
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

Observed baseline: CPU 58.7°C, 1.4 GiB RAM used of 7.9 GiB, 15% disk used, HTTP 200 and all monitored services running. These are historical readings, not guaranteed operating values.

## 14. Troubleshooting reference

| Symptom | Diagnostic / resolution |
|---|---|
| Nginx 403 Forbidden | Check directory permissions 755 and file permissions 644 under site. |
| White page / JS or CSS 404 | Verify Vite base `/`, rebuild, redeploy; inspect browser console and network requests. |
| Docker permission denied | Use `sudo docker compose ...`. |
| SSH alias not found | Check Windows `.ssh/config`, filename and Host alias; run `ssh -G advent-remote`. |
| SSH public key denied | Verify correct username, key, authorised_keys permissions and effective sshd configuration. |
| Deployment `$'\\r'` errors | Windows CRLF transported into Linux Bash; normalise line endings. |
| PowerShell error at triple backticks | Remove Markdown fences from deploy.ps1. |
| Deployment claims success despite errors | Check native command exit codes and use `bash -se`. |
| Santa/reindeer rendering differs | Install Noto Color Emoji; check React positioning and layering. |
| Keyring authentication popup | Verify kiosk password-store flag and dedicated autologin profile. |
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

1. Create a Git branch if appropriate; edit and test locally.
2. Commit and push changes to the private repository; merge after validation.
3. Run `./deploy.ps1` in PowerShell from the intended source version.
4. Verify HTTPS preview, local HTTP status and kiosk content.
5. Confirm backup count and reload kiosk if required.

### Restarting services

```bash
cd /opt/advent-calendar
sudo docker compose up -d
sudo systemctl restart cloudflared
sudo reboot
```

These are separate recovery options, not a routine sequence. Restarting cloudflared or rebooting interrupts remote access temporarily. Avoid doing so without a recovery path.

### Recovering from microSD failure

Reinstall Raspberry Pi OS Desktop; restore SSH/security, Docker, Compose, desktop autologin, scripts and Cloudflare connector. Restore source from GitHub and deploy the built website. Recreate or securely reissue tunnel credentials through Cloudflare if needed. Test display resolution and timer. Preserve an offline backup of the configuration and a tested recovery key; do not store private keys in Git.

## 16. Final acceptance checklist

Confirmed during the project: website, deployment, three-backup retention, remote SSH, remote monitoring, kiosk startup, display timer and corrected resolution script. The following combined scenarios should still be verified before unattended operation:

- [ ] Pi reboot while TV is on: Chromium and Full HD restored.
- [ ] TV off/on while Pi stays running: Full HD restored within the polling interval after the display becomes available.
- [ ] Scheduled TV shutdown and next startup: correct HDMI input and content.
- [ ] Pi reboot while TV is off: kiosk works after TV wakes.
- [ ] Website and SSH accessible while TV is off.
- [ ] Unauthorised Cloudflare users denied access.
- [ ] Deployment and backup count verified after final content update.
- [ ] Calendar door 4 opens and all pictures display correctly.
- [ ] Check date, time zone and intended Advent opening date (4 December); verify application behaviour before and after that date.
- [ ] Manual rollback procedure tested with a known-good backup.
- [ ] Offline recovery configuration stored securely.

## 17. Optional improvements and limitations

- Remote screenshots to inspect actual graphical output; cannot prove physical TV power or visibility.
- Automatic Chromium recovery after crashes; not currently implemented.
- Automatic alerts and historical monitoring; current status check is on demand only.
- Atomic deployments and automatic rollback; deliberately deferred in favour of simple three-backup retention.
- Persistent display profiles (e.g. Kanshi) if the current resolution script proves unreliable.
- Pin and periodically review the Nginx image version for reproducible rebuilds.
- Separate backup media and documented recovery testing.

## 18. Quick reference

| Task | Command / location |
|---|---|
| Deploy website | Windows: `./deploy.ps1` |
| Remote shell | Windows: `ssh advent-remote` |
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

This document is based on the project conversation and observed command outputs through 26 November 2026. The actual Git repository, Raspberry Pi configuration and Cloudflare dashboard take precedence over reconstructed examples.

Useful upstream documentation (reference links, not independently revalidated for this edition):

- Raspberry Pi: https://www.raspberrypi.com/documentation/
- Docker Compose: https://docs.docker.com/compose/
- Nginx: https://nginx.org/en/docs/
- Vite: https://vite.dev/guide/
- Cloudflare Tunnel: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/
- Hisense DM66 series manual: https://www.hisense-b2b.com/en/Attachment/DownloadFile?downloadId=1040

