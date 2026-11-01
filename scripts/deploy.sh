#!/usr/bin/env bash
# ==============================================================================
# Rad Suite - Automated Deployment & Production Build Script for aaPanel / VPS
# ==============================================================================
set -e

echo "=========================================================="
echo "🚀 [Deploy] Starting Rad Suite automated build & deploy..."
echo "🕒 [Deploy] Timestamp: $(date)"
echo "=========================================================="

# Resolve directory
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_ROOT"
echo "📂 [Deploy] Project root: $PROJECT_ROOT"

# 1. Fetch & pull latest commit from remote Git repository
echo "📥 [Deploy] Pulling latest code from Git..."
git fetch --all
git reset --hard origin/main || git pull origin main || git pull

# 2. Install npm dependencies
echo "📦 [Deploy] Installing dependencies..."
npm install --prefer-offline --no-audit

# 3. Build Next.js production artifact (.next directory)
echo "🔨 [Deploy] Compiling Next.js application (npm run build)..."
npm run build

# 4. Release port 4125 if an orphaned process is holding it
echo "🧹 [Deploy] Ensuring port 4125 is free..."
fuser -k 4125/tcp 2>/dev/null || kill -9 $(lsof -t -i:4125 2>/dev/null) 2>/dev/null || true

# 5. Reload if managed by PM2, or let aaPanel's Node Project Manager restart cleanly
if command -v pm2 &> /dev/null && pm2 list | grep -q "radiology"; then
  pm2 reload radiology || pm2 restart radiology || true
  echo "✅ [Deploy] PM2 process reloaded."
fi

echo "=========================================================="
echo "🎉 [Deploy] Build complete! aaPanel will launch on port 4125."
echo "=========================================================="
