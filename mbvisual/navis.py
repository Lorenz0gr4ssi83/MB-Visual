"""NWD/NWC/NWF senza Navisworks: nwd2mbv scrive gerarchia e proprieta' (json) e geometria (bin) in una cartella di cache.
Modelli enormi (campo "big" del json): proprieta' in modello.props con indice modello.pidx, lette solo a richiesta."""
import hashlib
import os
import shutil
import subprocess
import time

from .i18n import t
from .paths import NO_WINDOW, TEMP_DIR, find_nwd2mbv

CACHE = TEMP_DIR / "navisworks"
MAX_CACHE = 20 << 30


def _prune(keep):
    """Cache oltre 20 GB: si cancellano i modelli aperti da piu' tempo."""
    try:
        dirs = [(d.stat().st_mtime, sum(f.stat().st_size for f in d.iterdir() if f.is_file()), d) for d in CACHE.iterdir() if d.is_dir()]
    except OSError:
        return
    tot = sum(s for _m, s, _d in dirs)
    for _m, s, d in sorted(dirs, key=lambda x: x[0]):
        if tot <= MAX_CACHE:
            break
        if d != keep:
            shutil.rmtree(d, ignore_errors=True)
            tot -= s


def read(path, update=None):
    exe = find_nwd2mbv()
    if not exe or not os.path.exists(exe):
        raise RuntimeError(t("srv_server.lettore_navisworks_non_incluso_questa"))
    st = os.stat(path)
    # nella chiave anche la data del lettore: un lettore aggiornato rifa' la lettura
    key = hashlib.sha1(f"{path}|{st.st_size}|{st.st_mtime}|{os.path.getmtime(exe)}".encode()).hexdigest()[:16]
    out = CACHE / key
    out.mkdir(parents=True, exist_ok=True)
    js, bn = out / "modello.json", out / "modello.bin"
    if js.exists():
        os.utime(out)
    else:
        log = out / "lettore.txt"
        with open(log, "wb") as f:
            try:
                p = subprocess.Popen([exe, path, str(out / "modello")], stdout=f, stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
            except OSError as e:  # lettore bloccato (antivirus, criteri aziendali) o tolto dopo l'installazione
                raise RuntimeError(t("srv_server.lettura_file_navisworks_non_riuscita") + f"avvio del lettore: {e}") from e
            while p.poll() is None:
                time.sleep(0.2)
                if update and bn.exists():
                    update(message=t("srv_server.nwd_avanzamento", bn.stat().st_size >> 20))
        if p.returncode != 0 or not js.exists():
            msg = log.read_bytes().decode("utf-8", "replace").strip()[-400:]
            shutil.rmtree(out, ignore_errors=True)
            raise RuntimeError(t("srv_server.lettura_file_navisworks_non_riuscita") + f"codice {p.returncode & 0xffffffff:#x}" + (f": {msg}" if msg else ""))
        _prune(out)
    return {"json": str(js), "bin": str(bn), "props": str(out / "modello.props"), "pidx": str(out / "modello.pidx")}
