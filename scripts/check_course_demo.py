"""Independent checks for the numbers used in the classroom demo (Python 3.8+)."""
import json
import math
import struct
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / "public" / "data"


def wind_counts(manifest, tag, level, thresholds):
    """Read just one u/v layer directly from the distributed little-endian float16 file."""
    frame = next(t for t in manifest["timesteps"] if t["tag"] == tag)
    shape = manifest["shape"]
    count = shape["nlat"] * shape["nlon"]
    components = []
    with (DATA / "web_fields" / frame["file"]).open("rb") as stream:
        for name in ("u", "v"):
            meta = next(a for a in manifest["arrays"] if a["name"] == name)
            layer = meta["levels"].index(level)
            stream.seek(meta["offset"] + 2 * count * layer)
            components.append(struct.unpack(f"<{count}e", stream.read(2 * count)))
    winds = [math.hypot(u, v) for u, v in zip(*components) if math.isfinite(u) and math.isfinite(v)]
    return len(winds), [sum(w >= t for w in winds) for t in thresholds]


def edge_contributors(tracks, origin, destination, cell_size):
    sids = set()
    for sid, track in tracks.items():
        cells = [(math.floor(x / cell_size), math.floor(y / cell_size))
                 for x, y in zip(track["lon"], track["lat"])]
        for i, (a, b) in enumerate(zip(cells, cells[1:])):
            if (a, b) == (origin, destination) and track["t"][i + 1] - track["t"][i] <= 6:
                sids.add(sid)
                break
    return len(sids)


if __name__ == "__main__":
    manifest = json.loads((DATA / "web_fields" / "manifest.json").read_text("utf-8"))
    for tag, expected in [("20190808T00", [2796, 71]), ("20190810T00", [2086, 193])]:
        valid, counts = wind_counts(manifest, tag, 850, [20, 30])
        assert (valid, counts) == (19737, expected), (tag, valid, counts)
        for threshold, n in zip((20, 30), counts):
            print(f"{tag} UTC | 850 hPa | >= {threshold} m/s | {n}/{valid} = {n/valid:.2%}")

    storms = json.loads((DATA / "storms.json").read_text("utf-8"))
    count = edge_contributors(storms["tracks"], (26, 2), (25, 2), 5)
    assert count == 191, count
    print(f"5 deg grid | 132.5E 12.5N -> 127.5E 12.5N | {count} distinct storms")

