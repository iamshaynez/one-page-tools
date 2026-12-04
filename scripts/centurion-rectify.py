#!/usr/bin/env python3
"""把一张手拿百夫长卡的照片透视校正成正面贴图（WebP，1x / 2x / 4x），并打印芯片包围盒。

用法: python3 -I scripts/centurion-rectify.py <源图> <输出目录> [--superres] [--model-dir 目录]
依赖: opencv-python、numpy、Pillow；加 --superres 还需要 torch、spandrel（见 centurion_superres.py）。
只在重新生成贴图时需要，站点运行时不依赖。

步骤:
  1. 暗色连通域 → 四条边鲁棒拟合 → 相邻边交点定四角（不受手指鼓包与圆角内缩影响）
  2. 按卡片真实比例（85.60 × 53.98 mm）透视校正到 1x
  3. --superres：先抹平泛光区的闪点，再用 Real-ESRGAN 把 1x 放大 4 倍并轻度锐化，2x / 4x 都从它降采样；
     不加则 1x / 2x 各自从原图 Lanczos 重采样（细节同样的上限，只是颗粒更粗）
  4. 只清理拍摄痕迹，不重绘画面：黑底上孤立的无色尘点、右缘被环境照出的灰蓝反光带、
     指尖肤色与指影；卡片真实轮廓以外与四边最外一圈压黑
  5. 导出 WebP；在最高档上量出芯片包围盒（毫米），供 3D 芯片对位
"""
import argparse
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image

CARD_W, CARD_H, CARD_R = 85.6, 53.98, 3.18   # mm，ISO/IEC 7810 ID-1
EDGE_TRIM = 0.45     # mm：最外圈有手指映出的红边与渗入的背景色，压回卡黑（设计四周留黑 ≥2mm，吃不到画面）
BLACK = 11.0         # 压黑用的卡黑
TIERS = ((4, 86), (2, 92), (1, 90))   # 倍率、WebP 质量
GLARE = (78.5, 22.0, 5.0, 16.0)   # mm：泛光区椭圆（中心 x、y，半径 x、y）——这张照片右上被环境光照出一片高光
DEFAULT_MODEL_DIR = os.path.join(os.environ.get('XDG_CACHE_HOME', os.path.expanduser('~/.cache')), 'one-page-tools')


# ---------------------------------------------------------------------------
# 1. 找卡片的四条边
# ---------------------------------------------------------------------------
def detect_corners(img):
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    mask = (hsv[:, :, 2] < 70).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    c = max(cnts, key=cv2.contourArea)
    pts = c.reshape(-1, 2).astype(np.float32)
    box = cv2.boxPoints(cv2.minAreaRect(c)).astype(np.float32)
    s = box.sum(axis=1)
    d = np.diff(box, axis=1).reshape(-1)
    rough = np.array([box[np.argmin(s)], box[np.argmin(d)], box[np.argmax(s)], box[np.argmax(d)]], np.float32)   # 左上 右上 右下 左下

    def seg_dist(p, a, b):
        ab = b - a
        t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
        return np.linalg.norm(p - (a + t[:, None] * ab), axis=1), t

    def intersect(l1, l2):
        p, r = l1
        q, s_ = l2
        t = np.linalg.solve(np.array([r, -s_]).T, q - p)[0]
        return p + t * r

    lines = []
    for i in range(4):
        a, b = rough[i], rough[(i + 1) % 4]
        dist, t = seg_dist(pts, a, b)
        sel = pts[(dist < 4.0) & (t > 0.12) & (t < 0.88)]
        vx, vy, x0, y0 = cv2.fitLine(sel, cv2.DIST_HUBER, 0, 0.01, 0.01).reshape(-1)
        lines.append((np.array([x0, y0]), np.array([vx, vy])))
    return np.array([intersect(lines[(i - 1) % 4], lines[i]) for i in range(4)], np.float32)


def warp(img, corners, scale):
    """按真实比例把原图透视校正到指定倍率"""
    w = int(round(np.linalg.norm(corners[1] - corners[0]) * scale))
    h = int(round(w * CARD_H / CARD_W))
    m = cv2.getPerspectiveTransform(corners, np.array([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]], np.float32))
    return cv2.warpPerspective(img, m, (w, h), flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REPLICATE)


