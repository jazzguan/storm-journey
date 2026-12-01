# -*- coding: utf-8 -*-
"""下载并裁剪利奇马关键窗口的真实 ERA5 格点场（0.25°, 37 层, 6h 间隔）。
窗口：2019-08-08 00Z — 2019-08-12 00Z（覆盖峰值、温岭登陆、黄岛登陆）。
区域：lon 108–140, lat 10–48。
变量：q, T, u, v, z（压力层）+ 10m u/v, msl（地面）。
RH 由 q/T/p 按 ECMWF IFS 饱和水汽压公式计算（混合水/冰）。
每个时次保存裁剪后的 float32 npz；原始 chunk 的 URL/哈希/体积写入 manifest。
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_era5 import BASE, DATASETS, fetch_chunk, http_get, read_small_array, time_index, zarray, zattrs  # noqa: E402

ROOT = Path("/home/user/storm-data")
OUT = ROOT / "processed" / "era5_window"
OUT.mkdir(parents=True, exist_ok=True)
DS = DATASETS["fine025"]

T0 = datetime(2019, 8, 8, 0, tzinfo=timezone.utc)
T1 = datetime(2019, 8, 12, 0, tzinfo=timezone.utc)
STEP_H = 6
LON_MIN, LON_MAX = 108.0, 140.0
LAT_MIN, LAT_MAX = 10.0, 48.0

PRESSURE_VARS = ["specific_humidity", "temperature", "u_component_of_wind",
                 "v_component_of_wind", "geopotential"]
SURFACE_VARS = ["10m_u_component_of_wind", "10m_v_component_of_wind", "mean_sea_level_pressure"]

EPS = 0.621981  # Rd/Rv
T0K = 273.16
TI = 250.16
G0 = 9.80665


def rh_from_q(q, T, p_hpa):
    """ECMWF IFS 饱和水汽压（混合水/冰）→ 相对湿度 %。q kg/kg, T K, p hPa。"""
    p = p_hpa * 100.0
    es_w = 611.21 * np.exp(17.502 * (T - T0K) / (T - 32.19))
    es_i = 611.15 * np.exp(22.587 * (T - T0K) / (T + 0.7))
    alpha = np.clip((T - TI) / (T0K - TI), 0.0, 1.0) ** 2
    es = alpha * es_w + (1.0 - alpha) * es_i
    qs = EPS * es / (p - (1.0 - EPS) * es)
    rh = 100.0 * np.maximum(q, 0.0) / qs
    return rh.astype(np.float32)


def main():
    lat = read_small_array(DS, "latitude")   # 721, 90..-90
    lon = read_small_array(DS, "longitude")  # 1440, 0..359.75
    level = read_small_array(DS, "level")    # 37
    # 裁剪索引（lat 降序）
    li = np.where((lat >= LAT_MIN) & (lat <= LAT_MAX))[0]
    lo = np.where((lon >= LON_MIN) & (lon <= LON_MAX))[0]
    lat_c, lon_c = lat[li], lon[lo]
    i0, i1 = int(li.min()), int(li.max()) + 1
    j0, j1 = int(lo.min()), int(lo.max()) + 1
    print(f"region lat[{i0}:{i1}]={lat_c[0]}..{lat_c[-1]} ({len(lat_c)}), "
          f"lon[{j0}:{j1}]={lon_c[0]}..{lon_c[-1]} ({len(lon_c)})", flush=True)

    np.savez_compressed(OUT / "coords.npz", lat=lat_c.astype(np.float32),
                        lon=lon_c.astype(np.float32), level=level.astype(np.int32))

    manifest = {
        "dataset": "ERA5 pressure levels + single levels (0.25 deg, hourly source, 6h subsampled)",
        "source_bucket": "gs://gcp-public-data-arco-era5",
        "source_path": DS,
        "https_base": BASE + DS,
        "license": "Copernicus Climate Change Service / ECMWF; attribution required (CC-BY 4.0 style). Generated using Copernicus Climate Change Service information.",
        "downloadedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "region": {"lon": [LON_MIN, LON_MAX], "lat": [LAT_MIN, LAT_MAX],
                   "lat_index": [i0, i1], "lon_index": [j0, j1]},
        "window": {"start": T0.isoformat(), "end": T1.isoformat(), "step_hours": STEP_H},
        "axes": {"lat_descending": True, "lon_ascending": True, "level_hPa": level.tolist()},
        "rh_method": "RH=100*q/qs; qs=eps*es/(p-(1-eps)*es); es mixed water/ice (IFS alpha=((T-250.16)/(273.16-250.16))^2 clamped); eps=0.621981; es_w=611.21*exp(17.502*(T-273.16)/(T-32.19)); es_i=611.15*exp(22.587*(T-273.16)/(T+0.7)). q clamped >=0.",
        "height_method": "geopotential_height = geopotential / 9.80665 (constant g0 approximation)",
        "chunks": [], "timesteps": [],
    }

    steps = []
    t = T0
    while t <= T1:
        steps.append(t)
        t += timedelta(hours=STEP_H)

    for t in steps:
        tag = t.strftime("%Y%m%dT%H")
        fp = OUT / f"era5_{tag}.npz"
        idx, _ = time_index(DS, t)
        if fp.exists():
            print(f"skip {tag} (exists)", flush=True)
            manifest["timesteps"].append({"time": t.isoformat(), "file": fp.name, "time_index": idx})
            continue
        arrays = {}
        for var in PRESSURE_VARS:
            arr, info = fetch_chunk(DS, var, idx)  # (1,37,721,1440)
            crop = arr[0, :, i0:i1, j0:j1].astype(np.float32)  # (37, nlat, nlon)
            arrays[var] = crop
            info.update({"var": var, "time": t.isoformat(), "crop": [0, 37, i0, i1, j0, j1]})
            manifest["chunks"].append(info)
            print(f"  {tag} {var}: {info['bytes']/1e6:.1f}MB {info['MBps']}MB/s", flush=True)
        for var in SURFACE_VARS:
            arr, info = fetch_chunk(DS, var, idx)  # (1,721,1440)
            crop = arr[0, i0:i1, j0:j1].astype(np.float32)
            arrays[var] = crop
            info.update({"var": var, "time": t.isoformat(), "surface": True})
            manifest["chunks"].append(info)
        # 派生 RH 与位势高度
        p = level.astype(np.float32)[:, None, None]
        arrays["relative_humidity"] = rh_from_q(arrays["specific_humidity"], arrays["temperature"], p)
        arrays["geopotential_height"] = (arrays["geopotential"] / G0).astype(np.float32)
        arrays["wind_speed"] = np.sqrt(arrays["u_component_of_wind"] ** 2 +
                                       arrays["v_component_of_wind"] ** 2).astype(np.float32)
        np.savez_compressed(fp, **arrays)
        manifest["timesteps"].append({"time": t.isoformat(), "file": fp.name, "time_index": idx,
                                      "vars": list(arrays.keys()), "bytes": fp.stat().st_size})
        (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"saved {tag} ({fp.stat().st_size/1e6:.1f}MB)", flush=True)

    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DONE: {len(steps)} timesteps -> {OUT}", flush=True)


if __name__ == "__main__":
    main()