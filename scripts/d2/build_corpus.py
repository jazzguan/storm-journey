# -*- coding: utf-8 -*-
"""D3 可追溯文本语料构建：抓取官方公开通报，清洗正文，记录来源/日期/哈希。
- 发布日期与事件时间分开；仅日期的页面不伪造小时精度。
- 正文哈希去重；保留原始 HTML 供复核。
输出：processed/corpus/corpus.json + texts/*.txt + html/*.html
"""
from __future__ import annotations

import hashlib
import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path

import requests
from bs4 import BeautifulSoup

ROOT = Path("/home/user/storm-data")
OUT = ROOT / "processed" / "corpus"
TEXTS = OUT / "texts"
HTML = OUT / "html"
for d in (OUT, TEXTS, HTML):
    d.mkdir(parents=True, exist_ok=True)

UA = {"User-Agent": "Mozilla/5.0 (storm-journey research corpus; contact: student project)"}

# (url, 机构, 事件标签, 事件时间说明) —— 事件时间来自正文，单独标注，不等同发布日期
SEEDS = [
    ("http://www.cma.gov.cn/2011xwzx/zdbk/jdbkxw/201908/t20190810_532548.html", "中央气象台", "landfall_wenling", "2019-08-10 01:45 北京时间 温岭城南镇登陆 52m/s 930hPa"),
    ("https://www.cma.gov.cn/2011xzt/2019zt/2019tf/20190808/2018070902/202111/t20211103_4137640.html", "中央气象台", "landfall_wenling_impact", "2019-08-10 01:45 登陆；8日以来浙江降雨"),
    ("https://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190810_532631.html", "中央气象台", "northward", "2019-08-10 14时位于诸暨；预计11日入黄海"),
    ("http://www.cma.gov.cn/2011xzt/2019zt/2019tf/20190808/2018070902/202111/t20211103_4137649.html", "中央气象台", "landfall_huangdao", "2019-08-11 20:50 北京时间 青岛黄岛登陆 23m/s 980hPa"),
    ("https://www.cma.gov.cn/2011xzt/2019zt/2019tf/20190808/2018070902/202111/t20211103_4137653.html", "中国气象局", "landfall_huangdao_response", "2019-08-11 20:50 二次登陆；青岛防御"),
    ("https://www.cma.gov.cn/2011xzt/2019zt/2019tf/20190808/2018070902/201908/t20190813_532798.html", "中国气象局", "shandong_service", "2019-08-11 20:50 二次登陆；山东气象服务"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190813_532815.html", "中央气象台", "weaken_td", "2019-08-13 08时烟台西北近海减弱为热带低压 16m/s"),
    ("https://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190814_533010.html", "中央气象台", "life_summary", "生成08-04；两次登陆；08-13 14时停止编号"),
    ("http://newsapp.weather.com.cn/news/2019/08/3228348.shtml", "中国天气网", "stop_numbering", "2019-08-13 08时减弱热带低压；14时停止编号"),
    # 专题页发现的补充文章（覆盖生成—增强—峰值—登陆—减弱全生命史）
    ("http://www.cma.gov.cn/2011wmhd/2011wzbft/2011wftzb/201908/t20190807_532156.html", "中央气象台", "genesis_briefing", "2019-08-07 台风发布会"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190808_532190.html", "中央气象台", "intensify_0808", "2019-08-08 强度增强"),
    ("http://www.cma.gov.cn/2011xwzx/zdbk/jdbkxw/201908/t20190808_532299.html", "中央气象台", "report_0808", "2019-08-08 重大报道"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xqxyw/201908/t20190808_532308.html", "中国气象局", "news_0808", "2019-08-08 要闻"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190809_532323.html", "中央气象台", "peak_0809", "2019-08-09 强度"),
    ("http://www.cma.gov.cn/2011xwzx/zdbk/jdbkxw/201908/t20190809_532351.html", "中央气象台", "report_0809", "2019-08-09 重大报道"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190809_532370.html", "中央气象台", "approach_0809", "2019-08-09 逼近"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xjctz/201908/t20190809_532527.html", "中央气象台", "emergency_0809", "2019-08-09 紧急通知"),
    ("http://www.cma.gov.cn/kppd/kppdsytj/201908/t20190809_532350.html", "中国气象局", "science_0809", "2019-08-09 科普"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190810_532558.html", "中央气象台", "landfall_0810", "2019-08-10 登陆"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190810_532561.html", "中央气象台", "after_0810", "2019-08-10 登陆后"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190811_532656.html", "中央气象台", "north_0811", "2019-08-11 北上"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190811_532657.html", "中央气象台", "second_0811", "2019-08-11 二次登陆"),
    ("http://www.cma.gov.cn/2011xwzx/zdbk/jdbkxw/201908/t20190811_532677.html", "中央气象台", "report_0811", "2019-08-11 重大报道"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190812_532717.html", "中央气象台", "bohai_0812", "2019-08-12 渤海"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xjctz/201908/t20190812_532755.html", "中央气象台", "emergency_0812", "2019-08-12 紧急通知"),
    ("http://www.cma.gov.cn/2011xwzx/2011xqxxw/2011xzytq/201908/t20190813_532799.html", "中央气象台", "weaken_0813", "2019-08-13 减弱"),
    ("http://www.cma.gov.cn/2011xwzx/2011xgzdt/201908/t20190813_532878.html", "中国气象局", "work_0813", "2019-08-13 工作动态"),
]

PUB_RE = re.compile(r"发布时间[：:]\s*(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(\d{1,2})[：:时](\d{1,2}))?")
SRC_RE = re.compile(r"来源[：:]\s*([^\s<（(]+)")
DATE_RE = re.compile(r"(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})")


def clean_body(soup: BeautifulSoup) -> str:
    for tag in soup(["script", "style", "nav", "header", "footer", "noscript"]):
        tag.decompose()
    node = None
    for sel in ["TRS_Editor", "zoom", "article-content", "article_content", "content", "Custom_UnionStyle", "text"]:
        node = soup.find(class_=sel) or soup.find(id=sel)
        if node:
            break
    if node is None:
        node = soup.find("article") or soup.body or soup
    paras = []
    for p in node.find_all(["p", "div"]):
        txt = p.get_text(" ", strip=True)
        if txt and len(txt) > 8 and not txt.startswith(("责任编辑", "发布时间", "来源", "扫一扫", "打印", "关闭")):
            paras.append(txt)
    if not paras:
        paras = [node.get_text(" ", strip=True)]
    # 去重相邻重复
    out = []
    for t in paras:
        if not out or out[-1] != t:
            out.append(t)
    return "\n".join(out)


def fetch(url: str):
    r = requests.get(url, headers=UA, timeout=40, allow_redirects=True)
    r.raise_for_status()
    r.encoding = r.apparent_encoding or "utf-8"
    return r.text, r.url


def main():
    docs = []
    seen = {}
    errors = []
    for i, (url, pub, tag, event) in enumerate(SEEDS, 1):
        docid = f"d{i:03d}"
        try:
            html, final = fetch(url)
            (HTML / f"{docid}.html").write_text(html, encoding="utf-8")
            soup = BeautifulSoup(html, "lxml")
            title = soup.title.get_text(strip=True) if soup.title else ""
            title = re.sub(r"[-_]\s*(中国气象局政府门户网站|中国气象网|中国天气网|央视网).*$", "", title).strip()
            body = clean_body(soup)
            m = PUB_RE.search(html)
            pub_date = None
            pub_time_raw = None
            if m:
                y, mo, da, hh, mm = m.groups()
                pub_date = f"{y}-{int(mo):02d}-{int(da):02d}"
                pub_time_raw = m.group(0)
            else:
                m2 = DATE_RE.search(html)
                if m2:
                    y, mo, da, hh, mm = m2.groups()
                    pub_date = f"{y}-{mo}-{da}"
                    pub_time_raw = m2.group(0)
            src = SRC_RE.search(html)
            body_sha = hashlib.sha256(body.encode("utf-8")).hexdigest()
            dup = seen.get(body_sha)
            seen.setdefault(body_sha, docid)
            doc = {
                "docId": docid, "title": title, "url": url, "finalUrl": final,
                "publisher": pub, "sourceInPage": src.group(1) if src else None,
                "publishDate": pub_date, "publishTimeRaw": pub_time_raw,
                "publishTimePrecision": "hour" if (pub_time_raw and re.search(r"\d{1,2}[：:时]\d{1,2}", pub_time_raw)) else "date",
                "fetchedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "lang": "zh", "storm": "LEKIMA", "stormSid": "2019214N15134",
                "eventTag": tag, "eventNote": event,
                "bodySha256": body_sha, "charCount": len(body),
                "duplicateOf": dup, "textFile": f"texts/{docid}.txt",
            }
            (TEXTS / f"{docid}.txt").write_text(body, encoding="utf-8")
            docs.append(doc)
            print(f"{docid} [{pub_date}] {title[:30]} chars={len(body)} dup={dup}", flush=True)
            time.sleep(1.0)
        except Exception as e:  # noqa: BLE001
            errors.append({"url": url, "error": str(e)[:200]})
            print(f"{docid} ERR {url} {str(e)[:120]}", flush=True)

    corpus = {
        "builtAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "storm": "LEKIMA 2019", "sid": "2019214N15134",
        "note": "官方公开通报语料。发布日期与事件时间分开；事件时间来自正文并单独标注。正文哈希去重。",
        "count": len(docs), "uniqueCount": len(seen), "errors": errors,
        "docs": docs,
    }
    (OUT / "corpus.json").write_text(json.dumps(corpus, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DONE {len(docs)} docs ({len(seen)} unique), {len(errors)} errors -> {OUT}", flush=True)


if __name__ == "__main__":
    main()