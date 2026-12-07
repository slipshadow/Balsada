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
if not exist node_modules (
  echo First start: installing app files...
  call npm install || goto :fail
)
if not exist dist\index.html (
  echo First start: building the window...
  call npm run build:web || goto :fail
)
python -c "import fastapi, uvicorn, httpx, multipart, yaml" >nul 2>&1 || (
  echo First start: installing Python packages...
  python -m pip install -r backend\requirements.txt || goto :fail
)
echo Stopping any previous Balsada backend...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8765 " ^| findstr "LISTENING"') do taskkill /F /T /PID %%a >nul 2>&1
echo Starting Balsada (100%% local AI companion)...
npm start
goto :eof
:fail
echo Setup failed. See the messages above.
pause
