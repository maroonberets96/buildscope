@echo off
rem Rebuilds "BuildScope.exe" (in the folder above this one) from scs_app.py, scs_data.py and ui\.
rem Needs Python with: pip install pyinstaller pywebview openpyxl xlrd
rem Close the app before building: Windows won't let a running .exe be replaced.
cd /d "%~dp0"
python -m PyInstaller --noconfirm --onefile --windowed --name "BuildScope" ^
  --icon "%~dp0ui\icon.ico" --add-data "%~dp0ui;ui" ^
  --hidden-import scs_data --hidden-import xlrd --hidden-import openpyxl --collect-all webview ^
  --distpath "%~dp0.." --workpath "%TEMP%\buildscope_build" --specpath "%TEMP%\buildscope_build" ^
  scs_app.py
if exist "%~dp0__pycache__" rmdir /s /q "%~dp0__pycache__"
pause
