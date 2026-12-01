# -*- coding: utf-8 -*-
"""验证故事章节 → 图谱工作台深链：第二章点击 → 三维湿度 tab。"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_storylink"
OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")

errors = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True,
                          args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"])
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.goto(URL, wait_until="networkidle")
    pg.get_by_role("button", name="开始旅程").first.click()
    pg.wait_for_selector(".story", timeout=15000)
    pg.wait_for_timeout(800)
    # 进入第二章（穿越海洋），其 atlas 深链指向三维湿度
    pg.get_by_role("tab", name="第二章").click()
    pg.wait_for_timeout(900)
    link = pg.locator(".story-atlas-link")
    assert link.count() == 1, f"expected 1 atlas link, got {link.count()}"
    label = link.locator(".story-atlas-label").inner_text()
    print("story link label:", label)
    pg.screenshot(path=str(OUT / "01_story_ch2_link.png"))
    link.click()
    pg.wait_for_selector(".atlas", timeout=15000)
    pg.wait_for_timeout(1800)
    active = pg.locator(".atlas-tab.on").inner_text()
    print("active atlas tab:", active)
    assert "三维湿度" in active, f"expected 三维湿度 tab, got {active}"
    pg.screenshot(path=str(OUT / "02_atlas_vol_from_story.png"))
    b.close()

print("console errors:", len(errors))
for e in errors[:15]:
    print("  ERR", e[:200])
(OUT / "console_errors.txt").write_text("\n".join(errors), encoding="utf-8")
print("OK ->", OUT)