@echo off
setlocal

cd /d "%~dp0"
set "NPM_CMD=npm.cmd"
set "NPM_CONFIG_CACHE=%cd%\.npm-cache"

if not exist node_modules\.bin\tauri.cmd (
  echo Installing dependencies...
  call %NPM_CMD% install
  if errorlevel 1 exit /b %errorlevel%
)

call %NPM_CMD% run tauri dev
exit /b %errorlevel%
