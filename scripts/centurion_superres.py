#!/usr/bin/env python3
"""Real-ESRGAN 4 倍超分：官方 realesr-general-x4v3（BSD-3-Clause，可商用）。

照片里卡面只有约 889 像素宽，Lanczos 放大后是一团软颗粒；这个小模型会把噪点压掉、把字缘和叶形收紧。
它不会凭空造出笔触——放大后的细节是模型按图像统计推算的，不是相机拍到的。

依赖（只在重新生成贴图时需要；站点运行时不依赖）：
    uv venv /tmp/centurion-sr --python 3.13
    uv pip install --python /tmp/centurion-sr/bin/python torch spandrel opencv-python-headless pillow

模型首次运行时从官方 release 下载到 <模型目录>/realesr-general-x4v3/，并校验 SHA-256；只用 weights_only 读张量。

作为模块：superresolve(bgr) -> bgr（宽高各 4 倍）
作为命令：centurion_superres.py <输入图> <输出图> [--model-dir 目录] [--amount 0.45]
"""
import argparse
import hashlib
import os
import sys
import time
import urllib.request

import cv2
import numpy as np

MODEL_FILE = 'realesr-general-x4v3.pth'
MODEL_URL = f'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/{MODEL_FILE}'
MODEL_SHA256 = '8dc7edb9ac80ccdc30c3a5dca6616509367f05fbc184ad95b731f05bece96292'
SCALE = 4


def ensure_model(model_dir: str) -> str:
    """模型文件不在就下载；下载件单独放一个目录，校验通过后才改名启用"""
    home = os.path.join(model_dir, os.path.splitext(MODEL_FILE)[0])
    os.makedirs(home, exist_ok=True)
    path = os.path.join(home, MODEL_FILE)
    if os.path.exists(path):
        return path
    part = path + '.part'
    print(f'下载模型 {MODEL_URL}', file=sys.stderr)
    with urllib.request.urlopen(MODEL_URL, timeout=60) as r, open(part, 'wb') as f:
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
    digest = hashlib.sha256(open(part, 'rb').read()).hexdigest()
    if digest != MODEL_SHA256:
        os.remove(part)
        sys.exit(f'模型校验失败：{digest}')
    os.rename(part, path)
    return path


def _load(path: str):
    import spandrel
    import torch
    state = torch.load(path, map_location='cpu', weights_only=True)   # 只读张量，不执行 pickle 代码
    model = spandrel.ModelLoader().load_from_state_dict(state).eval()
    if model.scale != SCALE:
        sys.exit(f'模型倍率是 {model.scale}，预期 {SCALE}')
    return model


def superresolve(bgr, model_dir: str, tile: int = 256, overlap: int = 24):
    """分块推理 + 线性羽化拼接（块与块的重叠区渐变混合，不出接缝）"""
    import torch
    model = _load(ensure_model(model_dir))
    device = 'mps' if torch.backends.mps.is_available() else 'cpu'
    model = model.to(device)
    x = torch.from_numpy(np.ascontiguousarray(bgr[:, :, ::-1])).permute(2, 0, 1)[None].float() / 255
    h, w = x.shape[2:]
    ph, pw = (8 - h % 8) % 8, (8 - w % 8) % 8
    x = torch.nn.functional.pad(x, (0, pw, 0, ph), mode='replicate')
    hp, wp = h + ph, w + pw
    out = torch.zeros(1, 3, hp * SCALE, wp * SCALE)
    acc = torch.zeros(1, 1, hp * SCALE, wp * SCALE)

    def starts(n):
        step = tile - overlap
        s = list(range(0, max(1, n - overlap), step))
        if s[-1] + tile < n:
            s.append(n - tile)
        if s[-1] + tile > n:
            s[-1] = n - tile        # 末块整体贴边，保证不越界
        return s

    def ramp(low_edge, high_edge):
        n, ov = tile * SCALE, overlap * SCALE
        v = torch.ones(n)
        if not low_edge:
            v[:ov] = torch.linspace(0, 1, ov + 1)[1:]
        if not high_edge:
            v[n - ov:] = torch.linspace(1, 0, ov + 1)[:-1]
        return v

    ys, xs = starts(hp), starts(wp)
    with torch.inference_mode():
        for i, y0 in enumerate(ys):
            wy = ramp(i == 0, i == len(ys) - 1)
            for j, x0 in enumerate(xs):
                wx = ramp(j == 0, j == len(xs) - 1)
                wgt = (wy[:, None] * wx[None, :])[None, None]
                res = model(x[:, :, y0:y0 + tile, x0:x0 + tile].to(device)).float().cpu()
                out[:, :, y0 * SCALE:(y0 + tile) * SCALE, x0 * SCALE:(x0 + tile) * SCALE] += res * wgt
                acc[:, :, y0 * SCALE:(y0 + tile) * SCALE, x0 * SCALE:(x0 + tile) * SCALE] += wgt
    out = (out / acc)[..., :h * SCALE, :w * SCALE]
    print(f'超分 {w}x{h} -> {w * SCALE}x{h * SCALE}：{len(ys) * len(xs)} 块，{device}', file=sys.stderr)
    return (out[0].permute(1, 2, 0).clamp(0, 1).numpy()[:, :, ::-1] * 255 + 0.5).astype(np.uint8)


def main():
    ap = argparse.ArgumentParser(description='Real-ESRGAN x4 超分')
    ap.add_argument('input')
    ap.add_argument('output')
    ap.add_argument('--model-dir', default=os.path.join(os.environ.get('XDG_CACHE_HOME', os.path.expanduser('~/.cache')), 'one-page-tools'))
    ap.add_argument('--amount', type=float, default=0.45, help='超分后的反锐化强度（0 关闭）')
    a = ap.parse_args()
    img = cv2.imread(a.input)
    t0 = time.time()
    res = superresolve(img, a.model_dir)
    if a.amount:
        f = res.astype(np.float32)
        res = np.clip(f + a.amount * (f - cv2.GaussianBlur(f, (0, 0), 2.2)), 0, 255).astype(np.uint8)
    cv2.imwrite(a.output, res)
    print(f'{a.input} -> {a.output}: {img.shape[1]}x{img.shape[0]} -> {res.shape[1]}x{res.shape[0]}，{time.time() - t0:.1f}s')


if __name__ == '__main__':
    main()
