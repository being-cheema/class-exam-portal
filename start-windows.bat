@echo off
REM Double-click to start. Installs/builds if needed, then opens the server.
REM Password and class list are set in the browser at /admin — not in this window.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS from https://nodejs.org and run this again.
  pause
  exit /b 1
)
echo.
echo  If Windows asks to allow Node.js through the firewall, click Allow.
echo  Students need that, or they cannot reach this computer.
echo.
call npm start
echo.
echo  A backup was saved under data\backups when the server stopped.
pause
