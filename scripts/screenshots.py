"""开发/验证用截图脚本：用本机 Chrome 以无头模式打开网站，按流程截图并收集控制台错误。
用法：python scripts/screenshots.py [base_url] [输出目录]
需要：pip install playwright（使用本机已安装的 Chrome，无需额外下载浏览器）。
"""
import json
import sys
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5173/"
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else Path(__file__).resolve().parent.parent / "docs" / "shots")
OUT.mkdir(parents=True, exist_ok=True)

errors: list[str] = []
notes: list[str] = []


def shot(page, name, full=False):
    p = OUT / f"{name}.png"
    page.screenshot(path=str(p), full_page=full)
    notes.append(f"{name}: {p.stat().st_size} bytes")


def run(page, tag, w, h, full_flow):
    page.set_viewport_size({"width": w, "height": h})
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_selector("text=开始旅程", timeout=20000)
    page.wait_for_timeout(1800)
    shot(page, f"{tag}_01_home")
    if not full_flow:
        return
    page.click("text=开始旅程")
    page.wait_for_timeout(6000)
    shot(page, f"{tag}_02_story_prologue")
    for i in range(1, 7):
        page.click("text=下一章 →")
        page.wait_for_timeout(7000)
        shot(page, f"{tag}_03_story_ch{i}")
    page.click("text=进入自由探索")
    page.wait_for_timeout(2500)
    shot(page, f"{tag}_04_explore")
    # 筛选：超强台风 + 登陆
    page.select_option("#f-cat", "6")
    page.check(".check input")
    page.wait_for_timeout(1200)
    shot(page, f"{tag}_05_explore_filtered")
    cnt = page.inner_text(".explore-count")
    notes.append(f"筛选后计数: {cnt}")
    page.fill("#f-name", "山竹")
    page.wait_for_timeout(800)
    first = page.locator(".storm-item").first
    first.click()
    page.wait_for_timeout(800)
    page.dblclick(".storm-item >> nth=0")
    page.wait_for_timeout(2500)
    shot(page, f"{tag}_06_explore_mangkhut")
    page.click("text=数据表")
    page.wait_for_timeout(800)
    shot(page, f"{tag}_07_explore_table")
    page.click("text=加入比较")
    page.wait_for_timeout(600)
    page.click(".cmp-b-btn")
    page.wait_for_timeout(800)
    page.fill(".picker-list input, .modal input", "利奇马")
    page.wait_for_timeout(800)
    shot(page, f"{tag}_08_compare_picker")
    page.locator(".picker-item").first.click()
    page.wait_for_timeout(1500)
    shot(page, f"{tag}_09_compare")
    page.click("text=退出比较")
    page.wait_for_timeout(500)
    page.click(".map-toolbar >> text=数据与方法")
    page.wait_for_timeout(800)
    shot(page, f"{tag}_10_data_panel")
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    # 键盘缩放
    page.click("canvas")
    page.keyboard.press("+")
    page.wait_for_timeout(500)
    shot(page, f"{tag}_11_map_zoom")


def run_mobile(page, tag):
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_selector("text=开始旅程", timeout=20000)
    page.wait_for_timeout(1500)
    shot(page, f"{tag}_01_home")
    page.click("text=自由探索")
    page.wait_for_timeout(2500)
    shot(page, f"{tag}_04_explore", full=True)
    page.click("text=故事模式")
    page.wait_for_timeout(5000)
    shot(page, f"{tag}_02_story", full=True)


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(device_scale_factor=1)
    page = ctx.new_page()
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.on("response", lambda r: errors.append(f"[http {r.status}] {r.url}") if r.status >= 400 else None)
    try:
        run(page, "desktop", 1440, 900, True)
    except Exception as e:  # noqa: BLE001
        errors.append(f"[flow] {e!r}")
    page2 = ctx.new_page()
    page2.on("console", lambda m: errors.append(f"[narrow {m.type}] {m.text}") if m.type in ("error", "warning") else None)
    page2.on("pageerror", lambda e: errors.append(f"[narrow pageerror] {e}"))
    try:
        run(page2, "narrow", 820, 1100, True)
    except Exception as e:  # noqa: BLE001
        errors.append(f"[narrow flow] {e!r}")
    page3 = ctx.new_page()
    page3.on("pageerror", lambda e: errors.append(f"[mobile pageerror] {e}"))
    try:
        run_mobile(page3, "mobile")
    except Exception as e:  # noqa: BLE001
        errors.append(f"[mobile flow] {e!r}")
    browser.close()

print("\n".join(notes))
print("ERRORS:", json.dumps(errors, ensure_ascii=False, indent=1))
