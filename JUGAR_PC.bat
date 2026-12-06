@echo off
title NXS viruz zombie 3D - Servidor Local
cd /d "%~dp0"
echo Iniciando servidor local en http://127.0.0.1:8088 ...
start "" "http://127.0.0.1:8088/index.html"
where python >nul 2>nul && (python -m http.server 8088 & goto :eof)
where py >nul 2>nul && (py -m http.server 8088 & goto :eof)
where php >nul 2>nul && (php -S 127.0.0.1:8088 & goto :eof)
echo Instala Python o abre esta carpeta desde XAMPP / VS Code Live Server.
pause
