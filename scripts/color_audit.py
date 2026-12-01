# -*- coding: utf-8 -*-
"""视觉审计：WCAG 对比度 + OKLCH 感知亮度单调性。输出 evidence/v2_visual/color_audit.json。"""
import json, math, os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "evidence" / "v2_visual"; OUT.mkdir(parents=True, exist_ok=True)

def hex2rgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))

def srgb2lin(c):
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def rel_lum(rgb):
    r, g, b = (srgb2lin(c) for c in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b

def contrast(a, b):
    la, lb = rel_lum(a), rel_lum(b)
    hi, lo = max(la, lb), min(la, lb)
    return (hi + 0.05) / (lo + 0.05)

def oklch_L(rgb):
    r, g, b = (srgb2lin(c) for c in rgb)
    l = 0.4122214708*r + 0.5363325363*g + 0.0514459929*b
    m = 0.2119034982*r + 0.6806995451*g + 0.1073969566*b
    s = 0.0883024619*r + 0.2817188376*g + 0.6299787005*b
    l_, m_, s_ = l**(1/3), m**(1/3), s**(1/3)
    return 0.2104542553*l_ + 0.7936177850*m_ - 0.0040720468*s_

BG = hex2rgb('04080f')  # --bg-0
PANEL = hex2rgb('0b1828')  # --panel-solid（文字实际所在面板）
TEXT = {'text-1': 'e9f1f8', 'text-2': 'a9bfd4', 'text-3': '7a93aa'}
CATS = {'热带低压': '6f93b8', '热带风暴': '4fc0c9', '强热带风暴': 'e9d26a', '台风': 'f3a23e',
        '强台风': 'f0713d', '超强台风': 'e8414f', '温带气旋': '9fb0c2', '缺测': '4a5f78'}
RAMPS = {
 'WIND': [[8,8,20],[40,11,84],[101,21,110],[159,42,99],[212,72,66],[245,125,21],[250,193,39],[252,255,164]],
 'RH': [[40,30,24],[96,78,48],[120,120,70],[70,140,110],[40,130,170],[90,170,220],[200,230,250]],
 'T': [[0,32,76],[0,52,110],[68,75,106],[121,99,106],[176,126,99],[232,158,82],[253,199,60],[253,243,93]],
}

report = {'background': '#04080f', 'panel': '#0b1828', 'text_contrast': {}, 'category_contrast': {}, 'ramp_lightness': {}}
for k, v in TEXT.items():
    report['text_contrast'][k] = {'vs_bg': round(contrast(hex2rgb(v), BG), 2), 'vs_panel': round(contrast(hex2rgb(v), PANEL), 2)}
for k, v in CATS.items():
    report['category_contrast'][k] = {'hex': '#'+v, 'contrast_vs_bg': round(contrast(hex2rgb(v), BG), 2),
                                      'oklch_L': round(oklch_L(hex2rgb(v)), 3)}
for name, stops in RAMPS.items():
    Ls = [round(oklch_L(tuple(s)), 3) for s in stops]
    mono = all(Ls[i] <= Ls[i+1] + 0.02 for i in range(len(Ls)-1))
    report['ramp_lightness'][name] = {'L': Ls, 'monotonic_increasing': mono,
                                      'min_contrast_vs_bg': round(min(contrast(tuple(s), BG) for s in stops), 2)}
(OUT / 'color_audit.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False, indent=2))