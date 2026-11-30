@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js was not found.
  echo Please install Node.js 18 or newer from https://nodejs.org/
  echo.
  pause
  exit /b 1
)

start "Birthday Post Office Server" /min cmd /c "node server.js"
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:4780"

endlocal
