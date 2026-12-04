#!/usr/bin/env python3
"""从正面贴图里量出芯片的底板轮廓和刻线网络，输出成多边形数据（供 3D 芯片建模）。

坐标都是毫米，原点在贴图上模块剪影包围盒的左上角，x 向右、y 向下。

芯片是一块带倒角的圆角底板（BASE），顶面平区上刻着一组凹槽（GROOVES）。照片里每条刻线是一条
「比两侧暗的细谷」，位置是顺着这条暗线自动跟踪、再用亮度剖面逐段核对的（见 track）。
把刻线按宽度画粗、从顶面平区里抠掉，剩下的每块连通区域就是一块凸起的金属。刻线的端点分三种：
通到轮廓、和别的刻线交汇、盲端（打凹式收尾，有的渐隐很长，宽度逐渐收到 0）。
顶面另有三个凸起的小圆点（DOTS）：圆点中间亮、四周侧壁略暗，是凸出来的，不切分区域。

用法：
  python3 -I scripts/centurion-chip.py <贴图> <输出的 .ts> [--debug 目录]   重新生成
  python3 -I scripts/centurion-chip.py <贴图> --check                       核对笔画表和贴图还对不对得上

依赖 opencv-python、numpy；只在重新生成时需要，站点运行时不依赖。
"""
import argparse
import math
import os
import sys

import cv2
import numpy as np

BOX = (8.06, 16.26, 13.5, 12.29)   # mm：贴图上模块剪影的包围盒（含边缘的亮带）
CARD_W = 85.6                     # mm：卡宽，贴图的像素密度按它算

# 模块剪影：圆角矩形。四个角的半径实测 2.2–2.45，取 2.35
BASE = dict(x0=0.04, y0=0.07, x1=13.45, y1=12.24, r=2.35)
BEVEL = 0.27       # mm：剪影到顶面平区的水平距离——照片里那圈亮带的宽度，即 3D 倒角的宽度
MARGIN = 0.02      # mm：顶面平区到刻线足迹的留边
GROOVE_W = 0.12    # mm：刻线宽度
EPS = 0.01         # mm：轮廓简化容差
MIN_AREA = 0.5     # mm²：比它小的碎块不算平面（交汇处的毛边）
SS = 2             # 抠图时的超采样倍数


def arc(cx, cy, r, a0, a1, n=12):
    """圆弧上的点。角度 0° 在圆心正上方、90° 在正右方（y 向下）。"""
    return [(cx + r * math.sin(math.radians(a)), cy - r * math.cos(math.radians(a)))
            for a in np.linspace(a0, a1, n + 1)]


def rounded_rect(x0, y0, x1, y1, r, segs=14):
    """圆角矩形的顶点，从左上圆角的上端起顺时针走一圈。"""
    return (arc(x0 + r, y0 + r, r, 270, 360, segs) + arc(x1 - r, y0 + r, r, 0, 90, segs)[1:]
            + arc(x1 - r, y1 - r, r, 90, 180, segs)[1:] + arc(x0 + r, y1 - r, r, 180, 270, segs)[1:-1])


def face_rect(inset=0.0):
    """顶面平区（BASE 内缩 BEVEL，可再内缩 inset）的圆角矩形。"""
    return rounded_rect(BASE['x0'] + BEVEL + inset, BASE['y0'] + BEVEL + inset,
                        BASE['x1'] - BEVEL - inset, BASE['y1'] - BEVEL - inset, BASE['r'] - BEVEL - inset)


L = BASE['x0'] + BEVEL          # 顶面平区的左、上边缘
R = BASE['x1'] - BEVEL
E = 0.3                         # mm：刻线伸出顶面平区的长度

