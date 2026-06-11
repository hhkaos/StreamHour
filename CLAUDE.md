# CLAUDE.md — StreamHour

Context for continuing this project in a new session.

## What it is

**StreamHour** — static, client-only web app to announce an online event's time
across many countries. You pick the event date/time + source timezone, it builds a
per-country table of local times, and you copy/share it in formats adapted to
each medium (social, email, image, shareable link).

Primary user: organizes online events (often Esri-related, ES or EN audiences),
wants attendees to instantly know the event time in their local zone.

## Files

- `index.html` — entire app (HTML + CSS + JS inline). No build step.
- `data.js` — generated `REGIONS` array (110 countries). Loaded by index.html.
- `map.js` — ArcGIS 2D/3D timezone-map export (see "Map mode"). Loaded by index.html.
- `CLAUDE.md` — this file.

Run locally: `python3 -m http.server 8731` then open `http://localhost:8731/index.html`
(the `file://` protocol works too for opening, but a server is needed for testing
tools / clean hash handling).

## Core behavior

- **Timezone conversion** uses native `Intl.DateTimeFormat` with IANA tz names.
  DST handled automatically. `zonedToInstant()` does a 2-pass offset resolution
  for DST edges. No external date library.
- **Source timezone** default `Europe/Madrid`. Event wall-time in that zone is
  converted to a UTC instant, then formatted per country.
- **Table** sorted by local time (ascending UTC offset). Shows `(+1d)/(-1d)`
  when a country crosses midnight relative to the event date.
- **Good/acceptable/bad hours**: 🟢 inside [goodStart, goodEnd) (default 8–22),
  🟡 within `margin` hours (default 2) outside, 🔴 otherwise. Configurable in UI.
  "Hide 🔴" filter removes bad-hour rows. "Include emoji" toggles the franja emoji.

## Country dataset (`data.js`)

Generated from Esri's public ArcGIS FeatureServer:
`Public_Global_Esri_Offices_and_Distributor_Locations_view`
- Layer 0 = Esri offices (5 countries: US, Netherlands, Singapore, UAE, Saudi Arabia)
- Layer 1 = distributors (104 countries)

110 total countries. Each entry:
`{code(ISO2), flag(emoji), es, en, cap, tz, tags[]}`

**Tags**: `hispano` (21, Spanish-speaking) · `esri` (106, has office or distributor)
· `esriOffice` (5, has own office) · `curated` (30, most relevant by market).

**Granularity decision**: 1 row per country, using the **capital's timezone**
(US→New_York, Canada→Toronto, Australia→Sydney, Brazil→Sao_Paulo). Internal
multi-zone splits are intentionally NOT shown (see Pending).

To regenerate `data.js`: re-run the Python script that fetches both layers,
normalizes country names (`NORM` map handles variants like "Cote D'ivoire",
"Korea, Rep. of (South)", "The Republic of the Union of Myanmar", "Surinam"),
and emits the array. Flags are derived from ISO2 (regional-indicator codepoints).

## UI features

- **Presets** (segmented buttons): Spanish-speaking · Esri presence (all) ·
  Esri Spanish · Curated (~30) · All. Each maps to a tag filter.
- **Picker**: searchable chip list of all 110 countries; 🏢 marks office,
  📍 marks distributor presence. Click to toggle selection.
- **Export tabs**:
  - 📝 Text — plain, emoji optional (X/Twitter, WhatsApp, Telegram, YouTube)
  - 🔠 Markdown — table (Discord, forums, Notion)
  - ✉️ Email — styled HTML table + live preview; "Copy formatted" uses
    `ClipboardItem` text/html so it pastes styled into Gmail/Outlook
  - 🖼️ Image — `html2canvas` (CDN) renders a card; copy to clipboard or download PNG
  - 🗺️ Map — ArcGIS 2D/3D world map of timezone bands (see "Map mode")
  - 🔗 Link — shareable viewer URL (see below)
  - Text, Markdown and Email exports **append the shareable viewer link** as a
    CTA (`T.linkCta`, e.g. "See your local time"). PNG does not (not clickable).
- **Group by time** (`#groupTime` toggle): collapses countries with the same
  local time into one row. See "Done" notes in Pending. Applies to table + all
  exports.
