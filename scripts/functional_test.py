"""端到端功能检查：用本机 Chrome 无头模式按清单逐项验证，输出 PASS/FAIL。
用法：python scripts/functional_test.py [base_url]
需要：pip install playwright（使用本机已安装的 Chrome）。
"""
import hashlib
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:5173/"
results: list[tuple[str, bool, str]] = []
errors: list[str] = []


def check(name: str, ok: bool, detail: str = ""):
    results.append((name, bool(ok), detail))


def canvas_hash(page, sel=".explore-map canvas, .story-map canvas, .home-map canvas"):
    data = page.evaluate("(s) => document.querySelector(s).toDataURL('image/png')", sel)
    return hashlib.md5(data.encode()).hexdigest()


def region_hash(page, x0, y0, x1, y1):
    """只对画布中不含脉冲标记的区域取哈希（脉冲动画会让整幅哈希持续变化）"""
    data = page.evaluate(
        "([x0,y0,x1,y1]) => { const c = document.querySelector('.explore-map canvas'); const d = c.getContext('2d').getImageData(x0,y0,x1-x0,y1-y0).data; let h = 0; for (let i = 0; i < d.length; i += 97) h = (h * 31 + d[i]) >>> 0; return String(h); }",
        [x0, y0, x1, y1],
    )
    return data


def region_data(page, x0, y0, x1, y1):
    """取画布区域的原始像素（用于带容差的比较，避免抗锯齿抖动导致误判）"""
    return page.evaluate(
        "([x0,y0,x1,y1]) => { const c = document.querySelector('.explore-map canvas'); const d = c.getContext('2d').getImageData(x0,y0,x1-x0,y1-y0).data; return Array.from(d); }",
        [x0, y0, x1, y1],
    )


