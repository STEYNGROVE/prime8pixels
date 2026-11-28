"""Normalize a licensed OSM regional XML or Geofabrik PBF to discovery snapshots."""
import argparse
import contextlib
import datetime
import json
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path

CATEGORIES = {
    "food": ("amenity", "restaurant"),
    "beauty": ("shop", "hairdresser"),
    "accommodation": ("tourism", "guest_house"),
}
BOUNDS = "28.26,-28.27,28.38,-28.16"


def entries(source):
    result = {category: {} for category in CATEGORIES}
    depth = 0
    for event, element in ET.iterparse(source, events=("start", "end")):
        if event == "start":
            depth += 1
            if depth == 1:
                root = element
            continue
        if depth != 2:
            depth -= 1
            continue
        if element.tag in ("node", "way", "relation"):
            fields = {tag.get("k"): tag.get("v") for tag in element.findall("tag")}
            name = fields.get("name", "").strip()[:100]
            ident = element.get("id", "")
            if name and ident.isascii() and ident.isdigit():
                for category, (key, value) in CATEGORIES.items():
                    if fields.get(key) == value and len(result[category]) < 100:
                        result[category].setdefault(name.casefold(), {
                            "name": name,
                            "source": f"https://www.openstreetmap.org/{element.tag}/{ident}",
                            "websiteListed": bool(fields.get("website") or fields.get("contact:website")),
                        })
        root.remove(element)
        depth -= 1
    return {category: list(rows.values()) for category, rows in result.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extract", type=Path)
    parser.add_argument("--source", required=True, help="Public HTTPS provenance URL")
    parser.add_argument("--as-of", required=True, help="UTC time when the extract was acquired")
    args = parser.parse_args()
    if not args.source.startswith(("https://api.openstreetmap.org/", "https://download.geofabrik.de/")):
        parser.error("Use an OpenStreetMap or Geofabrik source URL")
    date = datetime.datetime.fromisoformat(args.as_of.replace("Z", "+00:00"))
    if date.tzinfo is None or date > datetime.datetime.now(datetime.timezone.utc):
        parser.error("Supply a past acquisition time including its time zone")
    if args.extract.suffix == ".pbf":
        with subprocess.Popen(
            ["osmium", "extract", "-b", BOUNDS, "-o", "-", "-f", "osm", args.extract],
            stdout=subprocess.PIPE,
        ) as process:
            with contextlib.closing(process.stdout) as stream:
                records = entries(stream)
            if process.wait():
                raise SystemExit("Osmium extraction failed")
    else:
        with args.extract.open("rb") as stream:
            records = entries(stream)
    acquired = int(date.timestamp())
    print(json.dumps({category: {"provider": "regional", "sourceUrl": args.source,
        "verifiedAt": acquired, "confidence": "directory", "entries": rows}
        for category, rows in records.items()}, ensure_ascii=False))


if __name__ == "__main__":
    main()