# ---------------------------------------------------------------------------
# 清理工具
# ---------------------------------------------------------------------------
def rounded_alpha(W, H, r_mm):
    """圆角矩形的覆盖系数（0…1），用带符号距离做半像素抗锯齿"""
    r = r_mm / CARD_W * W
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    px, py = xx + 0.5, yy + 0.5
    qx = np.abs(px - W / 2) - (W / 2 - r)
    qy = np.abs(py - H / 2) - (H / 2 - r)
    dist = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r
    return np.clip(0.5 - dist, 0, 1).astype(np.float32)


def to_black(bgr, alpha):
    """按覆盖系数与卡黑混合"""
    f = bgr.astype(np.float32) * alpha[..., None] + BLACK * (1 - alpha[..., None])
    return np.clip(f, 0, 255).astype(np.uint8)


def despeckle(bgr, mmx):
    """只清黑底上真正孤立的尘点：小、无色、周边皆暗，而且 0.8mm 以内没有别的亮像素。
    肖像版画排线里的小亮点彼此为邻，花朵高光带色或挨着花瓣，字标个头大——都动不到。"""
    h, w = bgr.shape[:2]
    hsv_ = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    v = hsv_[:, :, 2]
    bright = ((v > 140) & (hsv_[:, :, 1] < 60)).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(bright, connectivity=8)
    k = max(3, int(round(0.5 * mmx)) | 1)
    around = cv2.blur(cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32), (k, k))
    integral = cv2.integral((v > 90).astype(np.uint8))    # 积分图：任意矩形内亮像素数

    def box_sum(x0, y0, x1, y1):
        x0, y0, x1, y1 = max(0, x0), max(0, y0), min(w, x1), min(h, y1)
        return int(integral[y1, x1] - integral[y0, x1] - integral[y1, x0] + integral[y0, x0]), (x1 - x0) * (y1 - y0)

    r_iso = int(round(0.8 * mmx))
    spots = np.zeros((h, w), np.uint8)
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if area > 0.12 * mmx * mmx or max(bw, bh) > 0.45 * mmx:
            continue
        comp = lab[y:y + bh, x:x + bw] == i
        if around[y:y + bh, x:x + bw][comp].mean() > 60:
            continue
        outer, outer_area = box_sum(x - r_iso, y - r_iso, x + bw + r_iso, y + bh + r_iso)
        inner, _ = box_sum(x - 2, y - 2, x + bw + 2, y + bh + 2)
        if (outer - inner) > 0.002 * outer_area:     # 环带里还有别的亮像素：是画面，不是灰
            continue
        spots[y:y + bh, x:x + bw][comp] = 255
    if not spots.any():
        return bgr, spots, 0
    # 每颗尘点连它在超分里留下的一圈轻微 ringing（直径约 0.25mm）一起，用周边 0.8mm 环带的中位色填掉：
    # 底子是平的黑，比扩散修补更干净
    k_fill = max(3, int(round(0.25 * mmx)) | 1)
    filled = cv2.dilate(spots, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_fill, k_fill)))
    n_fill, lab_fill, st_fill, _ = cv2.connectedComponentsWithStats(filled, connectivity=8)
    for i in range(1, n_fill):
        x, y, bw, bh, area = st_fill[i]
        x0, y0, x1, y1 = max(0, x - r_iso), max(0, y - r_iso), min(w, x + bw + r_iso), min(h, y + bh + r_iso)
        win = bgr[y0:y1, x0:x1].reshape(-1, 3)
        ring = win[~(filled[y0:y1, x0:x1] > 0).reshape(-1)]
        color = np.median(ring, axis=0) if len(ring) else np.full(3, BLACK)
        region = bgr[y0:y1, x0:x1]
        region[lab_fill[y0:y1, x0:x1] == i] = color
    return bgr, filled, n_fill - 1


def find_right_line(lum, mmx):
    """右侧装饰边线到右边缘的距离（毫米）：在最右 3.2mm 内按 0.1mm 分档取亮度中位数的峰"""
    H, W = lum.shape
    rows_ = slice(int(H * 0.2), int(H * 0.8))
    step = max(1, int(0.1 * mmx))
    x0 = W - int(3.2 * mmx)
    prof = [np.median(lum[rows_, x0 + i: x0 + i + step]) for i in range(0, int(3.2 * mmx), step)]
    lo, hi = int(0.6 * mmx / step), int(2.8 * mmx / step)
    return ((lo + int(np.argmax(prof[lo:hi]))) * step + step / 2) / mmx