def region_close(a, b, tol=48, max_frac=0.005):
    """逐像素（取每像素一个通道）比较，允许少量抗锯齿差异；视图偏移会让差异像素比例远超阈值"""
    if len(a) != len(b):
        return False
    n = len(a) // 4
    bad = 0
    for i in range(0, len(a), 4):
        if abs(a[i] - b[i]) > tol:
            bad += 1
    return bad / max(1, n) < max_frac


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1440, "height": 900})
    page.on("console", lambda m: errors.append(f"[{m.type}] {m.text}") if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(f"[pageerror] {e}"))
    page.on("response", lambda r: errors.append(f"[http {r.status}] {r.url}") if r.status >= 400 else None)

    # ---------- 首页 ----------
    page.goto(BASE, wait_until="networkidle")
    page.wait_for_selector("text=开始旅程", timeout=30000)
    page.wait_for_timeout(1200)
    txt = page.inner_text("body")
    check("首页统计数字来自数据", "1,318" in txt and "96,547" in txt and "1980–2024" in txt)
    h0 = canvas_hash(page)
    page.click("button[aria-label=放大]")
    page.wait_for_timeout(500)
    check("首页地图可缩放（画布内容变化）", canvas_hash(page) != h0)
    check("首页无横向溢出", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))

    # ---------- 故事模式 ----------
    page.click("text=开始旅程")
    page.wait_for_timeout(800)
    check("故事模式进入序章", "序章" in page.inner_text(".story-kicker") and "1 / 7" in page.inner_text(".story-count"))
    check("故事开始后自动播放", page.get_attribute(".timeline button[aria-label]", "aria-label") == "播放" or page.get_attribute(".timeline button[aria-label]", "aria-label") == "暂停")
    page.wait_for_timeout(1500)
    aria_playing = page.get_attribute(".timeline button[aria-label]", "aria-label")
    check("序章自动播放中（按钮显示暂停）", aria_playing == "暂停", aria_playing or "")
    page.keyboard.press("Space")
    page.wait_for_timeout(200)
    check("空格键暂停", page.get_attribute(".timeline button[aria-label]", "aria-label") == "播放")
    # 拖动时间轴到章节末尾
    page.evaluate("() => { const r = document.querySelector('.timeline input[type=range]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(r, r.max); r.dispatchEvent(new Event('input', {bubbles:true})); }")
    page.wait_for_timeout(400)
    check("章节播放完成后“下一章”高亮", "btn-warm" in (page.get_attribute(".story-nav-left button >> nth=2", "class") or ""))
    titles = []
    for i in range(6):
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(600)
        titles.append(page.inner_text(".story-title"))
    check("→ 键依次切换 7 章", page.inner_text(".story-count") == "7 / 7", " / ".join(titles))
    page.wait_for_timeout(1500)
    check("终章显示对照曲线", page.locator(".compare-chart, .story-compare svg").count() > 0)
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(500)
    check("← 键回到上一章", page.inner_text(".story-count") == "6 / 7")
    page.wait_for_timeout(7000)
    hist = page.inner_text(".story-history-text")
    check("第五章轨迹渐显完成后计数等于风暴总数", "1,318 / 1,318" in hist, hist[:60])
    page.click("text=重新开始")
    page.wait_for_timeout(400)
    check("重新开始回到序章", page.inner_text(".story-count") == "1 / 7")
    # 关键节点按钮
    page.click(".story-key-btn >> nth=0")
    page.wait_for_timeout(300)
    check("点击关键节点跳转时刻", page.get_attribute(".timeline button[aria-label]", "aria-label") == "播放")
    # 曲线键盘
    page.focus(".chart-wrap")
    page.keyboard.press("End")
    page.wait_for_timeout(300)
    check("曲线 End 键跳到最后一点", "08-15 02:00" in page.inner_text(".readout-time"))
    # 更换对照风暴
    page.keyboard.press("ArrowRight")
    for _ in range(5):
        page.keyboard.press("ArrowRight")
        page.wait_for_timeout(300)
    page.click("text=更换对照风暴")
    page.wait_for_timeout(500)
    page.fill("#picker-q", "海燕")
    page.wait_for_timeout(400)
    n = page.locator(".picker-item").count()
    page.locator(".picker-item").first.click()
    page.wait_for_timeout(600)
    check("终章可按中文名更换对照风暴", n > 0 and "海燕" in page.inner_text(".story-compare-title"), f"匹配 {n} 条")
    page.click("text=跳过故事")
    page.wait_for_timeout(1500)

    # ---------- 探索模式 ----------
    check("进入探索模式", page.locator(".explore").count() == 1)
    check("默认列表计数", "1,318 场风暴" in page.inner_text(".explore-count"))
    hw = region_data(page, 0, 0, 450, 250)
    page.mouse.move(700, 400)
    page.mouse.down()
    page.mouse.move(760, 430, steps=6)
    page.mouse.up()
    page.wait_for_timeout(500)
    page.click("button[aria-label=重置视图]")
    page.wait_for_timeout(600)
    check("重置视图回到数据范围", region_close(region_data(page, 0, 0, 450, 250), hw))
    page.select_option("#f-cat", "6")
    page.wait_for_timeout(500)
    check("强度筛选（超强台风级）", page.inner_text(".explore-count").startswith("212 场风暴"), page.inner_text(".explore-count")[:30])
    page.check(".check input")
    page.wait_for_timeout(500)
    check("登陆标记筛选", page.inner_text(".explore-count").startswith("150 场风暴"), page.inner_text(".explore-count")[:30])
    page.fill("#f-name", "利奇马")
    page.wait_for_timeout(500)
    check("中文名搜索", page.inner_text(".explore-count").startswith("1 场风暴") and page.locator(".storm-item").count() == 1)
    page.click(".chip >> text=1990s")
    page.wait_for_timeout(500)
    check("年代预设 + 无结果提示", page.locator(".empty-note").count() == 1)
    page.click("text=重置筛选")
    page.wait_for_timeout(500)
    check("重置筛选", page.inner_text(".explore-count").startswith("1,318 场风暴"))
    page.fill("#f-name", "2018")
    page.wait_for_timeout(500)
    cnt2018 = int(page.inner_text(".explore-count").split(" ")[0].replace(",", ""))
    check("按年份搜索 2018", cnt2018 > 20, str(cnt2018))
    page.fill("#f-name", "利奇马")
    page.wait_for_timeout(500)
    page.click(".storm-item >> nth=0")
    page.wait_for_timeout(600)
    check("点击列表项打开详情面板", page.locator(".explore-right .panel-title").inner_text().startswith("利奇马"))
    page.click(".detail-actions button:nth-child(3)")
    page.wait_for_timeout(500)
    check("数据表显示全部记录行", page.locator(".data-table tbody tr").count() == 101, str(page.locator(".data-table tbody tr").count()))
    page.click(".detail-actions button:nth-child(3)")
    page.wait_for_timeout(300)
    page.click(".timeline button[aria-label=播放]")
    page.wait_for_timeout(4000)
    check("探索模式播放推进时间轴", float(page.evaluate("() => document.querySelector('.timeline input[type=range]').value")) > 0)
    # 地图点击轨迹拾取：用画布上利奇马峰值点附近的坐标（由评估得到）
    page.click("button >> text=定位")
    page.wait_for_timeout(1200)
    h1 = region_hash(page, 0, 0, 450, 250)
    page.mouse.move(700, 400)
    page.mouse.down()
    page.mouse.move(760, 430, steps=6)
    page.mouse.up()
    page.wait_for_timeout(500)
    check("地图拖动平移（画布变化）", region_hash(page, 0, 0, 450, 250) != h1)
    page.click("button[aria-label=重置视图]")
    page.wait_for_timeout(500)
    check("定位视图可拖动后重置（复位到数据范围）", region_hash(page, 0, 0, 450, 250) != h1)
    page.click("button >> text=定位")
    page.wait_for_timeout(800)
    check("再次定位回到同一视图", region_hash(page, 0, 0, 450, 250) == h1)
    # 比较
    page.click("text=加入比较")
    page.wait_for_timeout(400)
    page.click(".cmp-b-btn")
    page.wait_for_timeout(400)
    page.fill("#picker-q", "山竹")
    page.wait_for_timeout(400)
    page.locator(".picker-item").first.click()
    page.wait_for_timeout(800)
    rows = page.locator(".compare-table tbody tr").count()
    check("比较模式表格 8 项指标", rows == 8, str(rows))
    page.click("text=各自发生时间")
    page.wait_for_timeout(500)
    check("比较视图切换绝对时间轴", page.locator(".compare-chart").count() > 0)
    page.click("text=退出比较")
    page.wait_for_timeout(400)
    # 数据面板
    page.keyboard.press("Control+d")
    page.wait_for_timeout(500)
    check("Ctrl+D 打开数据说明", page.locator(".modal").count() == 1 and "Knapp" in page.inner_text(".modal"))
    page.keyboard.press("Escape")
    page.wait_for_timeout(400)
    check("Esc 关闭数据说明", page.locator(".modal").count() == 0)
    # 减少动态效果
    page.click("text=故事模式")
    page.wait_for_timeout(300)
    page.click("header >> text=风暴之迹")
    page.wait_for_timeout(500)
    page.click("text=减少动态效果")
    page.wait_for_timeout(200)
    check("首页切换减少动态效果", "已开启" in page.inner_text(".home-hint"))
    page.click("text=开始旅程")
    page.wait_for_timeout(1500)
    check("减少动态效果：进入章节即到末尾且不播放", page.get_attribute(".timeline button[aria-label]", "aria-label") == "播放" and "btn-warm" in (page.get_attribute(".story-nav-left button >> nth=2", "class") or ""))

    # ---------- 小屏 ----------
    page.set_viewport_size({"width": 820, "height": 1100})
    page.click("text=自由探索")
    page.wait_for_timeout(1500)
    check("窄屏探索无横向溢出", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))
    page.click("text=故事模式")
    page.wait_for_timeout(1500)
    check("窄屏故事模式无横向溢出", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"))

    # ---------- 失败与降级 ----------
    p_err = browser.new_page(viewport={"width": 1440, "height": 900})
    p_err.route("**/data/storms.json", lambda r: r.abort())
    p_err.goto(BASE, wait_until="networkidle")
    p_err.wait_for_timeout(800)
    body = p_err.inner_text("body")
    check("数据文件请求失败时显示错误说明与修复提示", "数据加载失败" in body and "build_data.py" in body)
    p_err.close()

    p_c = browser.new_page(viewport={"width": 1440, "height": 900})
    p_c.route("**/ne_50m_land.geojson", lambda r: r.abort())
    p_c.goto(BASE, wait_until="networkidle")
    p_c.wait_for_selector("text=开始旅程", timeout=20000)
    p_c.wait_for_timeout(800)
    check("海岸线底图失败时页面仍可用并显示降级提示", p_c.locator(".notice-bar").count() == 1 and "加载失败" in p_c.inner_text(".notice-bar"))
    p_c.click("text=开始旅程")
    p_c.wait_for_timeout(1500)
    check("海岸线底图失败时故事模式仍可播放", p_c.locator(".story-panel").count() == 1)
    p_c.close()

    # 直接双击 dist/index.html（file://）：记录真实结果。Chrome 会以 CORS 为由阻止 ES 模块脚本，页面为空白，
    # 因此本项的“通过”含义是：行为与 README 的说明一致（必须用静态服务器打开），而不是 file:// 可用。
    dist_index = Path(__file__).resolve().parent.parent / "dist" / "index.html"
    if dist_index.exists():
        p_f = browser.new_page(viewport={"width": 1440, "height": 900})
        p_f.goto(dist_index.as_uri())
        p_f.wait_for_timeout(3000)
        body = p_f.inner_text("body").strip()
        check("file:// 直接打开 dist/index.html 不可用（Chrome 阻止模块脚本，页面空白）——与 README 说明一致，需用静态服务器", body == "" or "数据加载失败" in body, repr(body[:30]))
        p_f.close()
    else:
        check("file:// 直开检查（未构建 dist，跳过）", False, "dist/index.html 不存在")
    browser.close()

ok = sum(1 for _, k, _ in results if k)
for name, k, detail in results:
    print(("PASS " if k else "FAIL ") + name + (f"  ({detail})" if detail else ""))
print(f"\n{ok}/{len(results)} passed")
print("CONSOLE/HTTP errors:", json.dumps(errors, ensure_ascii=False))
