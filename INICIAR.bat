@echo off
chcp 65001 >nul
title Graficos
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Falta Node.js. Instala la version LTS desde https://nodejs.org y vuelve a abrir este archivo.
  echo.
  pause
  exit /b 1
)

node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit((a===20&&b>=19)||(a===22&&b>=12)||a>22?0:1)"
if errorlevel 1 (
  echo.
  echo   Tu version de Node.js es antigua:
  node --version
  echo   Hace falta la 20.19 o posterior de la rama 20, o la 22.12 o posterior. Descargala de https://nodejs.org
  echo.
  pause
  exit /b 1
)

rem Si la app ya esta abierta, solo se abre el navegador.
node -e "fetch('http://localhost:5173/api/macro/status').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >nul 2>nul
if not errorlevel 1 (
  echo   La app ya estaba abierta.
  if not "%BROWSER%"=="none" start "" "http://localhost:5173"
  exit /b 0
)

if not exist "node_modules\.package-lock.json" (
  echo.
  echo   Primera vez: instalando dependencias. Necesita internet y puede tardar unos minutos.
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo   No se pudieron instalar las dependencias. Revisa la conexion y vuelve a intentarlo.
    echo.
    pause
    exit /b 1
  )
)

echo.
echo   Abriendo http://localhost:5173
echo   Deja esta ventana abierta mientras uses la app. Para cerrarla: Ctrl+C.
echo.
call npm run dev -- --open
echo.
echo   La app se detuvo. Si aparece que el puerto 5173 esta en uso, cierra el otro programa que lo usa.
pause
