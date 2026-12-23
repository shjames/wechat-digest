#!/usr/bin/env node
/**
 * api-env.mjs — 统一读取大模型 API 配置（不依赖 cc-switch 当前切换状态）
 *
 * 取值优先级（高 → 低）：
 *   1. 进程环境变量（ANTHROPIC_*）
 *   2. 项目根目录 api-config.json（本地文件，已 gitignore，不会被提交）
 *   3. ~/.claude/settings.json 的 env 字段（历史来源，cc-switch 切走后可能为空）
 *
 * api-config.json 需要这几个字段（来自 cc-switch 的 deepseek_by_llm provider）：
 *   { "ANTHROPIC_AUTH_TOKEN": "...", "ANTHROPIC_BASE_URL": "http://118.145.135.9:3000/",
 *     "ANTHROPIC_MODEL": "deepseek-flash", "ANTHROPIC_DEFAULT_HAIKU_MODEL": "deepseek-flash" }
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const CONFIG_FILE = resolve(ROOT, "api-config.json");
const KEYS = [
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "ANTHROPIC_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
];

function readJson(p) {
  try { return JSON.parse(readFileSync(p, "utf-8")); }
  catch { return null; }
}

export function apiEnv() {
  const fileCfg = readJson(CONFIG_FILE) || {};
  const claudeCfg = readJson(resolve(homedir(), ".claude/settings.json"))?.env || {};
  const out = {};
  for (const k of KEYS) {
    const v = process.env[k] || fileCfg[k] || claudeCfg[k];
    if (v) out[k] = v;
  }
  return out;
}

export const apiConfigPath = CONFIG_FILE;
