@echo off
setlocal
cd /d "%~dp0"

rem ===== Folder names (change if yours are different) =====
set "BACKEND_DIR=backend"
set "FRONTEND_DIR=frontend"
if not exist "%BACKEND_DIR%\package.json" if exist "server\package.json" set "BACKEND_DIR=server"
if not exist "%FRONTEND_DIR%\package.json" if exist "client\package.json" set "FRONTEND_DIR=client"

if not exist "%BACKEND_DIR%\package.json" (
    echo [ERROR] Backend package.json not found in "%BACKEND_DIR%"
    pause
    exit /b 1
)
if not exist "%FRONTEND_DIR%\package.json" (
    echo [ERROR] Frontend package.json not found in "%FRONTEND_DIR%"
    pause
    exit /b 1
)

rem ===== Firewall rule (asks for Admin only the first time) =====
netsh advfirewall firewall show rule name=Dev-LAN-4000-5173 >nul 2>&1
if errorlevel 1 (
    echo Adding firewall rule, click YES on the popup...
    powershell -NoProfile -Command "Start-Process netsh -Verb RunAs -Wait -ArgumentList 'advfirewall firewall add rule name=Dev-LAN-4000-5173 dir=in action=allow protocol=TCP localport=4000,5173 remoteip=localsubnet'"
)

rem ===== Detect LAN IP =====
set "IP=192.168.0.103"
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPConfiguration | Where-Object {$_.IPv4DefaultGateway}).IPv4Address.IPAddress | Select-Object -First 1"`) do set "IP=%%i"

rem ===== Install packages if missing =====
if not exist "%BACKEND_DIR%\node_modules" (
    pushd "%BACKEND_DIR%"
    call npm install
    popd
)
if not exist "%FRONTEND_DIR%\node_modules" (
    pushd "%FRONTEND_DIR%"
    call npm install
    popd
)

rem ===== Start servers =====
set "PORT=4000"
set "HOST=0.0.0.0"
start "Backend 4000" /d "%BACKEND_DIR%" cmd /k "npm run dev"
start "Frontend 5173" /d "%FRONTEND_DIR%" cmd /k "npm run dev -- --host 0.0.0.0 --port 5173 --strictPort"

echo.
echo ============================================
echo  PC    : http://localhost:5173
echo  Phone : http://%IP%:5173
echo  API   : http://%IP%:4000
echo ============================================
echo  Phone and PC must be on the same Wi-Fi.
echo.
pause
