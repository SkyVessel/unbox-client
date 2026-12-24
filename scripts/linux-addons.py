"""Stage only upstream Linux add-ons matching the repository lock files."""
import hashlib
import json
import os
from pathlib import Path
import tempfile
import urllib.request
import zipfile

root = Path(__file__).resolve().parents[1] / "src-tauri/resources"
url = "https://github.com/SkyVessel/unbox-client/releases/download/v0.2.27/beta-resources.zip"
sha = "42beac2dab25d72be0835bab01d24e8335b85025d485b3f53291acda431028c6"
entries = json.loads((root / "beta-mods-1.21.11.json").read_text())
for target in json.loads((root / "survival-mods-lock.json").read_text())["targets"]:
    if target["minecraft"] == "26.3" and target["loader"] in ("fabric", "neoforge"):
        entries.extend(target["mods"])
wanted = {e["resource"]: e["sha512"] for e in entries
          if e.get("resource") and not e["resource"].startswith("unbox-capes")}
if len(wanted) != 6 or any(Path(n).name != n or not n.endswith(".jar") for n in wanted):
    raise SystemExit("Review changed add-on manifest before packaging")
with tempfile.TemporaryDirectory() as folder:
    archive = Path(os.getenv("UNBOX_ADDONS_ZIP", Path(folder) / "addons.zip"))
    if "UNBOX_ADDONS_ZIP" not in os.environ:
        urllib.request.urlretrieve(url, archive)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != sha:
        raise SystemExit("Upstream archive digest mismatch")
    with zipfile.ZipFile(archive) as z:
        files = {n: z.read(n) for n in wanted}
    for name, content in files.items():
        if hashlib.sha512(content).hexdigest() != wanted[name]:
            raise SystemExit("Wrong pinned add-on: " + name)
        if (root / name).exists() and (root / name).read_bytes() != content:
            raise SystemExit("Refusing to replace local file: " + name)
    for name, content in files.items():
        if not (root / name).exists():
            (root / name).write_bytes(content)
        print(name, wanted[name])
