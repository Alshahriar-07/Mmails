@echo off

setlocal EnableExtensions EnableDelayedExpansion

title MMails LAN



rem The script's own folder is the project root, regardless of the caller's cwd.

set "ROOT=%~dp0"

if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

cd /d "%ROOT%" >nul 2>&1

if errorlevel 1 (

  echo [ERROR] Could not open the project directory:

  echo         %ROOT%

  pause

  exit /b 1

)



echo ========================================

echo              MMails LAN

echo ========================================

echo.



where node >nul 2>nul

if errorlevel 1 goto :no_node

for /f "delims=" %%V in ('node -v') do set "NODE_VERSION=%%V"

where npm >nul 2>nul

if errorlevel 1 goto :no_npm

echo [OK] Node.js detected %NODE_VERSION%

echo [OK] Project directory detected

echo      %ROOT%



if not exist "%ROOT%\server\.env" goto :no_env

powershell -NoProfile -Command "$c=Get-Content -LiteralPath '%ROOT%\server\.env' -Raw; if($c -notmatch '(?m)^GOOGLE_CLIENT_ID=\S'){exit 3}; if($c -notmatch '(?m)^GOOGLE_CLIENT_SECRET=\S'){exit 4}; if($c -notmatch '(?m)^TOKEN_ENCRYPTION_KEY=\S'){exit 5}" >nul 2>&1

if errorlevel 1 goto :bad_env



rem Read the public OAuth callback without printing any secret values.

set "OAUTH_CALLBACK="

for /f "usebackq tokens=1,* delims==" %%A in ("%ROOT%\server\.env") do (

  if /i "%%A"=="GOOGLE_REDIRECT_URI" set "OAUTH_CALLBACK=%%B"

)

set "OAUTH_CALLBACK=%OAUTH_CALLBACK: =%"

set "OAUTH_PUBLIC=0"

if /i "!OAUTH_CALLBACK:~0,8!"=="https://" (

  echo !OAUTH_CALLBACK! | findstr /i /c:"localhost" /c:"127.0.0.1" >nul

  if errorlevel 1 set "OAUTH_PUBLIC=1"

)

if not exist "%ROOT%\node_modules\vite\package.json" (

  echo [..] Installing dependencies...

  call npm install

  if errorlevel 1 goto :install_failed

)

if not exist "%ROOT%\node_modules\tsx\package.json" (

  echo [..] Installing dependencies...

  call npm install

  if errorlevel 1 goto :install_failed

)

echo [OK] Dependencies verified



rem Read the configured MySQL port without printing any other env value.

set "DB_PORT=3307"

for /f "usebackq tokens=1,2 delims==" %%A in ("%ROOT%\server\.env") do (

  if /i "%%A"=="DB_PORT" set "DB_PORT=%%B"

)

set "DB_PORT=%DB_PORT: =%"

if /i "%~1"=="--check" (

  if "!OAUTH_PUBLIC!"=="1" (

    echo [OK] Public HTTPS OAuth callback configured.

  ) else (

    echo [WARN] LAN sign-in needs a public HTTPS callback in GOOGLE_REDIRECT_URI.

    echo        Same-PC sign-in on localhost still works.

  )

  echo [OK] Check mode complete. No services were started.

  exit /b 0

)



rem Detect the IPv4 address used by the default route.

set "LAN_IP="

for /f "usebackq delims=" %%I in (`powershell -NoProfile -Command "$r=Get-NetRoute -AddressFamily IPv4 -DestinationPrefix '0.0.0.0/0' ^| Sort-Object RouteMetric ^| Select-Object -First 1; if($r){ (Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $r.ifIndex ^| Where-Object {$_.IPAddress -notlike '169.254.*'} ^| Select-Object -First 1).IPAddress }"`) do (

  if not defined LAN_IP set "LAN_IP=%%I"

)

if not defined LAN_IP set "LAN_IP=192.168.0.100"



call :portOpen %DB_PORT%

if not errorlevel 1 goto :mysql_ready



echo [..] MySQL is not running on port %DB_PORT%.

docker info >nul 2>&1

if errorlevel 1 (

  set "DOCKER_EXE=%ProgramFiles%\Docker\Docker\Docker Desktop.exe"

  if not exist "!DOCKER_EXE!" set "DOCKER_EXE=%LOCALAPPDATA%\Programs\DockerDesktop\Docker Desktop.exe"

  if exist "!DOCKER_EXE!" (

    echo [..] Starting Docker Desktop. This can take a minute...

    start "" "!DOCKER_EXE!"

    for /l %%S in (1,1,90) do (

      docker info >nul 2>&1

      if not errorlevel 1 goto :docker_ready

      timeout /t 1 /nobreak >nul

    )

  )

)



:docker_ready

docker info >nul 2>&1

if errorlevel 1 goto :no_docker

docker start mmails-mysql >nul 2>&1

if errorlevel 1 (

  docker compose up -d db >nul 2>&1

  if errorlevel 1 docker-compose up -d db >nul 2>&1

)

for /l %%S in (1,1,90) do (

  call :portOpen %DB_PORT%

  if not errorlevel 1 goto :mysql_ready

  timeout /t 1 /nobreak >nul

)

