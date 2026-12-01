# -*- coding: utf-8 -*-
"""复现自由探索定位问题：播放后点定位是否生效，并与不播放直接定位对照。"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_locate"; OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"]

def open_explore(pg):
    pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_selector(".home", timeout=30000)
    pg.get_by_role("button", name="自由探索").first.click()
    pg.wait_for_selector(".explore", timeout=15000)
    pg.wait_for_timeout(1500)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    # A) 播放后定位
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    open_explore(pg)
    pg.screenshot(path=str(OUT / "A0_initial.png"))
    pg.get_by_role("button", name="播放").first.click()
    pg.wait_for_timeout(2500)
    pg.get_by_role("button", name="暂停").first.click()
    pg.wait_for_timeout(400)
    pg.screenshot(path=str(OUT / "A1_after_play.png"))
    btn = pg.get_by_role("button", name="定位", exact=True)
    print("locate buttons:", btn.count())
    btn.first.click()
    pg.wait_for_timeout(1200)
    pg.screenshot(path=str(OUT / "A2_after_locate.png"))
    pg.close()
    # B) 不播放直接定位（对照）
    pg2 = b.new_page(viewport={"width": 1440, "height": 900})
    open_explore(pg2)
    pg2.get_by_role("button", name="定位", exact=True).first.click()
    pg2.wait_for_timeout(1200)
    pg2.screenshot(path=str(OUT / "B1_locate_no_play.png"))
    pg2.close()
    b.close()
print("OK ->", OUT)