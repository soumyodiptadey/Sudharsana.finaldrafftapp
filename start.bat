@echo off
set "APP_DIR=%~dp0"
set "APP_URL=http://127.0.0.1:8080/index.html?v=3"
set "BROWSER_OPENED="

start "Sudarshana Server" powershell -NoExit -ExecutionPolicy Bypass -File "%APP_DIR%server.ps1" -Port 8080
timeout /t 1 /nobreak >nul

echo.
echo Sudarshana is starting at http://127.0.0.1:8080
echo The local server is only available from this computer by default.
echo See README.md for optional trusted-network access.
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app="%APP_URL%"
    set "BROWSER_OPENED=1"
)

if not defined BROWSER_OPENED if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app="%APP_URL%"
    set "BROWSER_OPENED=1"
)

if not defined BROWSER_OPENED if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app="%APP_URL%"
    set "BROWSER_OPENED=1"
)

if not defined BROWSER_OPENED if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" --app="%APP_URL%"
    set "BROWSER_OPENED=1"
)

if not defined BROWSER_OPENED start "" "%APP_URL%"
