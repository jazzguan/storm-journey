"""独立数据校验：直接从原始 IBTrACS CSV 重新统计，与 public/data/storms.json 逐项对照。
与 build_data.py 相互独立（不复用其代码），用于确认清洗结果可复现。
用法：python scripts/validate_data.py
"""
import csv
import hashlib
import json
import math
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "ibtracs.WP.list.v04r01.csv"
OUT = ROOT / "public" / "data" / "storms.json"
KT2MS = 0.514444
CST = timezone(timedelta(hours=8))
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))


def num(v):
    v = (v or "").strip()
    if v in ("", "NULL", "null"):
        return None
    try:
        return float(v)
    except ValueError:
        return None


def is_interp(iflag: str) -> bool:
    """IFLAG 中没有 'O'（原始）即为 IBTrACS 插值时次"""
    return "O" not in (iflag or "").replace(" ", "")


def hav(lat1, lon1, lat2, lon2):
    r = 6371
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


if not RAW.exists():
    print(f"原始文件不存在：{RAW}（可用 scripts/download_ibtracs.ps1 重新下载）")
    sys.exit(2)

data = json.loads(OUT.read_text(encoding="utf-8"))

# 1. 文件校验
h = hashlib.sha256()
with open(RAW, "rb") as f:
    for chunk in iter(lambda: f.read(1 << 20), b""):
        h.update(chunk)
check("原始文件 SHA-256 与 storms.json 记录一致", h.hexdigest() == data["source"]["sha256"], h.hexdigest()[:16])
check("原始文件字节数与 storms.json 记录一致", RAW.stat().st_size == data["source"]["bytes"], str(RAW.stat().st_size))

# 2. 重新统计
rows_total = 0
blank = 0
kept = 0
storms: dict[str, list] = {}
with open(RAW, encoding="utf-8", newline="") as f:
    rd = csv.DictReader(f)
    for r in rd:
        if not (r.get("SID") or "").strip():
            blank += 1
            continue
        rows_total += 1
        if r["BASIN"] != "WP" or r["TRACK_TYPE"] != "main":
            continue
        try:
            season = int(r["SEASON"])
        except ValueError:
            continue
        if season < 1980:
            continue
        lat, lon = num(r["LAT"]), num(r["LON"])
        try:
            t = datetime.fromisoformat(r["ISO_TIME"].replace("Z", "+00:00"))
        except ValueError:
            continue
        if t.tzinfo is None:
            t = t.replace(tzinfo=timezone.utc)  # ISO_TIME 为 UTC
        if lat is None or lon is None or not (-90 <= lat <= 90) or not (-180 <= lon <= 180):
            continue
        kept += 1
        storms.setdefault(r["SID"], []).append((t, lat, lon, r))

check("CSV 数据行数 = 249,317（不含表头与空行）", rows_total == 249317, f"{rows_total} 行，空行 {blank}")
check("筛选后行数 = 100,432（审计表 rows_kept，含随后被整场剔除的风暴）", kept == 100432, str(kept))

# 保留规则（与 build_data.py 的审计口径一致）：至少 2 个点，且至少一条 CMA 风速
rekept = {sid: pts for sid, pts in storms.items() if len(pts) >= 2 and any(num(p[3]["CMA_WIND"]) is not None for p in pts)}
json_sids = {s["sid"] for s in data["storms"]}
check("保留风暴 1,318 = 重算（≥2 点且有 CMA 风速）", len(rekept) == 1318 and set(rekept) == json_sids, f"重算 {len(rekept)}，仅重算有 {len(set(rekept) - json_sids)}，仅 JSON 有 {len(json_sids - set(rekept))}")

pts_re = sum(len(v) for v in rekept.values())
orig_re = sum(1 for pts in rekept.values() for p in pts if not is_interp(p[3]["IFLAG"]))
pts_json = sum(s["n"] for s in data["storms"])
orig_json = sum(s["origPoints"] for s in data["storms"])
check("轨迹点总数 96,547 = 重算", pts_json == 96547 == pts_re, f"{pts_json} / {pts_re}")

# 3. 逐风暴结构校验
KEYS = ("lat", "lon", "cma", "cat", "jma", "pres", "cmaPres", "nat", "d2l", "lf", "spd", "interp")
bad_len = bad_mono = bad_coord = bad_neg = 0
for s in data["storms"]:
    tr = data["tracks"][s["sid"]]
    L = len(tr["t"])
    if any(len(tr[k]) != L for k in KEYS):
        bad_len += 1
    if any(tr["t"][i + 1] < tr["t"][i] for i in range(L - 1)):
        bad_mono += 1
    if any(not (-90 <= a <= 90) or not (-180 <= o <= 180) for a, o in zip(tr["lat"], tr["lon"])):
        bad_coord += 1
    if any(v is not None and v < 0 for v in tr["cma"]):
        bad_neg += 1
check("所有轨迹各字段数组等长", bad_len == 0, str(bad_len))
check("所有轨迹时间单调不减", bad_mono == 0, str(bad_mono))
check("所有坐标在合法范围", bad_coord == 0, str(bad_coord))
check("无负风速（缺测均为 null）", bad_neg == 0, str(bad_neg))

