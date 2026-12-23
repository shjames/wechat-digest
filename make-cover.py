#!/usr/bin/env python3
"""生成播客封面 podcast-cover.png（1400x1400 RGB，Apple/通用播客要求 >=1400 正方形）"""
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "podcast-cover.png")
SIZE = 1400

FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"
FONT_REG = "C:/Windows/Fonts/msyh.ttc"


def vertical_gradient(w, h, top, bottom):
    img = Image.new("RGB", (w, h))
    d = ImageDraw.Draw(img)
    for y in range(h):
        t = y / (h - 1)
        c = tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3))
        d.line([(0, y), (w, y)], fill=c)
    return img


def main():
    # 背景：深蓝渐变 + 中心径向光晕
    base = vertical_gradient(SIZE, SIZE, (10, 16, 44), (22, 34, 92))
    glow = Image.new("RGB", (SIZE, SIZE), (38, 86, 214))
    mask = Image.radial_gradient("L").resize((SIZE, SIZE))
    mask = mask.point(lambda v: int(v * 0.55))
    base = Image.composite(glow, base, mask)
    base = base.filter(ImageFilter.GaussianBlur(1))

    # 装饰：声波弧线（RGBA 半透明层）
    layer = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    cx, cy = SIZE // 2, 430
    for i, (rx, ry, alpha) in enumerate(
        [(150, 170, 110), (215, 240, 80), (285, 315, 55), (360, 395, 35)]
    ):
        # 右侧弧线
        d.arc(
            [cx - rx, cy - ry, cx + rx, cy + ry],
            start=-42,
            end=42,
            fill=(140, 190, 255, alpha),
            width=12,
        )
        # 左侧弧线
        d.arc(
            [cx - rx, cy - ry, cx + rx, cy + ry],
            start=138,
            end=222,
            fill=(140, 190, 255, alpha),
            width=12,
        )

    # 麦克风：话筒头（胶囊）+ U 形支架 + 立杆 + 底座
    white = (255, 255, 255, 255)
    d.rounded_rectangle([cx - 78, 300, cx + 78, 540], radius=78, fill=white)
    d.arc([cx - 118, 350, cx + 118, 586], start=0, end=180, fill=white, width=24)
    d.rounded_rectangle([cx - 12, 586, cx + 12, 668], radius=10, fill=white)
    d.rounded_rectangle([cx - 90, 656, cx + 90, 680], radius=12, fill=white)

    base = Image.alpha_composite(base.convert("RGBA"), layer).convert("RGB")
    d2 = ImageDraw.Draw(base)

    # 标题
    f_title = ImageFont.truetype(FONT_BOLD, 196)
    title = "公众号日报"
    bbox = d2.textbbox((0, 0), title, font=f_title)
    tw = bbox[2] - bbox[0]
    d2.text(((SIZE - tw) / 2, 760), title, font=f_title, fill=(255, 255, 255))

    # 副标题
    f_sub = ImageFont.truetype(FONT_REG, 60)
    sub = "每天 20 分钟，听完全天要闻"
    bbox = d2.textbbox((0, 0), sub, font=f_sub)
    sw = bbox[2] - bbox[0]
    d2.text(((SIZE - sw) / 2, 1030), sub, font=f_sub, fill=(168, 202, 255))

    # 底部小字
    f_foot = ImageFont.truetype(FONT_REG, 44)
    foot = "AI 语音讲解 · 每日更新"
    bbox = d2.textbbox((0, 0), foot, font=f_foot)
    fw = bbox[2] - bbox[0]
    d2.text(((SIZE - fw) / 2, 1225), foot, font=f_foot, fill=(122, 150, 214))

    # 底部细线
    d2.line([(SIZE - 220) // 2, 1190, (SIZE + 220) // 2, 1190], fill=(70, 100, 180), width=4)

    base.save(OUT, "PNG", optimize=True)
    print(OUT, base.size, base.mode, os.path.getsize(OUT), "bytes")


if __name__ == "__main__":
    main()
