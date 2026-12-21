r"""
Reads the stock condition survey files (read-only) and writes one snapshot, data/scs.json, for the app.

Sources, all in the survey's "Final Phase" folder:
  1 Rand Final Report\Final SCS Report.docx                  headline results (148 homes, 30-year cost, SAP, Decent Homes)
  1 Rand Final Report\Appendix A - 30 Year Profiles.xls      cost by element and period
  1 Rand Final Report\Appendix C - Stocklist of ...xlsx       the surveyed homes and their type
  3 Pyramid Exports\Property List.xlsx                       homes on Pyramid (keys, addresses, group only)
  6 Works Check and Programme\Rand Works Completed Check*.xlsx  Master sheet: every Rand item and its position
  Stock Condition Survey - Detailed Works Report*.docx       invoices paid, void works

Nothing is written to the source folder. Run on its own to rebuild the snapshot:
  python scs_data.py ["<Final Phase folder>"]
"""

import glob
import html
import json
import os
import re
import sys
import zipfile
from datetime import date, datetime

# ---------- small helpers ----------


def clean(v):
    if v is None:
        return ""
    if isinstance(v, float) and v != v:
        return ""
    return re.sub(r"\s+", " ", str(v)).strip()


def num(v):
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return None if v != v else float(v)
    s = re.sub(r"[£,\s]", "", str(v))
    try:
        return float(s)
    except ValueError:
        return None


def sheet_rows_xlsx(path, sheet=None):
    """All rows of a sheet. Some exports report the wrong sheet size, so it is reset first."""
    from openpyxl import load_workbook
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb[sheet] if sheet else wb.worksheets[0]
    ws.reset_dimensions()
    rows = list(ws.iter_rows(values_only=True))
    wb.close()
    return rows


def latest(folder, pattern):
    files = [f for f in glob.glob(os.path.join(folder, pattern)) if not os.path.basename(f).startswith("~$")]
    if not files:
        raise FileNotFoundError(f"Not found: {os.path.join(folder, pattern)}")
    return max(files, key=os.path.getmtime)


SCHEMES = [
    ("oak house", "Oak House"), ("maple court", "Maple Court"), ("cedar walk", "Cedar Walk"),
    ("elm close", "Elm Close"), ("rowan place", "Rowan Place"), ("alder court", "Alder Court"),
    ("sycamore", "Sycamore Terrace"), ("pine road", "Pine Lodge"), ("pine lodge", "Pine Lodge"),
    ("willow road", "Willow House"), ("willow house", "Willow House"), ("ash road", "Ash Lodge"),
    ("hawthorn", "Hawthorn House"), ("birch road", "Birch Road"), ("chestnut", "Chestnut Road"),
    ("hazel road", "Hazel Road"), ("linden road", "Linden Road"), ("poplar road", "Poplar Road"),
    ("laurel drive", "Laurel Drive"), ("meadow lane", "Meadow Lane"),
]


# Schemes that are one building, where the flat number is all that tells homes apart
ONE_BUILDING = {"Oak House", "Maple Court", "Cedar Walk", "Alder Court", "Rowan Place"}


def address_sig(addr):
    """(scheme, flat, house number) from an address written any of the ways the files write it."""
    a = (addr or "").replace("–", "-").replace("�", "-")
    sch = scheme_of(a)
    if re.match(r"\s*flats\b", a, re.I):                                # a block: "Flats A-B 31 ..."
        nums = re.findall(r"(?<![\d-])(\d+)(?![\d-])", re.sub(r"^\s*flats\s+\S+", "", a, flags=re.I))
        return sch, "BLOCK", (nums[0] if nums and sch not in ONE_BUILDING else None)
    a = re.sub(r"\b[A-Z]{1,2}\d{1,2}[A-Z]?\s*\d[A-Z]{2}\b", "", a)      # postcode
    a = re.sub(r"(\d[A-Za-z]?)-(\s|[A-Za-z]{2})", r"\1 \2", a)        # "24A- Birch", "22-Maple"
    a = re.sub(r"\b(flat|rm|room)-", r"\1 ", a, flags=re.I)           # "Flat-13"
    flat = None
    m = re.search(r"\b(?:flat|rm|room)\s*([0-9]+[a-z]?|[a-z])\b", a, re.I)
    if m:
        flat = m.group(1).upper()
        a = a[:m.start()] + " " + a[m.end():]
    num = None
    nums = re.findall(r"(?<![\d-])(\d+[A-Za-z]?)(?![\d-])", a)
    if nums:
        mm = re.match(r"(\d+)([A-Za-z])$", nums[0])
        if mm and not flat:
            num, flat = mm.group(1), mm.group(2).upper()
        else:
            num = re.match(r"\d+", nums[0]).group(0)
    if sch in ONE_BUILDING:
        flat, num = flat or num, None
    return sch, flat, num


