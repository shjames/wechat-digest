#!/usr/bin/env node
/**
 * make-feed.mjs — 生成播客 RSS feed + 同步 site/audio（只保留最近 90 期）
 *
 * 用法: node make-feed.mjs [--keep 90]
 * 输入: audio/wechat-digest-YYYY-MM-DD.mp3, output/wechat-digest-YYYY-MM-DD.md, podcast-cover.png
 * 输出: site/audio/*.mp3（最近 90 期）, site/feed.xml, site/podcast-cover.png
 *
 * 说明:
 *   - audio/ 里超过保留期的旧 mp3 会被删除（滚动保留最近 90 期）
 *   - site/ 被 .gitignore 忽略，由本地与 GitHub Actions 各自重新生成
 *   - feed 里的音频链接指向 GitHub Pages 地址
 */

import {
  readdirSync, statSync, mkdirSync, copyFileSync, writeFileSync,
  existsSync, unlinkSync, rmSync, readFileSync,
} from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)));
const SITE_BASE = "https://shjames.github.io/wechat-digest";
const AUDIO_DIR = resolve(ROOT, "audio");
const SITE_DIR = resolve(ROOT, "site");
const SITE_AUDIO_DIR = resolve(SITE_DIR, "audio");
const OUTPUT_DIR = resolve(ROOT, "output");
const COVER_SRC = resolve(ROOT, "podcast-cover.png");

const keepIdx = process.argv.indexOf("--keep");
const MAX_EPISODES = keepIdx !== -1 && process.argv[keepIdx + 1] ? parseInt(process.argv[keepIdx + 1], 10) : 90;

const log = (...a) => console.error("[feed]", ...a);
const out = (o) => console.log(JSON.stringify(o, null, 2));

const escapeXml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;

function fmtDuration(sec) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function parseDigestMeta(date) {
  const p = join(OUTPUT_DIR, `wechat-digest-${date}.md`);
  const meta = { accounts: 0, articles: 0, titles: [] };
  try {
    const md = readFileSyncSafe(p);
    const m = md.match(/>\s*共\s*(\d+)\s*个账号[，,]\s*(\d+)\s*篇文章/);
    if (m) { meta.accounts = +m[1]; meta.articles = +m[2]; }
    for (const line of md.split(/\r?\n/)) {
      const t = line.match(/^###\s+\[(.*?)[（(]\d{2}:\d{2}[）)]\]/);
      if (t) meta.titles.push(t[1].replace(/[。！!？?\s]+$/, ""));
      if (meta.titles.length >= 4) break;
    }
  } catch { /* ignore */ }
  return meta;
}

function readFileSyncSafe(p) {
  try { return readFileSync(p, "utf-8"); }
  catch { return ""; }
}

function main() {
  mkdirSync(AUDIO_DIR, { recursive: true });
  mkdirSync(SITE_AUDIO_DIR, { recursive: true });

  // 1. 扫描音频，按日期倒序
  let eps = readdirSync(AUDIO_DIR)
    .map((f) => {
      const m = f.match(/^wechat-digest-(\d{4}-\d{2}-\d{2})\.mp3$/);
      if (!m) return null;
      const p = join(AUDIO_DIR, f);
      return { file: f, date: m[1], path: p, bytes: statSync(p).size };
    })
    .filter(Boolean)
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  // 2. 滚动保留最近 MAX_EPISODES 期（删除更旧的）
  const removed = [];
  if (eps.length > MAX_EPISODES) {
    for (const e of eps.slice(MAX_EPISODES)) {
      try { unlinkSync(e.path); removed.push(e.date); } catch { /* ignore */ }
    }
    eps = eps.slice(0, MAX_EPISODES);
  }

  // 3. 重建 site/audio
  rmSync(SITE_AUDIO_DIR, { recursive: true, force: true });
  mkdirSync(SITE_AUDIO_DIR, { recursive: true });
  for (const e of eps) copyFileSync(e.path, join(SITE_AUDIO_DIR, e.file));

  // 4. 封面
  let cover = null;
  if (existsSync(COVER_SRC)) {
    copyFileSync(COVER_SRC, join(SITE_DIR, "podcast-cover.png"));
    cover = `${SITE_BASE}/podcast-cover.png`;
  }

  // 5. feed.xml
  const items = eps.map((e) => {
    const meta = parseDigestMeta(e.date);
    const title = `公众号日报 · ${e.date}`;
    const link = `${SITE_BASE}/${e.date}.html`;
    const audioUrl = `${SITE_BASE}/audio/${e.file}`;
    const pubDate = new Date(`${e.date}T08:00:00+08:00`).toUTCString();
    const seconds = Math.round(e.bytes / 6000);
    const intro = meta.titles.length ? ` 本期内容包括：${meta.titles.join("；")}等。` : "";
    const desc = `共 ${meta.accounts || "若干"} 个账号、${meta.articles || "若干"} 篇文章。${intro}`;
    return `    <item>
      <title>${escapeXml(title)}</title>
      <link>${escapeXml(link)}</link>
      <guid isPermaLink="false">${escapeXml(audioUrl)}</guid>
      <pubDate>${pubDate}</pubDate>
      <description>${cdata(desc)}</description>
      <enclosure url="${escapeXml(audioUrl)}" length="${e.bytes}" type="audio/mpeg"/>
      <itunes:duration>${fmtDuration(seconds)}</itunes:duration>
      <itunes:episodeType>full</itunes:episodeType>
    </item>`;
  }).join("\n");

  const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>公众号日报</title>
    <link>${SITE_BASE}/</link>
    <atom:link href="${SITE_BASE}/feed.xml" rel="self" type="application/rss+xml"/>
    <language>zh-cn</language>
    <description>每天精选微信公众号文章，AI 语音讲解，通勤路上听完全天要闻。</description>
    <itunes:author>wechat-digest</itunes:author>
    <itunes:explicit>false</itunes:explicit>
    <itunes:category text="News"/>
    ${cover ? `<itunes:image href="${escapeXml(cover)}"/>` : ""}
    <itunes:owner>
      <itunes:name>wechat-digest</itunes:name>
    </itunes:owner>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
${items}
  </channel>
</rss>
`;

  mkdirSync(SITE_DIR, { recursive: true });
  writeFileSync(join(SITE_DIR, "feed.xml"), feed, "utf-8");

  const totalBytes = eps.reduce((s, e) => s + e.bytes, 0);
  out({
    episodes: eps.length,
    maxEpisodes: MAX_EPISODES,
    removed,
    latest: eps[0]?.date || null,
    feed: "site/feed.xml",
    feedUrl: `${SITE_BASE}/feed.xml`,
    audioDir: "site/audio",
    totalMB: +(totalBytes / 1024 / 1024).toFixed(1),
    cover: !!cover,
  });
}

try { main(); }
catch (e) { console.error(`[feed] 错误: ${e.message}`); process.exit(1); }
