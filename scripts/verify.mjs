import fs from "node:fs";
import path from "node:path";
import { htmlText } from "./text.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const dataDir = path.join(root, "data");
const config = JSON.parse(fs.readFileSync(path.join(root, "site.config.json"), "utf8"));
const REQUIRED_DISCLAIMER = "Not betting advice. Not affiliated with the NBA or its teams.";
const REQUIRED_NARRATION =
  "Narration is AI-generated (ElevenLabs voice) and the sound effects and stat graphics are computer-generated.";

const errors = [];
function check(condition, message) {
  if (!condition) errors.push(message);
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const files = walk(dist);
const htmlFiles = files.filter((file) => file.endsWith(".html"));
const rel = (file) => path.relative(dist, file).split(path.sep).join("/");

function resolveLocal(urlPath) {
  const clean = urlPath.split("#")[0].split("?")[0];
  if (!clean.startsWith("/")) return null;
  const relative = clean.slice(1);
  const direct = path.join(dist, relative);
  if (relative.endsWith("/")) return path.join(dist, relative, "index.html");
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
  return path.join(dist, relative, "index.html");
}

const index = JSON.parse(fs.readFileSync(path.join(dataDir, "videos.json"), "utf8"));
check(index.length > 0, "videos.json empty");

const pages = new Map();
for (const file of htmlFiles) {
  const html = fs.readFileSync(file, "utf8");
  pages.set(rel(file), html);
  const id = config.gaMeasurementId;
  const gtagCount = html.split(`googletagmanager.com/gtag/js?id=${id}`).length - 1;
  check(gtagCount === 1, `${rel(file)} should include Analytics once`);
  check(html.includes(`gtag('js', new Date());`), `${rel(file)} missing gtag js call`);
  check(html.includes(`gtag('config', '${id}')`), `${rel(file)} missing gtag config`);
  check(html.includes(REQUIRED_DISCLAIMER), `${rel(file)} missing disclaimer`);
  check(html.includes(REQUIRED_NARRATION), `${rel(file)} missing narration disclosure`);
  check(!/googletagmanager\.com\/gtm\.js/.test(html), `${rel(file)} has a GTM container`);
  check(!/google-analytics\.com\/analytics\.js/.test(html), `${rel(file)} has legacy analytics`);
  check(!/facebook\.net|doubleclick\.net|hotjar|plausible|segment\.com/.test(html), `${rel(file)} has extra tracking`);
  check(!html.includes("youtube.com/embed"), `${rel(file)} uses the cookie YouTube embed`);
  check(!/#[Ff]37021|#AA420E|#aa420e|#FF8A3D/.test(html), `${rel(file)} uses mockup colors`);
  for (const event of html.matchAll(/data-gtag-event="([^"]+)"/g)) {
    check(event[1] === "subscribe_click", `${rel(file)} unexpected event ${event[1]}`);
  }
}

for (const [name, html] of pages) {
  const hubs = [...html.matchAll(/<a\b[^>]*href="https:\/\/sportsinthenumbers\.com"[^>]*>/g)];
  check(hubs.length >= 2, `${name} should link to the network hub twice`);
  for (const hub of hubs) {
    check(!/target=/.test(hub[0]), `${name} hub link should stay in the same tab`);
  }
  check(html.includes(">Sports In The Numbers<"), `${name} missing header hub label`);
  check(html.includes(">Part of the Sports In The Numbers network<"), `${name} missing footer hub label`);
}

check(pages.has("404.html"), "missing 404");
check(pages.get("404.html")?.includes('content="noindex"'), "404 should be noindex");
check(pages.get("about/index.html")?.includes("This site uses Google Analytics for anonymous traffic stats."), "about privacy note");

const css = fs.readFileSync(path.join(dist, "assets", "site.css"), "utf8");
check(css.toLowerCase().includes("#fd7108"), "css missing official orange");
check(css.toLowerCase().includes("#000000"), "css missing black");
check(css.toLowerCase().includes("#e0e0e1"), "css missing gray");
check(css.toLowerCase().includes("#45220d"), "css missing shade");
check(css.includes("--loss"), "css missing loss color");
check(!css.toLowerCase().includes("#f37021"), "css still has mockup orange");

const cname = fs.readFileSync(path.join(dist, "CNAME"), "utf8");
check(cname === "basketball.sportsinthenumbers.com\n", `CNAME bytes ${JSON.stringify(cname)}`);

const robots = fs.readFileSync(path.join(dist, "robots.txt"), "utf8");
check(robots.includes(`Sitemap: ${config.siteUrl}/sitemap.xml`), "robots sitemap");

const sitemap = fs.readFileSync(path.join(dist, "sitemap.xml"), "utf8");
const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
check(!locs.some((loc) => loc.includes("404")), "sitemap lists 404");

for (const video of index) {
  const stats = JSON.parse(fs.readFileSync(path.join(dataDir, video.statsFile), "utf8"));
  const pageRel = `videos/${video.key}/index.html`;
  const html = pages.get(pageRel);
  check(html, `missing page ${pageRel}`);
  if (!html) continue;
  const text = htmlText(html);
  const snippets = [
    video.title,
    video.summary,
    stats.preGameNotice,
    stats.resultsNotice,
    stats.statsAsOf,
    stats.previewCheck,
    ...stats.photoCredits,
    ...stats.stats.flatMap((stat) => [stat.label, stat.value, stat.meaning, stat.asOf, ...stat.sources.map((source) => source.name)]),
    ...Object.entries(stats.definitions || {}).flatMap(([term, meaning]) => [term, meaning]),
    ...(stats.chapters || []).flatMap((chapter) => [chapter.time, chapter.title]),
    ...(video.playersFeatured || []),
  ].filter(Boolean);
  for (const snippet of snippets) {
    check(text.includes(snippet), `${video.key} missing text: ${snippet.slice(0, 80)}`);
  }
  for (const stat of stats.stats) {
    for (const source of stat.sources) {
      check(html.includes(`href="${source.url}"`) || html.includes(`href="${source.url.replaceAll("&", "&amp;")}"`), `${video.key} missing source link ${source.url}`);
    }
  }
  check(html.includes(`https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.videoId)}`), `${video.key} embed`);
  check(html.includes(`rel="canonical" href="${config.siteUrl}/videos/${video.key}/"`), `${video.key} canonical`);
  const ld = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  check(ld, `${video.key} json-ld`);
  if (ld) {
    const data = JSON.parse(ld[1]);
    check(data["@type"] === "VideoObject", `${video.key} json-ld type`);
    check(data.name === video.title, `${video.key} json-ld name`);
    check(data.description === video.summary, `${video.key} json-ld description`);
    check(data.embedUrl === `https://www.youtube-nocookie.com/embed/${video.videoId}`, `${video.key} json-ld embed`);
    check(data.uploadDate === video.publishedAt, `${video.key} json-ld date`);
  }
  check(locs.includes(`${config.siteUrl}/videos/${video.key}/`), `${video.key} missing from sitemap`);
  if (stats.relatedPreview) {
    check(html.includes(`/videos/${stats.relatedPreview}/`), `${video.key} missing related preview`);
    check(html.includes("Before the game:"), `${video.key} missing before-the-game link`);
  }
  for (const key of stats.relatedRecaps || []) {
    check(html.includes(`/videos/${key}/`), `${video.key} missing related recap`);
    check(html.includes("After the game:"), `${video.key} missing after-the-game link`);
  }
  check(fs.existsSync(path.join(dist, "media", "thumbnails", video.thumbnail)), `${video.key} original thumbnail`);
  check(fs.existsSync(path.join(dist, "assets", "thumbnails", `${video.key}-1280.webp`)), `${video.key} webp`);
  check(fs.existsSync(path.join(dist, "assets", "thumbnails", `${video.key}-640.webp`)), `${video.key} small webp`);
}

const home = pages.get("index.html") || "";
const archive = pages.get("videos/index.html") || "";
for (const video of index) {
  check(home.includes(`/videos/${video.key}/`), `home missing ${video.key}`);
  check(archive.includes(`/videos/${video.key}/`), `archive missing ${video.key}`);
}
check((home.match(/data-gtag-event="subscribe_click"/g) || []).length >= 2, "home subscribe events");
check(home.includes(config.tagline), "home tagline");
check(home.includes("https://www.youtube.com/@BasketballInTheNumbers"), "home channel handle");
for (const [name, html] of pages) {
  check(!/youtube\.com\/@hoopsinthenumbers/i.test(html), `${name} still links to the old YouTube handle`);
  check(!/Hoops In The Numbers|#HoopsInTheNumbers/i.test(html), `${name} still uses the old channel name`);
}
check(home.includes("/assets/brand/banner-640.webp"), "home banner webp");
check(home.includes("/assets/brand/logo-180.webp"), "home logo webp");
check(!home.includes("channel_avatar") && !home.includes("channel_banner"), "home still uses the old logo files");
check(fs.existsSync(path.join(dist, "favicon.ico")), "favicon");
check(fs.existsSync(path.join(dist, "apple-touch-icon.png")), "apple touch icon");
check(fs.existsSync(path.join(dist, "assets", "brand", "og-default.jpg")), "og image");
check(fs.existsSync(path.join(dist, "assets", "brand", "banner-1280.jpg")), "banner fallback");
check(!files.some((file) => /channel_avatar|channel_banner/.test(file)), "old logo files published");

for (const [name, html] of pages) {
  const attrs = [
    ...html.matchAll(/\b(?:href|src)="([^"]+)"/g),
    ...html.matchAll(/\bsrcset="([^"]+)"/g),
  ];
  for (const match of attrs) {
    const raw = match[1];
    const parts = raw.includes(",") && match[0].startsWith("srcset")
      ? raw.split(",").map((part) => part.trim().split(/\s+/)[0])
      : [raw];
    for (const value of parts) {
      if (!value.startsWith("/")) continue;
      const target = resolveLocal(value);
      check(target && fs.existsSync(target), `${name} broken link ${value}`);
    }
  }
}

