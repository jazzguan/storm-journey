# -*- coding: utf-8 -*-
"""D2 获取：从 Google 公开 ERA5 ARCO Zarr（免账号 HTTPS）读取真实格点场。
来源：gs://gcp-public-data-arco-era5（ERA5, Copernicus Climate Change Service, 含 ECMWF 许可 attribution）
方法：直接 HTTP GET zarr v2 chunk（blosc/lz4 压缩），numcodecs 解码，numpy 裁剪区域。
RH 说明：ARCO 不提供 relative_humidity；由 specific_humidity(q)、temperature(T)、气压层 p
按 ECMWF IFS 饱和水汽压公式（混合水/冰，alpha 系数）计算，公式与验证见 docs/methods.md。

用法：
  python scripts/fetch_era5.py --measure            # 实测候选数据集 chunk 体积/速度
  python scripts/fetch_era5.py --plan coarse        # 下载旅程窗口（1.5° 网格, 3h 间隔）
  python scripts/fetch_era5.py --plan fine          # 下载关键窗口（0.25° 网格, 6h 间隔, 少量时次）
"""
from __future__ import annotations

import argparse
import hashlib
import json
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from numcodecs import Blosc

ROOT = Path(__file__).resolve().parent.parent
RAW_OUT = ROOT / "data" / "raw" / "era5"
RAW_OUT.mkdir(parents=True, exist_ok=True)
EVID = ROOT / "evidence" / "d2_probe"
EVID.mkdir(parents=True, exist_ok=True)

BASE = "https://storage.googleapis.com/gcp-public-data-arco-era5/"
DATASETS = {
    "fine025": "ar/1959-2022-full_37-1h-0p25deg-chunk-1.zarr-v2/",
    "med070": "ar/1959-2022-6h-512x256_equiangular_conservative.zarr/",
    "coarse15": "ar/1959-2022-1h-240x121_equiangular_with_poles_conservative.zarr/",
}
CODEC = Blosc(cname="lz4", clevel=5, shuffle=Blosc.SHUFFLE)


def http_get(url: str, tries: int = 6, timeout: int = 180) -> bytes:
    last = None
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "storm-journey/2.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(min(20, 2 * (k + 1)))
    raise RuntimeError(f"GET failed {url}: {last}")


def head_size(url: str, tries: int = 4) -> int | None:
    for k in range(tries):
        try:
            req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "storm-journey/2.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return int(r.headers.get("Content-Length", 0))
        except Exception:  # noqa: BLE001
            time.sleep(2 * (k + 1))
    return None


def zarray(ds: str, arr: str) -> dict:
    return json.loads(http_get(BASE + ds + arr + "/.zarray"))


def zattrs(ds: str, arr: str) -> dict:
    try:
        return json.loads(http_get(BASE + ds + arr + "/.zattrs"))
    except Exception:  # noqa: BLE001
        return {}


def read_small_array(ds: str, arr: str) -> np.ndarray:
    meta = zarray(ds, arr)
    raw = http_get(BASE + ds + arr + "/0")
    buf = CODEC.decode(raw) if meta.get("compressor") else raw
    return np.frombuffer(buf, dtype=meta["dtype"]).reshape(meta["shape"])


def time_index(ds: str, target: datetime) -> tuple[int, np.ndarray, dict]:
    """返回 target 对应的索引、完整时间轴（ns）、attrs。"""
    attrs = zattrs(ds, "time")
    meta = zarray(ds, "time")
    n = meta["shape"][0]
    chunk = meta["chunks"][0]
    # 只读包含目标附近的首个 chunk 推断起点与步长（时间轴为等间隔）
    raw = http_get(BASE + ds + "time/0")
    buf = CODEC.decode(raw) if meta.get("compressor") else raw
    first = np.frombuffer(buf, dtype=meta["dtype"])[:chunk]
    units = attrs.get("units", "nanoseconds since 1970-01-01 00:00:00")
    # 解析 units
    scale, _, origin = units.partition(" since ")
    factor = {"nanoseconds": 1e-9, "microseconds": 1e-6, "milliseconds": 1e-3, "seconds": 1, "hours": 3600, "days": 86400}[scale]
    origin_s = origin.strip().replace("Z", "")
    fmt = "%Y-%m-%d %H:%M:%S" if " " in origin_s else "%Y-%m-%d"
    origin_dt = datetime.strptime(origin_s, fmt).replace(tzinfo=timezone.utc)
    t0 = first[0] * factor
    step = (first[1] - first[0]) * factor
    target_s = (target - origin_dt).total_seconds()
    idx = int(round((target_s - t0) / step))
    if idx < 0 or idx >= n:
        raise ValueError(f"target {target} out of range (n={n})")
    return idx, first, attrs


def fetch_chunk(ds: str, var: str, it: int) -> tuple[np.ndarray, dict]:
    meta = zarray(ds, var)
    shape = meta["shape"]
    chunks = meta["chunks"]
    key = f"{it // chunks[0]}.0.0.0" if len(shape) == 4 else f"{it // chunks[0]}.0.0"
    url = BASE + ds + var + "/" + key
    t0 = time.time()
    raw = http_get(url)
    dt = time.time() - t0
    buf = CODEC.decode(raw) if meta.get("compressor") else raw
    arr = np.frombuffer(buf, dtype=meta["dtype"]).reshape(chunks)
    info = {"url": url, "bytes": len(raw), "seconds": round(dt, 2),
            "MBps": round(len(raw) / 1e6 / max(dt, 0.01), 2),
            "sha256": hashlib.sha256(raw).hexdigest(), "chunk_key": key,
            "dtype": meta["dtype"], "chunk_shape": chunks}
    return arr, info


def measure():
    target = datetime(2019, 8, 9, 0, tzinfo=timezone.utc)
    rep = {"measuredAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "datasets": {}}
    for name, ds in DATASETS.items():
        entry = {}
        try:
            idx, first, attrs = time_index(ds, target)
            entry["time_index_20190809T00Z"] = idx
            entry["time_units"] = attrs.get("units")
            meta = zarray(ds, "specific_humidity")
            entry["q_shape"] = meta["shape"]
            entry["q_chunks"] = meta["chunks"]
            key = f"{idx}.0.0.0" if len(meta["shape"]) == 4 else f"{idx}.0.0"
            size = head_size(BASE + ds + "specific_humidity/" + key)
            entry["q_chunk_bytes"] = size
            if name != "fine025":  # fine 已知 ~100MB，仅 HEAD
                arr, info = fetch_chunk(ds, "specific_humidity", idx)
                entry["download"] = {k: v for k, v in info.items() if k != "sha256"}
                entry["q_range"] = [float(np.nanmin(arr)), float(np.nanmax(arr))]
            rep["datasets"][name] = entry
            print(name, json.dumps(entry, ensure_ascii=False))
        except Exception as e:  # noqa: BLE001
            entry["error"] = str(e)[:200]
            rep["datasets"][name] = entry
            print(name, "ERR", str(e)[:200])
    (EVID / "chunk_measure.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--measure", action="store_true")
    args = ap.parse_args()
    if args.measure:
        measure()