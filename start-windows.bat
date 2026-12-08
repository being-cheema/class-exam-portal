@echo off
REM Double-click to start the exam server. Runs setup first if it has not been done.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS from https://nodejs.org and run this again.
  pause
  exit /b 1
)
if not exist ".env.local" goto setup
if not exist ".next\BUILD_ID" goto setup
goto start
:setup
call npm run setup
if errorlevel 1 (
  echo Setup failed.
  pause
  exit /b 1
)
:start
echo.
echo  If Windows asks to allow Node.js through the firewall, click Allow.
echo  Students need that, or they cannot reach this computer.
echo  Missed the prompt? Search Start for "Allow an app through Windows Firewall"
echo  and tick Node.js for Private and Public.
echo.
call npm start
echo.
echo  A backup of the exam data was saved under the data\backups folder when the server stopped.
pause
