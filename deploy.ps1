$ErrorActionPreference = "Stop"

$Remote = "advent-remote"
$Base = "/opt/advent-calendar"
$Release = "$Base/releases/dist"
$Site = "$Base/site"

# Step 1: Build
Write-Host "Building Advent Calendar..."
npm.cmd run build:pi

if ($LASTEXITCODE -ne 0) {
    throw "Build failed."
}

if (-not (Test-Path ".\dist\index.html")) {
    throw "Build output is missing index.html."
}

# Step 2: Prepare remote staging directory
Write-Host "Preparing Raspberry Pi..."
ssh $Remote "mkdir -p '$Base/releases' && rm -rf '$Release'"

if ($LASTEXITCODE -ne 0) {
    throw "Could not prepare remote directory."
}

# Step 3: Transfer
Write-Host "Transferring files..."
scp -r ".\dist" "${Remote}:$Base/releases/"

if ($LASTEXITCODE -ne 0) {
    throw "File transfer failed."
}

# Step 4: Deploy remotely
Write-Host "Deploying website..."

$DeployCommands = @'
set -e

cd /opt/advent-calendar

test -f releases/dist/index.html

# Make files readable by Nginx
find releases/dist -type d -exec chmod 755 {} \;
find releases/dist -type f -exec chmod 644 {} \;

# Back up the current website
BACKUP="site-backup-$(date +%Y%m%d-%H%M%S)"
cp -a site "$BACKUP"

# Keep only the 3 newest backups
find . -maxdepth 1 -type d -name 'site-backup-*' \
    -printf '%f\n' | sort -r | tail -n +4 |
while IFS= read -r OLD_BACKUP
do
    rm -rf -- "./$OLD_BACKUP"
done

# Replace the live website
find site -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp -a releases/dist/. site/

# Verify local HTTP response
curl --fail --silent --show-error http://localhost:8080/ > /dev/null

echo "Deployment completed successfully."
'@

$DeployCommands = $DeployCommands -replace "`r", ""
$DeployCommands | ssh $Remote "bash -se"

if ($LASTEXITCODE -ne 0) {
    throw "Remote deployment failed."
}

Write-Host "Advent Calendar deployed successfully!"
Write-Host "https://advent.abbtsif.ch"
