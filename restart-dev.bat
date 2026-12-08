@echo off
setlocal
cd /d "%~dp0"
call "%~dp0stop-dev.bat"
call "%~dp0start-dev.bat"
endlocal