echo [ERROR] MySQL did not open port %DB_PORT%.

echo         Run "docker compose up -d db" and check Docker Desktop.

goto :fail



:mysql_ready

echo [OK] MySQL running on port %DB_PORT%



set "BACKEND_RUNNING=0"

call :portOpen 4000

if not errorlevel 1 set "BACKEND_RUNNING=1"



if "!BACKEND_RUNNING!"=="1" (

  echo [OK] Backend already running on port 4000

) else (

  echo [OK] Backend starting

  start "MMails Backend" powershell -NoExit -Command "$Host.UI.RawUI.WindowTitle='MMails Backend'; $env:APP_ORIGIN='http://%LAN_IP%:5173'; $env:API_PUBLIC_URL='http://%LAN_IP%:4000'; $env:CORS_ALLOWED_ORIGINS='http://%LAN_IP%:5173,http://localhost:5173,http://127.0.0.1:5173'; Set-Location -LiteralPath '%ROOT%'; npm run dev -w @mmails/server"

)



set "FRONTEND_RUNNING=0"

call :portOpen 5173

if not errorlevel 1 set "FRONTEND_RUNNING=1"



if "!FRONTEND_RUNNING!"=="1" (

  echo [OK] Frontend already running on port 5173

) else (

  echo [OK] Frontend starting

  start "MMails Frontend" powershell -NoExit -Command "$Host.UI.RawUI.WindowTitle='MMails Frontend'; $env:VITE_API_PROXY_TARGET='http://127.0.0.1:4000'; Set-Location -LiteralPath '%ROOT%'; npm run dev -w @mmails/web"

)



echo.

echo [..] Waiting for the API to answer health checks...

call :waitHttp http://127.0.0.1:4000/api/health 75

if errorlevel 1 (

  echo [ERROR] The backend did not become healthy.

  echo         Check the "MMails Backend" window for the error.

  echo         Common causes: MySQL is down, a port is taken, or server\.env is incomplete.

  goto :fail

)

echo [OK] Backend healthy



call :portOpen 5173

if errorlevel 1 (

  echo [ERROR] The frontend did not open port 5173.

  echo         Check the "MMails Frontend" window for the error.

  goto :fail

)

echo [OK] Frontend listening on 0.0.0.0:5173



echo.

echo ========================================

echo           Mmails is Ready!

echo ========================================

echo.

echo LOCAL:

echo http://localhost:5173

echo.

echo LAN:

echo http://%LAN_IP%:5173

echo.

echo BACKEND:

echo http://%LAN_IP%:4000

echo.

echo ========================================

echo.

if "!OAUTH_PUBLIC!"=="1" (

  echo LAN SIGN-IN: ready through the public HTTPS callback

  echo   !OAUTH_CALLBACK!

  echo   Register this exact URI in Google Cloud Console.

) else (

  echo LAN SIGN-IN: not configured yet

  echo   Google does not accept a private LAN IP callback.

  echo   1. Run: cloudflared tunnel --url http://localhost:4000

  echo   2. Set GOOGLE_REDIRECT_URI to the tunnel URL plus

  echo      /api/auth/google/callback and restart the backend.

  echo   3. Add that exact HTTPS URI to your Google OAuth client.

  echo   Localhost sign-in on this PC keeps working unchanged.

)

echo.

echo If another device cannot open the LAN URL, allow Node.js on

echo Private networks for inbound TCP 4000 and 5173 in Windows

echo Defender Firewall. Do not disable the firewall.

echo.

echo Close this window at any time; the server windows stay open.

echo.



start "" "http://localhost:5173"

pause

exit /b 0



:no_node

echo [ERROR] Node.js was not found in PATH.

echo         Install Node.js 20.11 or newer from https://nodejs.org

goto :fail



:no_npm

echo [ERROR] npm was not found in PATH.

echo         Reinstall Node.js with npm included.

goto :fail



:no_env

echo [ERROR] server\.env is missing.

echo         Create it from .env.example, add your MySQL password,

echo         Google OAuth credentials and TOKEN_ENCRYPTION_KEY.

goto :fail



:bad_env

echo [ERROR] server\.env is missing required values.

echo         Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and

echo         TOKEN_ENCRYPTION_KEY. Values are never printed here.

goto :fail



:install_failed

echo [ERROR] npm install failed. Fix the error above and re-run.

goto :fail



:no_docker

echo [ERROR] Docker is not running and MySQL is not listening on port %DB_PORT%.

echo         Start Docker Desktop, then run: docker compose up -d db

goto :fail



:fail

echo.

pause

exit /b 1



:portOpen

powershell -NoProfile -Command "try { $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', %1); $c.Close(); exit 0 } catch { exit 1 }" >nul 2>&1

exit /b %errorlevel%



:waitHttp

for /l %%S in (1,1,%2) do (

  powershell -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri '%1'; if($r.StatusCode -eq 200){exit 0} else {exit 1} } catch { exit 1 }" >nul 2>&1

  if not errorlevel 1 exit /b 0

  timeout /t 1 /nobreak >nul

)

exit /b 1

