#!/usr/bin/env node
/**
 * make-script.mjs — 把某天的日报 Markdown 改写成播客口播稿
 *
 * 用法: node make-script.mjs <YYYY-MM-DD> [--no-llm]
 * 输入: output/wechat-digest-<DATE>.md
 * 输出: tmp/script-<DATE>.txt
 *
 * 流程: 解析 md 里的 账号/标题/摘要 → 用现有 Claude API（deepseek-flash）按账号分批改写
 *       成口语化讲解稿 → 加固定开场白/结尾 → 写文本。
 * LLM 失败或加 --no-llm 时自动降级为规则拼接，保证流程不中断。
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const DATE = process.argv[2];
if (!DATE || !/^\d{4}-\d{2}-\d{2}$/.test(DATE)) {
  console.error("用法: node make-script.mjs YYYY-MM-DD [--no-llm]");
  process.exit(1);
}
const NO_LLM = process.argv.includes("--no-llm");
const log = (...a) => console.error("[script]", ...a);
const out = (o) => console.log(JSON.stringify(o, null, 2));

const INPUT = resolve(ROOT, "output", `wechat-digest-${DATE}.md`);
const OUTPUT = resolve(ROOT, "tmp", `script-${DATE}.txt`);

function claudeEnv() {
  const p = resolve(homedir(), ".claude/settings.json");
  try {
    const j = JSON.parse(readFileSync(p, "utf-8"));
    return j.env && typeof j.env === "object" ? j.env : {};
  } catch { return {}; }
}

// ── 解析日报 Markdown ────────────────────────────────────────────────────────

const PLACEHOLDER_SUMMARY = /^（(暂无正文内容|摘要生成失败|未收录|测评\/广告内容，略|今日无更新)）$/;

function parseDigest(md) {
  const accounts = [];
  let cur = null;
  let curArt = null;
  let expectingSummary = false;

  for (const raw of md.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith("## ")) {
      cur = { name: line.slice(3).trim(), articles: [] };
      accounts.push(cur);
      curArt = null;
      expectingSummary = false;
      continue;
    }
    if (line.startsWith("### ")) {
      if (!cur) continue;
      const m = line.match(/^###\s+\[(.*)\]\(.*\)\s*$/);
      let title = m ? m[1] : line.slice(4);
      title = title.replace(/[（(]\d{2}:\d{2}[）)]\s*$/, "").trim();
      curArt = { title, summary: "" };
      cur.articles.push(curArt);
      expectingSummary = true;
      continue;
    }
    // 摘要 = ### 之后第一个非空、非引用、非分隔线的行
    if (expectingSummary && curArt && !line.startsWith(">") && !line.startsWith("---")) {
      curArt.summary = PLACEHOLDER_SUMMARY.test(line) ? "" : line;
      expectingSummary = false;
    }
  }
  // 去掉无文章的账号和占位摘要文章
  return accounts
    .map((a) => ({
      name: a.name,
      articles: a.articles.filter((x) => x.summary && !PLACEHOLDER_SUMMARY.test(x.summary)),
    }))
    .filter((a) => a.articles.length > 0);
}

// ── Claude API ───────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `你是一位播客主播，负责把微信公众号文章摘要改写成适合收听的讲解稿。要求：
1. 纯口语中文，自然流畅，像跟朋友聊天；避免"本文""该文""作者认为"这类书面腔，可直接转述观点
2. 不要出现任何网址、链接、Markdown 符号、井号、星号、括号里的发布时间
3. 忠实原文信息点和数字，可做口语化过渡，但绝不编造原文没有的内容
4. 每个账号开头先点出账号名（如"接下来是刘润的文章"），然后逐篇讲，每篇 2-3 句话，简洁
5. 只输出播报的文字本身，不要标题、序号、表情、空行说明，不要输出"好的"等应答`;

async function callClaude(userText, maxTokens = 3600) {
  const env = { ...process.env, ...claudeEnv() };
  const token = env.ANTHROPIC_AUTH_TOKEN;
  const base = env.ANTHROPIC_BASE_URL || "https://api.anthropic.com";
  const model = env.ANTHROPIC_DEFAULT_HAIKU_MODEL || "claude-haiku-4-5-20251001";
  if (!token) throw new Error("缺少 ANTHROPIC_AUTH_TOKEN");
  const res = await fetch(new URL("/v1/messages", base), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": token,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userText }],
    }),
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`API ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const data = await res.json();
  const text = (data.content || [])
    .filter((b) => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  if (!text) throw new Error("模型返回空文本");
  return text;
}

function cleanLlmText(t) {
  return t
    .replace(/```[\s\S]*?```/g, "")
    .replace(/^好的[，,。！!]?\s*/, "")
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function batchUserText(accounts) {
  const parts = [];
  for (const a of accounts) {
    parts.push(`账号：${a.name}`);
    a.articles.forEach((art, i) => {
      parts.push(`${i + 1}. 标题：${art.title}`);
      parts.push(`   摘要：${art.summary}`);
    });
    parts.push("");
  }
  return `请把下面这些公众号内容改写成播客口播稿的连续片段，按给定顺序播报：\n\n${parts.join("\n")}`;
}