def flatten_right_band(bgr, mmx, line_mm):
    """右侧黑边被环境以掠射角照成灰蓝反光，且上强下弱：按 1mm 一档，用左侧同高度黑边的亮度把它压回去。
    只动装饰边线以外；边线以内的画面不碰。"""
    H, W = bgr.shape[:2]
    f = bgr.astype(np.float32)
    lum = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
    xa, xb = W - int((line_mm - 0.15) * mmx), W - int(0.2 * mmx)
    ref = lum[:, int(0.7 * mmx):int(1.7 * mmx)]
    step = max(1, int(round(mmx)))
    gains = np.array([
        min(1.0, max(0.15, float(np.median(ref[y:y + step])) / max(float(np.median(lum[y:y + step, xa:xb])), 1.0)))
        for y in range(0, H, step)
    ], np.float32)
    gains = np.convolve(np.pad(gains, 2, mode='edge'), np.ones(5, np.float32) / 5, mode='valid')
    gain_rows = np.repeat(gains, step)[:H]
    xs = np.arange(W)
    t = np.clip((xs - (W - 1 - line_mm * mmx - 0.15 * mmx)) / (0.35 * mmx), 0, 1)[None, :, None]
    f = f * (1 - t + t * gain_rows[:, None, None])
    return np.clip(f, 0, 255).astype(np.uint8), [round(float(g), 3) for g in gains[::max(1, len(gains) // 8)]]


def clear_fingertip(bgr, mmx):
    """指尖压住右下角：亮肤色按 HSV 认，贴边的暗红指影按「偏红且与肤色相连」认；一律压黑（那里本就是卡的黑边）"""
    H, W = bgr.shape[:2]
    x0, y0 = int(W - 14 * mmx), int(H - 12 * mmx)
    reg = bgr[y0:, x0:]
    hsv_ = cv2.cvtColor(reg, cv2.COLOR_BGR2HSV)
    lit = ((hsv_[:, :, 0] >= 2) & (hsv_[:, :, 0] <= 20) & (hsv_[:, :, 1] >= 70) & (hsv_[:, :, 2] >= 80)).astype(np.uint8)
    b, g, r = cv2.split(reg.astype(np.float32))
    red = (r >= 28) & (r >= 2.0 * g) & (r >= 2.2 * b)
    near = cv2.dilate(lit, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(1.2 * mmx) | 1,) * 2))
    thumb = ((lit > 0) | (red & (near > 0))).astype(np.uint8) * 255
    thumb = cv2.dilate(thumb, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (int(0.3 * mmx) | 1,) * 2))
    keep = 1 - cv2.GaussianBlur(thumb, (0, 0), 0.2 * mmx) / 255
    bgr[y0:, x0:] = to_black(reg, keep.astype(np.float32))
    return bgr, int((thumb > 0).sum())


def edge_frame(W, H, scale):
    """四边最外一圈的保留系数（外圈为 0）"""
    t = int(round(EDGE_TRIM / CARD_W * W))
    frame = np.ones((H, W), np.float32)
    frame[:t, :] = 0
    frame[-t:, :] = 0
    frame[:, :t] = 0
    frame[:, -t:] = 0
    return cv2.GaussianBlur(frame, (0, 0), 1.2 * scale)


def clean(out, scale, line_mm, speck_masks=None):
    """一档分辨率的全部清理；返回（图、统计、装饰边线位置）。
    在副本上动手：各档都从同一张母版降采样，前一档的清理不能渗进后一档"""
    out = out.copy()
    H, W = out.shape[:2]
    mmx = W / CARD_W
    out, specks, n_spots = despeckle(out, mmx)
    if speck_masks is not None:
        speck_masks[scale] = specks
    # 装饰边线只在最高档上测一次（低分辨率下细线会测偏），其余档沿用
    if line_mm is None:
        line_mm = find_right_line(cv2.cvtColor(out, cv2.COLOR_BGR2GRAY).astype(np.float32), mmx)
    out, gains = flatten_right_band(out, mmx, line_mm)
    out, n_skin = clear_fingertip(out, mmx)
    out = to_black(out, rounded_alpha(W, H, CARD_R + 0.1))   # 卡片真实轮廓以外一律压黑
    out = to_black(out, edge_frame(W, H, scale))             # 四边最外一圈压黑
    return out, {'width': W, 'height': H, 'despeckled': n_spots, 'skin_px': n_skin, 'right_band_gain': gains}, line_mm


