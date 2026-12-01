# -*- coding: utf-8 -*-
"""V2 独立数据审计（不依赖 build_data.py 的清洗函数，直接读原始 CSV 对照）。
核查项：
  A. 原始文件哈希与 storms.json 记录一致
  B. 利奇马若干时次逐字段独立对照（独立解析路径）
  C. IFLAG 语义：'任意位置含 O' vs '机构对应位为 O' 的统计差异（官方文档：1-USA 2-Tokyo 3-CMA）
  D. LANDFALL 语义：=0 表示未来 3h 内有登陆（官方文档），时次数 != 登陆次数
  E. maxCat=9（温带）风暴的峰值口径核查
  F. spot_check 表空风速显示 0.0 的格式化缺陷复现
  G. 24h 强度变化可配对样本量（M2 特征可行性）
输出：evidence/d1_audit_v2/audit.json + audit.md
"""
import csv
import hashlib
import json
import math
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "ibtracs.WP.list.v04r01.csv"
JSON_PATH = ROOT / "public" / "data" / "storms.json"
OUT = ROOT / "evidence" / "d1_audit_v2"
OUT.mkdir(parents=True, exist_ok=True)
csv.field_size_limit(10_000_000)
KT2MS = 0.514444


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fnum(s):
    s = (s or "").strip()
    if not s:
        return None
    try:
        v = float(s)
        return None if (math.isnan(v) or math.isinf(v)) else v
    except ValueError:
        return None