# 刻线中心线。点是 (x, y) 或带宽度的 (x, y, w)——盲端渐隐的段落宽度逐渐收小。
GROOVES = [
    ('顶部横线',                        # 贯通左右，中间起伏，两条竖线从它的低点挂下来
     [(L - E, 2.43), (0.6, 2.45), (0.8, 2.48), (2.0, 2.49), (3.0, 2.49), (3.9, 2.50), (4.2, 2.53), (4.58, 2.70),
      (4.8, 2.61), (5.0, 2.64), (5.2, 2.61), (5.4, 2.65), (5.6, 2.63), (5.8, 2.62), (6.0, 2.55), (6.2, 2.48),
      (6.5, 2.45), (6.8, 2.44), (7.1, 2.44), (7.4, 2.44), (7.6, 2.48), (7.8, 2.50), (8.0, 2.60), (8.2, 2.62),
      (8.5, 2.67), (8.8, 2.73), (9.0, 2.74), (9.2, 2.63), (9.6, 2.52), (10.1, 2.47), (11.0, 2.47), (12.0, 2.47),
      (R + E, 2.47)]),
    ('左竖线',                          # 上端起于顶部横线，下端盲端（圆头）
     [(4.58, 2.70), (4.58, 2.92), (4.64, 3.3), (4.64, 3.9), (4.62, 4.4), (4.60, 4.7), (4.55, 4.95), (4.52, 5.3),
      (4.50, 5.5), (4.48, 5.7), (4.46, 5.9), (4.45, 6.1), (4.43, 6.3), (4.45, 6.5), (4.47, 6.7), (4.46, 6.9),
      (4.42, 7.1), (4.41, 7.3), (4.43, 7.5), (4.53, 7.7), (4.52, 7.9), (4.50, 8.2), (4.48, 8.5), (4.46, 8.7),
      (4.45, 8.9), (4.46, 9.1), (4.48, 9.3), (4.48, 9.50), (4.48, 9.60)]),
    ('右竖线',
     [(9.00, 2.72), (9.01, 2.9), (9.03, 3.3), (9.03, 5.1), (9.05, 5.5), (9.05, 5.9), (9.03, 6.2), (9.01, 6.5),
      (8.98, 6.7), (8.98, 6.9), (8.95, 7.1), (8.93, 7.3), (8.93, 7.5), (9.00, 7.7), (9.03, 8.0), (9.05, 8.3),
      (9.05, 8.9), (9.03, 9.1), (9.02, 9.3), (9.02, 9.45)]),
    ('左横线 1', [(L - E, 4.92), (4.6, 4.93)]),
    ('左横线 2', [(L - E, 7.49), (4.45, 7.50)]),
    ('右横线 1', [(9.02, 5.0), (9.24, 4.93), (9.44, 4.89), (9.6, 4.84), (9.8, 4.80), (10.2, 4.82), (10.6, 4.84),
                  (11.1, 4.84), (11.6, 4.87), (12.1, 4.91), (12.6, 4.91), (R + E, 4.90)]),
    ('右横线 2', [(9.0, 7.49), (9.6, 7.48), (9.85, 7.46), (10.1, 7.37), (10.35, 7.39), (10.6, 7.43), (11.1, 7.46),
                  (11.6, 7.46), (12.1, 7.46), (12.6, 7.48), (R + E, 7.48)]),
    ('顶部盲缝', [(6.81, BASE['y0'] + BEVEL - E), (6.81, 1.0), (6.81, 1.96)]),
    # 左上：从轮廓出来先向东、再拐下来，小圆角拐成上横线，向东后在右端斜向下汇入顶部横线
    ('左上弯钩 → 上横线',
     [(0.76, 1.05), (0.92, 1.11), (1.08, 1.16), (1.23, 1.23), (1.35, 1.38), (1.47, 1.54), (1.49, 1.78),
      (1.52, 1.85), (1.52, 2.02), (1.56, 2.09), (1.64, 2.12), (1.78, 2.14), (2.3, 2.15), (3.0, 2.14), (4.04, 2.14),
      (4.3, 2.21), (4.45, 2.34), (4.6, 2.41), (4.75, 2.48), (4.84, 2.58)]),
    # 右上：西端是渐隐的盲端（宽 0.8 mm），向东抬起，接「U」形：U 底向东，右臂向上通到轮廓
    ('右上横线 → U → 右缘',
     [(10.35, 2.11, 0.02), (10.5, 2.11, 0.05), (10.75, 2.11, 0.085), (11.0, 2.11), (11.55, 2.09), (11.8, 2.07),
      (11.96, 2.07), (12.01, 2.05), (12.16, 1.88), (12.20, 1.85), (12.23, 1.78), (12.32, 1.73), (12.42, 1.78),
      (12.64, 1.78), (12.81, 1.78), (12.86, 1.73), (12.89, 1.64), (12.87, 1.54), (12.86, 1.44), (12.88, 1.30)]),
    ('右上 U 左臂',                    # 从交汇点向上，盲端
     [(12.32, 1.73), (12.28, 1.72), (12.27, 1.70), (12.23, 1.67), (12.21, 1.62), (12.18, 1.60), (12.16, 1.55),
      (12.14, 1.50), (12.13, 1.45), (12.11, 1.42)]),
    ('左下横线 → 下舌左壁',
     [(L - E, 9.97), (0.9, 9.94), (2.5, 9.97), (3.0, 9.99), (3.9, 9.99), (4.14, 10.06), (4.38, 10.13), (4.57, 10.23),
      (4.74, 10.26), (4.91, 10.33), (5.05, 10.42), (5.3, 10.52), (5.46, 10.54), (5.54, 10.57), (5.68, 10.59),
      (5.85, 10.64), (5.99, 10.66), (6.21, 10.66), (6.4, 10.71), (6.52, 10.78), (6.58, 10.88), (6.60, 11.0),
      (6.59, 11.4), (6.57, 12.1)]),
    ('下舌右壁 → 右下横线',
     [(6.90, 12.1), (6.90, 11.3), (6.91, 11.0), (6.93, 10.90), (6.98, 10.80), (7.03, 10.71), (7.12, 10.69),
      (7.25, 10.66), (7.44, 10.64), (7.63, 10.62), (7.75, 10.59), (7.87, 10.54), (7.97, 10.52), (8.21, 10.49),
      (8.35, 10.42), (8.47, 10.40), (8.52, 10.35), (8.59, 10.35), (8.71, 10.26), (8.83, 10.21), (8.96, 10.18),
      (9.17, 10.06), (9.32, 10.04), (9.44, 9.97), (9.63, 9.93), (10.2, 9.90), (10.7, 9.95), (12.8, 9.94),
      (R + E, 9.95)]),
]

