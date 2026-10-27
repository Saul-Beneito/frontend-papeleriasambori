@echo off
setlocal

cd /d "%~dp0"

if not exist "package.json" (
  echo No se ha encontrado package.json en la carpeta del frontend.
  pause
  exit /b 1
)

echo Iniciando Papeleria Sambori...
start "Papeleria Sambori - Angular" cmd /k "cd /d ""%~dp0"" && npm start"

echo.
echo El servidor esta disponible en http://localhost:4200
echo Abre esa direccion en una sola pestaña del navegador.
echo Los botones de la web navegan dentro de esa misma pestaña.
echo Para detener el servidor, cierra la ventana de Angular.
timeout /t 3 /nobreak >nul
endlocal
