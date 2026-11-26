@echo off
rem Ejecutar desde la carpeta pwa-introduccion (doble clic).
cd /d "%~dp0"
python -m pip install playwright || goto :fin
python -m playwright install chromium || goto :fin
python -X utf8 tests\capturas.py
if exist capturas start "" capturas
:fin
pause