# 每个点应当落在哪一块平面上：块的个数和归属都靠它自检
SEEDS = [
    ('左上靴子', 0.75, 1.9), ('顶帽', 3.0, 1.3), ('C1', 2.5, 3.7), ('C2', 2.5, 6.2),
    ('中柱', 6.7, 6.3), ('C5', 11.0, 3.65), ('C6', 11.0, 6.2), ('左下', 3.5, 11.0), ('右下', 10.5, 11.0),
]
# 这些点应当和同一块平面连着：左上靴子的鞋尖从弯钩下方伸出去；刻线的盲端、渐隐端让顶帽、C3、C7、下舌相通
ALIASES = [
    ('左上鞋尖', 3.0, 2.32, '左上靴子'), ('顶帽中部', 5.5, 2.2, '顶帽'), ('右上角', 12.6, 1.2, '顶帽'), ('右上窄条', 11.5, 2.28, '顶帽'),
    ('右上横线西侧', 10.0, 1.9, '顶帽'),
    ('C3', 2.5, 8.7, '中柱'), ('C7', 11.0, 8.7, '中柱'), ('下舌', 6.74, 11.4, '中柱'), ('竖线之间', 6.7, 9.0, '中柱'),
]

# 凸起的圆点：两个圆角方形（左下、右下），一个圆形（右列 C7 里）
DOTS = [
    ('左下圆点', rounded_rect(2.22, 11.16, 2.63, 11.48, 0.10, 4)),
    ('右下圆点', rounded_rect(9.45, 10.55, 9.86, 10.87, 0.10, 4)),
    ('右列圆点', arc(12.12, 8.25, 1.0, 0, 360, 16)),
]
DOTS[2] = (DOTS[2][0], [(12.12 + (x - 12.12) * 0.17, 8.25 + (y - 8.25) * 0.19) for x, y in DOTS[2][1][:-1]])


