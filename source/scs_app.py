"""
BuildScope
=========================

Shows the Rand stock condition survey: what it found, what work has been done since, the 2027 programme,
and every home's own position. Read-only: it never changes the survey files.

The window is a native Windows window (pywebview, on the Edge WebView2 engine that ships with Windows 11)
showing the page in ui/. Nothing is served to the network and nothing is loaded from the internet.

Data: data/scs.json is a snapshot built by scs_data.py from the survey's Final Phase folder. "Refresh data"
in the app rebuilds it from the source files; without them (another PC), the app shows the last snapshot.

Folder layout (the folder holding the .exe; when run from source, the folder above source/):
  BuildScope.exe
  data/      scs.json (the snapshot), settings.json, error.log
  source/    this file, scs_data.py, ui/ and build_exe.bat
"""

import ctypes
import json
import os
import socket
import subprocess
import sys
import traceback
from datetime import datetime

import webview

import scs_data

APP_TITLE = "BuildScope"
APP_PORT = 42023
SOURCE_DIR = os.path.dirname(os.path.abspath(__file__))


def app_dir():
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(SOURCE_DIR)


def ui_dir():
    return os.path.join(getattr(sys, "_MEIPASS", SOURCE_DIR), "ui")


BASE_DIR = app_dir()
DATA_DIR = os.path.join(BASE_DIR, "data")
SNAPSHOT = os.path.join(DATA_DIR, "scs.json")
SETTINGS = os.path.join(DATA_DIR, "settings.json")


def log_error(text):
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(os.path.join(DATA_DIR, "error.log"), "a", encoding="utf-8") as f:
            f.write(f"--- {datetime.now():%Y-%m-%d %H:%M:%S}\n{text}\n")
    except OSError:
        pass


