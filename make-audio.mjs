#!/usr/bin/env node
/**
 * make-audio.mjs — 生成某日期日报的播客音频（mp3）
 *
 * 用法: node make-audio.mjs <YYYY-MM-DD> [--voice zh-CN-YunxiNeural] [--rate +8%]
 * 输入: tmp/script-<DATE>.txt（不存在时自动先跑 make-script.mjs）
 * 输出: audio/wechat-digest-<DATE>.mp3
 *
 * 依赖: python + edge-tts（微软神经语音，真人男声云希 zh-CN-YunxiNeural）
 */

import { existsSync, mkdirSync, statSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const DATE = process.argv[2];
if (!DATE || !/^\d{4}-\d{2}-\d{2}$/.test(DATE)) {
  console.error("用法: node make-audio.mjs YYYY-MM-DD [--voice ...] [--rate ...]");
  process.exit(1);
}
function getArg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const VOICE = getArg("voice", "zh-CN-YunxiNeural");
const RATE = getArg("rate", "+8%");
const log = (...a) => console.error("[audio]", ...a);
const out = (o) => console.log(JSON.stringify(o, null, 2));

const SCRIPT = resolve(ROOT, "tmp", `script-${DATE}.txt`);
const AUDIO = resolve(ROOT, "audio", `wechat-digest-${DATE}.mp3`);

function run(cmd, args, env) {
  const r = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: "utf-8",
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, PYTHONIOENCODING: "utf-8", ...(env || {}) },
  });
  return { code: r.status ?? 1, stdout: r.stdout || "", stderr: r.stderr || "", error: r.error?.message };
}

function findPython() {
  for (const c of ["python", "python3"]) {
    const r = run(c, ["--version"]);
    if (r.code === 0) return c;
  }
  throw new Error("找不到 python（需要 python3 + edge-tts）");
}

function main() {
  // 1. 确保口播稿存在
  if (!existsSync(SCRIPT)) {
    log("未找到口播稿，先运行 make-script.mjs...");
    const s = run("node", [resolve(ROOT, "make-script.mjs"), DATE]);
    if (s.code !== 0) throw new Error(`make-script 失败: ${(s.stderr || s.stdout).slice(0, 300)}`);
  }

  // 2. 合成音频
  mkdirSync(resolve(ROOT, "audio"), { recursive: true });
  const python = findPython();
  log(`合成音频（${VOICE}, ${RATE}）...`);
  const r = run(python, [
    resolve(ROOT, "tts-edge.py"),
    "--text", SCRIPT,
    "--out", AUDIO,
    "--voice", VOICE,
    "--rate", RATE,
  ]);
  if (r.code !== 0) {
    throw new Error(`tts 失败: ${(r.stderr || r.stdout).slice(-500)}`);
  }

  let info = {};
  try { info = JSON.parse(r.stdout.trim().split("\n").pop()); } catch { /* ignore */ }
  const bytes = info.bytes || statSync(AUDIO).size;
  const seconds = info.seconds || Math.round(bytes / 6000);
  out({
    date: DATE,
    audio: `audio/wechat-digest-${DATE}.mp3`,
    voice: VOICE,
    bytes,
    seconds,
    minutes: +(seconds / 60).toFixed(1),
    chunks: info.chunks || null,
    elapsedSec: info.elapsedSec || null,
  });
}

try { main(); }
catch (e) { console.error(`[audio] 错误: ${e.message}`); process.exit(1); }
