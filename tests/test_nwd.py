"""Lettore Navisworks (nwd2mbv) con i file come stanno davvero nelle commesse: percorsi lunghi, cartelle di rete, lettere
accentate, file aperto da un altro programma.
    python tests/test_nwd.py <file.nwd> [nwd2mbv.exe]"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from mbvisual import longpath  # noqa: E402

longpath.install()
from mbvisual.paths import find_nwd2mbv  # noqa: E402

SRC = os.path.abspath(sys.argv[1])
EXE = sys.argv[2] if len(sys.argv) > 2 else str(find_nwd2mbv())
base = tempfile.mkdtemp(prefix="nwd")
ok = ko = n = 0


def prova(nome, p):
    global ok, ko, n
    n += 1
    out = os.path.join(base, f"esito{n}")
    r = subprocess.run([EXE, p, out], capture_output=True, timeout=600)
    j = Path(out + ".json")
    bene = r.returncode == 0 and j.exists() and len(json.loads(j.read_text(encoding="utf-8"))["meshes"]) > 0
    ok, ko = (ok + 1, ko) if bene else (ok, ko + 1)
    print(("  OK  " if bene else "  NO  ") + f"{nome} ({len(p)} caratteri)" + ("" if bene else "  " + (r.stderr + r.stdout).decode("utf-8", "replace").strip()[-200:]))


def copia(*parti, nome="Assieme à – 6″ (rev. 2).nwd"):
    d = os.path.join(base, *parti)
    os.makedirs(d, exist_ok=True)
    p = os.path.join(d, nome)
    shutil.copy(SRC, p)
    return p


LUNGA = "Cartella di commessa con un nome lungo 0123456789"
corto, lungo, lunghissimo = copia("a"), copia(*[LUNGA] * 5), copia(*[LUNGA] * 14)
rete = "\\\\localhost\\" + base[0] + "$"
prova("percorso normale", corto)
prova("percorso lungo", lungo)
prova("percorso lunghissimo", lunghissimo)
if os.path.exists(rete + "\\"):
    prova("cartella di rete", rete + corto[2:])
    prova("cartella di rete, percorso lungo", rete + lungo[2:])
with open(corto, "r+b"):
    prova("file aperto in scrittura da un altro programma", corto)
shutil.rmtree(longpath.lp(base), ignore_errors=True)
print(f"\n{ok} riuscite, {ko} non riuscite")
sys.exit(1 if ko else 0)
