# -*- coding: utf-8 -*-
"""补充下载 surface_pressure（用于地下层掩膜），与主窗口同时次。"""
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from fetch_era5 import DATASETS, fetch_chunk, time_index  # noqa: E402

OUT = Path("/home/user/storm-data/processed/era5_window")
DS = DATASETS["fine025"]
lat = np.load(OUT / "coords.npz")["lat"]
lon = np.load(OUT / "coords.npz")["lon"]
i0, i1 = 168, 321
j0, j1 = 432, 561
t = datetime(2019, 8, 8, 0, tzinfo=timezone.utc)
end = datetime(2019, 8, 12, 0, tzinfo=timezone.utc)
while t <= end:
    tag = t.strftime("%Y%m%dT%H")
    fp = OUT / f"sp_{tag}.npy"
    if not fp.exists():
        idx, _ = time_index(DS, t)
        arr, info = fetch_chunk(DS, "surface_pressure", idx)
        crop = arr[0, i0:i1, j0:j1].astype(np.float32)
        np.save(fp, crop)
        print(tag, "sp", info["bytes"] / 1e6, "MB", crop.min(), crop.max(), flush=True)
    t += timedelta(hours=6)
print("sp done")