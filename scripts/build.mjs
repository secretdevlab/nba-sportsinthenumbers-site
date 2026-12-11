import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { escapeHtml, htmlText } from "./text.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dataDir = path.join(root, "data");
const dist = path.join(root, "dist");
const fontPkg = path.join(root, "node_modules", "@fontsource", "montserrat");
const config = JSON.parse(fs.readFileSync(path.join(root, "site.config.json"), "utf8"));

const PT = "America/Los_Angeles";
const REQUIRED_DISCLAIMER = "Not betting advice. Not affiliated with the NBA or its teams.";
const REQUIRED_NARRATION =
  "Narration is AI-generated (ElevenLabs voice) and the sound effects and stat graphics are computer-generated.";
const TYPE_LABEL = { preview: "Preview", recap: "Recap", long: "Long" };
const FONT_FACES = [
  ["400", "normal"],
  ["800", "normal"],
  ["800", "italic"],
  ["900", "normal"],
  ["900", "italic"],
];

function fail(message) {
  throw new Error(message);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeFile(rel, contents) {
  const file = path.join(dist, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function assertHttp(url, label) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    fail(`Bad URL in ${label}: ${url}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    fail(`Unsupported URL in ${label}: ${url}`);
  }
  return url;
}

function formatPublished(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) fail(`Bad publishedAt ${iso}`);
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: PT,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: PT,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
  return `${day}, ${time} PT`;
}

function formatGameDate(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) fail(`Bad game date ${ymd}`);
  const [year, month, day] = ymd.split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(utc);
}

function ymdInPT(iso) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PT,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

function emphasize(value, stat) {
  const escaped = escapeHtml(value);
  let html = escaped.replace(/\bL(?=\s+\d)/g, '<span class="loss">L</span>');
  html = html.replace(/\bL(\d+)\b/g, '<span class="loss">L$1</span>');
  const injury = stat.category === "injuries" || /injur/i.test(stat.label || "");
  if (injury) {
    html = html.replace(/\bout\b/gi, (word) => `<span class="loss">${word}</span>`);
  }
  const visible = html.replace(/<[^>]+>/g, "");
  if (visible !== escaped) fail(`Loss highlighting changed a stat value: ${value}`);
  return html;
}

function sizeClass(value) {
  if (value.length <= 22) return "short";
  if (value.length <= 72) return "medium";
  return "long";
}

function externalLink(href, text) {
  assertHttp(href, text);
  return `<a href="${escapeHtml(href)}" rel="noopener noreferrer" target="_blank">${escapeHtml(text)}<span class="sr-only"> (opens in a new tab)</span></a>`;
}

function linkifyText(raw) {
  const re = /https?:\/\/[^\s<]+/g;
  let out = "";
  let last = 0;
  for (const match of raw.matchAll(re)) {
    out += escapeHtml(raw.slice(last, match.index));
    out += externalLink(match[0], match[0]);
    last = match.index + match[0].length;
  }
  out += escapeHtml(raw.slice(last));
  return out;
}

function subscribeLink(className, label, accessibleSuffix = "") {
  const cls = className ? ` class="${className}"` : "";
  const suffix = accessibleSuffix ? ` ${accessibleSuffix}` : "";
  return `<a${cls} href="${escapeHtml(config.subscribeUrl)}" data-gtag-event="subscribe_click" rel="noopener noreferrer" target="_blank">${escapeHtml(label)}<span class="sr-only">${escapeHtml(suffix)} (opens in a new tab)</span></a>`;
}

function channelLink(label) {
  return `<a href="${escapeHtml(config.channelUrl)}" rel="noopener noreferrer" target="_blank">${escapeHtml(label)}<span class="sr-only"> (opens in a new tab)</span></a>`;
}

function gaSnippet(id) {
  if (!/^G-[A-Z0-9]+$/.test(id)) fail(`Bad GA measurement ID ${id}`);
  return `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', '${id}');
</script>`;
}

function pictureThumb(video, { eager = false, sizes = "(min-width: 1024px) 340px, (min-width: 640px) 46vw, 100vw" } = {}) {
  const loading = eager ? "eager" : "lazy";
  return `<picture>
<source type="image/webp" srcset="/assets/thumbnails/${video.key}-640.webp 640w, /assets/thumbnails/${video.key}-1280.webp 1280w" sizes="${sizes}">
<img src="/media/thumbnails/${escapeHtml(video.thumbnail)}" alt="" width="1280" height="720" loading="${loading}" decoding="async">
</picture>`;
}

function card(video) {
  const game = video.game;
  const extra = game?.finalScore || game?.tipTimePT || "";
  return `<article class="card" data-type="${video.type}">
<a class="card-link" href="/videos/${video.key}/">
<div class="card-media">
${pictureThumb(video)}
<span class="badge">${TYPE_LABEL[video.type]}</span>
</div>
<div class="card-body">
<h2 class="card-title">${escapeHtml(video.title)}</h2>
<p class="card-meta"><time datetime="${escapeHtml(video.publishedAt)}">${escapeHtml(formatPublished(video.publishedAt))}</time></p>
${game ? `<p class="card-match">${escapeHtml(game.awayAbbr)} @ ${escapeHtml(game.homeAbbr)}</p>` : ""}
${extra ? `<p class="card-extra">${escapeHtml(extra)}</p>` : ""}
${game?.event ? `<p class="card-meta">${escapeHtml(game.event)}</p>` : ""}
</div>
</a>
</article>`;
}

function filters() {
  return `<div class="filters" data-filters role="group" aria-label="Filter videos by type">
<button type="button" data-filter="all" aria-pressed="true">All</button>
<button type="button" data-filter="preview" aria-pressed="false">Previews</button>
<button type="button" data-filter="recap" aria-pressed="false">Recaps</button>
<button type="button" data-filter="long" aria-pressed="false">Long</button>
</div>`;
}

function videoGrid(videos) {
  return `<div class="video-grid" data-video-grid>
${videos.map((video) => card(video)).join("\n")}
</div>
<p class="empty" data-empty hidden>No videos of this type yet.</p>`;
}

function footer(credits) {
  const creditBlock =
    credits && credits.length
      ? `<h2>Photo credits</h2><ul class="credits">${credits.map((line) => `<li>${linkifyText(line)}</li>`).join("")}</ul>`
      : "";
  return `<footer class="site-footer">
<div class="wrap">
<p class="disclaimer">${escapeHtml(REQUIRED_DISCLAIMER)}</p>
<p>${escapeHtml(REQUIRED_NARRATION)}</p>
<p>${subscribeLink("", "Subscribe on YouTube")} · ${channelLink("YouTube channel")}</p>
<p><a href="https://sportsinthenumbers.com">Part of the Sports In The Numbers network</a></p>
${creditBlock}
</div>
</footer>`;
}

function header(current) {
  const item = (href, id, label) => {
    const here = current === id ? ` aria-current="page"` : "";
    return `<a href="${href}"${here}>${label}</a>`;
  };
  return `<a class="skip" href="#content">Skip to content</a>
<header class="site-header">
<div class="wrap header-inner">
<a class="brand" href="/">
<picture>
<source type="image/webp" srcset="/assets/brand/logo-180.webp 1x, /assets/brand/logo-360.webp 2x">
<img src="/assets/brand/logo-180.png" alt="${escapeHtml(config.channelName)}" width="48" height="48">
</picture>
</a>
<nav class="nav" aria-label="Primary">
${item("/videos/", "videos", "Videos")}
${item("/about/", "about", "About")}
<a href="https://sportsinthenumbers.com">Sports In The Numbers</a>
</nav>
${subscribeLink("btn", "Subscribe", "on YouTube")}
</div>
</header>`;
}

function layout({
  title,
  description,
  canonicalPath,
  image,
  imageAlt,
  imageWidth,
  imageHeight,
  ogType = "website",
  jsonLd = null,
  current = "",
  robots = "index, follow",
  body,
  credits = null,
}) {
  const canonical = canonicalPath ? `${config.siteUrl}${canonicalPath}` : "";
  const imageUrl = new URL(image, `${config.siteUrl}/`).href;
  const ld = jsonLd
    ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replaceAll("<", "\\u003c")}</script>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="${escapeHtml(robots)}">
${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}">` : ""}
<meta property="og:site_name" content="${escapeHtml(config.channelName)}">
<meta property="og:type" content="${escapeHtml(ogType)}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
${canonical ? `<meta property="og:url" content="${escapeHtml(canonical)}">` : ""}
<meta property="og:image" content="${escapeHtml(imageUrl)}">
<meta property="og:image:width" content="${imageWidth}">
<meta property="og:image:height" content="${imageHeight}">
<meta property="og:image:alt" content="${escapeHtml(imageAlt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(imageUrl)}">
<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}">
<meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="preload" href="/assets/fonts/montserrat-latin-900-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/montserrat-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/site.css">
${gaSnippet(config.gaMeasurementId)}
${ld}
</head>
<body>
${header(current)}
<main id="content">
${body}
</main>
${footer(credits)}
<script src="/assets/site.js" defer></script>
</body>
</html>
`;
}

function statCard(stat) {
  const sources = stat.sources
    .map((source) => `<li>${externalLink(source.url, source.name)}</li>`)
    .join("");
  return `<article class="stat-card">
<h3 class="stat-tab">${escapeHtml(stat.label)}</h3>
${stat.category ? `<p class="cat">${escapeHtml(stat.category)}</p>` : ""}
<div class="stat-body">
<p class="stat-value ${sizeClass(stat.value)}">${emphasize(stat.value, stat)}</p>
<p class="meaning"><span class="kicker">What it means</span>${escapeHtml(stat.meaning)}</p>
${stat.asOf ? `<p class="asof"><span class="kicker">As of</span>${escapeHtml(stat.asOf)}</p>` : ""}
<div class="sources"><span class="kicker">Sources</span><ul>${sources}</ul></div>
</div>
</article>`;
}

function relatedBlock(video, byKey) {
  const links = [];
  if (video.stats.relatedPreview) {
    const preview = byKey.get(video.stats.relatedPreview);
    links.push(
      `<a href="/videos/${preview.key}/">Before the game: ${escapeHtml(preview.title)}</a>`,
    );
  }
  for (const key of video.stats.relatedRecaps || []) {
    const recap = byKey.get(key);
    links.push(`<a href="/videos/${recap.key}/">After the game: ${escapeHtml(recap.title)}</a>`);
  }
  if (!links.length) return "";
  return `<section><h2>Related</h2><div class="related-links">${links.join("")}</div></section>`;
}

function gamePanel(video) {
  const game = video.game;
  if (!game) {
    return playersBlock(video);
  }
  const bits = [formatGameDate(game.date)];
  if (game.event) bits.push(game.event);
  if (game.venue) bits.push(game.venue);
  const banner = game.finalScore || game.tipTimePT || "";
  return `<section class="game-panel" aria-label="Game">
<p class="matchup"><span>${escapeHtml(game.awayAbbr)}</span> <span class="vs">VS</span> <span>${escapeHtml(game.homeAbbr)}</span></p>
<p class="teams">${escapeHtml(game.away)} at ${escapeHtml(game.home)}</p>
<p class="game-sub">${bits.map((bit) => escapeHtml(bit)).join(" · ")}</p>
${playersBlock(video)}
${banner ? `<p class="tip-banner">${escapeHtml(banner)}</p>` : ""}
</section>`;
}

function playersBlock(video) {
  if (!video.playersFeatured?.length) return "";
  return `<p class="players"><span class="kicker">Players featured</span>${video.playersFeatured.map((name) => escapeHtml(name)).join(", ")}</p>`;
}

function noticeBlock(stats) {
  const paragraphs = [];
  if (stats.preGameNotice) paragraphs.push(escapeHtml(stats.preGameNotice));
  if (stats.resultsNotice) paragraphs.push(escapeHtml(stats.resultsNotice));
  if (stats.statsAsOf) paragraphs.push(escapeHtml(stats.statsAsOf));
  const asOf = stats.asOf
    ? Object.entries(stats.asOf)
        .map(
          ([key, value]) =>
            `<li><span class="kicker">${escapeHtml(key)}</span>${escapeHtml(value)}</li>`,
        )
        .join("")
    : "";
  if (!paragraphs.length && !asOf) return "";
  return `<div class="notice" role="note">
${paragraphs.map((line) => `<p>${line}</p>`).join("")}
${asOf ? `<ul class="asof-list">${asOf}</ul>` : ""}
</div>`;
}

function stampToSeconds(stamp) {
  if (!/^\d+:\d{2}(?::\d{2})?$/.test(stamp)) fail(`Bad chapter time ${stamp}`);
  const parts = stamp.split(":").map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function videoPage(video, byKey) {
  const stats = video.stats;
  const thumb = `${config.siteUrl}/media/thumbnails/${video.thumbnail}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: video.title,
    description: video.summary,
    thumbnailUrl: [thumb],
    uploadDate: video.publishedAt,
    embedUrl: `https://www.youtube-nocookie.com/embed/${video.videoId}`,
    contentUrl: video.url,
    url: `${config.siteUrl}/videos/${video.key}/`,
    publisher: {
      "@type": "Organization",
      name: config.channelName,
      url: `${config.siteUrl}/`,
      logo: {
        "@type": "ImageObject",
        url: `${config.siteUrl}/icon-512.png`,
      },
    },
  };
  const chapters = stats.chapters
    ? `<section><h2>Chapters</h2><ol class="chapters">${stats.chapters
        .map((chapter) => {
          const seconds = stampToSeconds(chapter.time);
          const href = `${video.url}&t=${seconds}s`;
          return `<li><a href="${escapeHtml(href)}" data-start="${seconds}"><span class="ch-time">${escapeHtml(chapter.time)}</span><span>${escapeHtml(chapter.title)}</span></a></li>`;
        })
        .join("")}</ol></section>`
    : "";
  const definitions = stats.definitions
    ? `<section><h2>Definitions</h2><dl class="defs">${Object.entries(stats.definitions)
        .map(
          ([term, text]) =>
            `<div><dt>${escapeHtml(term)}</dt><dd>${escapeHtml(text)}</dd></div>`,
        )
        .join("")}</dl></section>`
    : "";
  const previewCheck = stats.previewCheck
    ? `<section><h2>Preview check</h2><p>${escapeHtml(stats.previewCheck)}</p></section>`
    : "";
  const body = `<div class="wrap">
<nav class="crumbs" aria-label="Breadcrumb">
<a href="/">Home</a><span aria-hidden="true">/</span><a href="/videos/">Videos</a><span aria-hidden="true">/</span><span aria-current="page">${escapeHtml(video.title)}</span>
</nav>
<p class="badge badge-inline">${TYPE_LABEL[video.type]}</p>
<h1 class="video-title">${escapeHtml(video.title)}</h1>
${gamePanel(video)}
${relatedBlock(video, byKey)}
<figure class="keyart">${pictureThumb(video, { eager: true, sizes: "(min-width: 1140px) 1088px, calc(100vw - 2rem)" })}</figure>
<div class="embed">
<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.videoId)}" title="${escapeHtml(`YouTube video: ${video.title}`)}" data-youtube="${escapeHtml(video.videoId)}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
</div>
<p class="watch">${externalLink(video.url, "Watch on YouTube")}</p>
<section><h2>Summary</h2><p class="summary">${escapeHtml(video.summary)}</p></section>
${noticeBlock(stats)}
<section><h2>Locked stats</h2><div class="stat-grid">${stats.stats.map((stat) => statCard(stat)).join("")}</div></section>
${previewCheck}
${definitions}
${chapters}
</div>`;
  return layout({
    title: `${video.title} | ${config.channelName}`,
    description: video.summary,
    canonicalPath: `/videos/${video.key}/`,
    image: `/media/thumbnails/${video.thumbnail}`,
    imageAlt: video.title,
    imageWidth: "1280",
    imageHeight: "720",
    ogType: "video.other",
    jsonLd,
    current: "videos",
    body,
    credits: stats.photoCredits,
  });
}

