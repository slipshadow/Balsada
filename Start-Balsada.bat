@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (
  echo Node.js 20+ is required. Download it from https://nodejs.org and re-run Start-Balsada.bat.
  pause
  goto :eof
)
where python >nul 2>&1 || (
  echo Python 3.11+ is required. Download it from https://www.python.org ^(check "Add Python to PATH"^) and re-run Start-Balsada.bat.
  pause
  goto :eof
)
if exist node_modules\.bin\vite.cmd if exist node_modules\electron\dist\electron.exe goto deps_ready
  echo First start: installing app files...
  call npm ci || goto :fail
:deps_ready
if not exist dist\index.html (
  echo First start: building the window...
  call npm run build:web || goto :fail
)
python -c "import fastapi, uvicorn, httpx, multipart, yaml" >nul 2>&1 || (
  echo First start: installing Python packages...
  python -m pip install -r backend\requirements.txt || goto :fail
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8765 " ^| findstr "LISTENING"') do (
  echo Port 8765 is already in use by process %%a.
  echo Close Balsada or the app using that port, then start Balsada again.
  pause
  goto :eof
)
echo Starting Balsada (100%% local AI companion)...
npm start
goto :eof
:fail
echo Setup failed. See the messages above.
pause