// 规则拼接降级版
function fallbackText(accounts) {
  const parts = [];
  for (const a of accounts) {
    parts.push(`接下来是${a.name}。`);
    for (const art of a.articles) {
      const t = art.title.replace(/[。！!？?，,、；;：:\s]+$/, "");
      parts.push(`${t}。${art.summary}`);
    }
  }
  return parts.join("\n");
}

// ── 主流程 ───────────────────────────────────────────────────────────────────

async function main() {
  if (!existsSync(INPUT)) throw new Error(`找不到日报: ${INPUT}`);
  const md = readFileSync(INPUT, "utf-8");
  const accounts = parseDigest(md);
  const articleCount = accounts.reduce((s, a) => s + a.articles.length, 0);
  if (!accounts.length) throw new Error("日报里没有可播报的文章");

  const [y, m, d] = DATE.split("-").map(Number);
  const opening =
    `大家好，欢迎收听今天的公众号日报。今天是${y}年${m}月${d}日，` +
    `一共为你整理了${accounts.length}个账号的${articleCount}篇文章。下面我们按账号一个一个来听。`;
  const closing = `以上就是今天公众号日报的全部内容。想看某篇文章的完整文字，可以去网站翻看文字版。我们明天见。`;

  let body = "";
  let usedLlm = false;
  let degraded = false;

  if (!NO_LLM) {
    try {
      // 按账号均衡分 4 批，并发请求
      const batchCount = Math.min(4, accounts.length);
      const batches = Array.from({ length: batchCount }, () => []);
      accounts.forEach((a, i) => batches[Math.min(i % batchCount, batchCount - 1)].push(a));

      log(`LLM 改写 ${accounts.length} 个账号，${batchCount} 批并发...`);
      const results = await Promise.all(
        batches.map(async (batch, bi) => {
          for (let attempt = 1; attempt <= 2; attempt++) {
            try {
              const t = await callClaude(batchUserText(batch));
              return cleanLlmText(t);
            } catch (e) {
              log(`  批次 ${bi + 1} 第 ${attempt} 次失败: ${e.message.slice(0, 120)}`);
              if (attempt === 2) throw e;
            }
          }
        })
      );
      body = results.join("\n\n");
      usedLlm = true;
    } catch (e) {
      log(`LLM 改写失败，降级为规则拼接: ${e.message.slice(0, 160)}`);
      body = fallbackText(accounts);
      degraded = true;
    }
  } else {
    body = fallbackText(accounts);
    degraded = true;
  }

  const full = [opening, "", body, "", closing].join("\n").replace(/\n{3,}/g, "\n\n");
  mkdirSync(resolve(ROOT, "tmp"), { recursive: true });
  writeFileSync(OUTPUT, full, "utf-8");

  const chars = full.replace(/\s/g, "").length;
  const minutes = +(chars / 270).toFixed(1); // 中文口播约 270 字/分钟
  out({
    date: DATE,
    scriptPath: OUTPUT,
    chars,
    estMinutes: minutes,
    accounts: accounts.length,
    articles: articleCount,
    usedLlm,
    degraded,
  });
}

main().catch((e) => {
  console.error(`[script] 错误: ${e.message}`);
  process.exit(1);
});
