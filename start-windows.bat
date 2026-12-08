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
call npm start
pause
