"""Controllo delle librerie dell'interfaccia (ui/vendor, fuori da git): tutti i file citati dal codice devono esserci.

La 1.6.29 e' stata costruita da una copia in cui mancavano le cartelle "dist" e "build" di ui/vendor (three.js, pdf.js,
OpenCascade, xlsx...): non si apriva piu' nessun modello 3D. build_portable.py chiama `check` prima della build, sulla
build finita e prima di ogni pubblicazione in "App per PC": se manca qualcosa si ferma.

    python tools/check_vendor.py [cartella ui]"""
import re
import sys
from pathlib import Path

CITED = re.compile(r"(?<![\w.:/-])/?vendor/([\w@.+/-]+\.(?:mjs|cjs|js|wasm|html|css|sf3))\b")
WEB_ONLY = ("pdf-lib/",)  # solo app per telefono (tools/build_web.py)
# file caricati con un percorso composto dal codice: non compaiono per intero nei sorgenti
ALWAYS = ["three/build/three.module.js", "web-ifc/web-ifc.wasm", "pdfjs/build/pdf.mjs", "pdfjs/build/pdf.worker.mjs",
          "pdfjs/web/viewer.html", "occt/dist/occt-import-js.js", "occt/dist/occt-import-js.wasm"]


def missing(ui: Path) -> list:
    """File di ui/vendor citati dall'interfaccia (o sempre necessari) che non esistono o sono vuoti."""
    need = set(ALWAYS)
    for f in [ui / "index.html", *sorted((ui / "js").rglob("*.js"))]:
        need.update(CITED.findall(f.read_text(encoding="utf-8", errors="replace")))
    out = []
    for n in sorted(need):
        if n.startswith(WEB_ONLY):
            continue
        p = ui / "vendor" / n
        if not p.is_file() or p.stat().st_size == 0:
            out.append(n)
    return out


def check(ui: Path) -> None:
    bad = missing(Path(ui))
    if bad:
        raise SystemExit(f"FERMO: in {ui} mancano {len(bad)} librerie dell'interfaccia, l'app non aprirebbe i file:\n  "
                         + "\n  ".join(bad) + "\nCopiare ui/vendor per intero (anche le cartelle dist e build) o lanciare tools/fetch_vendor.py")


if __name__ == "__main__":
    check(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "ui")
    print("librerie dell'interfaccia complete")
