@echo off
rem Hanaseru setup for Windows: double-click this file. See launcher\setup.ps1.
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher\setup.ps1" %*
echo.
pause
