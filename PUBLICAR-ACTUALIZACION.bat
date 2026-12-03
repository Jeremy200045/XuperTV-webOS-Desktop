@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ===================================================
echo   XuperTV PC - Publicar nueva version en GitHub
echo ===================================================
set /p NEWVER="Ingresa el numero de version (ej. 1.0.1): "
if "%NEWVER%"=="" exit /b 1
set /p MSG="Resumen breve del cambio: "
if "%MSG%"=="" set MSG=Actualizacion XuperTV PC v%NEWVER%

powershell -NoProfile -Command "$p='data\resources\app\package.json'; $j=Get-Content $p -Raw | ConvertFrom-Json; $j | Add-Member -Force -NotePropertyName pcVersion -NotePropertyValue '%NEWVER%'; ($j | ConvertTo-Json -Depth 10) | Set-Content -Encoding UTF8 $p"

git add .
git commit -m "release: v%NEWVER% - %MSG%"
git tag -f -a "v%NEWVER%" -m "XuperTV PC v%NEWVER% - %MSG%"
git push origin main
git push -f origin "v%NEWVER%"

set ZIPOUT=%USERPROFILE%\Desktop\XuperTV-PC-v%NEWVER%-win64.zip
if exist "%ZIPOUT%" del /f /q "%ZIPOUT%"
echo Generando %ZIPOUT% ...
tar -a -c -f "%ZIPOUT%" "data" "INICIAR XUPERTV 3.1.96.bat" "LEEME.txt" "README.md"
echo.
echo LISTO! Subido a GitHub (main + tag v%NEWVER%) y paquete creado en:
echo %ZIPOUT%
echo Abre https://github.com/Jeremy200045/XuperTV-webOS-Desktop/releases/new para publicar el Release.
pause
