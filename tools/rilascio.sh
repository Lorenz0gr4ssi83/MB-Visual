#!/bin/bash
# Rilascio completo di MB Desk con i controlli che fermano la pubblicazione se qualcosa non va (regola del 04/12/2026).
#   bash tools/rilascio.sh "<note della versione>" [file da aprire nell'app prima di pubblicare]...
# Si lancia dalla copia di lavoro del commit gia' inviato su origin/main. Passi: build e setup; librerie complete; interfaccia della
# build uguale ai sorgenti; lettore NWD; un file per i tipi principali + quelli indicati aperti nell'app; avvio dell'eseguibile vero;
# poi Desktop\MB Desk, App per PC + Drive, telefono, GitHub.
set -eo pipefail
NOTE="$1"; shift
W="$(cd "$(dirname "$0")/.." && pwd)"; cd "$W"
P="$USERPROFILE/.mbvisual/venv/Scripts/python.exe"; D="$USERPROFILE/.mbvisual/dist"; I="$D/MB Desk/_internal"
R="$USERPROFILE/OneDrive - MB Engineering srl/ai-engineering-workspace/MB Visual"; DK="$USERPROFILE/OneDrive/Desktop/MB Desk"
REPO="Lorenz0gr4ssi83/MB-Visual-Rilasci"; export PYTHONIOENCODING=utf-8
V=$(sed -n 's/^VERSION = "\(.*\)".*/\1/p' app.py | tr -d '\r'); C=$(git rev-parse HEAD)
git fetch -q; [ "$(git rev-parse origin/main)" = "$C" ] || { echo "FERMO: origin/main non e' questo commit"; exit 1; }
LAV=$(mktemp -d); echo "MB Desk $V ($C), lavoro in $LAV"

# MBV_RIPRENDI=1: la build di questa versione c'e' gia' ed e' stata collaudata (si era fermato un passo successivo)
if [ -z "$MBV_RIPRENDI" ]; then
"$P" tools/build_portable.py --no-publish > "$LAV/build.log" 2>&1 || { tail -n 20 "$LAV/build.log"; exit 1; }
"$P" tools/build_setup.py > "$LAV/setup.log" 2>&1 || { tail -n 20 "$LAV/setup.log"; exit 1; }
fi
grep -q "\"$V\"" "$I/build.json"; test -s "$D/MBDesk-Setup-$V.exe"
"$P" tools/check_vendor.py "$I/ui"
diff -rq ui "$I/ui"
"$P" tests/test_nwd.py "$(cygpath -w "$USERPROFILE/.mbvisual/formati-utente/clampa.nwd")" "$(cygpath -w "$I/bin/nwd2mbv.exe")"

apri() { # cartella con manifest.json, altri argomenti: tutti i file devono aprirsi
  node tests/test_all_formats.mjs "$(cygpath -w "$1")" --out "$(cygpath -w "$LAV/esito")" --timeout 900 "${@:2}" > "$LAV/apri.txt" 2>&1 || { grep "^\[" "$LAV/apri.txt"; echo "FERMO: un file non si apre"; exit 1; }
  grep "^\[" "$LAV/apri.txt"
}
if [ -z "$MBV_RIPRENDI" ]; then
apri "$USERPROFILE/.mbvisual/formati-campioni-2" --only ifc,nwd,step,dwg,dxf,pdf,xlsx,docx,glb,skp,kmz,vsdx,epub,ipt,sldprt
for f in "$@"; do
  echo "$f"; mkdir -p "$LAV/m"
  "$P" -c "import json,sys;json.dump({'items':[{'ext':sys.argv[2].rsplit('.',1)[-1].lower(),'cat':'navisworks','file':sys.argv[2]}]},open(sys.argv[1],'w'))" "$(cygpath -w "$LAV/m/manifest.json")" "$f"
  apri "$LAV/m"
done
fi
"$P" tests/avvia_exe.py "$(cygpath -w "$D/MB Desk/MB Desk.exe")"

echo "CONTROLLI SUPERATI: pubblico la $V"
cp "$D/MBDesk-Setup-$V.exe" "$D/MBVisual-Setup-$V.exe"
cp "$D/MBDesk-Setup-$V.exe" "$DK/"; cmp "$D/MBDesk-Setup-$V.exe" "$DK/MBDesk-Setup-$V.exe"
find "$DK" -maxdepth 1 -name "MBDesk-Setup-*.exe" ! -name "MBDesk-Setup-$V.exe" -print -delete
echo "setup in Desktop/MB Desk"
(cd "$R" && git merge -q --ff-only origin/main && "$P" tools/build_portable.py --solo-pubblica --no-web 2>&1 | tail -n 3 && "$P" tools/check_vendor.py "App per PC/_internal/ui")
# da qui in poi un servizio che non risponde non ferma gli altri: si riprova
ESITO=0
for k in 1 2 3; do (cd "$R" && "$P" tools/publish_web.py "$C" 2>&1 | tail -n 1) && break; [ $k = 3 ] && { echo "TELEFONO NON PUBBLICATO"; ESITO=1; }; done
gh release view "v$V" --repo $REPO > /dev/null 2>&1 || gh release create "v$V" --draft --repo $REPO --title "MB Desk $V" --notes "$NOTE"
for k in 1 2 3 4; do
  gh release upload "v$V" "$D/MBDesk-Setup-$V.exe" "$D/MBVisual-Setup-$V.exe" --clobber --repo $REPO > "$LAV/gh.txt" 2>&1 && break
  [ $k = 4 ] && { tail -n 3 "$LAV/gh.txt"; echo "GITHUB NON PUBBLICATO"; exit 1; }
done
gh release edit "v$V" --draft=false --latest --repo $REPO
gh release list --repo $REPO -L 2
exit $ESITO