def clean(pts):
    """去掉挨得太近的点，去掉第三个分量（宽度）。"""
    out = []
    for p in pts:
        q = (float(p[0]), float(p[1]))
        if not out or math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) > 1e-3:
            out.append(q)
    return out


def weighted(pts):
    """同 clean，但保留宽度：点统一成 (x, y, w)，没给宽度的 w 为空。"""
    out = []
    for p in pts:
        q = (float(p[0]), float(p[1]), float(p[2]) if len(p) > 2 else None)
        if not out or math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) > 1e-3:
            out.append(q)
    return out


def load(path):
    img = cv2.imread(path)
    if img is None:
        sys.exit('读不了贴图：%s' % path)
    mmx = img.shape[1] / CARD_W
    x, y, w, h = [int(round(v * mmx)) for v in BOX]
    return img[y:y + h, x:x + w], mmx


def poly_mask(shape, scale, poly, shrink=0.0):
    """多边形（毫米，可再往里收 shrink 毫米）的光栅。scale 是每毫米的像素数。"""
    img = np.zeros(shape, np.uint8)
    P = np.round(np.asarray(poly) * scale).astype(np.int32)
    cv2.fillPoly(img, [P.reshape(-1, 1, 2)], 255, cv2.LINE_AA)
    k = int(round(shrink * scale))
    if k > 0:
        img = cv2.erode(img, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * k + 1, 2 * k + 1)))
    return img > 0


def paint(pts, shape, scale, width):
    """把一条折线画成圆头粗线。点可以自带宽度 (x, y, w)。"""
    img = np.zeros(shape, np.uint8)
    P = weighted(pts)
    for (x0, y0, w0), (x1, y1, w1) in zip(P, P[1:]):
        w = (width if w0 is None else w0) if w1 is None else (width if w1 is None else w1) if w0 is None else (w0 + w1) / 2
        cv2.line(img, (int(round(x0 * scale)), int(round(y0 * scale))), (int(round(x1 * scale)), int(round(y1 * scale))),
                 255, max(1, int(round(w * scale))), cv2.LINE_8)
    for x, y, w in P:                        # 顶点补圆，拐角和端点都是圆的
        cv2.circle(img, (int(round(x * scale)), int(round(y * scale))), max(1, int(round((w or width) * scale / 2))), 255, -1)
    return img


def grooves_mask(shape, scale):
    img = np.zeros(shape, np.uint8)
    for _name, pts in GROOVES:
        img |= paint(pts, shape, scale, GROOVE_W)
    return img


def dots_mask(shape, scale):
    img = np.zeros(shape, np.uint8)
    for _name, poly in DOTS:
        img |= poly_mask(shape, scale, poly).astype(np.uint8) * 255
    return img


def area(poly):
    a = 0.0
    for (x0, y0), (x1, y1) in zip(poly, poly[1:] + poly[:1]):
        a += x0 * y1 - x1 * y0
    return a / 2        # 带符号：y 向下时顺时针为正


def simplify(contour, scale):
    s = cv2.approxPolyDP(contour, EPS * scale, True).reshape(-1, 2)
    return clean([(p[0] / scale, p[1] / scale) for p in s])