for (const loc of locs) {
  const local = loc.replace(config.siteUrl, "");
  const target = resolveLocal(local);
  check(target && fs.existsSync(target), `sitemap target missing ${loc}`);
}

check(!files.some((file) => file.includes("design-reference")), "design reference published");
check(!files.some((file) => file.includes("logo_stacked")), "mockup logo published");
check(!files.some((file) => /banner_2560x1440/.test(file)), "mockup banner published");

const hou = index.find((video) => video.key === "2026-12-10-hou-lac-preview");
const houStats = JSON.parse(fs.readFileSync(path.join(dataDir, hou.statsFile), "utf8"));
const houText = htmlText(pages.get("videos/2026-12-10-hou-lac-preview/index.html"));
const line = houStats.stats.find((stat) => stat.label === "Betting line (DraftKings)");
const players = houStats.stats.find((stat) => stat.label === "Key players");
check(houText.includes(line.value), "spot-check line");
check(houText.includes(players.value), "spot-check players");
check(houText.includes(houStats.preGameNotice), "spot-check notice");
console.log("Spot-check HOU @ LAC line:", line.value);
console.log("Spot-check HOU @ LAC players:", players.value);
console.log("Spot-check notice:", houStats.preGameNotice);

if (errors.length) {
  console.error(`\n${errors.length} check(s) failed:`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}
console.log(`Verified ${htmlFiles.length} pages, ${index.length} videos, ${locs.length} sitemap URLs.`);
