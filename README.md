# Basketball In The Numbers

Static site for the faceless NBA YouTube channel [Basketball In The Numbers](https://www.youtube.com/@BasketballInTheNumbers), served at [basketball.sportsinthenumbers.com](https://basketball.sportsinthenumbers.com).

Pre-game previews, post-game recaps, and longer breakdowns. Every figure on a video page is copied from that video's locked stats file: the label, the value, what it means, and the source link. The site does not recompute, round, or add numbers.

## Brand

`data/brand/logo.png` and `data/brand/banner.png` are the Basketball In The Numbers logo and hero. The build resizes the logo for the header, favicon, and apple-touch icon, and writes WebP plus a JPEG fallback for the banner. The default Open Graph image is a 1200×630 center crop of the banner. The earlier Hoops avatar and strip banner are not used.

| File | Use |
| --- | --- |
| `data/brand/logo.png` | Square logo on black. Header, hero mark, favicon, and apple-touch icon. It is only resized, never recolored. |
| `data/brand/banner.png` | 16:9 hero banner. Homepage banner, with a centered 1200×630 crop for the default social image. |
| `data/brand/palette.json` | Official colors and type. |

Colors: orange `#FD7108`, black `#000000`, white `#FFFFFF`, secondary text `#E0E0E1`, shade `#45220D`. Red (`#FF4D4D`) is only for loss and OUT indicators. Type is self-hosted Montserrat Black / ExtraBold, with italic for accent words such as “Numbers”.

The channel tagline on the banner is **NBA MATCHUPS · STATS · TRENDS · ANALYSIS**.

## Pages

- `/` home: banner, logo, tagline, subscribe link, newest-first video grid with Preview / Recap / Long filters
- `/videos/<key>/` one page per video: nocookie YouTube embed, summary, locked stat cards, as-of notices, sources, and preview/recap links when the stats file has `relatedPreview` or `relatedRecaps`
- `/videos/` archive of the same public videos
- `/about/` what the channel does, how stats are locked, disclaimers, and the analytics note
- `/404.html`

Every page footer says “Not betting advice. Not affiliated with the NBA or its teams.” and that narration is AI-generated. Photo credits from the seed are kept on each video page and on the home and archive pages, which show the thumbnails.

## Analytics

Google Analytics 4 is on every page, including the 404 page. The measurement ID lives in one place:

```json
"gaMeasurementId": "G-Y4FYRWYMNC"
```

in [`site.config.json`](site.config.json). Change it there and rebuild. The shared layout prints the standard gtag.js snippet (`https://www.googletagmanager.com/gtag/js?id=…`, then `gtag('js', new Date())` and `gtag('config', …)`).

Subscribe links send a `subscribe_click` event. The About page says the site uses Google Analytics for anonymous traffic stats.

## Develop

```bash
npm ci
npm run build   # writes dist/
npm run verify  # checks pages, stats, links, CNAME, and Analytics
npm run check   # build + verify
```

Node 20 or newer. The build reads `data/`, optimizes thumbnails (WebP plus the original JPEG), resizes the avatar for icons, and writes the static site to `dist/`. `dist/` is not committed. GitHub Actions runs the same build.

To preview locally, serve `dist/` at the site root (paths are absolute):

```bash
npx --yes serve dist
```

## Add a video

New public videos are data, not code. Only videos that are public on YouTube belong here.

1. Add one object to `data/videos.json` (`key`, `videoId`, `url`, `title`, `publishedAt` in Pacific time, `type` of `preview`, `recap`, or `long`, `game`, `playersFeatured`, `summary`, `statsFile`, `thumbnail`).
2. Add `data/<key>.json` with the locked stats. Use only values from that video. Previews need `preGameNotice`. Recaps need `resultsNotice`. The long-video shape needs `statsAsOf`, `definitions`, and `chapters`. Keep `photoCredits`, the disclaimer, and `narrationDisclosure`.
3. Add `data/<key>_thumbnail.jpg` at 1280×720.
4. When a recap follows a preview of the same game, set `relatedPreview` on the recap and add the recap key to `relatedRecaps` on the preview.
5. `npm run check`, then commit `data/` and push to `main`.

`key` is the URL slug: `2026-12-10-hou-lac-preview`. The build fails if a stats file, thumbnail, source URL, or related key is missing, or if a displayed figure does not match the JSON.

Do not add private or unlisted videos. Do not invent stats, quotes, or sources.

## Deploy

[`.github/workflows/pages.yml`](.github/workflows/pages.yml) builds on every push to `main` and on `workflow_dispatch`. It uses `actions/configure-pages`, `actions/upload-pages-artifact` (the `dist/` folder), and `actions/deploy-pages`.

`dist/CNAME` is exactly:

```
basketball.sportsinthenumbers.com
```

The same hostname is in the repo-root `CNAME` file.

### GitHub settings the repo owner needs

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.** The workflow cannot publish until this is selected.
2. After the first successful deploy, set the **custom domain** to `basketball.sportsinthenumbers.com`. The CNAME file in the uploaded site matches that host.
3. At the DNS host, add a **CNAME** record for `basketball.sportsinthenumbers.com` pointing at `secretdevlab.github.io`.
4. After the certificate is issued, turn on **Enforce HTTPS**.

Until the custom domain is attached, GitHub serves the project site at `https://secretdevlab.github.io/nba-sportsinthenumbers-site/`. This build uses root-absolute paths, so it is meant to be served from the domain root, not from a project subpath.
