@echo off
title Brew House Cafe - Local Preview Server
cd /d "%~dp0"
echo Starting Brew House Cafe (React + Vite)...
start "" "http://localhost:5173"
npm run dev:client
pause