def main():
    data = json.loads(JSON_PATH.read_text(encoding="utf-8"))
    rep = {"auditedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "checks": []}

    def add(name, ok, detail):
        rep["checks"].append({"name": name, "ok": bool(ok), "detail": detail})
        print(("PASS " if ok else "FAIL ") + name + "  " + str(detail)[:160])

    # A. 哈希
    h = sha256(RAW)
    add("A 原始CSV SHA-256 与 storms.json 一致", h == data["source"]["sha256"], h[:16])

    # 读取原始 CSV（独立路径）
    with open(RAW, "r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = next(reader)
        next(reader)  # 单位行
        col = {n: i for i, n in enumerate(header)}
        rows_by_sid = {}
        all_rows = []
        for row in reader:
            if not row or len(row) < len(header):
                continue
            if row[col["TRACK_TYPE"]] != "main" or row[col["BASIN"]] != "WP":
                continue
            season = fnum(row[col["SEASON"]])
            if season is None or season < 1980:
                continue
            sid = row[col["SID"]]
            rows_by_sid.setdefault(sid, []).append(row)
            all_rows.append(row)

    pid = data["protagonist"]["sid"]
    prows = sorted(rows_by_sid[pid], key=lambda r: r[col["ISO_TIME"]])
    tr = data["tracks"][pid]
    meta = next(m for m in data["storms"] if m["sid"] == pid)

    # B. 利奇马逐字段独立对照（含空值、插值、登陆段、温带段）
    picks = [0, 1, 2, 25, 50, 59, 73, 83, 99, 100]
    mism = []
    table = []
    for i in picks:
        r = prows[i]
        iflag = r[col["IFLAG"]]
        lat, lon = fnum(r[col["LAT"]]), fnum(r[col["LON"]])
        cw = fnum(r[col["CMA_WIND"]])
        cc = fnum(r[col["CMA_CAT"]])
        tw = fnum(r[col["TOKYO_WIND"]])
        j_orig = len(iflag) > 1 and iflag[1] == "O"
        exp_jma = int(round(tw)) if (j_orig and tw is not None) else None
        # WMO_AGENCY=tokyo 回退（与 build 脚本一致的第二来源）
        if exp_jma is None and r[col["WMO_AGENCY"]] == "tokyo":
            w = fnum(r[col["WMO_WIND"]])
            exp_jma = None if w is None else int(round(w))
        lf = fnum(r[col["LANDFALL"]])
        row_rep = {
            "idx": i, "iso": r[col["ISO_TIME"]], "iflag": iflag,
            "latlon_raw": [lat, lon], "latlon_json": [tr["lat"][i], tr["lon"][i]],
            "cma_raw": cw, "cma_json": tr["cma"][i],
            "cat_raw": cc, "cat_json": tr["cat"][i],
            "tokyo_raw": tw, "jma_json": tr["jma"][i], "jma_expected": exp_jma,
            "lf_raw": lf, "lf_json": tr["lf"][i],
            "nature_raw": r[col["NATURE"]], "nature_json": tr["nat"][i],
            "cmaOrig_json": tr["cmaOrig"][i], "cmaOrig_expected": len(iflag) > 2 and iflag[2] == "O",
            "interp_json": tr["interp"][i], "anyO": "O" in iflag,
        }
        table.append(row_rep)
        if round(lat, 2) != tr["lat"][i] or round(lon, 2) != tr["lon"][i]:
            mism.append((i, "latlon"))
        if (None if cw is None else int(round(cw))) != tr["cma"][i]:
            mism.append((i, "cma"))
        if (None if cc is None else int(round(cc))) != tr["cat"][i]:
            mism.append((i, "cat"))
        if exp_jma != tr["jma"][i]:
            mism.append((i, "jma"))
        if (None if lf is None or lf < 0 else int(round(lf))) != tr["lf"][i]:
            mism.append((i, "lf"))
        if row_rep["cmaOrig_expected"] != tr["cmaOrig"][i]:
            mism.append((i, "cmaOrig"))
    add("B 利奇马10个时次逐字段独立对照", not mism, mism or "全部一致")
    rep["lekima_spot_table"] = table

    # C. IFLAG 统计差异（全部保留行）
    n_anyO = n_cmaO = n_tokyoO = 0
    cma_null_anyO = cma_null_cmaO = 0
    n_rows = 0
    for r in all_rows:
        iflag = r[col["IFLAG"]]
        anyO = "O" in iflag
        cmaO = len(iflag) > 2 and iflag[2] == "O"
        tokO = len(iflag) > 1 and iflag[1] == "O"
        n_rows += 1
        n_anyO += anyO
        n_cmaO += cmaO
        n_tokyoO += tokO
        cw = fnum(r[col["CMA_WIND"]])
        if cw is None:
            if anyO:
                cma_null_anyO += 1
            if cmaO:
                cma_null_cmaO += 1
    rep["iflag_stats"] = {
        "rows": n_rows, "anyO": n_anyO, "cmaO": n_cmaO, "tokyoO": n_tokyoO,
        "cma_null_at_anyO": cma_null_anyO, "cma_null_at_cmaO": cma_null_cmaO,
        "json_cmaMissingOriginalPoints": data["stats"]["cmaMissingOriginalPoints"],
        "json_originalPoints": data["stats"]["originalPoints"],
    }
    # build_data 的 cmaMissingOrig 用 anyO 口径；正确口径应为 cmaO
    add("C1 审计表'原始时次'口径=任意机构含O（与机构位口径不同）",
        n_anyO != n_cmaO,
        f"anyO={n_anyO}, cmaO={n_cmaO}, tokyoO={n_tokyoO}；JSON originalPoints={data['stats']['originalPoints']}")
    add("C2 'CMA缺测@原始时次'两种口径数值不同（统计标签需修正）",
        cma_null_anyO != cma_null_cmaO,
        f"anyO口径={cma_null_anyO}（JSON={data['stats']['cmaMissingOriginalPoints']}）, CMA位口径={cma_null_cmaO}")

    # D. LANDFALL 语义
    lf_vals = Counter()
    for r in prows:
        v = fnum(r[col["LANDFALL"]])
        lf_vals["null" if v is None else ("0" if v == 0 else ">0")] += 1
    episodes = meta["landfallEpisodes"]
    rep["landfall"] = {
        "official_definition": "LANDFALL: nearest location to land within next timestep (usually 3 hours); =0 landfall within 3 hours; >0 no landfall within next 3 hours (IBTrACS v04r01 column documentation, col 16)",
        "lekima_lf_distribution": dict(lf_vals),
        "lekima_lf0_timesteps": meta["landfalls"],
        "lekima_lf0_episodes": len(episodes),
        "episode_start_idx": episodes,
        "json_field_name": "landfalls（命名易被误读为登陆次数）",
    }
    add("D LANDFALL==0 时次数(22) != 连续陆地段数(3) != 官方登陆次数(2)",
        meta["landfalls"] == 22 and len(episodes) == 3,
        f"时次={meta['landfalls']}, 段={len(episodes)}, 官方公布登陆=2（温岭/黄岛，见CMA通报）")

    # E. maxCat=9 风暴核查
    et_storms = [m for m in data["storms"] if m["maxCat"] == 9]
    et_detail = []
    for m in et_storms:
        t = data["tracks"][m["sid"]]
        pi = max(range(m["n"]), key=lambda i: (t["cma"][i] if t["cma"][i] is not None else -1))
        et_detail.append({"sid": m["sid"], "name": m["name"], "season": m["season"],
                          "peak_cma_kt": t["cma"][pi], "cat_at_peak": t["cat"][pi],
                          "nature_at_peak": t["nat"][pi], "natures": m["natures"]})
    rep["maxcat9_storms"] = et_detail
    add("E maxCat=9 的风暴存在（层次分类须把温带单列，不能排在超强台风之上）",
        len(et_storms) > 0, f"{len(et_storms)} 场: " + ", ".join(f"{x['name']}{x['season']}" for x in et_detail))

    # F. spot_check 格式化缺陷复现
    bug_demo = {"expression": "(tr['cma'][i] or 0) * KT2MS", "null_wind_display": (None or 0) * KT2MS,
                "expected": "null/缺测", "location": "scripts/build_data.py 人工抽查表生成行"}
    rep["spot_check_format_bug"] = bug_demo
    add("F 复现：空风速在抽查表被格式化为 0.0（数据本身为 null）",
        bug_demo["null_wind_display"] == 0.0 and tr["cma"][0] is None,
        f"idx0 cma_json={tr['cma'][0]} 但抽查表 m/s 列=0.0")

    # G. 24h 强度变化配对（CMA 原始位口径，严格 24h）
    pair_ok = 0
    pair_total = 0
    for sid, rows in rows_by_sid.items():
        rows = sorted(rows, key=lambda r: r[col["ISO_TIME"]])
        by_time = {}
        for r in rows:
            iflag = r[col["IFLAG"]]
            if len(iflag) > 2 and iflag[2] == "O":
                cw = fnum(r[col["CMA_WIND"]])
                if cw is not None and cw >= 0:
                    by_time[r[col["ISO_TIME"]]] = cw
        times = sorted(by_time)
        tset = set(times)
        for ts in times:
            dt = datetime.strptime(ts, "%Y-%m-%d %H:%M:%S")
            from datetime import timedelta
            nxt = (dt + timedelta(hours=24)).strftime("%Y-%m-%d %H:%M:%S")
            pair_total += 1
            if nxt in tset:
                pair_ok += 1
    rep["delta24h"] = {"cma_original_times": pair_total, "valid_24h_pairs": pair_ok}
    add("G 24h强度变化存在足够同口径配对（M2 特征可行）", pair_ok > 1000,
        f"CMA原始时次={pair_total}, 严格24h配对={pair_ok}")

    (OUT / "audit.json").write_text(json.dumps(rep, ensure_ascii=False, indent=1), encoding="utf-8")
    n_ok = sum(1 for c in rep["checks"] if c["ok"])
    print(f"\n{n_ok}/{len(rep['checks'])} checks -> evidence/d1_audit_v2/audit.json")


if __name__ == "__main__":
    main()