class HomeIndex:
    """Finds the Rand home (UPRN) an address belongs to. Only unambiguous matches count."""

    def __init__(self, homes):
        self.idx = {}
        for uprn, addr in homes.items():
            s, f, n = address_sig(addr)
            if f == "BLOCK":
                continue
            keys = [(s, f, n)] + ([(s, f, None)] if f and n else []) + ([(s, None, f or n)] if not (f and n) else [])
            for k in keys:
                self.idx.setdefault(k, set()).add(uprn)

    def match(self, addr):
        s, f, n = address_sig(addr)
        if s == "Other" or not (f or n) or f == "BLOCK":
            return ""
        for k in ((s, f, n), (s, f, None) if f else None, (s, None, f or n)):
            if k and len(self.idx.get(k, ())) == 1:
                return next(iter(self.idx[k]))
        return ""


def scheme_of(address):
    a = (address or "").lower()
    for key, name in SCHEMES:
        if key in a:
            return name
    return "Other"


# Component groups used in the Board paper
GROUPS = {
    "Boiler": "Boilers", "Kitchen": "Kitchens", "Bathroom": "Bathrooms", "Windows": "Windows",
    "Entrance door": "Doors", "Rear/balcony door": "Doors",
    "Heating system": "Heating systems", "Hot water cylinder": "Heating systems",
}


def board_group(cat):
    return GROUPS.get(cat, "Exterior, communal and other")


# ---------- docx ----------


