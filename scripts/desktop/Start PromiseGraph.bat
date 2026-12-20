@echo off
rem PromiseGraph - double-click this file to start the app.
rem Everything it needs (including Node.js) is inside this folder; nothing is installed on the PC.
setlocal
title PromiseGraph
cd /d "%~dp0"

if not exist "app\server.mjs" goto not_extracted
if not exist "runtime\node.exe" goto not_extracted

rem Optional advanced settings (for example Amazon Bedrock) can be placed in settings.env.
set "PG_ENV_ARG="
if exist "settings.env" set "PG_ENV_ARG=--env-file=settings.env"
"runtime\node.exe" %PG_ENV_ARG% "app\launch.mjs"
if errorlevel 1 goto failed
exit /b 0

:failed
echo.
echo  PromiseGraph stopped because of a problem (see the message above).
echo  If you need help, take a screenshot of this window and send it to your contact.
echo.
pause
exit /b 1

:not_extracted
echo.
echo  PromiseGraph cannot start from inside the ZIP file.
echo.
echo  1. Close this window.
echo  2. Right-click the ZIP file and choose "Extract All...", then click "Extract".
echo  3. Open the extracted folder and double-click "Start PromiseGraph" again.
echo.
pause
exit /b 1
