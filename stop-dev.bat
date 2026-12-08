@echo off
setlocal
cd /d "%~dp0"

echo [MiniRun] Stopping local dev processes...
if exist ".dev-server.pid" (
  for /f "usebackq delims=" %%P in (".dev-server.pid") do (
    taskkill /PID %%P /T /F >nul 2>&1
  )
  del /q ".dev-server.pid" >nul 2>&1
)

if exist ".dev-client.pid" (
  for /f "usebackq delims=" %%P in (".dev-client.pid") do (
    taskkill /PID %%P /T /F >nul 2>&1
  )
  del /q ".dev-client.pid" >nul 2>&1
)

powershell -NoProfile -Command "foreach ($port in 3005, 5173) { Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Where-Object { $_.State -eq 'Listen' } | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue } }" >nul 2>&1

echo [OK] Local dev servers stopped.
endlocal
