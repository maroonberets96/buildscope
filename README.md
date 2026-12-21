# BuildScope

A read-only Windows desktop dashboard for reviewing housing stock condition survey findings, tracking completed renewals and repairs against survey recommendations, planning the upcoming works programme, and inspecting each property's full component history.

Built with Python (`pywebview` + Microsoft Edge WebView2) and vanilla HTML/CSS/JS. Everything runs locally with zero external network calls and never modifies source survey files.

## Features

- **Overview** — Executive summary of the 30-year cost forecast, urgent repairs, Decent Homes progress, paid invoices, void works, and the upcoming works programme.
- **Survey Results** — 30-year spend profile by 5-year period and building element, Decent Homes failures (Criteria A & B), and scheme-level summaries with drill-down.
- **Works Done** — Tracks components due by 2026 (renewed, repaired, or still in use), urgent repairs and HHSRS hazards, Decent Homes fixes, contractor invoices, void job orders, and renewals outside the survey dataset.
- **Works Programme** — Priority-based 2027 programme view alongside unprogrammed 2027 items, monitored components, and items awaiting specialist surveys.
- **Homes & Blocks** — Searchable register of every surveyed home and communal block with a slide-over detail drawer and single-home print view.
- **Multi-Sheet Excel Export & Print** — Exports a formatted multi-sheet `.xlsx` workbook covering all summary metrics, 30-year profiles, programme items, invoices, voids, and components.

## Project Structure

```text
buildscope/
├── requirements.txt       # Python dependencies
├── README.md
└── source/
    ├── scs_app.py         # Desktop window and pywebview JS API
    ├── scs_data.py        # Read-only parser for survey reports & spreadsheets
    ├── build_exe.bat      # PyInstaller build script for BuildScope.exe
    └── ui/
        ├── index.html     # Application shell
        ├── base.css       # Shared design tokens and layout
        ├── app.css        # Charts, cards, programme tiles, print styles
        ├── app.js         # Dashboard views, SVG charts, tables, Excel export
        ├── icon.ico       # Application icon
        ├── logo.png       # Light-on-dark logo
        └── logo-dark.png  # Dark-on-light logo
```

## Quick Start (Running from Source)

Requires Python 3.10+ on Windows 10/11 (with Microsoft Edge WebView2 runtime, pre-installed on Windows 11).

```powershell
pip install -r requirements.txt
python source\scs_app.py
```

To point BuildScope at your survey folder automatically, either place the files in a `survey_files/` directory next to the app or set the `BUILDSCOPE_SOURCE_DIR` environment variable. Otherwise, click **Refresh data** inside the app to choose your survey folder.

### Expected Survey Folder Layout

The parser reads the following files read-only from the selected survey folder:

- `1 Rand Final Report\Final SCS Report*.docx` — Headline figures, Decent Homes, SAP, and schemes
- `1 Rand Final Report\Appendix A*.xls*` — 30-year cost profiles by period and element
- `1 Rand Final Report\Appendix C*.xlsx` — Surveyed property stocklist
- `3 Pyramid Exports\Property List*.xlsx` — Property keys, addresses, and housing groups
- `6 Works Check and Programme\Rand Works Completed Check*.xlsx` — Master sheet of components and current position
- `Stock Condition Survey - Detailed Works Report*.docx` — Paid invoices and void works tables

## Building the `.exe`

Close any running instance of BuildScope, then run:

```powershell
source\build_exe.bat
```

This creates `BuildScope.exe` in the repository root using PyInstaller.

## Data Storage

All runtime files are stored locally next to the executable (or in the repository root when running from source) and excluded from Git:

- `data\scs.json` — Cached snapshot parsed from the survey files so the dashboard opens quickly offline
- `data\settings.json` — Saved survey folder path and theme preference (`system`, `light`, `dark`)
- `data\error.log` — Error log if a file read or startup issue occurs

---

Designed & built by [Yafa Studio](https://yafastudio.com)