function uniqueCredits(videos) {
  const seen = new Set();
  const lines = [];
  for (const video of videos) {
    for (const line of video.stats.photoCredits) {
      if (seen.has(line)) continue;
      seen.add(line);
      lines.push(line);
    }
  }
  return lines;
}

function loadVideos() {
  const index = readJson(path.join(dataDir, "videos.json"));
  if (!Array.isArray(index) || index.length === 0) fail("videos.json is empty");
  const videos = index.map((entry) => {
    if (!/^[a-z0-9-]+$/.test(entry.key)) fail(`Bad key ${entry.key}`);
    if (!/^[\w-]{6,}$/.test(entry.videoId)) fail(`Bad video id ${entry.videoId}`);
    if (!TYPE_LABEL[entry.type]) fail(`Bad type ${entry.type}`);
    assertHttp(entry.url, entry.key);
    const statsPath = path.join(dataDir, entry.statsFile);
    const thumbPath = path.join(dataDir, entry.thumbnail);
    if (!fs.existsSync(statsPath)) fail(`Missing ${entry.statsFile}`);
    if (!fs.existsSync(thumbPath)) fail(`Missing ${entry.thumbnail}`);
    const stats = readJson(statsPath);
    if (stats.key !== entry.key) fail(`${entry.key} stats key mismatch`);
    if (stats.videoId !== entry.videoId) fail(`${entry.key} videoId mismatch`);
    if (stats.type !== entry.type) fail(`${entry.key} type mismatch`);
    if (stats.title !== entry.title) fail(`${entry.key} title mismatch`);
    if (stats.disclaimer !== REQUIRED_DISCLAIMER) fail(`${entry.key} disclaimer mismatch`);
    if (stats.narrationDisclosure !== REQUIRED_NARRATION) fail(`${entry.key} narration mismatch`);
    if (!Array.isArray(stats.photoCredits) || stats.photoCredits.length === 0) {
      fail(`${entry.key} missing photo credits`);
    }
    if (!Array.isArray(stats.stats) || stats.stats.length === 0) fail(`${entry.key} missing stats`);
    for (const stat of stats.stats) {
      for (const field of ["label", "value", "meaning"]) {
        if (typeof stat[field] !== "string" || stat[field].length === 0) {
          fail(`${entry.key} stat missing ${field}`);
        }
      }
      if (!Array.isArray(stat.sources) || stat.sources.length === 0) {
        fail(`${entry.key} stat ${stat.label} missing sources`);
      }
      for (const source of stat.sources) {
        if (!source.name || !source.url) fail(`${entry.key} source missing name or url`);
        assertHttp(source.url, stat.label);
      }
    }
    if (entry.type === "preview" && !stats.preGameNotice) fail(`${entry.key} missing preGameNotice`);
    if (entry.type === "recap" && !stats.resultsNotice) fail(`${entry.key} missing resultsNotice`);
    if (entry.type === "long") {
      if (!stats.statsAsOf || !stats.definitions || !Array.isArray(stats.chapters)) {
        fail(`${entry.key} missing long-video fields`);
      }
    }
    const same = (field) => (entry.game?.[field] ?? null) === (stats.game?.[field] ?? null);
    for (const field of ["away", "awayAbbr", "home", "homeAbbr", "date", "tipTimePT", "finalScore", "event", "venue"]) {
      if (!same(field)) fail(`${entry.key} game.${field} does not match the stats file`);
    }
    return { ...entry, stats };
  });
  const byKey = new Map(videos.map((video) => [video.key, video]));
  for (const video of videos) {
    if (video.stats.relatedPreview && !byKey.has(video.stats.relatedPreview)) {
      fail(`${video.key} relatedPreview missing`);
    }
    for (const key of video.stats.relatedRecaps || []) {
      if (!byKey.has(key)) fail(`${video.key} relatedRecap missing ${key}`);
    }
  }
  videos.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  return videos;
}

