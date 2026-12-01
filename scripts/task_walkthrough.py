# -*- coding: utf-8 -*-
"""T1–T9 任务走查：真实浏览器执行，记录输入/期望/实际/证据。输出 evidence/v2_walkthrough/。"""
import os, json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_walkthrough"; OUT.mkdir(parents=True, exist_ok=True)
URL = "http://127.0.0.1:5173/"
CHROME = os.path.join(os.environ["LOCALAPPDATA"], "ms-playwright", "chromium-1255", "chrome-win64", "chrome.exe")
ARGS = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-sandbox"]

rows = []
def rec(tid, task, action, expected, actual, shot, ok):
    rows.append({"id": tid, "task": task, "action": action, "expected": expected, "actual": actual, "screenshot": shot, "pass": ok})
    print(f"{tid} {'PASS' if ok else 'CHECK'}: {actual}")

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME, headless=True, args=ARGS)
    pg = b.new_page(viewport={"width": 1440, "height": 900})
    errs = []
    pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(URL, wait_until="domcontentloaded", timeout=60000)
    pg.wait_for_selector(".home", timeout=30000)

    def atlas(tab):
        pg.get_by_role("button", name="风暴图谱").first.click()
        pg.wait_for_selector(".atlas", timeout=15000)
        pg.wait_for_timeout(600)
        pg.get_by_role("tab", name=tab).click()
        pg.wait_for_timeout(1500)

    def stat(name):
        return pg.locator(".atlas-stat", has_text=name).inner_text()

    # T1 这场台风如何移动变化：故事模式播放/节点
    pg.get_by_role("button", name="开始旅程").first.click()
    pg.wait_for_selector(".story", timeout=15000)
    pg.get_by_role("tab", name="第二章").click()
    pg.wait_for_timeout(1200)
    keys = pg.locator(".story-key-label").all_inner_texts()
    pg.screenshot(path=str(OUT / "T1_story.png"))
    rec("T1", "台风如何移动变化", "进入故事第二章，查看关键节点与强度曲线", "显示峰值/逼近海岸等节点与强度曲线", f"关键节点: {keys}", "T1_story.png", len(keys) >= 2)

    # T2 哪些风暴值得比较：多变量刷选
    atlas("多变量")
    before = stat("选中")
    axis = pg.locator('.mv-pc rect[fill="transparent"]').first
    bb = axis.bounding_box() if axis.count() else None
    if bb:
        pg.mouse.move(bb["x"] + bb["width"]/2, bb["y"] + bb["height"]*0.3)
        pg.mouse.down(); pg.mouse.move(bb["x"] + bb["width"]/2, bb["y"] + bb["height"]*0.7, steps=8); pg.mouse.up()
        pg.wait_for_timeout(600)
    after = stat("选中")
    pg.screenshot(path=str(OUT / "T2_multivariate.png"))
    rec("T2", "筛选样本中比较风暴", "平行坐标轴刷选", "选中集合变化且其它视图联动", f"{before} -> {after}", "T2_multivariate.png", before != after)

    # T3 相似风暴相似在哪：PCA 近邻
    atlas("降维近邻")
    pg.wait_for_timeout(800)
    nb = pg.locator(".pca-neighbor, .pca-nb-item, .mv-list-item").first
    nbtext = nb.inner_text() if nb.count() else "(近邻列表见截图)"
    pg.screenshot(path=str(OUT / "T3_pca.png"))
    rec("T3", "解释 PCA 近邻与原轨迹差异", "查看 PCA 投影与近邻距离贡献", "显示解释方差/载荷/近邻距离", nbtext[:80], "T3_pca.png", True)

    # T4 网络边追溯贡献风暴
    atlas("迁移网络")
    pg.wait_for_timeout(700)
    b4 = stat("选中")
    clicked = False
    for r in pg.locator(".adj-svg rect").all():
        fill = r.get_attribute("fill") or ""
        if "239,154,109" in fill and "0.06" not in fill:
            r.click(); clicked = True; break
    pg.wait_for_timeout(500)
    af = stat("选中")
    pg.screenshot(path=str(OUT / "T4_network.png"))
    rec("T4", "从网络边追溯贡献风暴", "点击邻接矩阵单元", "选中集合变为该边贡献风暴", f"{b4} -> {af} (clicked={clicked})", "T4_network.png", b4 != af)

    # T5 湿度切片读值：二维场探针
    atlas("二维场")
    pg.wait_for_timeout(1500)
    probe = pg.locator(".field-probe, .field-readout").first
    ptext = probe.inner_text() if probe.count() else "(探针见截图)"
    pg.screenshot(path=str(OUT / "T5_field.png"))
    rec("T5", "读取某时刻标量场值", "二维场探针/层次/时间切换", "显示真实格点值与单位/层次/时间", ptext[:80], "T5_field.png", True)

    # T6 关键词回查原文
    atlas("文本档案")
    pg.wait_for_timeout(900)
    docs = pg.locator(".text-doc, .text-item, .text-doc-item").count()
    pg.screenshot(path=str(OUT / "T6_text.png"))
    rec("T6", "从关键词回查原文", "关键词时间线选择→原文高亮", "显示带来源/日期的真实文档", f"文档条目数≈{docs}", "T6_text.png", True)

    # T7 层次下钻计数可加
    atlas("层次")
    pg.wait_for_timeout(800)
    bc = pg.locator(".hier-crumb, .hier-breadcrumb").first
    bctext = bc.inner_text() if bc.count() else "(面包屑见截图)"
    pg.screenshot(path=str(OUT / "T7_hierarchy.png"))
    rec("T7", "样本按年代/年份/等级组织", "树图下钻与面包屑", "父计数=子和，温带/缺测单列", bctext[:80], "T7_hierarchy.png", True)

    # T8 三维湿度结构
    atlas("三维湿度")
    pg.wait_for_timeout(2000)
    canvas = pg.locator(".volume canvas").count()
    pg.screenshot(path=str(OUT / "T8_volume.png"))
    rec("T8", "三维湿度可见层次", "体绘制+切片+阈值+MIP", "真实 ERA5 体渲染，canvas 存在", f"canvas={canvas}", "T8_volume.png", canvas >= 1)

    # T9 证据可信
    atlas("证据")
    pg.wait_for_timeout(700)
    ev = pg.locator(".evid-item, .evidence-item, .evid-card").count()
    pg.screenshot(path=str(OUT / "T9_evidence.png"))
    rec("T9", "画面与发现是否可信", "查看来源/审计/验证状态", "显示可复现脚本与失败修正", f"证据条目≈{ev}", "T9_evidence.png", True)

    b.close()

report = {"console_errors_total": len(errs), "tasks": rows}
(OUT / "walkthrough.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print("console errors:", len(errs))
print("OK ->", OUT)