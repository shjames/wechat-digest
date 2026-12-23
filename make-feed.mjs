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

const escapeHtml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function fmtShort(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function podcastHtml(eps, cover) {
  const feedUrl = `${SITE_BASE}/feed.xml`;
  const cards = eps.map((e) => {
    const meta = parseDigestMeta(e.date);
    const seconds = Math.round(e.bytes / 6000);
    const intro = meta.titles.length ? ` 本期内容包括：${meta.titles.join("；")}等。` : "";
    const desc = `共 ${meta.accounts || "若干"} 个账号、${meta.articles || "若干"} 篇文章。${intro}`;
    return `  <section class="ep">
    <div class="ep-head">
      <span class="ep-date">${e.date}</span>
      <span class="ep-dur">${fmtShort(seconds)}</span>
    </div>
    <p class="ep-desc">${escapeHtml(desc)}</p>
    <audio controls preload="none" src="audio/${e.file}"></audio>
    <a class="ep-link" href="${e.date}.html">查看文字版 →</a>
  </section>`;
  }).join("\n");

  const coverTag = cover
    ? `<img class="cover" src="podcast-cover.png" alt="封面">`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<meta name="theme-color" content="#0b1233">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="公众号日报">
<link rel="apple-touch-icon" href="podcast-cover.png">
<title>播客 · 公众号日报</title>
<link rel="alternate" type="application/rss+xml" title="公众号日报播客" href="feed.xml">
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; background: #f4f6fb; color: #1c2333;
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .hero {
    background: linear-gradient(160deg, #0b1233 0%, #1a2a6c 100%);
    color: #fff; padding: 28px 20px 24px;
  }
  .hero-inner { max-width: 720px; margin: 0 auto; display: flex; gap: 18px; align-items: center; }
  .cover { width: 108px; height: 108px; border-radius: 18px; object-fit: cover; flex: none;
           box-shadow: 0 10px 28px rgba(0,0,0,.35); }
  .hero h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: 1px; }
  .hero p { margin: 0 0 14px; font-size: 13px; color: #a8c6ff; }
  .btn {
    display: inline-block; border: 1px solid rgba(255,255,255,.35); background: rgba(255,255,255,.12);
    color: #fff; font-size: 13px; padding: 8px 14px; border-radius: 999px; cursor: pointer;
    text-decoration: none; font-family: inherit; -webkit-tap-highlight-color: transparent;
  }
  .btn:active { background: rgba(255,255,255,.25); }
  #rssHint { margin-top: 8px; font-size: 11px; color: #7f9ad6; word-break: break-all; }
  main { max-width: 720px; margin: 0 auto; padding: 18px 16px 48px; }
  .count { font-size: 13px; color: #66708a; margin: 4px 2px 12px; }
  .ep {
    background: #fff; border-radius: 16px; padding: 16px 16px 14px; margin-bottom: 14px;
    box-shadow: 0 2px 10px rgba(28,35,51,.06);
  }
  .ep-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; }
  .ep-date { font-size: 17px; font-weight: 700; }
  .ep-dur { font-size: 13px; color: #66708a; }
  .ep-desc { margin: 0 0 12px; font-size: 13px; line-height: 1.7; color: #4a5468; }
  audio { width: 100%; height: 40px; display: block; }
  .ep-link { display: inline-block; margin-top: 10px; font-size: 13px; color: #2b57d8; text-decoration: none; }
  @media (max-width: 380px) { .cover { width: 84px; height: 84px; } .hero h1 { font-size: 20px; } }
</style>
</head>
<body>
<header class="hero">
  <div class="hero-inner">
    ${coverTag}
    <div>
      <h1>公众号日报</h1>
      <p>每天精选微信公众号文章，AI 语音讲解</p>
      <button class="btn" id="copyRss" type="button">复制 RSS 订阅地址</button>
      <a class="btn" href="index.html" style="margin-left:6px">文字版首页</a>
      <div id="rssHint">${escapeHtml(feedUrl)}</div>
    </div>
  </div>
</header>
<main>
  <div class="count">共 ${eps.length} 期 · 点播放键直接听</div>
${cards}
</main>
<script>
(function () {
  var url = ${JSON.stringify(feedUrl)};
  var btn = document.getElementById("copyRss");
  var hint = document.getElementById("rssHint");
  btn.addEventListener("click", function () {
    function done(ok) { hint.textContent = ok ? "已复制：" + url : url; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () { done(true); }, function () { done(false); });
    } else {
      var ta = document.createElement("textarea");
      ta.value = url; document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta); done(ok);
    }
  });
})();
</script>
</body>
</html>
`;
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

  // 6. podcast.html —— 手机浏览器直接播放的网页版（不依赖播客 App）
  writeFileSync(join(SITE_DIR, "podcast.html"), podcastHtml(eps, cover), "utf-8");

  const totalBytes = eps.reduce((s, e) => s + e.bytes, 0);
  out({
    episodes: eps.length,
    maxEpisodes: MAX_EPISODES,
    removed,
    latest: eps[0]?.date || null,
    feed: "site/feed.xml",
    feedUrl: `${SITE_BASE}/feed.xml`,
    podcastPage: "site/podcast.html",
    audioDir: "site/audio",
    totalMB: +(totalBytes / 1024 / 1024).toFixed(1),
    cover: !!cover,
  });
}

try { main(); }
catch (e) { console.error(`[feed] 错误: ${e.message}`); process.exit(1); }