function selfTest() {
  const published = formatPublished("2026-12-09T16:14:37-08:00");
  if (published !== "Dec 9, 2026, 4:14 PM PT") fail(`Date format ${published}`);
  const gameDate = formatGameDate("2026-12-10");
  if (gameDate !== "Thu, Dec 10, 2026") fail(`Game date format ${gameDate}`);
  const form = emphasize("L 104-105 vs NO, W 104-94 at PHX", { category: "form", label: "Form" });
  if (!form.includes('<span class="loss">L</span> 104-105')) fail("Loss marker missing");
  if (form.includes("loss\">W")) fail("Win was marked as a loss");
  const record = emphasize("LAC 5-17 (L2, 1-9 last 10)", { category: "records", label: "Records" });
  if (!record.includes('<span class="loss">L2</span>')) fail("Streak marker missing");
  if (record.includes("loss\">LAC") || record.includes("loss\">L<")) fail("Team abbr marked as a loss");
  const injury = emphasize("LAC: Bradley Beal out. HOU: none listed", {
    category: "injuries",
    label: "Injuries",
  });
  if (!injury.includes('<span class="loss">out</span>')) fail("OUT marker missing");
  if (injury.includes("loss\">LAC")) fail("Injury line marked a team abbr");
  const odds = emphasize("HOU -9.5; moneyline HOU -364 / LAC +290; total 220.5", {
    category: "odds",
    label: "Betting line (DraftKings)",
  });
  if (odds.includes("loss")) fail("Odds line was colored as a loss");
}