def extract(scale):
    w, h = int(round(BOX[2] * scale)), int(round(BOX[3] * scale))
    pads = (poly_mask((h, w), scale, face_rect(MARGIN)) & (grooves_mask((h, w), scale) == 0)).astype(np.uint8)
    contours, hier = cv2.findContours(pads, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_NONE)
    hier = hier[0] if hier is not None else np.zeros((0, 4), int)
    out = []
    for i, c in enumerate(contours):
        if hier[i][3] != -1:
            continue                           # 孔洞单独挂在父轮廓上
        if cv2.contourArea(c) < MIN_AREA * scale * scale:
            continue                           # 碎块：交汇处的毛边
        holes = []
        j = hier[i][2]
        while j != -1:
            holes.append(simplify(contours[j], scale))
            j = hier[j][0]
        names = [n for n, x, y in SEEDS if cv2.pointPolygonTest(c, (x * scale, y * scale), False) >= 0]
        out.append({'pts': simplify(c, scale), 'holes': holes, 'names': names,
                    'area': cv2.contourArea(c) / scale ** 2, 'contour': c, 'scale': scale})
    order = {n: k for k, (n, _, _) in enumerate(SEEDS)}
    out.sort(key=lambda p: min(order[n] for n in p['names']) if p['names'] else 99)
    return out, pads


def verify(pads):
    problems = []
    if len(pads) != len(SEEDS):
        problems.append('切出 %d 块，应为 %d 块' % (len(pads), len(SEEDS)))
    owner = {}
    for p in pads:
        label = '、'.join(p['names']) or '未命名'
        if len(p['names']) != 1:
            problems.append('有一块平面上落了 %d 个定位点：%s' % (len(p['names']), label))
        elif p['names'][0] in owner:
            problems.append('定位点「%s」落在了两块平面上' % p['names'][0])
        else:
            owner[p['names'][0]] = p
        if p['holes']:
            problems.append('「%s」里有孔洞：%d 个' % (label, len(p['holes'])))
        poly_area = abs(area(p['pts']))
        if abs(poly_area - p['area']) > 0.04 * p['area']:
            problems.append('「%s」简化后面积差了 %.0f%%' % (label, 100 * abs(poly_area - p['area']) / p['area']))
    for name, x, y, target in ALIASES:
        hit = [p for p in pads if cv2.pointPolygonTest(p['contour'], (x * p['scale'], y * p['scale']), False) >= 0]
        if len(hit) != 1 or hit[0]['names'] != [target]:
            problems.append('「%s」没有连在「%s」上' % (name, target))
    # 圆点要落在平面上，且不压刻线
    return problems


def line_response(crop, mmx):
    """细暗线响应：和四个方向 0.13 mm 外的原始亮度比，低了百分之多少。
    照片里真刻线 ≥ 25%，被高光冲淡的 8–25%；大面积的亮度分界（反光边界）不会响应。"""
    lum = cv2.GaussianBlur(cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY).astype(np.float32), (0, 0), 1.2)
    h, w = lum.shape
    d = int(round(0.13 * mmx))
    p = cv2.copyMakeBorder(lum, d, d, d, d, cv2.BORDER_REPLICATE)
    c = p[d:d + h, d:d + w]
    resp = np.zeros_like(lum)
    for dx, dy in ((1, 0), (0, 1), (1, 1), (1, -1)):
        a = p[d + dy * d:d + dy * d + h, d + dx * d:d + dx * d + w]
        b = p[d - dy * d:d - dy * d + h, d - dx * d:d - dx * d + w]
        m = (a + b) / 2
        resp = np.maximum(resp, (m - c) / np.maximum(m, 20))
    return resp


def sample(pts, step):
    out = []
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / step))
        for i in range(n):
            t = i / n
            out.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))
    out.append(tuple(pts[-1]))
    return out


