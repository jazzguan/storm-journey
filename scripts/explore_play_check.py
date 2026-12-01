# -*- coding: utf-8 -*-
"""验证自由探索播放：进度应随时间增长，播完停止，再按播放从头重播。"""
import os, json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_explore_play"; OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"]

res = {}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    errs = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_selector(".home", timeout=30000)
    pg.get_by_role("button", name="自由探索").first.click()
    pg.wait_for_selector(".explore", timeout=15000)
    pg.wait_for_timeout(1200)
    rng = pg.locator(".timeline input[type=range]").first
    v0 = float(rng.input_value())
    pg.get_by_role("button", name="播放").first.click()
    samples = []
    for _ in range(8):
        pg.wait_for_timeout(300)
        samples.append(round(float(rng.input_value()), 2))
    res["samples_every_300ms"] = samples
    res["monotonic_nondecreasing"] = all(samples[i] <= samples[i + 1] + 0.01 for i in range(len(samples) - 1))
    res["total_growth"] = round(samples[-1] - v0, 2)
    res["advances"] = res["monotonic_nondecreasing"] and res["total_growth"] > 1.0
    pg.screenshot(path=str(OUT / "explore_playing.png"))
    # 等待播到末尾自动停止
    pg.wait_for_timeout(6000)
    playing_after = pg.get_by_role("button", name="暂停").count()
    vEnd = float(rng.input_value())
    res["reached_end"] = playing_after == 0
    res["progress_end"] = round(vEnd, 2)
    # 再按播放应从头重播
    pg.get_by_role("button", name="播放").first.click()
    pg.wait_for_timeout(300)
    vRestart = float(rng.input_value())
    res["restart_from_begin"] = vRestart < 3.0
    res["progress_after_restart"] = round(vRestart, 2)
    b.close()

res["console_errors"] = errs[:10]
(OUT / "explore_play.json").write_text(json.dumps(res, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(res, ensure_ascii=False, indent=2))