#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
把多张卡片拼成一张对照图（用于展示风格）。

    python tools/montage.py demo/themes.png demo/s_sand.png:莫兰迪·米 demo/s_blue.png:莫兰迪·蓝 ...
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

W = 340          # 单张缩放宽
GAP = 22
LABEL_H = 54
BG = (245, 242, 236)
INK = (62, 58, 52)


def font(size):
    for name in ("msyh.ttc", "simhei.ttf", "Deng.ttf"):
        p = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", name)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def main():
    out = sys.argv[1]
    items = []
    for spec in sys.argv[2:]:
        path, _, label = spec.rpartition(":")
        img = Image.open(path).convert("RGB")
        h = round(img.height * W / img.width)
        items.append((img.resize((W, h), Image.LANCZOS), label))

    total_w = W * len(items) + GAP * (len(items) - 1)
    total_h = max(i.height for i, _ in items) + LABEL_H
    canvas = Image.new("RGB", (total_w, total_h), BG)
    d = ImageDraw.Draw(canvas)
    f = font(16)

    x = 0
    for img, label in items:
        canvas.paste(img, (x, 0))
        d.text((x + W // 2, img.height + 16), label, font=f, fill=INK, anchor="ma")
        x += W + GAP

    canvas.save(out, "PNG")
    print("已生成 %s (%dx%d)" % (out, total_w, total_h))


if __name__ == "__main__":
    main()
