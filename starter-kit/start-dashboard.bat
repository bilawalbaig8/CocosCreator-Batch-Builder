@echo off
title Playable Ad Factory — Dashboard
cd /d "%~dp0"

echo.
echo  ============================================
echo   Playable Ad Factory — Dashboard Launcher
echo  ============================================
echo.

:: Check Node.js is installed
where node >nul 2>&1
if errorlevel 1 (
    echo  ERROR: Node.js is not installed or not in PATH.
    echo.
    echo  Please install Node.js from https://nodejs.org
    echo  Then run this file again.
    echo.
    pause
    exit /b 1
)

:: Check Express is installed (first-time setup guard)
if not exist "%~dp0dashboard\node_modules\express" (
    echo  First-time setup detected. Installing dependencies...
    echo.
    node setup.js
    echo.
)

echo  Starting dashboard server...
echo  Opening http://localhost:3000 in your browser...
echo.
echo  Press Ctrl+C to stop the server when done.
echo.

:: Open browser after a short delay (background)
start "" cmd /c "timeout /t 2 >nul && start http://localhost:3000"

:: Start the server (foreground — keeps window open)
node dashboard/server.js

echo.
echo  Server stopped.
pause
