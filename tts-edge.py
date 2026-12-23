#!/usr/bin/env python3
"""tts-edge.py — 用 edge-tts（微软神经语音）把口播稿合成为 mp3

用法:
  python tts-edge.py --text tmp/script-2026-11-23.txt --out audio/wechat-digest-2026-11-23.mp3
                     [--voice zh-CN-YunxiNeural] [--rate +8%] [--concurrency 4]

要点:
  - 文本按句切块（每块 <= 450 字），并发请求 edge-tts
  - 输出均为 24kHz 48kbps 单声道 mp3，按顺序字节拼接（去掉可能存在的 ID3 头）
  - 不需要 ffmpeg
  - 时长按 48kbps（6000 bytes/s）估算
"""
import argparse
import asyncio
import json
import os
import re
import shutil
import sys
import time

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

import edge_tts

BITRATE_BYTES_PER_SEC = 6000.0  # 24kHz 48kbps mono mp3


def split_text(text: str, max_len: int = 450):
    paras = [p.strip() for p in re.split(r"\n+", text) if p.strip()]
    chunks = []
    for p in paras:
        sents = re.split(r"(?<=[。！？!?；;…])", p)
        buf = ""
        for s in sents:
            s = s.strip()
            if not s:
                continue
            if len(buf) + len(s) > max_len and buf:
                chunks.append(buf)
                buf = ""
            if len(s) > max_len:
                if buf:
                    chunks.append(buf)
                    buf = ""
                for i in range(0, len(s), max_len):
                    chunks.append(s[i : i + max_len])
            else:
                buf += s
        if buf:
            chunks.append(buf)
    return chunks


async def synth_one(text, voice, rate, out_path, sem):
    async with sem:
        last_err = None
        for attempt in range(3):
            try:
                c = edge_tts.Communicate(text, voice, rate=rate)
                await c.save(out_path)
                if os.path.exists(out_path) and os.path.getsize(out_path) > 0:
                    return
                last_err = RuntimeError("empty audio")
            except Exception as e:  # noqa: BLE001
                last_err = e
            await asyncio.sleep(1.5 * (attempt + 1))
        raise RuntimeError(f"tts failed: {last_err}")


def strip_id3(data: bytes) -> bytes:
    # 去掉 ID3v2 头
    if len(data) > 10 and data[:3] == b"ID3":
        size = (
            ((data[6] & 0x7F) << 21)
            | ((data[7] & 0x7F) << 14)
            | ((data[8] & 0x7F) << 7)
            | (data[9] & 0x7F)
        )
        data = data[10 + size :]
    # 去掉 ID3v1 尾
    if len(data) > 128 and data[-128:-125] == b"TAG":
        data = data[:-128]
    return data


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--text", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--voice", default="zh-CN-YunxiNeural")
    ap.add_argument("--rate", default="+8%")
    ap.add_argument("--concurrency", type=int, default=4)
    args = ap.parse_args()

    with open(args.text, "r", encoding="utf-8") as f:
        text = f.read().strip()
    chunks = split_text(text)
    if not chunks:
        print(json.dumps({"error": "empty text"}, ensure_ascii=False))
        sys.exit(1)

    tmp_dir = os.path.join("tmp", "tts-parts", f"{int(time.time() * 1000)}")
    os.makedirs(tmp_dir, exist_ok=True)

    sem = asyncio.Semaphore(max(1, args.concurrency))
    t0 = time.time()
    await asyncio.gather(
        *[
            synth_one(c, args.voice, args.rate, os.path.join(tmp_dir, f"{i:04d}.mp3"), sem)
            for i, c in enumerate(chunks)
        ]
    )

    os.makedirs(os.path.dirname(args.out) or ".", exist_ok=True)
    with open(args.out, "wb") as out:
        for i in range(len(chunks)):
            p = os.path.join(tmp_dir, f"{i:04d}.mp3")
            with open(p, "rb") as f:
                out.write(strip_id3(f.read()))

    total = os.path.getsize(args.out)
    seconds = int(round(total / BITRATE_BYTES_PER_SEC))
    print(
        json.dumps(
            {
                "out": args.out,
                "voice": args.voice,
                "rate": args.rate,
                "chunks": len(chunks),
                "bytes": total,
                "seconds": seconds,
                "elapsedSec": round(time.time() - t0, 1),
            },
            ensure_ascii=False,
        )
    )

    shutil.rmtree(tmp_dir, ignore_errors=True)


if __name__ == "__main__":
    asyncio.run(main())
