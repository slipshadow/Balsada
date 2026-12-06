@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo First start: installing app files...
  call npm install || goto :fail
)
if not exist dist\index.html (
  echo First start: building the window...
  call npm run build:web || goto :fail
)
python -c "import fastapi, uvicorn, httpx, multipart" >nul 2>&1 || (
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
