"""Avvia l'eseguibile impacchettato con dati di prova e controlla che il suo server risponda e consegni le librerie.
    python tests/avvia_exe.py "<...>/MB Desk.exe" """
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

d = tempfile.mkdtemp(prefix="mbd-exe")  # cartella nuova ogni volta: un istanza.json vecchio farebbe provare un indirizzo morto
p = subprocess.Popen([sys.argv[1]], env=dict(os.environ, LOCALAPPDATA=d))
f = os.path.join(d, "MBVisual", "istanza.json")
ok = False
try:
    for _ in range(180):
        if os.path.exists(f) and os.path.getsize(f):
            break
        time.sleep(1)
    i = json.load(open(f, encoding="utf-8"))
    ok = True
    for r in ("/?t=" + i["token"], "/vendor/three/build/three.module.js", "/vendor/web-ifc/web-ifc.wasm", "/vendor/pdfjs/build/pdf.mjs",
              "/vendor/libredwg/dist/libredwg-web.js"):
        q = urllib.request.Request(f"http://127.0.0.1:{i['port']}{r}", headers={"Cookie": "mbv=" + i["token"]})
        n = len(urllib.request.urlopen(q, timeout=30).read())
        print("  OK  ", r.split("?")[0], n)
        ok = ok and n > 1000
except Exception as e:  # noqa: BLE001
    print("  NO  ", e)
    ok = False
finally:
    subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True)
log = os.path.join(d, "MBVisual", "avvio.log")
if os.path.exists(log):
    print("  NO   avvio.log:", open(log, encoding="utf-8", errors="replace").read()[-600:])
    ok = False
print("app avviata" if ok else "L'APP NON PARTE COME DOVREBBE")
sys.exit(0 if ok else 1)
