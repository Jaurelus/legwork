@echo off
rem Windows: double-click to start Legwork. Keep this window open while you use it.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org, then try again. & pause & exit /b 1)
start "" http://localhost:4173
npm start
pause
