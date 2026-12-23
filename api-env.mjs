#!/usr/bin/env node
/**
 * api-env.mjs — 统一读取大模型 API 配置（供 gen-digest / make-script / run-digest 使用）
 *
 * 取值优先级（高 → 低）：
 *   1. 进程环境变量（ANTHROPIC_*）
 *   2. 项目根目录 api-config.json（可选的手动覆盖文件，已 gitignore）
 *   3. WorkBuddy 自定义模型配置 ~/.workbuddy/models.json
 *      （即 WorkBuddy 模型下拉里选中的 deepseek-flash，vendor=Custom 的 url/apiKey）
 *   4. ~/.claude/settings.json 的 env 字段（历史来源，cc-switch 切走后可能为空）
 *
 * 不需要在项目里保存 token 副本：WorkBuddy 里模型用哪个 key，这里就自动用哪个。
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const CONFIG_FILE = resolve(ROOT, "api-config.json");
const WORKBUDDY_MODELS = resolve(homedir(), ".workbuddy", "models.json");
const CLAUDE_SETTINGS = resolve(homedir(), ".claude", "settings.json");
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

// ~/.workbuddy/models.json → [{ id, vendor, url, apiKey, ... }]
// url 形如 http://host:3000/v1（OpenAI 风格基址），代码里用 new URL('/v1/messages', base)，
// 统一还原成站点根地址 http://host:3000/ 更直观。
function workbuddyModelEnv() {
  const list = readJson(WORKBUDDY_MODELS);
  if (!Array.isArray(list)) return {};
  const m = list.find((x) => x && x.url && x.apiKey && x.id === "deepseek-flash")
    || list.find((x) => x && x.url && x.apiKey);
  if (!m) return {};
  let base = String(m.url).trim();
  if (/\/v1\/?$/.test(base)) base = base.replace(/\/v1\/?$/, "/");
  if (!/\/$/.test(base)) base += "/";
  return {
    ANTHROPIC_AUTH_TOKEN: m.apiKey,
    ANTHROPIC_BASE_URL: base,
    ANTHROPIC_MODEL: m.id,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: m.id,
  };
}

export function apiEnv() {
  const fileCfg = readJson(CONFIG_FILE) || {};
  const wbCfg = workbuddyModelEnv();
  const claudeCfg = readJson(CLAUDE_SETTINGS)?.env || {};
  const out = {};
  for (const k of KEYS) {
    const v = process.env[k] || fileCfg[k] || wbCfg[k] || claudeCfg[k];
    if (v) out[k] = v;
  }
  return out;
}

export const apiConfigPath = CONFIG_FILE;
