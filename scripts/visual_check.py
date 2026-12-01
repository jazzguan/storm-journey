# -*- coding: utf-8 -*-
"""视觉打磨实测：感知色带场渲染、窄屏响应式、减少动效体绘制。"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_visual"; OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"]

def open_atlas(pg, tab):
    pg.get_by_role("button", name="风暴图谱").first.click()
    pg.wait_for_selector(".atlas", timeout=15000)
    pg.wait_for_timeout(700)
    pg.get_by_role("tab", name=tab).click()
    pg.wait_for_timeout(1600)

results = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    # 1) 桌面：二维场（新感知色带）+ 体绘制
    errs = []
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL, wait_until="networkidle")
    open_atlas(pg, "二维场")
    pg.screenshot(path=str(OUT / "field_desktop.png"))
    open_atlas(pg, "三维湿度")
    pg.wait_for_timeout(1200)
    pg.screenshot(path=str(OUT / "volume_desktop.png"))
    results["desktop_errors"] = len(errs)
    pg.close()
    # 2) 窄屏响应式
    errs2 = []
    pg2 = b.new_page(viewport={"width": 900, "height": 820})
    pg2.on("console", lambda m: errs2.append(m.text) if m.type == "error" else None)
    pg2.on("pageerror", lambda e: errs2.append(str(e)))
    pg2.goto(URL, wait_until="networkidle")
    open_atlas(pg2, "多变量")
    pg2.screenshot(path=str(OUT / "atlas_narrow_900.png"))
    # 检查是否出现横向溢出
    overflow = pg2.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth + 2")
    results["narrow_horizontal_overflow"] = bool(overflow)
    results["narrow_errors"] = len(errs2)
    pg2.close()
    # 3) 减少动效：体绘制按需渲染
    errs3 = []
    ctx = b.new_context(viewport={"width": 1440, "height": 900}, reduced_motion="reduce")
    pg3 = ctx.new_page()
    pg3.on("console", lambda m: errs3.append(m.text) if m.type == "error" else None)
    pg3.on("pageerror", lambda e: errs3.append(str(e)))
    pg3.goto(URL, wait_until="networkidle")
    rm = pg3.evaluate("document.documentElement.classList.contains('reduce-motion')")
    open_atlas(pg3, "三维湿度")
    pg3.wait_for_timeout(1500)
    canvas = pg3.locator(".volume canvas").count()
    pg3.screenshot(path=str(OUT / "volume_reduced_motion.png"))
    results["reduced_motion_class"] = bool(rm)
    results["reduced_motion_volume_canvas"] = canvas
    results["reduced_motion_errors"] = len(errs3)
    ctx.close()
    b.close()

import json
(OUT / "visual_check.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(results, ensure_ascii=False, indent=2))
print("OK ->", OUT)