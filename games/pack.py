#!/usr/bin/env python3
"""Упаковывает игры для раздачи с сервера и обновляет catalog.json.

    python3 games/pack.py

Для каждой папки games/<id>/ с manifest.json создаёт games/dist/<id>-<version>.zip
(отдаётся сервером как статика) и записывает в games/catalog.json размер и sha256 —
приложение сверяет их после скачивания. Описания для витрины лежат в games/listing.json.
"""
import hashlib, json, pathlib, zipfile

ROOT = pathlib.Path(__file__).resolve().parent
DIST = ROOT / "dist"
BASE_URL = "/games/packages"   # путь, по которому Symfony отдаёт архивы

def pack(game_dir):
    man = json.loads((game_dir / "manifest.json").read_text(encoding="utf-8"))
    DIST.mkdir(exist_ok=True)
    out = DIST / f"{man['id']}-{man['version']}.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for f in sorted(game_dir.rglob("*")):
            if f.is_file():
                # фиксированная дата — одинаковые файлы дают одинаковый архив и sha256
                info = zipfile.ZipInfo(str(f.relative_to(game_dir)), date_time=(2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                z.writestr(info, f.read_bytes())
    data = out.read_bytes()
    return man, {"url": f"{BASE_URL}/{out.name}", "size": len(data), "sha256": hashlib.sha256(data).hexdigest()}

def main():
    listing = json.loads((ROOT / "listing.json").read_text(encoding="utf-8"))
    built = {}
    for d in sorted(p for p in ROOT.iterdir() if (p / "manifest.json").exists()):
        man, pkg = pack(d)
        built[man["id"]] = (man, pkg)
        print(f"{man['id']} {man['version']}: {pkg['size']} байт, sha256 {pkg['sha256'][:12]}…")
    games = []
    for item in listing["games"]:
        g = dict(item)
        if g["id"] in built:
            man, pkg = built[g["id"]]
            g.update(status="available", title=man["title"], version=man["version"], entry=man["entry"],
                     orientation=man["orientation"], minAppVersion=man["minAppVersion"], package=pkg)
        else:
            g["status"] = "soon"
        games.append(g)
    (ROOT / "catalog.json").write_text(json.dumps({"games": games}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

if __name__ == "__main__":
    main()
