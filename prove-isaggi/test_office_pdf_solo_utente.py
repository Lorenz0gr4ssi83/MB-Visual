"""Ordine di Lorenzo (29/11/2026): niente conversioni automatiche dei file Office in PDF (le finestre "Pubblicazione in
corso" di Office). /api/convert le rifiuta (409 + istruzioni per i topi) se la richiesta non porta utente=1; l'interfaccia
di MB Desk (Salva con nome / Converti in / cloud) lo manda. Office NON viene avviato: convert.convert e' sostituito.

    "C:\\Users\\loren\\.mbvisual\\venv\\Scripts\\python.exe" prove-isaggi\\test_office_pdf_solo_utente.py
"""
import json
import os
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent.parent
dati = Path(tempfile.mkdtemp(prefix="mbd-officepdf-"))
os.environ["LOCALAPPDATA"] = str(dati)  # mai i dati veri
os.environ["MBV_STATISTICHE"] = str(dati / "statistiche.json")
os.environ["MBV_MAIL_DIR"] = str(dati / "posta")
os.environ["MBV_CLOUD_DIR"] = str(dati / "cloud")
sys.path.insert(0, str(ROOT))

from mbvisual import convert  # noqa: E402
from mbvisual.server import TOKEN, start_server  # noqa: E402

chiamate = []


def finta_conversione(src, out, update=None, opts=None):  # al posto di Word/Excel/PowerPoint
    chiamate.append((src, out))
    Path(out).write_text("finto", encoding="utf-8")
    return {"ok": True, "path": out}


convert.convert = finta_conversione

errori = []


def ok(cond, msg):
    print(("OK   " if cond else "NO   ") + msg)
    if not cond:
        errori.append(msg)


srv, port = start_server()


def chiama(metodo, percorso, query, corpo=None):
    q = urlencode({**query, "t": TOKEN})
    req = urllib.request.Request(f"http://127.0.0.1:{port}{percorso}?{q}", method=metodo,
                                 data=json.dumps(corpo).encode() if corpo is not None else None,
                                 headers={"Content-Type": "application/json"} if corpo is not None else {})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def aspetta(job):
    for _ in range(100):
        s, d = chiama("GET", "/api/job", {"id": str(job)})
        if d.get("done") or d.get("error") or d.get("state") in ("done", "error"):
            return d
        time.sleep(0.1)
    return {}


cartella = Path(tempfile.mkdtemp(prefix="mbd-officepdf-file-"))
for nome in ("relazione.docx", "gantt.xlsx", "slide.pptx", "vecchio.doc", "conti.xls"):
    (cartella / nome).write_bytes(b"PK\x03\x04 prova")
(cartella / "nota.txt").write_text("ciao", encoding="utf-8")

# 1) altri programmi (i topi): nessun PDF dai file Office, con le istruzioni
for nome in ("relazione.docx", "gantt.xlsx", "slide.pptx", "vecchio.doc", "conti.xls"):
    f = str(cartella / nome)
    s, d = chiama("GET", "/api/convert/targets", {"path": f})
    exts = [x["ext"] for x in d.get("targets", [])]
    ok(s == 200 and "pdf" not in exts and exts, f"{nome}: formati per altri programmi senza PDF ({', '.join(exts)})")
    ok("istruzioni" in d and "PDF" in d["istruzioni"], f"{nome}: la risposta porta le istruzioni per i topi")
    s, d = chiama("POST", "/api/convert", {"path": f}, {"out": str(cartella / (nome + ".pdf"))})
    ok(s == 409 and d.get("office_pdf") and not d.get("ok") and "istruzioni" in d, f"{nome} -> PDF senza utente=1: rifiutato (409)")
    # anche con utente diverso da "1"
    s, d = chiama("POST", "/api/convert", {"path": f, "utente": "0"}, {"out": str(cartella / (nome + ".pdf"))})
    ok(s == 409, f"{nome} -> PDF con utente=0: rifiutato")
ok(not chiamate, "nessuna conversione Office -> PDF partita per altri programmi")
ok(not any((cartella / (n + ".pdf")).exists() for n in ("relazione.docx", "gantt.xlsx", "slide.pptx")), "nessun PDF scritto")

# 2) le altre conversioni restano (nessuna funzione tolta)
s, d = chiama("POST", "/api/convert", {"path": str(cartella / "relazione.docx")}, {"out": str(cartella / "relazione.txt")})
ok(s == 200 and d.get("ok") and aspetta(d["job"]) is not None and chiamate[-1:] == [(str(cartella / "relazione.docx"), str(cartella / "relazione.txt"))],
   "docx -> txt per altri programmi: permesso")
s, d = chiama("POST", "/api/convert", {"path": str(cartella / "nota.txt")}, {"out": str(cartella / "nota.pdf")})
ok(s == 200 and d.get("ok"), "txt -> PDF (non Office): permesso")
time.sleep(0.5)

# 3) richiesta dell'utente (finestra di MB Desk, "Vedi" in un'anteprima): PDF permesso
s, d = chiama("GET", "/api/convert/targets", {"path": str(cartella / "gantt.xlsx"), "utente": "1"})
ok("pdf" in [x["ext"] for x in d.get("targets", [])], "xlsx con utente=1: il PDF e' tra i formati")
prima = len(chiamate)
s, d = chiama("POST", "/api/convert", {"path": str(cartella / "gantt.xlsx"), "utente": "1"}, {"out": str(cartella / "gantt.pdf")})
ok(s == 200 and d.get("ok"), "xlsx -> PDF con utente=1: accettato")
aspetta(d.get("job"))
time.sleep(0.3)
ok(len(chiamate) == prima + 1 and chiamate[-1][1].endswith("gantt.pdf"), "xlsx -> PDF con utente=1: conversione partita")

# 4) l'interfaccia di MB Desk manda utente=1; istanza.json porta la regola ai topi
for js in ("ui/js/app.js", "ui/js/cloud.js"):
    testo = (ROOT / js).read_text(encoding="utf-8")
    ok('api("convert", { path: src, utente: 1 }' in testo and 'api("convert_targets", { path: t.path, utente: 1 }' in testo,
       f"{js}: Salva con nome / Converti in chiedono la conversione come utente")
app = (ROOT / "app.py").read_text(encoding="utf-8")
ok('"istruzioni": [_convert_rule()]' in app and "ISTRUZIONI_PROGRAMMI" in app, "app.py: istanza.json porta le istruzioni per i topi")
ok("utente=1" in convert.ISTRUZIONI_PROGRAMMI and "Vedi" in convert.ISTRUZIONI_PROGRAMMI, "istruzioni: solo 'Vedi' porta utente=1")
for lang in ("it", "en"):
    j = json.loads((ROOT / "ui" / "i18n" / f"{lang}.json").read_text(encoding="utf-8"))
    ok("srv_convert.office_pdf_solo_utente" in j, f"testo del rifiuto in {lang}.json")

srv.shutdown()
import ast  # noqa: E402

for f in ("app.py", "mbvisual/server.py", "mbvisual/convert.py"):  # niente BOM: il controllo di I Saggi legge in utf-8
    try:
        ast.parse((ROOT / f).read_text(encoding="utf-8"), f)
        ok(True, f + ": sintassi valida letta in utf-8")
    except SyntaxError as e:
        ok(False, f + ": " + str(e))

print("ERRORI: " + "; ".join(errori) if errori else "TUTTO OK")
sys.exit(1 if errori else 0)
