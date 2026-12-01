# -*- coding: utf-8 -*-
"""性能实测：首屏/数据加载、场二进制加载、体绘制帧率。输出 evidence/v2_perf/perf.json。"""
import os, json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_perf"; OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"]

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_selector(".home", timeout=30000)
    pg.wait_for_timeout(1500)
    nav = pg.evaluate("""() => {
      const n = performance.getEntriesByType('navigation')[0];
      const res = performance.getEntriesByType('resource');
      const pick = (frag) => res.filter(r => r.name.includes(frag)).map(r => ({
        name: r.name.split('/').pop(), ms: Math.round(r.duration), kb: Math.round((r.transferSize||r.encodedBodySize||0)/1024)
      }));
      return {
        domContentLoaded: Math.round(n.domContentLoadedEventEnd),
        loadEvent: Math.round(n.loadEventEnd),
        storms: pick('storms.json'),
        coastline: pick('ne_'),
      };
    }""")
    # 进入图谱 → 二维场，测场二进制加载
    pg.get_by_role("button", name="风暴图谱").first.click()
    pg.wait_for_selector(".atlas", timeout=15000)
    pg.get_by_role("tab", name="二维场").click()
    pg.wait_for_timeout(2500)
    fields = pg.evaluate("""() => performance.getEntriesByType('resource')
      .filter(r => r.name.includes('web_fields'))
      .map(r => ({name: r.name.split('/').pop(), ms: Math.round(r.duration), kb: Math.round((r.transferSize||r.encodedBodySize||0)/1024)}))""")
    # 体绘制帧率（正常动效，连续 raf）
    pg.get_by_role("tab", name="三维湿度").click()
    pg.wait_for_timeout(2500)
    fps = pg.evaluate("""() => new Promise(res => {
      let n = 0; const t0 = performance.now();
      const tick = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else res(n); };
      requestAnimationFrame(tick);
    })""")
    b.close()

report = {"first_screen": nav, "field_loads": fields, "volume_fps_swiftshader": fps,
          "note": "帧率为 headless SwiftShader 软件渲染下限，真实 GPU 会更高；场按需加载单时次二进制。"}
(OUT / "perf.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps(report, ensure_ascii=False, indent=2))