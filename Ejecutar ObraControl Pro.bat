@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Instala Node.js 22.12 o posterior con npm para iniciar la aplicacion.
  goto error
)
if not exist "node_modules\vite\bin\vite.js" goto instalar
if not exist "node_modules\mysql2\package.json" goto instalar
if not exist "node_modules\express\package.json" goto instalar
if not exist "node_modules\nodemailer\package.json" goto instalar
if not exist "node_modules\pdfkit\package.json" goto instalar
goto iniciar
:instalar
echo Instalando dependencias...
call npm ci --no-audit --no-fund
if errorlevel 1 goto error
:iniciar
node --env-file-if-exists=.env server\local.mjs %1
if errorlevel 1 goto error
exit /b 0
:error
echo No se pudo iniciar CalcuElectric. Revisa el mensaje anterior.
pause
exit /b 1
