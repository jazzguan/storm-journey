# -*- coding: utf-8 -*-
"""D3 语料处理：质量标记、排除导航页、jieba 分词、词频/TF-IDF、关键词时间线。
词典与停用词为人为制定并版本化（见输出 method 字段）。不据词频推断灾情或情绪。
输出：processed/corpus/corpus_clean.json + keywords.json
"""
from __future__ import annotations

import json
import math
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

import jieba

ROOT = Path("/home/user/storm-data")
OUT = ROOT / "processed" / "corpus"

DICT_VERSION = "kw-dict-v1"
# 人为制定的分析关键词词典（覆盖移动/强度/登陆/降雨/防御/地名）
KEYWORDS = [
    "利奇马", "台风", "超强台风", "强台风", "热带风暴", "强热带风暴", "热带低压",
    "登陆", "再次登陆", "减弱", "加强", "增强", "北上", "移动", "转向", "停止编号",
    "降雨", "暴雨", "强降雨", "大风", "狂风", "风雨", "预警", "红色预警", "橙色预警",
    "应急响应", "防御", "转移", "受灾", "损失", "抢险", "救援", "内涝", "山洪",
    "渤海", "黄海", "东海", "温岭", "青岛", "黄岛", "浙江", "山东", "江苏", "上海",
    "福建", "安徽", "辽宁", "吉林", "黑龙江", "河北", "天津", "烟台", "潍坊", "临沂",
    "中心气压", "最大风力", "米每秒", "百帕", "风圈", "眼壁", "螺旋",
]
# 自定义词典保证专有词不被切碎
for w in KEYWORDS:
    jieba.add_word(w, freq=100000)
jieba.add_word("利奇马", freq=200000)

STOPWORDS = set("""的 了 和 是 在 有 就 不 人 都 一 一个 上 也 很 到 说 要 去 会 着 没有 看 好 自己 这 他 她 它 们 那 些 什么 与 及 或 但 而 被 把 让 向 从 对 为 以 之 其 此 该 各 每 等 中 内 外 间 时 日 月 年 号 第 今年 目前 预计 将 已 于 并 据 讯 报道 记者 通讯员 编辑 责任 来源 发布 时间 中国 气象局 气象 中央气象台 网讯 消息 点击 分享 打印 关闭 扫一扫 网站 无障碍 邮箱 每日 天气 提示 工作 情况 进行 开展 做好 进一步 切实 确保 要求 强调 指出 表示 介绍 了解 相关 有关 各地 各级 全市 全省 全国 我国 多地 地区 部门 人员 群众 干部 措施 行动 方案 预案 机制 体系 能力 水平 质量 效果 成效 成果 经验 做法 力度 速度 进度 方面 部分 整体 总体 全面 综合 系统 科学 合理 有效 积极 主动 及时 迅速 快速 全力 大力 努力 持续 不断 始终 坚持 坚决 严格 扎实 务实 落实 隐患 风险 危险 危害 灾害 灾情 险情 汛情 雨情 水情 风情 影响 出现 发生 造成 导致 带来 引发 引起 产生 形成 构成 组成 包括 包含 涉及 覆盖 范围 区域 地方 一带 等地 左右 前后 上下 以来 以后 之前 之后 期间 过程 阶段 时期 时候 时间 时刻 当天 今日 今天 明天 昨天 上午 下午 晚上 凌晨 早晨 傍晚 夜间 白天 全天 全省 全市 全县 全区 全镇 全乡 全村 全体 全部 所有 一切 任何 每个 各个 逐项 逐条 逐一 逐步 逐渐 渐渐 慢慢 快快 早早 晚晚 多多 少少 大大 小小 高高 低低 长长 短短 宽宽 窄窄 厚厚 薄薄 深深 浅浅 远远 近近 轻轻 重重 快快 慢慢 好好 坏坏 真真 假假 虚虚 实实 空空 有有 无无 是是 非非 对对 错错 正正 反反""".split())

