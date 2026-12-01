#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
风暴之迹 · 数据构建脚本
把 NOAA NCEI IBTrACS v04r01 的西北太平洋 CSV 清洗为前端直接加载的紧凑 JSON，
并输出数据审计报告与人工抽查表。

用法：
    python scripts/build_data.py                 # 使用默认路径
    python scripts/build_data.py --raw <csv> --out <dir>

输入：data/raw/ibtracs.WP.list.v04r01.csv（IBTrACS v04r01，CSV 缺测为空单元格）
输出：public/data/storms.json、docs/data_audit.md、docs/spot_check.md

口径说明（详见 DATA_NOTES.md）：
- 只保留 TRACK_TYPE == 'main' 的主轨迹点，丢弃 spur / PROVISIONAL 等。
- 只保留 SEASON >= 1980 的风暴（卫星时代，与 IBTrACS since1980 子集口径一致）。
- 位置：LAT / LON（IBTrACS 综合位置，度）。
- 强度（主口径）：CMA_WIND，中国气象局 2 分钟平均最大风速，原始单位 m/s，IBTrACS 已换算为 kt；
  前端换算回 m/s 使用 ×0.514444。CMA_CAT 为国标 GB/T 28591-2012 等级（0-9）。
- 强度（对照口径）：WMO_WIND / WMO_PRES，仅当 WMO_AGENCY == 'tokyo' 时采用，JMA 10 分钟平均，单位 kt / hPa。
- 时间：ISO_TIME 为 UTC；前端展示时另换算为北京时间（UTC+8）并明确标注。
- 登陆：LANDFALL == 0 表示该时次到下一时次之间最近陆地距离为 0（IBTrACS 基于海岸线掩膜推算，3 小时分辨率），
  与官方公布的登陆时间/地点不是同一口径，仅作参考。
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import sys
from collections import Counter, OrderedDict
from datetime import datetime, timezone

csv.field_size_limit(10_000_000)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
DEFAULT_RAW = os.path.join(ROOT, "data", "raw", "ibtracs.WP.list.v04r01.csv")
DEFAULT_OUT = os.path.join(ROOT, "public", "data")
DEFAULT_DOCS = os.path.join(ROOT, "docs")

SEASON_MIN = 1980
BASIN = "WP"
KT2MS = 0.514444

# 候选主角台风（名称, 季节）。选择理由与审计结果见 docs/DATA_NOTES.md / DESIGN_AND_STORY.md
CANDIDATES = [
    ("LEKIMA", 2019),
    ("MANGKHUT", 2018),
    ("HAGIBIS", 2019),
    ("YAGI", 2024),
    ("DOKSURI", 2023),
    ("HAIYAN", 2013),
    ("MUIFA", 2022),
    ("IN-FA", 2021),
    ("SAOMAI", 2006),
    ("RAMMASUN", 2014),
]
PROTAGONIST = ("LEKIMA", 2019)

CMA_CAT_NAMES = {
    0: "弱于热带低压",
    1: "热带低压",
    2: "热带风暴",
    3: "强热带风暴",
    4: "台风",
    5: "强台风",
    6: "超强台风",
    7: "超强台风",  # 文档中 6/7 均为 Super Typhoon
    9: "温带气旋",
}
NATURE_NAMES = {
    "TS": "热带气旋",
    "TD": "热带低压",
    "ET": "温带气旋",
    "DS": "消散",
    "SS": "副热带风暴",
    "NR": "未报告",
    "MX": "混合/矛盾",
}


def fnum(s: str):
    s = (s or "").strip()
    if s == "":
        return None
    try:
        v = float(s)
    except ValueError:
        return None
    if math.isnan(v) or math.isinf(v):
        return None
    return v


def inum(s: str):
    v = fnum(s)
    return None if v is None else int(round(v))