def calm_glare(raw):
    """超分前先把泛光区里的闪点抹平（保边去噪）：高光里的细碎亮点会被超分模型连成一片网格纹。区外一个像素不动"""
    h, w = raw.shape[:2]
    mmx = w / CARD_W
    calm = cv2.bilateralFilter(raw, 5, 30, 5)
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx / mmx - GLARE[0]) / GLARE[2]) ** 2 + ((yy / mmx - GLARE[1]) / GLARE[3]) ** 2)
    zone = np.clip((1.25 - d) / 0.35, 0, 1)[..., None]
    return (raw * (1 - zone) + calm * zone).astype(np.uint8)


def measure_chip(out):
    """芯片：金色区域的最大连通域 → 毫米包围盒"""
    H, W = out.shape[:2]
    h2 = cv2.cvtColor(out, cv2.COLOR_BGR2HSV)
    gold = ((h2[:, :, 0] >= 5) & (h2[:, :, 0] <= 30) & (h2[:, :, 1] >= 55) & (h2[:, :, 2] >= 80)).astype(np.uint8) * 255
    gold = cv2.morphologyEx(gold, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    n, lab, stats, cent = cv2.connectedComponentsWithStats(gold)
    x, y, w, h, area = stats[1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))]
    return [round(x / W * CARD_W, 3), round(y / H * CARD_H, 3), round(w / W * CARD_W, 3), round(h / H * CARD_H, 3)]


# ---------------------------------------------------------------------------
# 2–5. 校正、超分、清理、导出
# ---------------------------------------------------------------------------
def build(source, outdir, superres=False, model_dir=DEFAULT_MODEL_DIR, speck_masks=None):
    """生成全部档位；speck_masks 传入字典时回收各档的尘点掩膜（审计用）"""
    img = cv2.imread(source)
    if img is None:
        sys.exit(f'读不到图片: {source}')
    corners = detect_corners(img)
    report = {'corners': [[round(float(v), 2) for v in p] for p in corners], 'superres': superres}

    master = None
    if superres:
        # 隔离模式下脚本目录不在 sys.path 里；同目录的模块是本仓库自己的代码
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
        try:
            from centurion_superres import superresolve
        except ModuleNotFoundError as e:
            sys.exit(f'超分需要 torch 与 spandrel（缺 {e.name}）。安装方法见 scripts/centurion_superres.py 的说明。')
        raw = calm_glare(warp(img, corners, 1))      # 未锐化的 1x：超分模型的输入
        master = superresolve(raw, model_dir)
        f = master.astype(np.float32)    # 超分输出很干净，补一点微反差不会把噪点带回来
        master = np.clip(f + 0.45 * (f - cv2.GaussianBlur(f, (0, 0), 2.2)), 0, 255).astype(np.uint8)
        h1, w1 = raw.shape[:2]
    else:
        w1 = int(round(np.linalg.norm(corners[1] - corners[0])))
        h1 = int(round(w1 * CARD_H / CARD_W))

    os.makedirs(outdir, exist_ok=True)
    line_mm = None
    for scale, quality in TIERS:
        if master is not None:
            W, H = w1 * scale, h1 * scale
            out = master if scale == 4 else cv2.resize(master, (W, H), interpolation=cv2.INTER_AREA)
        else:
            if scale == 4:
                continue
            out = warp(img, corners, scale)
            # Lanczos 路径：轻微反锐化补回手机照片的柔化；不改变任何结构
            out = cv2.addWeighted(out, 1.35, cv2.GaussianBlur(out, (0, 0), 1.2 * scale), -0.35, 0)
        out, info, line_mm = clean(out, scale, line_mm, speck_masks)
        if 'chip_mm' not in report:      # 在最高档上量
            report['chip_mm'] = measure_chip(out)
            report['right_line_mm'] = round(line_mm, 3)
        path = os.path.join(outdir, f'centurion-front-{scale}x.webp')
        Image.fromarray(cv2.cvtColor(out, cv2.COLOR_BGR2RGB)).save(path, 'WEBP', quality=quality, method=6)
        report[f'{scale}x'] = {**info, 'bytes': os.path.getsize(path)}
    return report


def main():
    ap = argparse.ArgumentParser(description='把百夫长卡的照片校正成正面贴图')
    ap.add_argument('source')
    ap.add_argument('outdir')
    ap.add_argument('--superres', action='store_true', help='先用 Real-ESRGAN 放大 4 倍（需要 torch / spandrel）')
    ap.add_argument('--model-dir', default=DEFAULT_MODEL_DIR)
    a = ap.parse_args()
    print(json.dumps(build(a.source, a.outdir, a.superres, a.model_dir), indent=1, ensure_ascii=False))


if __name__ == '__main__':
    main()
