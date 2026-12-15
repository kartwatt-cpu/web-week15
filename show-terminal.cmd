@echo off
rem W14 terminal snapshot helper - ASCII only, so the console font cannot garble it.
chcp 65001 >nul
title W14 - tsc / test / build
cd /d "%~dp0"
mode con: cols=118 lines=42 >nul 2>&1
node scripts\show-report.mjs
echo.
echo ------------------------------------------------------------
echo This window stays open for the screenshot of Figure 3.
echo ------------------------------------------------------------
pause >nul