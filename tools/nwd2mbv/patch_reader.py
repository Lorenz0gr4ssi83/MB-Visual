"""Correzioni di MB Desk alla libreria nwd-reader, applicate da build.sh / build_mac.sh prima di compilare (rilanciabile).
    python patch_reader.py <cartella nwd-reader>
1. Il file si apre anche se un altro programma lo tiene aperto in scrittura (Navisworks, sincronizzazione di OneDrive).
2. Percorsi estesi di Windows (oltre 260 caratteri): std::filesystem::canonical di MinGW non li regge, restano come sono."""
import re
import sys
from pathlib import Path

R = Path(sys.argv[1])

p = R / "src" / "container.cpp"
s = p.read_text(encoding="utf-8")
s = s.replace("GENERIC_READ, FILE_SHARE_READ, nullptr,", "GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr,")
assert "FILE_SHARE_WRITE" in s, "container.cpp cambiato: rivedere la correzione"
p.write_text(s, encoding="utf-8", newline="\n")

HELPER = r'''
#include <filesystem>
#include <system_error>
// MB Desk (tools/nwd2mbv/patch_reader.py): percorsi estesi di Windows lasciati come sono
static std::filesystem::path mbv_canonical(const std::filesystem::path &p, std::error_code &ec) {
#ifdef _WIN32
  if (p.native().rfind(L"\\\\?\\", 0) == 0) { ec.clear(); return p; }
#endif
  return std::filesystem::canonical(p, ec);
}
'''
p = R / "src" / "project.cpp"
s = p.read_text(encoding="utf-8")
if "mbv_canonical" not in s:
    s = s.replace("std::filesystem::canonical(", "mbv_canonical(")
    assert "mbv_canonical" in s, "project.cpp cambiato: rivedere la correzione"
    i = [m.end() for m in re.finditer(r"^#include .*$", s, re.M)][-1]
    p.write_text(s[:i] + HELPER + s[i:], encoding="utf-8", newline="\n")
print("nwd-reader: correzioni di MB Desk presenti")
