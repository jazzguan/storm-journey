@echo off
setlocal
cd /d "%~dp0"
if not exist "dist\index.html" (
  echo Build the project with npm install and npm run build first.
  pause
  exit /b 1
)
cd dist
set "STORM_PY=py -3"
where py >nul 2>&1
if errorlevel 1 set "STORM_PY=python"
%STORM_PY% -c "from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler; import webbrowser; server = ThreadingHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler); url = 'http://127.0.0.1:' + str(server.server_port); print('Storm Journey:', url, flush=True); webbrowser.open(url); server.serve_forever()"
if errorlevel 1 pause

