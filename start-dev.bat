@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo [MiniRun] Stopping any previous local dev processes...
call "%~dp0stop-dev.bat" >nul 2>&1

where node >nul 2>&1 || (
  echo [ERROR] Node.js not found in PATH.
  exit /b 1
)

if not exist "node_modules" (
  echo [MiniRun] Installing dependencies...
  call npm install --include=dev
  if errorlevel 1 exit /b 1
)

echo [MiniRun] Building shared types...
call npm --workspace=@rouzrun/shared run build
if errorlevel 1 exit /b 1

echo [MiniRun] Starting backend dev server on port 3005...
powershell -NoProfile -Command "$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npm --workspace=@rouzrun/server run dev > dev-server.log 2>&1' -WorkingDirectory '%~dp0' -PassThru -WindowStyle Hidden; Set-Content -Path '.dev-server.pid' -Value $p.Id"

echo [MiniRun] Starting Vite client dev server on port 5173...
powershell -NoProfile -Command "$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','npm --workspace=@rouzrun/client run dev > dev-client.log 2>&1' -WorkingDirectory '%~dp0' -PassThru -WindowStyle Hidden; Set-Content -Path '.dev-client.pid' -Value $p.Id"

echo [MiniRun] Waiting for backend health check (http://127.0.0.1:3005/health)...
powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:3005/health' -TimeoutSec 2; if ($r.ok) { Write-Host '[OK] Server healthy!'; exit 0 } } catch {}; Start-Sleep -Seconds 1 }; Write-Host '[WARN] Server health check timed out; check dev-server.log'; exit 0"

echo.
echo   Client Dev URL: http://localhost:5173
echo   Server API URL: http://localhost:3005
echo   Stop with:      stop-dev.bat
endlocal