# 4. 主角台风逐点对照（利奇马 2019）
sid = data["protagonist"]["sid"]
tr = data["tracks"][sid]
meta = next(s for s in data["storms"] if s["sid"] == sid)
csv_pts = sorted(storms[sid], key=lambda p: p[0])
check("利奇马 SID = 2019214N15134", sid == "2019214N15134", sid)
check("利奇马记录点数 101 与 CSV 一致", len(csv_pts) == len(tr["t"]) == 101, f"{len(csv_pts)} / {len(tr['t'])}")
mism = []
for i, (t, lat, lon, r) in enumerate(csv_pts):
    hours = (t - csv_pts[0][0]).total_seconds() / 3600
    cma = num(r["CMA_WIND"])
    if abs(hours - tr["t"][i]) > 1e-6 or abs(lat - tr["lat"][i]) > 0.011 or abs(lon - tr["lon"][i]) > 0.011:
        mism.append(("pos", i))
    if (cma is None) != (tr["cma"][i] is None) or (cma is not None and abs(cma - tr["cma"][i]) > 1e-6):
        mism.append(("cma", i))
    if is_interp(r["IFLAG"]) != bool(tr["interp"][i]):
        mism.append(("interp", i))
check("利奇马 101 点的时间/经纬度/CMA 风速/插值标记逐点一致", not mism, str(mism[:5]))

first_cst = csv_pts[0][0].astimezone(CST)
check("首条记录 2019-08-02 14:00 北京时间（= 06:00 UTC）", first_cst.strftime("%Y-%m-%d %H:%M") == "2019-08-02 14:00", first_cst.strftime("%Y-%m-%d %H:%M"))
peak = max(v for v in tr["cma"] if v is not None)
check("CMA 峰值 120 kt = 61.7 m/s", peak == 120 and abs(peak * KT2MS - 61.7333) < 1e-3, f"{peak} kt → {peak * KT2MS:.1f} m/s")
check("最低 CMA 气压 915 hPa", min(v for v in tr["cmaPres"] if v is not None) == 915)
check("元数据峰值/时长/点数与轨迹一致", meta["maxCma"] == peak and meta["n"] == 101 and abs(meta["hours"] - tr["t"][-1]) < 1e-6, f"hours={meta['hours']}")

episodes = []
last_on = -2
for i, v in enumerate(tr["lf"]):
    # LANDFALL 只在原始时次给出；插值时次为 null，用同一掩膜推算的 DIST2LAND==0 补足连续区段
    on_land = v == 0 or (v is None and tr["d2l"][i] == 0)
    if on_land and i != last_on + 1:
        episodes.append(i)
    if on_land:
        last_on = i
check("IBTrACS 陆地段起始索引 = [59, 73, 83]", episodes == [59, 73, 83] and meta["landfallEpisodes"] == [59, 73, 83], str(episodes))
check("登陆段时次数 22 与元数据一致", sum(1 for v in tr["lf"] if v == 0) == meta["landfalls"] == 22, str(meta["landfalls"]))

peak_i = max((i for i, v in enumerate(tr["cma"]) if v is not None), key=lambda i: tr["cma"][i])
peak_cst = (csv_pts[0][0] + timedelta(hours=tr["t"][peak_i])).astimezone(CST)
check("峰值时刻 2019-08-08 20:00 北京时间，24.4°N 124.9°E（非插值原始时次）", peak_cst.strftime("%Y-%m-%d %H:%M") == "2019-08-08 20:00" and abs(tr["lat"][peak_i] - 24.4) < 0.06 and abs(tr["lon"][peak_i] - 124.9) < 0.06 and not tr["interp"][peak_i], f"{peak_cst:%Y-%m-%d %H:%M} {tr['lat'][peak_i]} {tr['lon'][peak_i]} interp={tr['interp'][peak_i]}")

# 5. 缺测统计
cma_miss = sum(1 for s in data["storms"] for v in data["tracks"][s["sid"]]["cma"] if v is None)
cma_miss_orig = sum(1 for s in data["storms"] for v, ip in zip(data["tracks"][s["sid"]]["cma"], data["tracks"][s["sid"]]["interp"]) if v is None and not ip)
jma_miss_orig = sum(1 for s in data["storms"] for v, ip in zip(data["tracks"][s["sid"]]["jma"], data["tracks"][s["sid"]]["interp"]) if v is None and not ip)
check("原始时次数 52,701（JSON = 重算）", orig_json == 52701 == orig_re, f"{orig_json} / {orig_re}")
check("CMA 缺测 21,618（原始时次 10,216）", cma_miss == 21618 and cma_miss_orig == 10216, f"{cma_miss} / {cma_miss_orig}")
check("JMA 原始时次缺测 26,158", jma_miss_orig == 26158, str(jma_miss_orig))
check("含登陆标记的风暴 842", sum(1 for s in data["storms"] if s["landfallEpisodes"]) == 842)

# 6. 跨日期变更线：WP 海域最东到 180°，splitAtDateline 由前端处理；这里只检查没有异常长线
max_speed, fast, n_seg = 0, 0, 0
for s in data["storms"]:
    trk = data["tracks"][s["sid"]]
    for i in range(len(trk["t"]) - 1):
        dt = trk["t"][i + 1] - trk["t"][i]
        if dt <= 0:
            continue
        n_seg += 1
        v = hav(trk["lat"][i], trk["lon"][i], trk["lat"][i + 1], trk["lon"][i + 1]) / dt
        max_speed = max(max_speed, v)
        if v > 100:
            fast += 1
check("无跨 ±180° 的错误长线（最大相邻点地速 < 250 km/h）", max_speed < 250, f"最大 {max_speed:.0f} km/h；>100 km/h 的线段 {fast}/{n_seg}（多为温带转化后东北向加速，含插值点）")

ok = sum(1 for _, k, _ in results if k)
for name, k, d in results:
    print(("PASS " if k else "FAIL ") + name + (f"  ({d})" if d else ""))
print(f"\n{ok}/{len(results)} passed")
sys.exit(0 if ok == len(results) else 1)
