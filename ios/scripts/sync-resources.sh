#!/usr/bin/env bash
# Копирует данные карты и пакеты игр в ресурсы iOS-приложения.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DST="$ROOT/ios/Yardam/Resources"
python3 "$ROOT/games/pack.py"
mkdir -p "$DST/Data" "$DST/GamePackages"
rm -f "$DST/GamePackages"/*.zip
cp "$ROOT/data/regions.geojson" "$ROOT/data/cities.json" "$ROOT/games/catalog.json" "$DST/Data/"
cp "$ROOT/games/dist/"*.zip "$DST/GamePackages/"
echo "resources synced: $(ls "$DST/GamePackages" | wc -l) game packages"
