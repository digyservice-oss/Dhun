@echo off
rem Zapplink Voices - local voice-over server for agents (Windows)
rem 1) set a secret key  2) run
set DHUN_API_KEY=change-this-secret
cd /d "%~dp0"
if not exist node_modules call npm install
node dhun-tts.mjs --serve --port 8787
pause