def load_settings():
    try:
        with open(SETTINGS, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def save_settings(s):
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(SETTINGS, "w", encoding="utf-8") as f:
        json.dump(s, f, indent=2)


class Api:
    def __init__(self):
        self._window = None

    # ---------- data ----------

    def get_data(self):
        try:
            with open(SNAPSHOT, encoding="utf-8") as f:
                return {"ok": True, "data": json.load(f)}
        except FileNotFoundError:
            return {"ok": False, "error": "No data yet. Use Refresh data to read the survey files."}
        except Exception as e:
            log_error(traceback.format_exc())
            return {"ok": False, "error": f"The data file couldn't be read: {e}"}

    def source_folder(self):
        folder = load_settings().get("source_folder") or ""
        if folder and os.path.isdir(folder):
            return folder
        return scs_data.default_source()

    def refresh(self, choose=False):
        """Rebuilds the snapshot from the survey's Final Phase folder."""
        folder = "" if choose else self.source_folder()
        if not folder:
            kind = getattr(getattr(webview, "FileDialog", None), "FOLDER", None) or webview.FOLDER_DIALOG
            picked = self._window.create_file_dialog(kind)
            if not picked:
                return {"ok": False, "cancelled": True}
            folder = picked[0] if isinstance(picked, (list, tuple)) else picked
        try:
            data = scs_data.build(folder)
        except Exception as e:
            log_error(traceback.format_exc())
            return {"ok": False, "error": f"Couldn't read the survey files in {folder}: {e}"}
        os.makedirs(DATA_DIR, exist_ok=True)
        scs_data.write(data, SNAPSHOT)
        s = load_settings()
        s["source_folder"] = folder
        save_settings(s)
        return {"ok": True, "data": data}

    # ---------- export ----------

    def export_xlsx(self, sheets, suggested):
        """sheets: [{name, columns: [{t, w, money}], rows: [[...]]}]"""
        from openpyxl import Workbook
        from openpyxl.styles import Alignment, Font, PatternFill
        from openpyxl.utils import get_column_letter

        kind = getattr(getattr(webview, "FileDialog", None), "SAVE", None) or webview.SAVE_DIALOG
        path = self._window.create_file_dialog(kind, save_filename=suggested, file_types=("Excel workbook (*.xlsx)",))
        if not path:
            return {"ok": False, "cancelled": True}
        path = path[0] if isinstance(path, (list, tuple)) else path
        if not path.lower().endswith(".xlsx"):
            path += ".xlsx"
        wb = Workbook()
        wb.remove(wb.active)
        head_font = Font(bold=True, color="FFFFFF")
        head_fill = PatternFill("solid", fgColor="E8702A")
        for sh in sheets:
            ws = wb.create_sheet(sh["name"][:31])
            cols = sh["columns"]
            ws.append([c["t"] for c in cols])
            for cell in ws[1]:
                cell.font, cell.fill = head_font, head_fill
                cell.alignment = Alignment(vertical="center", wrap_text=True)
            for r in sh["rows"]:
                ws.append(r)
            for j, c in enumerate(cols, start=1):
                ws.column_dimensions[get_column_letter(j)].width = c.get("w", 16)
                if c.get("money"):
                    for row in ws.iter_rows(min_row=2, min_col=j, max_col=j):
                        row[0].number_format = '"£"#,##0'
                if c.get("wrap"):
                    for row in ws.iter_rows(min_row=2, min_col=j, max_col=j):
                        row[0].alignment = Alignment(wrap_text=True, vertical="top")
            ws.freeze_panes = "A2"
            if ws.max_row > 1:
                ws.auto_filter.ref = ws.dimensions
        try:
            wb.save(path)
        except PermissionError:
            return {"ok": False, "error": "Couldn't save: the file is open in Excel. Close it and try again."}
        return {"ok": True, "path": path}

    def open_path(self, path):
        if path and os.path.exists(path):
            os.startfile(path)

    def open_source_folder(self):
        folder = self.source_folder()
        if folder:
            subprocess.Popen(["explorer", folder])
            return True
        return False

    def open_data_folder(self):
        os.makedirs(DATA_DIR, exist_ok=True)
        subprocess.Popen(["explorer", DATA_DIR])

    def set_theme(self, theme):
        s = load_settings()
        s["theme"] = theme
        save_settings(s)

    def print_page(self):
        self._window.evaluate_js("window.print()")


# ---------- startup ----------

_instance_mutex = None


def already_running():
    global _instance_mutex
    try:
        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.CreateMutexW.restype = ctypes.c_void_p
        _instance_mutex = kernel32.CreateMutexW(None, False, "Local\\BuildScope")
        return ctypes.get_last_error() == 183
    except Exception:
        return False


def free_port(preferred=APP_PORT):
    for port in (preferred, 0):
        sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        try:
            sock.setsockopt(socket.SOL_SOCKET, getattr(socket, "SO_EXCLUSIVEADDRUSE", socket.SO_REUSEADDR), 1)
            sock.bind(("127.0.0.1", port))
            return sock.getsockname()[1]
        except OSError:
            continue
        finally:
            sock.close()
    return None


def windows_uses_dark():
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as key:
            return winreg.QueryValueEx(key, "AppsUseLightTheme")[0] == 0
    except OSError:
        return False


def message_box(text, error=False):
    ctypes.windll.user32.MessageBoxW(None, text, APP_TITLE, 0x10 if error else 0x40)


def main():
    if already_running():
        message_box(f"{APP_TITLE} is already open. It may be behind another window.")
        return
    api = Api()
    theme = load_settings().get("theme", "system")
    dark = theme == "dark" or (theme == "system" and windows_uses_dark())
    window = webview.create_window(
        APP_TITLE, os.path.join(ui_dir(), "index.html"), js_api=api,
        width=1400, height=880, min_size=(1100, 680), maximized=True,
        background_color="#0c0d10" if dark else "#f4f4f6", text_select=True,
    )
    api._window = window
    try:
        webview.start(http_server=True, http_port=free_port(), private_mode=False,
                      storage_path=os.path.join(os.environ.get("LOCALAPPDATA", BASE_DIR), "BuildScope"),
                      icon=os.path.join(ui_dir(), "icon.ico"))
    except Exception:
        log_error(traceback.format_exc())
        message_box("The app couldn't open its window. Microsoft Edge WebView2 may be missing.\n\n"
                    "Details are in data\\error.log.", error=True)


if __name__ == "__main__":
    main()