def sha256_of(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def parse_time(s: str) -> datetime:
    return datetime.strptime(s.strip(), "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default=DEFAULT_RAW)
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--docs", default=DEFAULT_DOCS)
    args = ap.parse_args()

    if not os.path.isfile(args.raw):
        print(f"[ERROR] raw CSV not found: {args.raw}", file=sys.stderr)
        return 2
    os.makedirs(args.out, exist_ok=True)
    os.makedirs(args.docs, exist_ok=True)

    raw_sha = sha256_of(args.raw)
    raw_size = os.path.getsize(args.raw)

    # ---------- 读取 ----------
    with open(args.raw, "r", encoding="utf-8", newline="") as f:
        reader = csv.reader(f)
        header = next(reader)
        units = next(reader)  # 第二行是单位行，跳过
        col = {name: i for i, name in enumerate(header)}
        needed = ["SID", "SEASON", "NUMBER", "BASIN", "NAME", "ISO_TIME", "NATURE", "LAT", "LON",
                  "WMO_WIND", "WMO_PRES", "WMO_AGENCY", "TRACK_TYPE", "DIST2LAND", "LANDFALL", "IFLAG",
                  "CMA_WIND", "CMA_PRES", "CMA_CAT", "TOKYO_WIND", "TOKYO_PRES", "STORM_SPEED"]
        missing_cols = [c for c in needed if c not in col]
        if missing_cols:
            print(f"[ERROR] columns missing in CSV: {missing_cols}", file=sys.stderr)
            return 2

        stats = Counter()
        storms: "OrderedDict[str, list]" = OrderedDict()
        for row in reader:
            if not row or len(row) < len(header):
                stats["rows_malformed"] += 1
                continue
            stats["rows_total"] += 1
            if row[col["TRACK_TYPE"]] != "main":
                stats["rows_dropped_non_main_track"] += 1
                continue
            if row[col["BASIN"]] != BASIN:
                stats["rows_dropped_other_basin"] += 1
                continue
            season = inum(row[col["SEASON"]])
            if season is None or season < SEASON_MIN:
                stats["rows_dropped_season"] += 1
                continue
            lat, lon = fnum(row[col["LAT"]]), fnum(row[col["LON"]])
            if lat is None or lon is None or not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
                stats["rows_dropped_invalid_coord"] += 1
                continue
            try:
                parse_time(row[col["ISO_TIME"]])
            except ValueError:
                stats["rows_dropped_invalid_time"] += 1
                continue
            stats["rows_kept"] += 1
            sid = row[col["SID"]]
            storms.setdefault(sid, []).append(row)

    # ---------- 逐风暴整理 ----------
    metas = []
    tracks = {}
    dropped_storms = Counter()
    for sid, rows in storms.items():
        rows.sort(key=lambda r: r[col["ISO_TIME"]])
        season = inum(rows[0][col["SEASON"]])
        names = Counter(r[col["NAME"]] for r in rows).most_common(1)[0][0]
        name = names if names else "UNNAMED"
        number = inum(rows[0][col["NUMBER"]])
        t0 = parse_time(rows[0][col["ISO_TIME"]])
        t1 = parse_time(rows[-1][col["ISO_TIME"]])

        t, lat, lon, cma, cat, jma, pres, cmaPres, nat, d2l, lf, spd = [], [], [], [], [], [], [], [], [], [], [], []
        interp, cma_orig, jma_orig = [], [], []
        cma_missing = jma_missing = pres_missing = 0
        cma_missing_orig = jma_missing_orig = 0
        n_orig = 0
        agencies = Counter()
        natures = Counter()
        landfall_idx = []
        prev_lf = None
        landfall_episodes = []
        for r in rows:
            tt = parse_time(r[col["ISO_TIME"]])
            t.append(round((tt - t0).total_seconds() / 3600.0, 3))
            lat.append(round(fnum(r[col["LAT"]]), 2))
            lon.append(round(fnum(r[col["LON"]]), 2))
            # IFLAG：15 个字符对应各机构；'O' 原始值，'P' 位置为原始但强度为插值，空格表示该机构无数据
            iflag = (r[col["IFLAG"]] if len(r[col["IFLAG"]]) >= 3 else "   ")
            has_original = "O" in iflag
            is_interp = not has_original
            interp.append(is_interp)
            c_orig = iflag[2] == "O"
            j_orig = iflag[1] == "O"
            cma_orig.append(c_orig)
            jma_orig.append(j_orig)
            if has_original:
                n_orig += 1
            cw = fnum(r[col["CMA_WIND"]])
            cc = inum(r[col["CMA_CAT"]])
            if cw is not None and cw < 0:
                cw = None
            cma.append(None if cw is None else int(round(cw)))
            cat.append(cc if (cc is not None and 0 <= cc <= 9) else None)
            if cw is None:
                cma_missing += 1
                if c_orig:
                    cma_missing_orig += 1
            agency = r[col["WMO_AGENCY"]]
            agencies[agency if agency.strip() else "(空：插值时次或无 WMO 机构)"] += 1
            # JMA 口径：优先 TOKYO_*（与 WMO_AGENCY==tokyo 时的 WMO_* 一致），仅在原始时次取值
            jw = fnum(r[col["TOKYO_WIND"]]) if j_orig else None
            jp = fnum(r[col["TOKYO_PRES"]]) if j_orig else None
            if jw is None and agency == "tokyo":
                jw = fnum(r[col["WMO_WIND"]])
            if jp is None and agency == "tokyo":
                jp = fnum(r[col["WMO_PRES"]])
            if jw is not None and jw < 0:
                jw = None
            if jp is not None and (jp < 0 or jp > 2000):
                jp = None
            jma.append(None if jw is None else int(round(jw)))
            pres.append(None if jp is None else int(round(jp)))
            if jw is None:
                jma_missing += 1
                if j_orig:
                    jma_missing_orig += 1
            if jp is None:
                pres_missing += 1
            cp = fnum(r[col["CMA_PRES"]])
            cmaPres.append(None if cp is None or cp <= 0 else int(round(cp)))
            natures[r[col["NATURE"]]] += 1
            nat.append(r[col["NATURE"]])
            d = inum(r[col["DIST2LAND"]])
            d2l.append(None if d is None or d < 0 else d)
            l = inum(r[col["LANDFALL"]])
            lfv = None if l is None or l < 0 else l
            lf.append(lfv)
            if lfv == 0:
                landfall_idx.append(len(t) - 1)
                if prev_lf is None or prev_lf != 0:
                    landfall_episodes.append(len(t) - 1)
            prev_lf = lfv
            s = fnum(r[col["STORM_SPEED"]])
            spd.append(None if s is None or s < 0 else int(round(s)))

        n = len(t)
        if n < 2:
            dropped_storms["fewer_than_2_points"] += 1
            continue
        if all(v is None for v in cma) and all(v is None for v in jma):
            dropped_storms["no_intensity_at_all"] += 1
            continue
        if all(v is None for v in cma):
            dropped_storms["no_cma_intensity"] += 1
            continue

        valid_cma = [v for v in cma if v is not None]
        valid_pres = [v for v in pres if v is not None]
        # 峰值优先使用原始（非插值）时次；若该风暴没有原始时次则退回全部时次
        orig_cma = [cma[i] for i in range(n) if cma[i] is not None and cma_orig[i]]
        peak_pool = orig_cma if orig_cma else valid_cma
        max_cma = max(peak_pool) if peak_pool else None
        max_cat = None
        max_cat_is_orig = False
        if peak_pool:
            pool_idx = [i for i in range(n) if cma[i] is not None and (bool(orig_cma) <= cma_orig[i])]
            best = max(pool_idx, key=lambda i: cma[i])
            max_cat = cat[best]
            max_cat_is_orig = cma_orig[best]
        # 轨迹长度（km，haversine）
        length_km = 0.0
        for i in range(1, n):
            length_km += haversine(lat[i - 1], lon[i - 1], lat[i], lon[i])
        # 转向角：相邻段方位角变化的最大值（度），用于识别明显转向
        bearings = []
        for i in range(1, n):
            bearings.append(bearing(lat[i - 1], lon[i - 1], lat[i], lon[i]))
        max_turn = 0.0
        if len(bearings) >= 2:
            for i in range(1, len(bearings)):
                max_turn = max(max_turn, abs(angle_diff(bearings[i], bearings[i - 1])))
        lons = [v for v in lon if v is not None]
        lats = [v for v in lat if v is not None]
        meta = {
            "sid": sid,
            "name": name,
            "number": number,
            "season": season,
            "start": t0.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "end": t1.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "n": n,
            "hours": round((t1 - t0).total_seconds() / 3600.0, 1),
            "maxCma": max_cma,
            "maxCat": max_cat,
            "minPres": min(valid_pres) if valid_pres else None,
            "minCmaPres": min([v for v in cmaPres if v is not None]) if any(v is not None for v in cmaPres) else None,
            "cmaMissing": cma_missing,
            "jmaMissing": jma_missing,
            "presMissing": pres_missing,
            "origPoints": n_orig,
            "cmaMissingOrig": cma_missing_orig,
            "jmaMissingOrig": jma_missing_orig,
            "maxCatIsOrig": max_cat_is_orig,
            "landfalls": len(landfall_idx),
            "landfallEpisodes": landfall_episodes,
            "firstLandfallIdx": landfall_episodes[0] if landfall_episodes else None,
            "bbox": [min(lons), min(lats), max(lons), max(lats)],
            "lengthKm": int(round(length_km)),
            "maxTurn": round(max_turn, 1),
            "agencies": dict(agencies),
            "natures": dict(natures),
        }
        metas.append(meta)
        tracks[sid] = {
            "t": t, "lat": lat, "lon": lon, "cma": cma, "cat": cat, "jma": jma, "pres": pres,
            "cmaPres": cmaPres, "nat": nat, "d2l": d2l, "lf": lf, "spd": spd,
            "interp": interp, "cmaOrig": cma_orig, "jmaOrig": jma_orig,
        }

    metas.sort(key=lambda m: (m["season"], m["number"] or 0, m["sid"]))

    # ---------- 全局统计 ----------
    total_pts = sum(m["n"] for m in metas)
    cma_missing_total = sum(m["cmaMissing"] for m in metas)
    jma_missing_total = sum(m["jmaMissing"] for m in metas)
    total_orig = sum(m["origPoints"] for m in metas)
    interp_total = total_pts - total_orig
    cma_missing_orig_total = sum(m["cmaMissingOrig"] for m in metas)
    jma_missing_orig_total = sum(m["jmaMissingOrig"] for m in metas)
    years = Counter(m["season"] for m in metas)
    cat_counts = Counter(m["maxCat"] for m in metas)
    landfall_storms = sum(1 for m in metas if m["landfalls"] > 0)

    # ---------- 候选审计 ----------
    cand_rows = []
    for name, season in CANDIDATES:
        m = next((x for x in metas if x["name"] == name and x["season"] == season), None)
        if not m:
            cand_rows.append((name, season, "未找到（可能被过滤或不在此子集）"))
            continue
        tr = tracks[m["sid"]]
        cand_rows.append((name, season, m))

    # ---------- 输出 JSON ----------
    out = {
        "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": {
            "dataset": "IBTrACS v04r01 (NOAA NCEI)",
            "file": os.path.basename(args.raw),
            "url": "https://www.ncei.noaa.gov/data/international-best-track-archive-for-climate-stewardship-ibtracs/v04r01/access/csv/ibtracs.WP.list.v04r01.csv",
            "sha256": raw_sha,
            "bytes": raw_size,
            "doi": "10.25921/82ty-9e16",
        },
        "scope": {
            "basin": BASIN,
            "seasonMin": SEASON_MIN,
            "seasonMax": max(years) if years else None,
            "trackType": "main",
            "timeUnit": "UTC (ISO); track t = hours since start",
            "intensityPrimary": "CMA_WIND (CMA, 2-min mean, kt in IBTrACS) + CMA_CAT (GB/T 28591-2012)",
            "intensitySecondary": "TOKYO_WIND/TOKYO_PRES (JMA, 10-min mean, kt / hPa), original (non-interpolated) times only",
        },
        "stats": {
            "storms": len(metas),
            "points": total_pts,
            "originalPoints": total_orig,
            "interpolatedPoints": interp_total,
            "cmaMissingPoints": cma_missing_total,
            "jmaMissingPoints": jma_missing_total,
            "cmaMissingOriginalPoints": cma_missing_orig_total,
            "jmaMissingOriginalPoints": jma_missing_orig_total,
            "landfallStorms": landfall_storms,
            "perYear": dict(sorted(years.items())),
            "byMaxCat": {str(k): v for k, v in sorted(cat_counts.items(), key=lambda kv: (kv[0] is None, kv[0]))},
        },
        "protagonist": {"name": PROTAGONIST[0], "season": PROTAGONIST[1],
                        "sid": next((m["sid"] for m in metas if m["name"] == PROTAGONIST[0] and m["season"] == PROTAGONIST[1]), None)},
        "catNames": {str(k): v for k, v in CMA_CAT_NAMES.items()},
        "natureNames": NATURE_NAMES,
        "storms": metas,
        "tracks": tracks,
    }
    out_path = os.path.join(args.out, "storms.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    out_size = os.path.getsize(out_path)

    # ---------- 审计报告 ----------
    lines = []
    lines.append("# 数据审计报告（由 scripts/build_data.py 自动生成）\n")
    lines.append(f"生成时间（UTC）：{out['generatedAt']}\n")
    lines.append(f"原始文件：`{out['source']['file']}`（{raw_size:,} 字节，SHA-256 `{raw_sha}`）\n")
    lines.append(f"输出文件：`public/data/storms.json`（{out_size:,} 字节）\n")
    lines.append("## 1. 行级过滤\n")
    lines.append("| 项目 | 行数 |\n|---|---|")
    for k in ["rows_total", "rows_dropped_non_main_track", "rows_dropped_other_basin", "rows_dropped_season",
              "rows_dropped_invalid_coord", "rows_dropped_invalid_time", "rows_malformed", "rows_kept"]:
        lines.append(f"| {k} | {stats.get(k, 0):,} |")
    lines.append("\n## 2. 风暴级过滤\n")
    lines.append("| 原因 | 风暴数 |\n|---|---|")
    for k, v in dropped_storms.items():
        lines.append(f"| {k} | {v} |")
    lines.append(f"| 保留风暴数 | {len(metas):,} |")
    lines.append("\n## 3. 覆盖范围与缺失\n")
    lines.append(f"- 季节范围：{SEASON_MIN}–{out['scope']['seasonMax']}；风暴数 {len(metas):,}；轨迹点 {total_pts:,}")
    lines.append(f"- 轨迹点 {total_pts:,}，其中 IBTrACS 标记为插值的时次 {interp_total:,}（{interp_total / max(total_pts, 1) * 100:.1}%，3 小时间隔补点），原始记录时次 {total_orig:,}")
    lines.append(f"- CMA 风速缺测点：{cma_missing_total:,}（全部时次 {cma_missing_total / max(total_pts, 1) * 100:.2f}%）；仅 CMA 机构位原始时次（IFLAG[2]=='O'）{cma_missing_orig_total:,}")
    lines.append(f"- JMA 风速缺测点（仅 JMA 机构位原始时次 IFLAG[1]=='O'）：{jma_missing_orig_total:,}")
    lines.append("- 说明：IBTrACS 主轨迹含 3 小时插值点（IFLAG 中无 'O'）；前端对插值点做空心标记，峰值统计优先使用原始时次。机构位口径与“任意机构含 O”口径不同，见 docs/ai_failure_cases.md F2。")
    lines.append(f"- 含 IBTrACS 陆地段标记（LANDFALL==0，表示未来 3h 内临近陆地，非官方登陆次数）的风暴：{landfall_storms:,}")
    lines.append("\n按最大 CMA 等级统计（等级→风暴数）：")
    for k, v in sorted(cat_counts.items(), key=lambda kv: (kv[0] is None, kv[0] if kv[0] is not None else 0)):
        nm = CMA_CAT_NAMES.get(k, "未知") if k is not None else "无等级"
        lines.append(f"- {k if k is not None else 'null'} {nm}: {v}")
    lines.append("\n## 4. 候选主角台风审计\n")
    lines.append("指标：n=记录点数；hours=首末记录间隔；CMA缺=无 CMA 风速的点；JMA缺=无 JMA 风速的点；"
                 "峰值=CMA 最大风速(kt→m/s)；等级=最大 CMA_CAT；陆地段时次=LANDFALL==0 的时次数（非官方登陆次数）；转向=相邻段方位角最大变化(°)；长度=轨迹长度(km)\n")
    lines.append("| 名称 | 季节 | SID | n | hours | CMA缺 | JMA缺 | 峰值 m/s | 等级 | 陆地段时次 | 转向° | 长度 km | 评价 |")
    lines.append("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for name, season, m in cand_rows:
        if isinstance(m, str):
            lines.append(f"| {name} | {season} | - | - | - | - | - | - | - | - | - | - | {m} |")
            continue
        peak = f"{m['maxCma'] * KT2MS:.1f}" if m["maxCma"] is not None else "-"
        catn = CMA_CAT_NAMES.get(m["maxCat"], "?") if m["maxCat"] is not None else "-"
        verdict = []
        if m["cmaMissing"] == 0:
            verdict.append("CMA 完整")
        if m["jmaMissing"] == 0:
            verdict.append("JMA 完整")
        if m["landfalls"] > 0:
            verdict.append("有陆地段")
        if m["hours"] >= 120:
            verdict.append("≥5 天")
        lines.append(f"| {m['name']} | {m['season']} | {m['sid']} | {m['n']} | {m['hours']} | {m['cmaMissing']} | "
                     f"{m['jmaMissing']} | {peak} | {m['maxCat']} {catn} | {m['landfalls']} | {m['maxTurn']} | {m['lengthKm']} | {'；'.join(verdict)} |")
    lines.append("\n## 5. 人工抽查\n")
    lines.append("见 `docs/spot_check.md`（从原始 CSV 逐字摘录若干行，与 JSON 中的值并排对照）。\n")
    with open(os.path.join(args.docs, "data_audit.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    # ---------- 人工抽查表 ----------
    pid = out["protagonist"]["sid"]
    spot = ["# 人工抽查表（由 scripts/build_data.py 自动生成）\n",
            "下表逐字摘录原始 CSV 中主角台风的部分行（原始字符串），并与 `storms.json` 中的对应字段并排显示，用于核对清洗是否正确。\n"]
    if pid and pid in tracks:
        m = next(x for x in metas if x["sid"] == pid)
        tr = tracks[pid]
        rows_p = storms[pid]
        spot.append(f"主角：{m['name']} {m['season']}，SID `{pid}`，共 {m['n']} 点。\n")
        spot.append("| idx | ISO_TIME(UTC) | LAT,LON 原始 | JSON lat,lon | CMA_WIND 原始(kt) | JSON cma(kt) | m/s | CMA_CAT 原始 | JSON cat | TOKYO_WIND(kt) 原始 | JSON jma | NATURE 原始 | JSON nat | LANDFALL 原始 | JSON lf | IFLAG 原始 | JSON interp |")
        spot.append("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|")
        pick = sorted(set([0, 1, 2, m["n"] // 4, m["n"] // 2, (3 * m["n"]) // 4, m["n"] - 2, m["n"] - 1] + list(m.get("landfallEpisodes", [])[:3])))
        for i in pick:
            r = rows_p[i]
            cms = tr['cma'][i]
            cms_s = '缺测' if cms is None else f'{cms * KT2MS:.1f}'
            spot.append(f"| {i} | {r[col['ISO_TIME']]} | {r[col['LAT']]},{r[col['LON']]} | {tr['lat'][i]},{tr['lon'][i]} | {r[col['CMA_WIND']].strip() or '(空)'} | {tr['cma'][i]} | "
                        f"{cms_s} | {r[col['CMA_CAT']].strip() or '(空)'} | {tr['cat'][i]} | {r[col['TOKYO_WIND']].strip() or '(空)'} | {tr['jma'][i]} | "
                        f"{r[col['NATURE']]} | {tr['nat'][i]} | {r[col['LANDFALL']].strip() or '(空)'} | {tr['lf'][i]} | {r[col['IFLAG']]} | {tr['interp'][i]} |")
        spot.append("\n核对要点：lat/lon 四舍五入到 2 位小数；cma/jma 以整数 kt 存储；m/s = kt × 0.514444；空单元格 → `null`；JMA 值仅在 IFLAG 第 2 位为 'O'（JMA 原始时次）时取 TOKYO_WIND，插值时次为 `null`。\n")
    with open(os.path.join(args.docs, "spot_check.md"), "w", encoding="utf-8") as f:
        f.write("\n".join(spot))

    print(f"storms: {len(metas)}, points: {total_pts:,} (orig {total_orig:,}), cma missing {cma_missing_total:,} (orig {cma_missing_orig_total:,}), jma missing orig {jma_missing_orig_total:,}")
    print(f"wrote {out_path} ({out_size:,} bytes)")
    print(f"wrote {os.path.join(args.docs, 'data_audit.md')}")
    print(f"wrote {os.path.join(args.docs, 'spot_check.md')}")
    return 0


def haversine(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = p2 - p1
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def bearing(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lon2 - lon1)
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def angle_diff(a, b):
    d = abs(a - b) % 360
    return 360 - d if d > 180 else d


if __name__ == "__main__":
    sys.exit(main())
