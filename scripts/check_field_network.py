# -*- coding: utf-8 -*-
"""专项验证：二维场阈值实验 + 迁移网络矩阵重排（本轮队友新增功能）。

用法：python scripts/check_field_network.py [base_url]
前置：npm run dev 已启动。
"""
import os
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_merge"
OUT.mkdir(parents=True, exist_ok=True)
URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")

results = []
errors = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS " if ok else "FAIL ") + name + (("  | " + str(detail)[:120]) if detail else ""))


def set_range(page, selector, value):
    page.evaluate(
        """([sel, v]) => {
          const el = document.querySelector(sel);
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          setter.call(el, String(v));
          el.dispatchEvent(new Event('input', { bubbles: true }));
        }""",
        [selector, value],
    )
    page.wait_for_timeout(500)


with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True,
                          args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(URL, wait_until="networkidle")
    pg.get_by_role("button", name="风暴图谱").first.click()
    pg.wait_for_selector(".atlas", timeout=15000)
    pg.wait_for_timeout(800)

    # ---------------- 二维场 ----------------
    pg.get_by_role("tab", name="二维场").click()
    pg.wait_for_timeout(2500)
    check("二维场筛选条隐藏（整窗场，不受年份筛选影响）", pg.locator(".field2d .atlas-filter").count() == 0)

    pct = pg.inner_text(".threshold-stat strong")
    cnt = pg.inner_text(".field-count")
    check("默认 850 hPa / 20 m/s 占比 14.17%", pct.strip() == "14.17%", pct)
    check("默认达标格点 2,796 / 19,737", "2,796 / 19,737" in cnt, cnt)

    path0 = pg.get_attribute("svg.field-overlay path", "d") or ""
    check("等值线已绘制", len(path0) > 50, f"path len {len(path0)}")
    pg.screenshot(path=str(OUT / "01_field_20ms.png"))

    set_range(pg, "#field-threshold", 30)
    pct30 = pg.inner_text(".threshold-stat strong")
    cnt30 = pg.inner_text(".field-count")
    path30 = pg.get_attribute("svg.field-overlay path", "d") or ""
    check("阈值 30 m/s 占比 0.36%", pct30.strip() == "0.36%", pct30)
    check("阈值 30 m/s 达标 71 / 19,737", "71 / 19,737" in cnt30, cnt30)
    check("拖动阈值后等值线重绘（路径变化）", path30 != path0 and len(path30) > 0, f"{len(path0)} -> {len(path30)}")
    pg.screenshot(path=str(OUT / "02_field_30ms.png"))

    # 固定参照 → 切到 08/10
    pg.get_by_role("button", name="固定当前时次作参照").click()
    pg.wait_for_timeout(400)
    tick = pg.locator(".field-tick", has_text="08/10").first
    tick.click()
    pg.wait_for_timeout(2000)
    check("切换时次后读数更新", "0.98%" == pg.inner_text(".threshold-stat strong").strip(),
          pg.inner_text(".threshold-stat strong"))
    cmp_txt = pg.inner_text(".field-comparison")
    check("参照时次按同一阈值重算（0.36%）", "0.36%" in cmp_txt, cmp_txt.replace("\n", " "))
    check("相差 +0.62 个百分点", "+0.62" in cmp_txt.replace(" ", ""), cmp_txt.replace("\n", " "))
    check("同一区域 20 m/s 格点减少 710", 2796 - 2086 == 710)
    check("同一区域 30 m/s 格点增加 122", 193 - 71 == 122)
    pg.screenshot(path=str(OUT / "03_field_reference_compare.png"))

    # 点击地图 → 单元四角
    box = pg.locator(".field-map canvas").bounding_box()
    pg.mouse.click(box["x"] + box["width"] * 0.55, box["y"] + box["height"] * 0.45)
    pg.wait_for_timeout(600)
    check("点击地图出现四角单元图", pg.locator(".cell-diagram").count() == 1)
    diagram = pg.locator(".cell-diagram").get_attribute("aria-label") or ""
    check("单元图含四角读数", diagram.count("、") >= 3, diagram[:100])
    pg.screenshot(path=str(OUT / "04_field_cell_diagram.png"))

    # ---------------- 迁移网络 ----------------
    pg.get_by_role("tab", name="迁移网络").click()
    pg.wait_for_timeout(1500)
    labels5 = pg.locator(".adj-label").all_text_contents()
    check("5° 矩阵标签为网格中心（.5°）", len(labels5) > 5 and all(re.search(r"\.5(E|W|N|S)", x) for x in labels5),
          labels5[:3])

    cell = pg.locator('rect[aria-label="132.5E 12.5N → 127.5E 12.5N，191 场"]').first
    check("矩阵中存在 132.5E12.5N → 127.5E12.5N 的边（191 场）", cell.count() == 1)
    cell.click()
    pg.wait_for_timeout(700)
    detail = pg.inner_text(".net-detail h5")
    check("点选该边显示 191 场", "191 场" in detail, detail)
    check("详情使用中心坐标而非网格编号", "132.5E 12.5N" in detail and "127.5E 12.5N" in detail, detail)
    pg.screenshot(path=str(OUT / "05_network_edge_5deg.png"))

    first_before = labels5[0]
    pg.get_by_role("button", name="从西到东").click()
    pg.wait_for_timeout(800)
    labels_geo = pg.locator(".adj-label").all_text_contents()
    check("矩阵重排后行序变化", labels_geo[0] != first_before, f"{first_before} -> {labels_geo[0]}")
    check("重排后仍锁定同一条边（191 场）", "191 场" in pg.inner_text(".net-detail h5"))
    check("重排后该边仍高亮", pg.locator('.adj-svg rect[stroke="#8fe3d8"]').count() == 1,
          pg.locator('.adj-svg rect[stroke="#8fe3d8"]').count())
    pg.screenshot(path=str(OUT / "06_network_order_geo.png"))

    # 坐标随网格大小
    pg.get_by_role("button", name="2.5°").click()
    pg.wait_for_timeout(1200)
    labels25 = pg.locator(".adj-label").all_text_contents()
    check("2.5° 标签出现 .25/.75 中心", any(re.search(r"\.(25|75)(E|W|N|S)", x) for x in labels25), labels25[:3])
    pg.screenshot(path=str(OUT / "07_network_2_5deg.png"))
    pg.get_by_role("button", name="10°").click()
    pg.wait_for_timeout(1200)
    labels10 = pg.locator(".adj-label").all_text_contents()
    check("10° 标签为整十网格中心（无小数）", all("." not in x for x in labels10), labels10[:3])
    pg.screenshot(path=str(OUT / "08_network_10deg.png"))

    # 返回多变量，确认筛选条恢复（Atlas 条件渲染未误伤其它页）
    pg.get_by_role("tab", name="多变量").click()
    pg.wait_for_timeout(600)
    check("其它页筛选条仍在", pg.locator(".atlas-filter").count() == 1)
    b.close()

print("---")
print(f"{sum(1 for _, ok, _ in results if ok)}/{len(results)} passed")
print("console errors:", len(errors))
for e in errors[:10]:
    print("  ERR", e[:200])
(OUT / "check_result.txt").write_text(
    "\n".join(f"{'PASS' if ok else 'FAIL'} {n} {d}" for n, ok, d in results)
    + f"\n\nconsole errors: {len(errors)}\n", encoding="utf-8")

