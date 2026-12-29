# Starts CHONKAN single-port server (dist + /ws) and Cloudflare Tunnel for https://chonkan.longridz.dev
$ErrorActionPreference = "Stop"

Write-Host "1/2 Building & starting CHONKAN server on http://localhost:3001..."
npm run build
if ($LASTEXITCODE -ne 0) { exit 1 }

$serverProc = Start-Process -FilePath "node" -ArgumentList "server/index.mjs" -PassThru -NoNewWindow

try {
  Start-Sleep -Seconds 1
  Write-Host "2/2 Starting Cloudflare Tunnel -> https://chonkan.longridz.dev"
  Write-Host "Press Ctrl+C to stop both server and tunnel."
  cloudflared tunnel --config cloudflared-config.yml run chonkan
} finally {
  Write-Host "Stopping CHONKAN server..."
  Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
}