function pngsToIco(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = Buffer.alloc(16 * images.length);
  let offset = 6 + entries.length;
  const blobs = [];
  images.forEach((image, index) => {
    const base = index * 16;
    const size = image.size >= 256 ? 0 : image.size;
    entries.writeUInt8(size, base);
    entries.writeUInt8(size, base + 1);
    entries.writeUInt16LE(1, base + 4);
    entries.writeUInt16LE(32, base + 6);
    entries.writeUInt32LE(image.png.length, base + 8);
    entries.writeUInt32LE(offset, base + 12);
    offset += image.png.length;
    blobs.push(image.png);
  });
  return Buffer.concat([header, entries, ...blobs]);
}

function buildFonts() {
  const cssParts = [];
  const files = new Set();
  for (const [weight, style] of FONT_FACES) {
    const sheetName = style === "italic" ? `${weight}-italic.css` : `${weight}.css`;
    const sheet = fs.readFileSync(path.join(fontPkg, sheetName), "utf8");
    const pattern =
      /\/\* (montserrat-(?:latin-ext|latin)-\d+-(?:normal|italic)) \*\/\s*@font-face\s*\{[^}]+\}/g;
    const matches = [...sheet.matchAll(pattern)];
    if (matches.length < 2) fail(`Font faces missing in ${sheetName}`);
    for (const match of matches) {
      const name = match[1];
      let block = match[0].replace(/^\/\*[^*]+\*\/\s*/, "");
      if (!/unicode-range:/.test(block)) fail(`${name} missing unicode-range`);
      const file = `${name}.woff2`;
      const src = path.join(fontPkg, "files", file);
      if (!fs.existsSync(src)) fail(`Missing font file ${file}`);
      fs.copyFileSync(src, path.join(dist, "assets", "fonts", file));
      files.add(file);
      block = block.replace(
        /src:[^;]+;/,
        `src: url(/assets/fonts/${file}) format('woff2');`,
      );
      cssParts.push(block.trim());
    }
  }
  const css = cssParts.join("\n\n");
  if (!css.includes("U+0100-02BA")) fail("Latin-ext range missing");
  const siteCss = fs.readFileSync(path.join(root, "src", "site.css"), "utf8");
  writeFile("assets/site.css", `${css}\n\n${siteCss}`);
  fs.copyFileSync(path.join(root, "src", "site.js"), path.join(dist, "assets", "site.js"));
  return files;
}

