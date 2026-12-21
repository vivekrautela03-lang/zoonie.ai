# Start ZOONIE Offline AI Assistant (Local Backend + Local Frontend)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$env:PYTHONPATH = $Root

Write-Host "Starting ZOONIE Local Backend on http://127.0.0.1:8765 ..." -ForegroundColor Cyan
$backend = Start-Process -FilePath "$Root\backend\.venv\Scripts\python.exe" `
  -ArgumentList "-m", "uvicorn", "backend.main:app", "--host", "127.0.0.1", "--port", "8765" `
  -WorkingDirectory $Root -PassThru

Write-Host "Starting ZOONIE Frontend on http://localhost:3000 ..." -ForegroundColor Cyan
$frontend = Start-Process -FilePath "cmd.exe" `
  -ArgumentList "/c", "npm.cmd run dev -- -p 3000" `
  -WorkingDirectory "$Root\frontend" -PassThru

Write-Host ""
Write-Host "ZOONIE is running completely locally:" -ForegroundColor Green
Write-Host "  App UI:      http://localhost:3000"
Write-Host "  Backend API: http://127.0.0.1:8765/api/health"
Write-Host "Press Ctrl+C to stop both services."

try {
  Wait-Process -Id $backend.Id, $frontend.Id
} finally {
  if (-not $backend.HasExited) { Stop-Process -Id $backend.Id -Force -ErrorAction SilentlyContinue }
  if (-not $frontend.HasExited) { Stop-Process -Id $frontend.Id -Force -ErrorAction SilentlyContinue }
}
