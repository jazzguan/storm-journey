# -*- coding: utf-8 -*-
"""D2 可获得性探测：Google 公开 ERA5 ARCO Zarr（免账号 HTTPS）。
记录每个探测的 URL、HTTP 状态、关键元数据，输出 JSON 证据。
用法：python scripts/probe_era5.py
"""
import json
import ssl
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "d2_probe"
OUT.mkdir(parents=True, exist_ok=True)

BUCKET = "gcp-public-data-arco-era5"
BASE = f"https://storage.googleapis.com/{BUCKET}/"
API = f"https://storage.googleapis.com/storage/v1/b/{BUCKET}/o"


def get(url: str, tries: int = 5, timeout: int = 40) -> bytes:
    last = None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "storm-journey-probe/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (k + 1))
    raise RuntimeError(f"GET {url} failed after {tries}: {last}")


def main():
    report = {"probedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "bucket": BUCKET, "steps": []}

    # 1. 数据集列表
    prefixes = json.loads(get(API + "?prefix=ar/&delimiter=/")).get("prefixes", [])
    report["steps"].append({"step": "list ar/", "ok": True, "prefixes": prefixes})

    # 2. 候选数据集变量清单
    candidates = [
        "ar/1959-2022-full_37-1h-0p25deg-chunk-1.zarr-v2/",
        "ar/full_37-1h-0p25deg-chunk-1.zarr-v3/",
    ]
    for ds in candidates:
        try:
            j = json.loads(get(API + "?prefix=" + ds + "&delimiter=/"))
            variables = [p[len(ds):].rstrip("/") for p in j.get("prefixes", [])]
            report["steps"].append({"step": f"variables of {ds}", "ok": True, "variables": variables})
        except Exception as e:  # noqa: BLE001
            report["steps"].append({"step": f"variables of {ds}", "ok": False, "error": str(e)})

    # 3. v2 数据集关键数组元数据
    ds = candidates[0]
    for arr in ["relative_humidity", "u_component_of_wind", "v_component_of_wind", "temperature",
                "specific_humidity", "geopotential", "time", "level", "latitude", "longitude"]:
        try:
            meta = json.loads(get(BASE + ds + arr + "/.zarray"))
            report["steps"].append({"step": f"{ds}{arr}/.zarray", "ok": True, "meta": meta})
        except Exception as e:  # noqa: BLE001
            report["steps"].append({"step": f"{ds}{arr}/.zarray", "ok": False, "error": str(e)})

    (OUT / "era5_arco_probe.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    ok = sum(1 for s in report["steps"] if s["ok"])
    print(f"probe done: {ok}/{len(report['steps'])} steps ok -> evidence/d2_probe/era5_arco_probe.json")
    for s in report["steps"]:
        if not s["ok"]:
            print("FAIL:", s["step"], s.get("error", "")[:120])


if __name__ == "__main__":
    main()