def check(crop, mmx):
    """沿每条刻线取点，看贴图那个位置有没有细暗线。"""
    resp = line_response(crop, mmx)
    h, w = resp.shape
    inside = poly_mask((h, w), mmx, face_rect(0.06))
    print('笔画表对着贴图核对：沿每条刻线每 0.04 mm 取一点，看那里有没有细暗线（响应 ≥16% 算清晰，≥8% 算可见）')
    for name, pts in GROOVES:
        s = [(x, y) for x, y in sample(clean(pts), 0.04)
             if 0 <= int(y * mmx) < h and 0 <= int(x * mmx) < w and inside[int(y * mmx), int(x * mmx)]]
        if len(s) < 3:
            continue
        px = np.array([[int(y * mmx), int(x * mmx)] for x, y in s])
        v = np.array([resp[max(0, r - 1):r + 2, max(0, c - 1):c + 2].max() for r, c in px])
        ok = v >= 0.08
        run, best = 0, (0, 0)
        for i, o in enumerate(ok):
            run = 0 if o else run + 1
            if run > best[0]:
                best = (run, i)
        gap, end = best
        print('  %-18s 长 %4.1f mm   清晰 %3.0f%%   可见 %3.0f%%   最长看不见的一段 %.1f mm' % (
            name, len(s) * 0.04, 100 * (v >= 0.16).mean(), 100 * ok.mean(), gap * 0.04)
              + ('（中点 (%.1f, %.1f)）' % s[end - gap // 2] if gap >= 10 else ''))


def debug_images(crop, mmx, pads):
    scale = mmx * SS
    h, w = int(round(BOX[3] * scale)), int(round(BOX[2] * scale))
    over = cv2.resize(crop, (w, h), interpolation=cv2.INTER_CUBIC)
    resp = cv2.resize(np.clip(line_response(crop, mmx) / 0.5, 0, 1), (w, h), interpolation=cv2.INTER_LINEAR)
    tint = over.copy()
    tint[resp > 0.36] = (0, 0, 255)                       # 贴图里的细暗线：红
    cv2.addWeighted(tint, 0.55, over, 0.45, 0, over)
    over[grooves_mask((h, w), scale) > 0] = (255, 220, 0)   # 笔画表：青
    for k, p in enumerate(pads):
        cv2.polylines(over, [np.round(np.asarray(p['pts']) * scale).astype(np.int32).reshape(-1, 1, 2)], True, (0, 255, 0), 2)
        xs = [q[0] for q in p['pts']]
        ys = [q[1] for q in p['pts']]
        pos = (int((min(xs) + 0.15) * scale), int((min(ys) + 1.0) * scale))
        cv2.putText(over, str(k + 1), pos, cv2.FONT_HERSHEY_SIMPLEX, 1.0, (255, 255, 255), 4)
        cv2.putText(over, str(k + 1), pos, cv2.FONT_HERSHEY_SIMPLEX, 1.0, (0, 0, 0), 2)
    over[dots_mask((h, w), scale) > 0] = (255, 0, 255)       # 凸点：品红
    for poly, color in ((face_rect(0.0), (255, 255, 255)), (rounded_rect(*[BASE[k] for k in ('x0', 'y0', 'x1', 'y1')], BASE['r']), (255, 128, 0))):
        cv2.polylines(over, [np.round(np.asarray(poly) * scale).astype(np.int32).reshape(-1, 1, 2)], True, color, 2)
    for k in range(1, 13):
        cv2.line(over, (int(k * scale), 0), (int(k * scale), h), (255, 255, 255), 1)
        cv2.line(over, (0, int(k * scale)), (w, int(k * scale)), (255, 255, 255), 1)
    return over


def nums(poly, pad):
    """把多边形写成行：每行 10 个数。"""
    v = ['%.3f' % q for p in poly for q in p]
    return [pad + ', '.join(v[i:i + 10]) + ',' for i in range(0, len(v), 10)]


def centered(poly):
    """换成以底板中心为原点、y 向上的坐标，并统一成逆时针。"""
    cx, cy = (BASE['x0'] + BASE['x1']) / 2, (BASE['y0'] + BASE['y1']) / 2
    out = [(x - cx, cy - y) for x, y in poly]
    return out if area(out) > 0 else out[::-1]


def write_ts(pads, path):
    lines = [
        '/**',
        ' * 芯片的底板和顶面分区——由 scripts/centurion-chip.py 从实拍贴图量出，请勿手改。',
        ' * 单位毫米，原点在底板中心，x 向右、y 向上；多边形按 [x0, y0, x1, y1, …] 排列，首尾不闭合，逆时针。',
        ' * 顶面是一整块平面被 %g mm 宽的刻线分成这些区域；刻线之间夹着的窄条（鞋尖、下舌、右上窄条）也是凸起的金属。' % GROOVE_W,
        ' */',
        '',
        '/** 底板（模块剪影）：x、y 是它左上角在卡面上的位置（毫米，卡面左上角为原点），w、h、r 是宽、高、圆角半径。 */',
        'export const CHIP_BASE = { x: %.2f, y: %.2f, w: %.2f, h: %.2f, r: %.2f } as const;' % (
            BOX[0] + BASE['x0'], BOX[1] + BASE['y0'], BASE['x1'] - BASE['x0'], BASE['y1'] - BASE['y0'], BASE['r']),
        '',
        '/** 底板边缘倒角的水平宽度：顶面平区比剪影每边小这么多。 */',
        'export const CHIP_BEVEL = %.2f;' % BEVEL,
        '',
        '/** 刻线宽度。 */',
        'export const CHIP_GROOVE = %.2f;' % GROOVE_W,
        '',
        '/** 顶面的平面，一块一个数组。 */',
        'export const CHIP_PADS: ReadonlyArray<ReadonlyArray<number>> = [',
    ]
    for p in pads:
        lines.append('  // %s（%.2f mm²）' % ('、'.join(p['names']) or '未命名', p['area']))
        lines += ['  ['] + nums(centered(p['pts']), '    ') + ['  ],']
    lines += ['];', '', '/** 顶面上凸起的三个小圆点。 */', 'export const CHIP_DOTS: ReadonlyArray<ReadonlyArray<number>> = [']
    for name, poly in DOTS:
        lines.append('  // %s' % name)
        lines += ['  ['] + nums(centered(poly), '    ') + ['  ],']
    lines += ['];', '']
    with open(path, 'w') as f:
        f.write('\n'.join(lines))


def main():
    ap = argparse.ArgumentParser(description='量出芯片底板轮廓和顶面分区，输出多边形数据')
    ap.add_argument('image')
    ap.add_argument('out', nargs='?')
    ap.add_argument('--check', action='store_true', help='只核对笔画表，不输出')
    ap.add_argument('--debug', help='把叠图写到这个目录')
    args = ap.parse_args()
    crop, mmx = load(args.image)
    if args.check:
        check(crop, mmx)
        return
    if not args.out:
        ap.error('缺少输出文件')
    pads, _ = extract(mmx * SS)
    for p in pads:
        print('%-10s %6.2f mm²  %3d 个顶点' % ('、'.join(p['names']) or '未命名', p['area'], len(p['pts'])))
    problems = verify(pads)
    if args.debug:
        os.makedirs(args.debug, exist_ok=True)
        over = debug_images(crop, mmx, pads)
        s = mmx * SS
        cv2.imwrite(os.path.join(args.debug, 'overlay.png'), over)
        cv2.imwrite(os.path.join(args.debug, 'overlay-top.png'), over[:int(3.3 * s), :int(7.2 * s)])
        cv2.imwrite(os.path.join(args.debug, 'overlay-top-right.png'), over[:int(3.3 * s), int(7.0 * s):])
        cv2.imwrite(os.path.join(args.debug, 'overlay-bottom.png'), over[int(9.0 * s):, int(3.4 * s):int(10.6 * s)])
    if problems:
        for q in problems:
            print('不对：%s' % q)
        sys.exit(1)
    write_ts(pads, args.out)
    print('写到 %s：%d 块，共 %d 个顶点；圆点 %d 个' % (
        args.out, len(pads), sum(len(p['pts']) for p in pads), len(DOTS)))
    print('底板在卡面上：x %.2f  y %.2f  w %.2f  h %.2f  r %.2f（mm），已写进 CHIP_BASE' % (
        BOX[0] + BASE['x0'], BOX[1] + BASE['y0'], BASE['x1'] - BASE['x0'], BASE['y1'] - BASE['y0'], BASE['r']))


if __name__ == '__main__':
    main()