def docx_paragraphs(path):
    x = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    out = []
    for p in re.findall(r"<w:p[ >].*?</w:p>", x, flags=re.S):
        t = html.unescape("".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", p))).strip()
        if t:
            out.append(t)
    return out


def docx_tables(path):
    x = zipfile.ZipFile(path).read("word/document.xml").decode("utf-8")
    tables = []
    for t in re.findall(r"<w:tbl>.*?</w:tbl>", x, flags=re.S):
        rows = []
        for r in re.findall(r"<w:tr[ >].*?</w:tr>", t, flags=re.S):
            cells = re.findall(r"<w:tc>.*?</w:tc>", r, flags=re.S)
            rows.append([html.unescape("".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", c))).strip() for c in cells])
        tables.append(rows)
    return tables


def find_table(tables, first_header):
    for t in tables:
        if t and t[0] and t[0][0] == first_header[0] and [c.lower() for c in t[0][:len(first_header)]] == [c.lower() for c in first_header]:
            return t
    return []


# ---------- sources ----------


def read_report(path):
    ps = docx_paragraphs(path)
    text = "\n".join(ps)
    rep = {"file": os.path.basename(path)}

    def grab(pattern, cast=float):
        m = re.search(pattern, text, flags=re.I)
        return cast(m.group(1).replace(",", "")) if m else None

    rep["homes"] = grab(r"declared as being (\d+) properties", int)
    rep["surveyed"] = grab(r"surveyed between (\d{4} and \d{4})", str)
    rep["sap"] = grab(r"average SAP[^0-9]*?([\d.]+)")
    rep["dh_fail"] = grab(r"(\d+) properties were identified as currently failing", int)
    rep["dh_potential"] = grab(r"further (\d+) properties will potentially fail", int)
    rep["dh_potential_by"] = grab(r"potentially fail.*?before (\w+ \d{4})", str)
    rep["dh_cost"] = grab(r"current and potential Decent Homes failures is .?([\d,]+)")
    rep["title"] = next((p for p in ps if p.startswith("Final Report")), "")

    # 1.03 overall results: Category | 10-year | 30-year
    tables = docx_tables(path)
    res = []
    for t in tables:
        if t and t[0] and t[0][0].startswith("Category") and len(t[0]) >= 3:
            for r in t[1:]:
                if len(r) >= 3 and r[0]:
                    res.append({"category": r[0], "y10": num(r[1]) or 0, "y30": num(r[2]) or 0})
            break
    rep["results"] = res
    # 2.01 stock by location
    schemes = []
    for t in tables:
        if t and t[0] and t[0][0].startswith("Location") and len(t[0]) >= 3 and "Included" in " ".join(t[0]):
            for r in t[1:]:
                if r and r[0] and r[0].upper() != "TOTAL":
                    name, _, pc = r[0].partition(",")
                    schemes.append({"name": name.strip(), "postcode": pc.strip(), "homes": int(num(r[1]) or 0)})
            break
    rep["schemes"] = schemes
    return rep


def read_profile(path):
    import xlrd
    book = xlrd.open_workbook(path)
    out = {"file": os.path.basename(path)}

    def sheet_rows(name):
        sh = book.sheet_by_name(name)
        rows = [sh.row_values(i) for i in range(sh.nrows)]
        hdr_i = next(i for i, r in enumerate(rows) if "YR1" in [clean(c) for c in r])
        hdr = [clean(c) for c in rows[hdr_i]]
        sub = [clean(c) for c in rows[hdr_i + 1]] if hdr_i + 1 < len(rows) else []
        cols = {}
        for j, h in enumerate(hdr):
            label = h + ((" " + sub[j]) if j < len(sub) and sub[j] and h == "TOT" else "")
            if h:
                cols[label] = j
        return rows, hdr_i, cols

    periods = ["YR1", "YR2", "YR3", "YR4", "YR5", "YR6-10", "YR11-15", "YR16-20", "YR21-25", "YR26-30"]

    def read_lines(name, element_only):
        rows, hdr_i, cols = sheet_rows(name)
        lines = []
        for r in rows[hdr_i + 2:]:
            label = clean(r[0])
            if not label or label.upper().startswith(("BASE DATE", "FIGURES", "% OF")):
                continue
            if element_only and not re.match(r"^\d\d ", label):
                continue
            vals = [num(r[cols[p]]) if p in cols and cols[p] < len(r) else None for p in periods]
            total = num(r[cols["TOTAL"]]) if "TOTAL" in cols else None
            lines.append({"label": label, "periods": [v or 0 for v in vals], "total": total or 0})
        return lines

    out["periods"] = periods
    out["summary"] = [l for l in read_lines("Summary", False) if l["total"] or l["label"] == "TOTAL"]
    names = book.sheet_names()
    out["fmw"] = read_lines(next(n for n in names if n.strip().upper() == "FMW"), True)
    out["catchup"] = read_lines(next(n for n in names if n.strip().upper() == "CATCH UP"), True)
    sh = book.sheet_by_name("Summary")
    base = ""
    for i in range(sh.nrows):
        for c in sh.row_values(i):
            m = re.search(r"BASE DATE OF SURVEY = (.+)", clean(c))
            if m:
                base = m.group(1).title()
    out["base"] = base
    return out


def read_stocklist(path):
    rows = sheet_rows_xlsx(path)
    hdr = [clean(c) for c in rows[0]]
    ix = {h: i for i, h in enumerate(hdr)}
    homes = []
    for r in rows[1:]:
        if not r or not clean(r[ix["UPRN"]]):
            continue
        parts = [clean(r[ix[k]]) for k in ("House Name", "Address Line 1", "Address Line 2", "Address Line 3") if k in ix]
        addr = " ".join(p for p in parts if p)
        homes.append({"uprn": clean(r[ix["UPRN"]]), "address": addr, "postcode": clean(r[ix.get("Postcode", 0)]),
                      "type": clean(r[ix.get("Asset Type", 0)]), "scheme": scheme_of(addr)})
    return homes


def read_pyramid_list(path):
    """Only the property key, address and housing group: no tenant details are read."""
    rows = sheet_rows_xlsx(path)
    hdr = [clean(c) for c in rows[0]]
    ix = {h: i for i, h in enumerate(hdr)}
    out = []
    for r in rows[1:]:
        key, group = clean(r[ix["Property Key"]]), clean(r[ix["Housing Group"]])
        if key and group:
            out.append({"key": key, "address": clean(r[ix["Address"]]), "group": group})
    return out


def read_master(path):
    rows = sheet_rows_xlsx(path, "Master")
    hdr = [clean(c) for c in rows[0]]

    def col(prefix):
        return next(i for i, h in enumerate(hdr) if h.startswith(prefix))

    c = {k: col(p) for k, p in {
        "source": "Source", "ref": "Ref", "key": "Pyramid key", "uprn": "Rand UPRN", "addr": "Address",
        "cat": "Category", "work": "Rand work", "comp": "Rand component", "due": "Due year", "cost": "Rand cost",
        "prio": "Priority", "pstatus": "Pyramid status", "evidence": "Evidence", "pos": "Position",
        "repairs": "Repairs since", "notes": "Notes"}.items()}
    items = []
    for r in rows[1:]:
        if not r or not clean(r[c["source"]]):
            continue
        g = {k: r[i] if i < len(r) else None for k, i in c.items()}
        src = clean(g["source"])
        notes = clean(g["notes"])
        due = int(g["due"]) if num(g["due"]) else None
        m = re.search(r"2022 survey said (\d{4})", notes)
        due22 = int(m.group(1)) if m else None
        pos = clean(g["pos"])
        repairs = int(num(g["repairs"])) if num(g["repairs"]) is not None else None
        it = {
            "source": src, "ref": clean(g["ref"]), "key": clean(g["key"]), "uprn": clean(g["uprn"]),
            "addr": clean(g["addr"]), "cat": clean(g["cat"]), "work": clean(g["work"]), "comp": clean(g["comp"]),
            "due": due, "due22": due22, "cost": round(num(g["cost"]) or 0, 2), "prio": clean(g["prio"]),
            "pstatus": clean(g["pstatus"]), "evidence": clean(g["evidence"]), "pos": pos, "repairs": repairs,
            "notes": notes,
        }
        it["scheme"] = scheme_of(it["addr"])
        it["group"] = board_group(it["cat"]) if src == "Planned renewal" else ""
        # where the item stands now
        if pos.startswith(("Renewed", "Done", "Fixed")):
            st = "Done"
        elif pos.startswith(("2027 programme", "Outstanding")):
            st = "2027 programme"
        elif pos.startswith("Monitor"):
            st = "Monitor"
        elif pos == "Rand due 2027":
            st = "Due 2027"
        elif pos.startswith("Advice"):
            st = "No works needed"
        elif src == "Planned renewal":
            st = "Not yet due"
        elif src == "Renewal not in Rand data":
            st = "Done"
        elif src == "Cancelled renewal order":
            st = "Cancelled"
        else:
            st = "Other"
        it["status"] = st
        # the Board paper's measure: due by 2026 on either Rand date, and what happened to it
        if src == "Planned renewal" and ((due and due <= 2026) or (due22 and due22 <= 2026)):
            it["overdue"] = True
            it["outcome"] = "Renewed" if pos.startswith("Renewed") else ("Repaired" if (repairs or 0) >= 1 else "In use")
        else:
            it["overdue"] = False
            it["outcome"] = ""
        # 2027 programme priority (Decent Homes failures are listed again as planned renewals, so count those once)
        pr = ""
        if st == "2027 programme" and src != "Decent Homes failure":
            m = re.search(r"(?:programme: |priority )(\d)", pos)
            pr = m.group(1) if m else ""
            label = re.sub(r"^.*?programme:?\s*", "", pos)
            label = re.sub(r"^\d\s*", "", label).strip(" ()") if m and "priority" not in pos else ""
            it["prog_label"] = {"1": "Urgent survey items", "2": "Decent Homes heating", "3": "Fire safety",
                                "5": "Cause of damp"}.get(pr, "") or label or "Failing components"
            if pr == "4":
                it["prog_label"] = "Kitchens and bathrooms (inspect first)" if "Kitchen" in pos else "Failing components"
        it["prio27"] = pr
        items.append(it)
    return items


def read_works_report(path):
    tables = docx_tables(path)
    inv = []
    t = find_table(tables, ["Date", "Supplier", "Invoice"])
    for r in t[1:]:
        if len(r) < 7 or not r[0] or r[1] == "Total":
            continue
        try:
            d = datetime.strptime(r[0], "%d/%m/%Y").date()
        except ValueError:
            continue
        inv.append({"date": d.isoformat(), "supplier": r[1], "invoice": r[2], "job": r[3], "property": r[4],
                    "work": r[5], "amount": num(r[6]) or 0, "scheme": scheme_of(r[4])})
    voids = []
    t = find_table(tables, ["Job order", "Raised", "Completed"])
    for r in t[1:]:
        if len(r) < 7 or not r[0]:
            continue
        def iso(s):
            try:
                return datetime.strptime(s, "%d/%m/%Y").date().isoformat()
            except ValueError:
                return ""
        voids.append({"job": r[0], "raised": iso(r[1]), "completed": iso(r[2]), "key": r[3], "address": r[4],
                      "work": r[5], "value": num(r[6]), "scheme": scheme_of(r[4])})
    return {"file": os.path.basename(path), "invoices": inv, "voids": voids}


# ---------- build ----------


def default_source():
    """Default survey folder from BUILDSCOPE_SOURCE_DIR or a local survey_files directory."""
    env_dir = os.environ.get("BUILDSCOPE_SOURCE_DIR", "").strip()
    if env_dir and os.path.isdir(env_dir):
        return env_dir
    here = os.path.abspath(os.path.dirname(sys.executable if getattr(sys, "frozen", False) else __file__))
    base = here if getattr(sys, "frozen", False) else os.path.dirname(here)
    local = os.path.join(base, "survey_files")
    if os.path.isdir(local):
        return local
    return ""


def build(final_phase):
    rand = os.path.join(final_phase, "1 Rand Final Report")
    files = {
        "report": latest(rand, "Final SCS Report*.docx"),
        "profile": latest(rand, "Appendix A*.xls*"),
        "stocklist": latest(rand, "Appendix C*.xlsx"),
        "pyramid": latest(os.path.join(final_phase, "3 Pyramid Exports"), "Property List*.xlsx"),
        "master": latest(os.path.join(final_phase, "6 Works Check and Programme"), "Rand Works Completed Check*.xlsx"),
        "works": latest(final_phase, "Stock Condition Survey - Detailed Works Report*.docx"),
    }
    data = {
        "built": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "source_folder": final_phase,
        "files": {k: {"name": os.path.relpath(v, final_phase),
                      "modified": datetime.fromtimestamp(os.path.getmtime(v)).strftime("%Y-%m-%d")} for k, v in files.items()},
        "report": read_report(files["report"]),
        "profile": read_profile(files["profile"]),
        "stock": read_stocklist(files["stocklist"]),
        "pyramid": read_pyramid_list(files["pyramid"]),
        "items": read_master(files["master"]),
    }
    data.update(read_works_report(files["works"]))
    data.pop("file", None)
    # link everything to a home where the address says which one
    homes = {}
    for it in data["items"]:
        if it["source"] == "Planned renewal" and it["uprn"]:
            homes.setdefault(it["uprn"], it["addr"])
    hi = HomeIndex(homes)
    for it in data["items"]:
        it["home"] = it["uprn"] if it["source"] == "Planned renewal" and it["uprn"] else hi.match(it["addr"])
    for x in data["invoices"]:
        x["home"] = hi.match(x["property"])
    for x in data["voids"]:
        x["home"] = hi.match(x["address"])
    return data


def write(data, out_path):
    tmp = out_path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, out_path)


if __name__ == "__main__":
    folder = sys.argv[1] if len(sys.argv) > 1 else default_source()
    d = build(folder)
    out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "scs.json")
    write(d, out)
    print(f"Wrote {out}: {len(d['items'])} items, {len(d['invoices'])} invoices, {len(d['voids'])} voids, "
          f"{len(d['stock'])} surveyed homes")
