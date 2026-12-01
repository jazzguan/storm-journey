# -*- coding: utf-8 -*-
"""V2 图谱工作台实测：打开 M2–M9 各页，截图，捕获控制台错误，验证联动。"""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_atlas"
OUT.mkdir(parents=True, exist_ok=True)
URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")

TABS = [
    ("多变量", "01_multivariate"),
    ("降维近邻", "02_pca"),
    ("层次", "03_hierarchy"),
    ("迁移网络", "04_network"),
    ("二维场", "05_field2d"),
    ("三维湿度", "06_volume"),
    ("文本档案", "07_text"),
    ("证据", "08_evidence"),
]

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True,
                          args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(URL, wait_until="networkidle")
    pg.get_by_role("button", name="风暴图谱").first.click()
    pg.wait_for_selector(".atlas", timeout=15000)
    pg.wait_for_timeout(1000)
    for name, shot in TABS:
        pg.get_by_role("tab", name=name).click()
        pg.wait_for_timeout(1500 if name in ("三维湿度", "二维场") else 800)
        pg.screenshot(path=str(OUT / f"{shot}.png"))
        print("shot", shot)
    # 联动：网络矩阵点击 → 选中数变化
    pg.get_by_role("tab", name="迁移网络").click()
    pg.wait_for_timeout(700)
    before = pg.locator(".atlas-stat", has_text="选中").inner_text()
    for r in pg.locator(".adj-svg rect").all():
        fill = r.get_attribute("fill") or ""
        if "239,154,109" in fill and "0.06" not in fill:
            r.click()
            break
    pg.wait_for_timeout(400)
    after = pg.locator(".atlas-stat", has_text="选中").inner_text()
    print("selection:", before, "->", after)
    b.close()

print("console errors:", len(errors))
for e in errors[:25]:
    print("  ERR", e[:200])
(OUT / "console_errors.txt").write_text("\n".join(errors), encoding="utf-8")
print("screenshots ->", OUT)