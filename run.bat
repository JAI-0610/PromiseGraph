@echo off
rem ==========================================================================
rem  PromiseGraph - double-click this file to run the app on this PC.
rem
rem  First run (needs internet, takes a few minutes):
rem    1. uses Node.js if it is installed (version 22 or newer); otherwise
rem       downloads a private copy into the .runtime folder (no installer,
rem       no admin rights, nothing changed on the system),
rem    2. installs the project's packages and builds the app.
rem  Later runs start in a few seconds and work offline.
rem  Your data is kept in the "data" folder next to this file.
rem ==========================================================================
setlocal
title PromiseGraph
cd /d "%~dp0"

set "PG_NODE_VERSION=26.3.0"
set "PG_ARCH=x64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "PG_ARCH=arm64"
if /i "%PROCESSOR_ARCHITEW6432%"=="ARM64" set "PG_ARCH=arm64"
set "PG_NODE_DIR=%~dp0.runtime\node-v%PG_NODE_VERSION%-win-%PG_ARCH%"
set "PROMISEGRAPH_DATA_DIR=%~dp0data"

if not exist "package.json" goto not_extracted
if not exist "scripts\prepare-run.mjs" goto not_extracted

echo.
echo  PromiseGraph
echo  ------------

rem 1. Find Node.js: a private copy from an earlier run, or an installed Node.js 22+.
if exist "%PG_NODE_DIR%\node.exe" goto use_private_node
where node >nul 2>nul
if errorlevel 1 goto get_node
set "PG_MAJOR=0"
for /f "tokens=1 delims=v." %%M in ('node -v 2^>nul') do set "PG_MAJOR=%%M"
if %PG_MAJOR% GEQ 22 (
  set "PG_NODE=node"
  goto have_node
)
echo  The installed Node.js is too old for PromiseGraph; using a private copy instead.

:get_node
echo  Setting up Node.js %PG_NODE_VERSION% (one time only, about 40 MB) ...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\get-node.ps1" -Version "%PG_NODE_VERSION%" -Arch "%PG_ARCH%" -Dest "%~dp0.runtime" -BaseUrl "%PG_NODE_BASE_URL%"
if errorlevel 1 goto failed
if not exist "%PG_NODE_DIR%\node.exe" goto failed

:use_private_node
set "PATH=%PG_NODE_DIR%;%PATH%"
set "PG_NODE=%PG_NODE_DIR%\node.exe"

:have_node
rem 2. Install packages and build the app when needed (skipped when already up to date).
"%PG_NODE%" "scripts\prepare-run.mjs"
if errorlevel 1 goto failed

rem 3. Start PromiseGraph and open the browser.
call "release\PromiseGraph\Start PromiseGraph.bat"
exit /b %errorlevel%

:failed
echo.
echo  PromiseGraph could not start (see the message above).
echo  If you need help, take a screenshot of this window and send it to your contact.
echo.
pause
exit /b 1

:not_extracted
echo.
echo  PromiseGraph cannot start from inside a ZIP file.
echo  Right-click the ZIP file, choose "Extract All...", then open the
echo  extracted folder and double-click "run.bat" again.
echo.
pause
exit /b 1