- **Table is collapsible**: wrapped in `<details id="tableDetails">`, collapsed
  by default in the editor (summary `T.tablePreview`). The picker `<details>` is
  also collapsed by default.
- **i18n**: ES / EN. Auto-detected from `navigator.language`, toggle top-right.
  Strings live in the `T` object. Country names switch via `cname(r)` (es/en).
  Date/weekday formatting uses `T[lang].locale`.

### Columns

Table & exports show: **Country · Local time · Local date · emoji**.
Capital was **removed** from display (it confused the user — looked redundant).
Capital is kept internally for: tz reference, picker search, a tooltip on the
country cell, and the viewer's reference-time origin line.

## Shareable viewer mode

- "🔗 Link" tab generates a URL: `…/index.html#v=<base64(JSON)>`.
- Encoded state `S`: `{t,d,ti,tz,c[codes],gs,ge,m,he,se,g,p,l}` (title, date,
  time, source tz, selected ISO2 codes, good range, margin, hideRed, showEmoji,
  groupTime, active preset, lang).
- When the page loads with `#v=…`, it enters **viewer mode**: editor **and the
  top header hidden** (no app title/subtitle/lang toggle), `body.viewer`
  vertically centers the hero (`min-height:100vh` flex). Shows the visitor's
  **local time** (detected via `Intl…resolvedOptions().timeZone`), the franja
  emoji, a **reference-time** line (`T.emittedFrom` = "Reference time:", value
  `HH:MM · <source city>` — *not* "Broadcast from"; it's just the source tz, the
  event isn't physically broadcast from there), a **"Verify on timeanddate ↗"**
  link, and a "See all countries" button that reveals the full (now-expanded)
  table. The "open editor" link was removed.
- `hashchange` triggers `location.reload()` so pasted links re-init cleanly.
- **timeanddate link** (`tdLink()`): shows the event in the **source zone**, not
  UTC. If the source tz is in `TAD_ID` (verified numeric city ids: Madrid 141,
  London 136, New York 179, Los Angeles 137, Mexico City 155) it builds
  `converter.html?iso=<UTC YYYYMMDDTHHMMSS>&p1=<srcCityId>&p2=1440` — in
  converter.html `iso` is UTC and p1/p2 are display-only cities, so the instant
  stays correct while showing origin + UTC. Unmapped source zones fall back to
  `fixedtime.html?...&p1=1440` (UTC). **Gotcha:** in *fixedtime* `iso` is
  interpreted as p1's local time, so you can't just swap p1 there; that's why the
  per-city case uses *converter*. To add more source zones, verify the id at
  `city.html?n=<id>` before adding.

## Map mode (`map.js` — ArcGIS 2D/3D)

The "🗺️ Map" export tab renders a world map of timezone bands, each labeled with
its local time at the event instant, plus a 📡 marker at the broadcast location
(source tz). All logic lives in `map.js` to keep `index.html` manageable.

- **SDK**: ArcGIS Maps SDK for JS, AMD CDN (`https://js.arcgis.com/4.31/`),
  **lazy-loaded** on first tab open (`loadSdk()` injects script + dark theme CSS).
  Keeps the rest of the app fast / dependency-light. Modules pulled via `require`.
- **API on `window.StreamMap`**: `open(payload)`, `update(payload)`, `setMode(is3D)`,
  `screenshot()`. index.html builds `payload` in `mapPayload()` and calls
  `update()` from `render()` (live refresh while the tab is open).
- **Timezone layer**: `World_TimeZones/FeatureServer/0` (item `P3ePLMYs2RVChkJx`).
  Polygon bands; only fields are `UTC_offset_ST` / `UTC_offset_DST` (strings).
- **Band labels** (Arcade in `labelInfo()`): parse `±HH:MM`, add to the event's
  UTC minutes, format `HH:MM`. Per-band ST-vs-DST is chosen by the **centroid
  hemisphere** (`Centroid($feature).y` sign — valid in Web Mercator) × whether
  that hemisphere observes DST on the event date (`northernDst`/`southernDst`
  computed in index `dstActive()` via `America/New_York` & `Australia/Sydney`).
- **2D/3D**: MapView (basemap `dark-gray-vector`) ↔ SceneView (basemap
  `satellite`, `world-elevation`, sun lighting + **Daylight widget**). `setMode()`
  destroys/recreates the view, preserving center/zoom. In 3D, Daylight date is
  synced to the event instant (`refresh()` mutates `view.environment.lighting.date`).
- **Source marker**: index has no per-country coords; `SRC_COORDS` covers the
  common source cities (Madrid/London/NY/LA/Mexico City/UTC), else a longitude is
  approximated from the offset (lat 20).
- **Screenshot**: `view.takeScreenshot()` → PNG download (captures the WebGL
  canvas only, not the Daylight UI).

**Gotchas (cost real debugging — don't undo):**
- Negative offsets in the layer use a **Unicode minus `−` (U+2212)**, not ASCII
  `-`. Detect sign via `Left(o,1)=='+'` and strip `'−'` in the Arcade.
- `view.destroy()` in 4.x **also destroys the shared `Map`** → set `view.map=null`
  before destroy so the next view can reuse it ("provided map is already
  destroyed" warning + blank 3D otherwise).
- Mutate `lighting.date` (don't replace the whole `lighting` object) or the
  Daylight widget's two-way binding breaks.
- ArcGIS logs a benign `TextureManager` "error" per MapView; ignore it.

**Decision**: bands are pure offset (ST/DST by hemisphere), **not** per-country
IANA rules. Countries that don't follow their hemisphere's general DST rule can
differ ±1h from the per-country table; accepted as a **visual approximation**
(the table is the authoritative source). Per-country accuracy would need labeling
a *countries* layer with each IANA tz instead.

## Decisions already made (don't re-litigate)

- Platform: static web app, client-only, deployable to GitHub Pages.
- Country list: presets + manual adjust (not a fixed list, not blank search-only).
- Granularity: 1 row/country at capital tz.
- Reasonable-hour: franjas with emoji, configurable thresholds.
- Viewer link + i18n: build now (done).
- Capital column: removed from display.

## Pending / open ideas

1. **Multi-zone countries** collapsed to capital — west-coast US, Perth AU, etc.
   not visible. Consider optional extra rows for the few big ones.
2. **Deploy to GitHub Pages** not done yet (repo not git-initialized).

### Done

- ~~"Esri presence (all)" = 104 rows too long~~ — added **"Group by time"**
  toggle (`#groupTime`). Collapses countries sharing the same local time into
  one row (same HH:MM ⟹ same effective offset ⟹ same date/delta/level, so the
  grouping is exact). 110 countries → ~19 rows. `groups()` keys by `time+delta`
  off `visibleRows()` (already offset-sorted → time-ascending). Applies to
  table, text, markdown, email, and PNG exports; grouped table puts a `×N` count
  in col 1 and the flag+name list in the country col. Persisted in localStorage
  (`g`) and share link (`g`).
- ~~No persistence~~ — UI config now saved to `localStorage` (key
  `streamhour.v1`) on every `render()` and restored in `boot()` (skipped in
  viewer mode; share link still wins). Encodes title/date/time/srcTz/good
  range/margin/hideRed/showEmoji/groupTime/active preset/selected codes/lang.
  Active preset tracked in `state.preset` (null = custom; cleared on manual
  picker toggle); `applyPresetHighlight()` (called in `render()`) is the single
  source of truth for the seg button highlight.
- ~~Emoji flags on Windows~~ — `supportsEmojiFlags()` (canvas color probe) sets
  `FLAG_OK`; `fdisp(r)` returns the emoji or the ISO2 code fallback ("ES"), used
  in table, picker, and all exports. Still consider SVG flags for prettier
  Windows output.
- ~~`T[lang].thCapital`~~ — unused key removed.

## Conventions

- Keep it dependency-light: `html2canvas` (CDN, eager) and the ArcGIS Maps SDK
  (CDN, lazy-loaded only for Map mode). Everything else vanilla JS.
- Single-file app + generated `data.js` + `map.js` (map kept separate so the
  HTML stays manageable). Don't introduce a bundler.
- When adding UI text, add both `es` and `en` keys in `T` and a `data-i18n`
  (or `data-i18n-ph`) attribute.
