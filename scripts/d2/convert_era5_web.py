# -*- coding: utf-8 -*-
"""把裁剪后的 ERA5 npz 转为前端按需加载的二进制 + manifest。
布局（每时次一个 .bin，C 顺序）：
  rh_f16  float16 [37,nlat,nlon]  相对湿度%（真值，含过饱和；地下层=NaN）
  u_f16/v_f16/t_f16/z_f16 float16 [10,nlat,nlon] 选定10层
  u10/v10/msl/sp float16 [nlat,nlon]
轴：lat 降序(48→10)，lon 升序(108→140)，level 升序(1→1000 hPa)。
地下层掩膜：p > surface_pressure 的格点置 NaN。
"""
import json
import struct
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path("/home/user/storm-data")
SRC = ROOT / "processed" / "era5_window"
OUT = ROOT / "processed" / "web_fields"
OUT.mkdir(parents=True, exist_ok=True)

SEL_LEVELS = [1000, 925, 850, 700, 600, 500, 400, 300, 250, 200]
DEMO_TAGS = ["20190808T12", "20190809T00", "20190809T18", "20190810T00", "20190811T12"]


def main():
    c = np.load(SRC / "coords.npz")
    lat, lon, level = c["lat"], c["lon"], c["level"]
    nlat, nlon = len(lat), len(lon)
    sel_idx = [int(np.where(level == p)[0][0]) for p in SEL_LEVELS]
    manifest = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "ERA5 (Copernicus C3S/ECMWF) via gs://gcp-public-data-arco-era5, 0.25deg, 37 pressure levels, hourly source subsampled 6h",
        "license": "Generated using Copernicus Climate Change Service information (2026). Attribution: ECMWF/C3S. Neither the European Commission nor ECMWF is responsible for any use that may be made of this information.",
        "region": {"lon": [float(lon[0]), float(lon[-1])], "lat": [float(lat[-1]), float(lat[0])]},
        "axes": {
            "lat": lat.astype(float).tolist(), "latOrder": "descending",
            "lon": lon.astype(float).tolist(), "lonOrder": "ascending",
            "level_hPa": level.astype(int).tolist(), "levelOrder": "ascending (1 hPa top .. 1000 hPa bottom)",
            "selectedLevels_hPa": SEL_LEVELS,
        },
        "shape": {"nlat": nlat, "nlon": nlon, "nlevel": len(level)},
        "nodata": "NaN (float16). Underground layers (p>surface_pressure) masked to NaN.",
        "rhNote": "RH derived from ERA5 q,T,p via ECMWF IFS saturation (mixed water/ice). Values may exceed 100% (ice supersaturation) and are preserved; tiny negatives clamped to 0.",
        "heightNote": "z = geopotential / 9.80665 (constant g0), metres. Approximate geopotential height.",
        "arrays": [
            {"name": "rh", "dtype": "float16", "shape": [len(level), nlat, nlon], "units": "%"},
            {"name": "u", "dtype": "float16", "shape": [len(SEL_LEVELS), nlat, nlon], "units": "m/s", "levels": SEL_LEVELS},
            {"name": "v", "dtype": "float16", "shape": [len(SEL_LEVELS), nlat, nlon], "units": "m/s", "levels": SEL_LEVELS},
            {"name": "t", "dtype": "float16", "shape": [len(SEL_LEVELS), nlat, nlon], "units": "K", "levels": SEL_LEVELS},
            {"name": "z", "dtype": "float16", "shape": [len(SEL_LEVELS), nlat, nlon], "units": "m", "levels": SEL_LEVELS},
            {"name": "u10", "dtype": "float16", "shape": [nlat, nlon], "units": "m/s"},
            {"name": "v10", "dtype": "float16", "shape": [nlat, nlon], "units": "m/s"},
            {"name": "msl", "dtype": "float16", "shape": [nlat, nlon], "units": "Pa"},
            {"name": "sp", "dtype": "float16", "shape": [nlat, nlon], "units": "Pa"},
        ],
        "timesteps": [],
    }
    # 预计算每个数组的字节偏移
    offsets = {}
    off = 0
    for a in manifest["arrays"]:
        n = int(np.prod(a["shape"]))
        a["offset"] = off
        a["bytes"] = n * 2
        off += n * 2
    manifest["bytesPerTimestep"] = off

    files = sorted(SRC.glob("era5_*.npz"))
    for fp in files:
        tag = fp.stem.replace("era5_", "")
        d = np.load(fp)
        sp = np.load(SRC / f"sp_{tag}.npy")  # Pa
        rh = d["relative_humidity"].copy()
        rh = np.maximum(rh, 0.0)
        # 地下层掩膜：level(hPa)*100 > sp(Pa)
        p_pa = level.astype(np.float32)[:, None, None] * 100.0
        underground = p_pa > sp[None, :, :]
        rh[underground] = np.nan
        parts = [
            rh.astype(np.float16),
            d["u_component_of_wind"][sel_idx].astype(np.float16),
            d["v_component_of_wind"][sel_idx].astype(np.float16),
            d["temperature"][sel_idx].astype(np.float16),
            d["geopotential_height"][sel_idx].astype(np.float16),
            d["10m_u_component_of_wind"].astype(np.float16),
            d["10m_v_component_of_wind"].astype(np.float16),
            d["mean_sea_level_pressure"].astype(np.float16),
            sp.astype(np.float16),
        ]
        blob = b"".join(p.tobytes(order="C") for p in parts)
        binfp = OUT / f"era5_{tag}.bin"
        binfp.write_bytes(blob)
        iso = f"2019-08-{tag[6:8]}T{tag[9:11]}:00:00Z"
        manifest["timesteps"].append({
            "tag": tag, "time": iso, "file": binfp.name, "bytes": len(blob),
            "demo": tag in DEMO_TAGS,
            "rhRange": [float(np.nanmin(rh)), float(np.nanmax(rh))],
        })
        print(tag, len(blob) / 1e6, "MB", "demo" if tag in DEMO_TAGS else "", flush=True)

    (OUT / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    total = sum(t["bytes"] for t in manifest["timesteps"])
    print(f"DONE {len(manifest['timesteps'])} timesteps, total {total/1e6:.1f}MB -> {OUT}")


if __name__ == "__main__":
    main()