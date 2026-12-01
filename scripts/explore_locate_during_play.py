# -*- coding: utf-8 -*-
"""播放进行中点击定位，是否生效。"""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_locate"; OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_selector(".home", timeout=30000)
    pg.get_by_role("button", name="自由探索").first.click()
    pg.wait_for_selector(".explore", timeout=15000)
    pg.wait_for_timeout(1500)
    pg.get_by_role("button", name="播放").first.click()
    pg.wait_for_timeout(900)  # 仍在播放
    playing = pg.get_by_role("button", name="暂停").count()
    print("still playing before locate:", playing == 1)
    pg.screenshot(path=str(OUT / "C0_playing_before_locate.png"))
    pg.get_by_role("button", name="定位", exact=True).first.click()
    pg.wait_for_timeout(350)
    pg.screenshot(path=str(OUT / "C1_locate_during_play_350ms.png"))
    pg.wait_for_timeout(1200)
    pg.screenshot(path=str(OUT / "C2_locate_during_play_1.5s.png"))
    b.close()
print("OK ->", OUT)