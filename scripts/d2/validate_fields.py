# -*- coding: utf-8 -*-
"""D2/M7 验证：RH 公式核对、独立 Magnus 交叉验证、轴方向、探针回查、地下掩膜、范围；
并生成 M7 体绘制专用合成测试体（常量/线性梯度/已知球结构，明确非真实数据）。
输出：evidence/fields_validation.json + processed/web_fields/test_volumes.bin
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

ROOT = Path("/home/user/storm-data")
SRC = ROOT / "processed" / "era5_window"
WEB = ROOT / "processed" / "web_fields"
EVID = ROOT / "evidence"

EPS = 0.621981
T0K = 273.16
TI = 250.16


def es_ifs(T):
    es_w = 611.21 * np.exp(17.502 * (T - T0K) / (T - 32.19))
    es_i = 611.15 * np.exp(22.587 * (T - T0K) / (T + 0.7))
    alpha = np.clip((T - TI) / (T0K - TI), 0, 1) ** 2
    return alpha * es_w + (1 - alpha) * es_i


def rh_ifs(q, T, p_hpa):
    p = p_hpa * 100.0
    es = es_ifs(T)
    qs = EPS * es / (p - (1 - EPS) * es)
    return 100.0 * np.maximum(q, 0) / qs


def rh_magnus(q, T, p_hpa):
    # 独立实现：Magnus es=6.112*exp(17.67*(T-273.15)/(T-29.65)) hPa（仅水，暖区近似）
    es = 6.112 * np.exp(17.67 * (T - 273.15) / (T - 29.65)) * 100.0
    qs = EPS * es / (p_hpa * 100.0 - (1 - EPS) * es)
    return 100.0 * np.maximum(q, 0) / qs


def main():
    rep = {"validatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "checks": []}

    def add(name, ok, detail):
        rep["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
        print(("PASS " if ok else "FAIL ") + name + "  " + str(detail)[:150])

    # 1. 公式自洽：q=qs → RH=100
    T = np.array([293.15, 273.15, 253.15, 233.15])
    p = np.array([1000.0, 850.0, 500.0, 300.0])
    es = es_ifs(T)
    qs = EPS * es / (p * 100 - (1 - EPS) * es)
    rh100 = rh_ifs(qs, T, p)
    add("RH公式自洽 q=qs→100%", np.allclose(rh100, 100.0, atol=1e-3), rh100.tolist())

    # 2. 独立 Magnus 交叉验证（暖区 T>=253K）
    d = np.load(SRC / "era5_20190809T00.npz")
    q = d["specific_humidity"]
    Tarr = d["temperature"]
    level = np.load(SRC / "coords.npz")["level"]
    warm = Tarr >= 253.15
    pp = np.broadcast_to(level.astype(np.float32)[:, None, None], q.shape)
    a = rh_ifs(q, Tarr, pp)[warm]
    b = rh_magnus(q, Tarr, pp)[warm]
    diff = np.abs(a - b)
    add("IFS vs 独立Magnus（暖区）RH差异中位数<2%",
        float(np.median(diff)) < 2.0,
        f"median={np.median(diff):.3f}% p95={np.percentile(diff,95):.3f}% max={diff.max():.2f}% n={warm.sum()}")

    # 3. 轴方向
    c = np.load(SRC / "coords.npz")
    add("lat降序 lon升序 level升序",
        bool(np.all(np.diff(c["lat"]) < 0) and np.all(np.diff(c["lon"]) > 0) and np.all(np.diff(c["level"]) > 0)),
        f"lat {c['lat'][0]}→{c['lat'][-1]}, lon {c['lon'][0]}→{c['lon'][-1]}, level {c['level'][0]}→{c['level'][-1]}")

    # 4. 探针回查（web bin vs npz，float16 容差）
    man = json.loads((WEB / "manifest.json").read_text(encoding="utf-8"))
    ts = next(t for t in man["timesteps"] if t["tag"] == "20190809T00")
    blob = (WEB / ts["file"]).read_bytes()
    rh_arr = man["arrays"][0]
    rh_web = np.frombuffer(blob, dtype=np.float16, count=int(np.prod(rh_arr["shape"])), offset=rh_arr["offset"]).reshape(rh_arr["shape"])
    rh_src = np.maximum(d["relative_humidity"], 0.0)
    sp = np.load(SRC / "sp_20190809T00.npy")
    under = (level.astype(np.float32)[:, None, None] * 100.0) > sp[None, :, :]
    rh_src_masked = rh_src.copy()
    rh_src_masked[under] = np.nan
    li, la, lo = 30, 76, 64  # 850hPa, ~29N, ~124E
    vw = float(rh_web[li, la, lo])
    vs = float(rh_src_masked[li, la, lo])
    add("探针回查 850hPa(29N,124E) web==src(float16)",
        (np.isnan(vw) and np.isnan(vs)) or abs(vw - vs) < 0.05,
        f"web={vw:.3f} src={vs:.3f} lat={c['lat'][la]} lon={c['lon'][lo]} level={level[li]}")

    # 5. 地下掩膜存在
    add("地下层掩膜产生NaN", bool(np.isnan(rh_web).any()),
        f"NaN count={int(np.isnan(rh_web).sum())} / {rh_web.size}")

    # 6. 范围
    ws = d["wind_speed"]
    add("变量范围合理", bool(np.nanmax(rh_src) < 200 and ws.max() < 80 and Tarr.min() > 150 and Tarr.max() < 330),
        f"RHmax={np.nanmax(rh_src):.1f}% windmax={ws.max():.1f}m/s T[{Tarr.min():.0f},{Tarr.max():.0f}]K")

    # 7. 合成测试体（M7 算法验证专用，非真实数据）
    n = 32
    zz, yy, xx = np.mgrid[0:n, 0:n, 0:n].astype(np.float32) / (n - 1)
    const = np.full((n, n, n), 50.0, np.float32)
    grad = (zz * 100.0).astype(np.float32)  # 沿 z 线性 0→100
    r = np.sqrt((xx - 0.5) ** 2 + (yy - 0.5) ** 2 + (zz - 0.5) ** 2)
    blobv = np.clip(100.0 * np.exp(-(r / 0.18) ** 2), 0, 100).astype(np.float32)
    test = {"purpose": "M7 ray-marching algorithm test ONLY (synthetic, NOT real data)",
            "shape": [n, n, n], "dtype": "float16",
            "volumes": [{"name": "constant50", "offset": 0},
                        {"name": "linearZ", "offset": n ** 3 * 2},
                        {"name": "gaussianBlob", "offset": n ** 3 * 4}]}
    tb = b"".join(v.astype(np.float16).tobytes() for v in (const, grad, blobv))
    (WEB / "test_volumes.bin").write_bytes(tb)
    (WEB / "test_volumes.json").write_text(json.dumps(test), encoding="utf-8")
    add("生成M7合成测试体(常量/梯度/球)", len(tb) == n ** 3 * 2 * 3, f"{len(tb)} bytes")

    (EVID / "fields_validation.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
    ok = sum(1 for x in rep["checks"] if x["ok"])
    print(f"\n{ok}/{len(rep['checks'])} -> evidence/fields_validation.json")


if __name__ == "__main__":
    main()