NAV_MARKERS = ["网站无障碍", "气象预警", "每日天气提示", "学习贯彻", "气象新闻速览"]


def tokenize(text: str) -> list[str]:
    text = re.sub(r"[^\u4e00-\u9fa5A-Za-z0-9]", " ", text)
    toks = [t.strip() for t in jieba.lcut(text) if t.strip()]
    return [t for t in toks if t not in STOPWORDS and len(t) >= 2 and not t.isdigit()]


def main():
    corpus = json.loads((OUT / "corpus.json").read_text(encoding="utf-8"))
    docs = corpus["docs"]
    clean = []
    excluded = []
    for d in docs:
        body = (OUT / d["textFile"]).read_text(encoding="utf-8")
        nav_hits = sum(1 for m in NAV_MARKERS if m in body[:600])
        if nav_hits >= 2 or d["charCount"] < 40:
            d2 = dict(d)
            d2["excluded"] = True
            d2["excludeReason"] = "navigation_or_too_short"
            excluded.append(d2)
            continue
        toks = tokenize(body)
        tf = Counter(toks)
        d2 = dict(d)
        d2["excluded"] = False
        d2["tokenCount"] = len(toks)
        d2["kwCounts"] = {k: tf.get(k, 0) for k in KEYWORDS if tf.get(k, 0) > 0}
        d2["topTerms"] = tf.most_common(20)
        clean.append(d2)

    # 文档频率与 TF-IDF（仅分析关键词 + 高频实词）
    N = len(clean)
    df = Counter()
    for d in clean:
        for t in set(dict(d["topTerms"])) | set(d["kwCounts"]):
            df[t] += 1
    vocab = sorted(df, key=lambda t: (-df[t], t))[:200]
    tfidf = {}
    for d in clean:
        tf = Counter(dict(d["topTerms"]))
        total = max(1, d["tokenCount"])
        scores = {}
        for t in vocab:
            f = tf.get(t, 0)
            if f == 0:
                continue
            scores[t] = round((f / total) * math.log((N + 1) / (df[t] + 1)) * 1000, 3)
        tfidf[d["docId"]] = dict(sorted(scores.items(), key=lambda kv: -kv[1])[:25])

    # 关键词时间线（按发布日期；计数单位=原始词频与文档频率两种）
    timeline = defaultdict(lambda: {"docs": 0, "kw": Counter()})
    for d in clean:
        day = d["publishDate"] or "unknown"
        timeline[day]["docs"] += 1
        for k, v in d["kwCounts"].items():
            timeline[day]["kw"][k] += v
    tl = [{"date": day, "docs": v["docs"], "kw": dict(v["kw"])} for day, v in sorted(timeline.items())]

    out = {
        "processedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "dictVersion": DICT_VERSION,
        "method": {
            "tokenizer": "jieba (default model + custom typhoon dictionary)",
            "stopwords": "人为制定精简停用词表（见脚本 STOPWORDS）",
            "keywords": "人为制定分析词典 KEYWORDS（移动/强度/登陆/降雨/防御/地名）",
            "counts": "原始词频 raw count；每千词频率 = count/tokenCount*1000；TF-IDF=(tf)*log((N+1)/(df+1))*1000",
            "timelineUnit": "按发布日期聚合的原始词频与文档数；发布日期!=事件时间",
            "caveat": "词频只反映文本出现了什么，不能推断实际受灾程度或社会情绪",
            "normalization": "利奇马/“利奇马”/LEKIMA 归一为 利奇马",
        },
        "N": N, "excluded": excluded,
        "keywords": KEYWORDS,
        "df": {t: df[t] for t in vocab},
        "docs": clean,
        "tfidf": tfidf,
        "timeline": tl,
    }
    (OUT / "corpus_clean.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"clean={N} excluded={len(excluded)} vocab={len(vocab)} days={len(tl)}")
    for e in excluded:
        print("  excluded", e["docId"], e["title"][:24], e["excludeReason"])


if __name__ == "__main__":
    main()