async function buildImages(videos) {
  const logo = path.join(dataDir, "brand", "logo.png");
  const banner = path.join(dataDir, "brand", "banner.png");
  const logoMeta = await sharp(logo).metadata();
  const bannerMeta = await sharp(banner).metadata();
  if (!logoMeta.width || logoMeta.width !== logoMeta.height) fail("Logo is not square");
  const ratio = bannerMeta.width / bannerMeta.height;
  if (Math.abs(ratio - 16 / 9) > 0.03) fail(`Banner is not 16:9 (${bannerMeta.width}x${bannerMeta.height})`);

  fs.mkdirSync(path.join(dist, "assets", "brand"), { recursive: true });

  for (const size of [180, 360]) {
    await sharp(logo)
      .resize(size, size)
      .webp({ quality: 82 })
      .toFile(path.join(dist, "assets", "brand", `logo-${size}.webp`));
  }
  await sharp(logo)
    .resize(180, 180)
    .png({ compressionLevel: 9 })
    .toFile(path.join(dist, "assets", "brand", "logo-180.png"));

  for (const width of [640, 960, 1600]) {
    await sharp(banner)
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 76 })
      .toFile(path.join(dist, "assets", "brand", `banner-${width}.webp`));
  }
  await sharp(banner)
    .resize({ width: 1280, withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toFile(path.join(dist, "assets", "brand", "banner-1280.jpg"));

  const icoImages = [];
  for (const size of [16, 32, 48, 180, 192, 512]) {
    const png = await sharp(logo).resize(size, size).png({ compressionLevel: 9 }).toBuffer();
    const filename =
      size === 180 ? "apple-touch-icon.png" : size === 192 ? "icon-192.png" : size === 512 ? "icon-512.png" : `favicon-${size}.png`;
    fs.writeFileSync(path.join(dist, filename), png);
    if (size <= 48) icoImages.push({ size, png });
  }
  fs.writeFileSync(path.join(dist, "favicon.ico"), pngsToIco(icoImages));

  const ogPath = path.join(dist, "assets", "brand", "og-default.jpg");
  await sharp(banner)
    .resize(1200, 630, { fit: "cover", position: "centre" })
    .jpeg({ quality: 82, mozjpeg: true })
    .toFile(ogPath);
  const ogMeta = await sharp(ogPath).metadata();
  if (ogMeta.width !== 1200 || ogMeta.height !== 630) fail("Open Graph image is not 1200x630");

  fs.mkdirSync(path.join(dist, "media", "thumbnails"), { recursive: true });
  fs.mkdirSync(path.join(dist, "assets", "thumbnails"), { recursive: true });
  for (const video of videos) {
    const source = path.join(dataDir, video.thumbnail);
    const meta = await sharp(source).metadata();
    if (meta.width !== 1280 || meta.height !== 720) fail(`${video.thumbnail} is not 1280x720`);
    fs.copyFileSync(source, path.join(dist, "media", "thumbnails", video.thumbnail));
    await sharp(source)
      .webp({ quality: 78 })
      .toFile(path.join(dist, "assets", "thumbnails", `${video.key}-1280.webp`));
    await sharp(source)
      .resize({ width: 640 })
      .webp({ quality: 76 })
      .toFile(path.join(dist, "assets", "thumbnails", `${video.key}-640.webp`));
  }

  return { bannerWidth: bannerMeta.width, bannerHeight: bannerMeta.height };
}

function pageContains(html, snippets, label) {
  const text = htmlText(html);
  for (const snippet of snippets) {
    if (!text.includes(snippet)) fail(`${label} is missing: ${snippet}`);
  }
  if (!html.includes(`gtag/js?id=${config.gaMeasurementId}`)) fail(`${label} missing Analytics`);
  if (!html.includes(`gtag('config', '${config.gaMeasurementId}')`)) fail(`${label} missing gtag config`);
  if (html.includes("#F37021") || html.includes("#f37021")) fail(`${label} uses the mockup orange`);
}

async function main() {
  selfTest();
  if (config.siteUrl !== "https://basketball.sportsinthenumbers.com") fail("Unexpected site URL");
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });
  fs.mkdirSync(path.join(dist, "assets", "fonts"), { recursive: true });

  const videos = loadVideos();
  buildFonts();
  const brand = await buildImages(videos);
  const byKey = new Map(videos.map((video) => [video.key, video]));
  const credits = uniqueCredits(videos);
  const newest = ymdInPT(videos[0].publishedAt);
  const defaultImage = "/assets/brand/og-default.jpg";

  const homeBody = `<section class="hero">
<picture class="hero-banner">
<source type="image/webp" srcset="/assets/brand/banner-640.webp 640w, /assets/brand/banner-960.webp 960w, /assets/brand/banner-1600.webp 1600w" sizes="100vw">
<img src="/assets/brand/banner-1280.jpg" alt="" width="${brand.bannerWidth}" height="${brand.bannerHeight}" fetchpriority="high" decoding="async">
</picture>
<div class="wrap hero-id">
<picture>
<source type="image/webp" srcset="/assets/brand/logo-180.webp 1x, /assets/brand/logo-360.webp 2x">
<img class="hero-mark" src="/assets/brand/logo-180.png" alt="" width="140" height="140">
</picture>
<div>
<h1>Basketball In The <em>Numbers</em></h1>
<p class="tagline">${escapeHtml(config.tagline)}</p>
<p class="lede">Pre-game previews, post-game recaps, and longer breakdowns. Every figure on a video page is the locked value from that video, with its source.</p>
${subscribeLink("btn", "Subscribe on YouTube")}
</div>
</div>
</section>
<div class="wrap">
<div class="section-head">
<h2>Latest videos</h2>
${filters()}
</div>
${videoGrid(videos)}
</div>`;

  const home = layout({
    title: `${config.channelName} | NBA matchups, stats, trends, analysis`,
    description:
      "Pre-game previews, post-game recaps, and longer NBA stat breakdowns from Basketball In The Numbers. Every figure on a video page is locked to that video's sources.",
    canonicalPath: "/",
    image: defaultImage,
    imageAlt: config.channelName,
    imageWidth: "1200",
    imageHeight: "630",
    jsonLd: {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: config.channelName,
      url: `${config.siteUrl}/`,
      description: config.tagline,
    },
    current: "home",
    body: homeBody,
    credits,
  });
  pageContains(home, [config.tagline, REQUIRED_DISCLAIMER, REQUIRED_NARRATION, ...videos.map((video) => video.title)], "home");
  writeFile("index.html", home);

  const archiveBody = `<div class="wrap page-intro">
<h1 class="page-title">Videos</h1>
<p class="lede">Every public video on this site, newest first.</p>
<div class="section-head">
<h2 class="sr-only">Filter</h2>
${filters()}
</div>
${videoGrid(videos)}
</div>`;
  const archive = layout({
    title: `Videos | ${config.channelName}`,
    description: "Public previews, recaps, and long videos from Basketball In The Numbers, newest first.",
    canonicalPath: "/videos/",
    image: defaultImage,
    imageAlt: config.channelName,
    imageWidth: "1200",
    imageHeight: "630",
    current: "videos",
    body: archiveBody,
    credits,
  });
  pageContains(archive, videos.map((video) => video.title), "archive");
  writeFile("videos/index.html", archive);

  const aboutBody = `<div class="wrap page-intro prose">
<h1 class="page-title">About</h1>
<p class="tagline">${escapeHtml(config.tagline)}</p>
<p>Basketball In The Numbers is a faceless NBA YouTube channel. The videos are pre-game matchup previews, post-game recaps, and longer stat breakdowns.</p>
<p>This site lists those public videos and the locked figures published with them. Each figure is copied from that video's stats file: the label, the value, what it means, and the source it came from.</p>
<h2>How stats are sourced and locked</h2>
<p>Nothing on a video page is recomputed. Values are not rounded, re-ranked, or combined, and this site does not add numbers from anywhere else.</p>
<p>Previews are a snapshot. Each preview page shows its pre-game notice. Odds and injuries may have changed since that lock. When a stat has its own as-of time, that time is shown on the card.</p>
<p>Recaps use final stats. Each recap page shows when those stats were locked.</p>
<p>The long video page includes the definitions, the chapter list, and the date the stats run through, as they were stored with that video.</p>
<p>Every stat links to the source named in its file.</p>
<h2>Disclaimers</h2>
<p>${escapeHtml(REQUIRED_DISCLAIMER)}</p>
<p>${escapeHtml(REQUIRED_NARRATION)}</p>
<p>Player headshots and arena photos appear in the channel thumbnails. The photo credit lines from each video are shown on that video's page and on the pages that display those thumbnails.</p>
<h2>Privacy</h2>
<p>This site uses Google Analytics for anonymous traffic stats.</p>
<p>${subscribeLink("btn", "Subscribe on YouTube")}</p>
</div>`;
  const about = layout({
    title: `About | ${config.channelName}`,
    description:
      "What Basketball In The Numbers publishes, how the locked stats and sources are shown, and the site disclaimers.",
    canonicalPath: "/about/",
    image: defaultImage,
    imageAlt: config.channelName,
    imageWidth: "1200",
    imageHeight: "630",
    current: "about",
    body: aboutBody,
  });
  pageContains(
    about,
    [
      "This site uses Google Analytics for anonymous traffic stats.",
      REQUIRED_DISCLAIMER,
      REQUIRED_NARRATION,
    ],
    "about",
  );
  writeFile("about/index.html", about);

  for (const video of videos) {
    const html = videoPage(video, byKey);
    const snippets = [
      video.title,
      video.summary,
      video.stats.preGameNotice,
      video.stats.resultsNotice,
      video.stats.statsAsOf,
      video.stats.previewCheck,
      REQUIRED_DISCLAIMER,
      REQUIRED_NARRATION,
      ...video.stats.photoCredits,
      ...video.stats.stats.flatMap((stat) => [stat.label, stat.value, stat.meaning, stat.asOf, ...stat.sources.map((source) => source.name)]),
      ...Object.entries(video.stats.definitions || {}).flatMap(([term, text]) => [term, text]),
      ...(video.stats.chapters || []).flatMap((chapter) => [chapter.time, chapter.title]),
    ].filter(Boolean);
    pageContains(html, snippets, video.key);
    if (!html.includes("https://www.youtube-nocookie.com/embed/")) fail(`${video.key} embed host`);
    if (html.includes("youtube.com/embed")) fail(`${video.key} uses the cookie embed host`);
    writeFile(`videos/${video.key}/index.html`, html);
  }

  const missing = layout({
    title: `Page not found | ${config.channelName}`,
    description: "That page is not on the Basketball In The Numbers site.",
    canonicalPath: "",
    image: defaultImage,
    imageAlt: config.channelName,
    imageWidth: "1200",
    imageHeight: "630",
    robots: "noindex",
    body: `<div class="wrap page-intro prose">
<h1 class="page-title">Page not found</h1>
<p>That page is not on this site.</p>
<p><a href="/">Home</a> · <a href="/videos/">Videos</a></p>
</div>`,
  });
  pageContains(missing, ["Page not found", REQUIRED_DISCLAIMER, REQUIRED_NARRATION], "404");
  writeFile("404.html", missing);

  const urls = [
    { loc: `${config.siteUrl}/`, lastmod: newest },
    { loc: `${config.siteUrl}/videos/`, lastmod: newest },
    { loc: `${config.siteUrl}/about/`, lastmod: newest },
    ...videos.map((video) => ({
      loc: `${config.siteUrl}/videos/${video.key}/`,
      lastmod: ymdInPT(video.publishedAt),
    })),
  ];
  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (url) => `  <url><loc>${escapeHtml(url.loc)}</loc><lastmod>${url.lastmod}</lastmod></url>`,
  )
  .join("\n")}
</urlset>
`;
  writeFile("sitemap.xml", sitemap);
  writeFile(
    "robots.txt",
    `User-agent: *\nAllow: /\n\nSitemap: ${config.siteUrl}/sitemap.xml\n`,
  );
  writeFile("CNAME", "basketball.sportsinthenumbers.com\n");
  writeFile(
    "site.webmanifest",
    `${JSON.stringify(
      {
        name: config.channelName,
        short_name: "Basketball",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
        theme_color: "#000000",
        background_color: "#000000",
        display: "standalone",
      },
      null,
      2,
    )}\n`,
  );

  console.log(`Built ${videos.length} videos into ${dist}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
