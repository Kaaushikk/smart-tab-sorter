@echo off
pushd "%~dp0"
node scripts\setup-chatgpt.mjs
if errorlevel 1 pause
popd
