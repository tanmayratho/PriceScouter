# PriceScout — AI Shopping Research Extension

> Select any product name on any webpage → a floating **"🔍 Scout it"** button appears → click it → a side panel slides in showing live prices, review summary, best deal, and an AI verdict — all streamed progressively via **Gemini 3 Flash**.

![Chrome Extension](https://img.shields.io/badge/Chrome-Extension-4285F4?logo=google-chrome&logoColor=white)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-orange)
![Gemini 3 Flash](https://img.shields.io/badge/Gemini-3%20Flash-8E24AA?logo=google&logoColor=white)
![No Backend](https://img.shields.io/badge/Backend-None%20Required-22c55e)

---

## What It Does

1. **Select** any product text on any webpage (e.g. "Sony WH-1000XM5")
2. A **floating pill button** appears near your cursor
3. Click **Scout it** → the Chrome side panel opens instantly
4. Gemini validates the selection — shows a hint if it's not a product, or clickable suggestions if it's ambiguous
5. Watch **4 cards populate progressively** via Gemini streaming:
   - 💰 **Prices** — from Amazon, Flipkart, Croma and more, with bank offers, effective prices, and live vs. snippet confidence indicators
   - ⭐ **Reviews** — pros, cons, sentiment score, numeric rating
   - 🏆 **Best Deal** — lowest effective price with a direct buy link
   - 🤖 **AI Verdict** — 2-3 sentence typewriter summary

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Extension Runtime | Chrome MV3 |
| AI Model | Gemini 3 Flash (`gemini-2.5-flash-preview-04-17` or similar) |
| Web Data | Gemini grounding via `google_search` + `url_context` tools |
| UI | Vanilla HTML/CSS/JS — no framework |
| Storage | `chrome.storage.sync` (API key), `chrome.storage.session` (active query + page context) |
| Side Panel | Chrome Side Panel API (MV3 native) |

---

## Project Structure

```
PriceScouter/                       ← repo root
├── pricescout/                     ← source code
│   ├── manifest.json               # Extension config (MV3)
│   ├── js/
│   │   ├── constants.js            # Shared constants — single source of truth
│   │   ├── utils.js                # Pure utilities + JSDoc types
│   │   ├── background.js           # Service worker (ES module)
│   │   ├── content.js              # Injected selection listener
│   │   ├── sidepanel.js            # Gemini streaming + render logic
│   │   └── options.js              # API key settings
│   ├── css/
│   │   ├── content.css             # Floating button styles
│   │   └── sidepanel.css           # Panel styles
│   ├── html/
│   │   ├── sidepanel.html          # Side panel markup
│   │   └── options.html            # Settings page
│   └── icons/
│       ├── icon16.png
│       ├── icon48.png
│       └── icon128.png
├── dist/                           # ← Built extension (git-ignored, load this in Chrome)
├── tests/
│   ├── runner.html                 # Open in Chrome to run tests
│   └── utils.test.js               # 44 unit tests for pure utility functions
├── .github/
│   └── workflows/
│       └── build.yml               # CI: type-check + build on every push
├── scripts/
│   └── generate-icons.js           # Regenerate icons (Node + canvas)
├── build.mjs                       # esbuild bundler script
├── package.json                    # npm scripts: dev / build / check / package
├── tsconfig.json                   # TypeScript strict checkJs
├── privacy-policy.html             # Required by Chrome Web Store
├── .gitignore
├── LICENSE
└── README.md
```

---

## Development Setup

### Prerequisites
- Node.js 18+
- npm

### 1. Clone and install

```bash
git clone https://github.com/YOUR_USERNAME/PriceScouter.git
cd PriceScouter
npm install
```

### 2. Build

```bash
npm run build        # production build → dist/
npm run dev          # watch mode → dist/ (with sourcemaps, rebuilds on change)
npm run check        # TypeScript type-check only (no output)
```

### 3. Load in Chrome (development)

1. Run `npm run build` (or `npm run dev`)
2. Open `chrome://extensions`
3. Enable **Developer mode** (top-right toggle)
4. Click **Load unpacked**
5. Select the **`dist/`** folder

> With `npm run dev`, save any source file and Chrome auto-reloads on refresh.

### 4. Add your Gemini API Key

1. Right-click the PriceScout icon → **Options**
2. Paste your key from [aistudio.google.com/app/apikey](https://aistudio.google.com/app/apikey)
3. Click **Save Key**

### 5. Run tests

Open `tests/runner.html` in Chrome. All 44 tests should be green.

---

## UX Flow

```
T+0.0s  → User selects "Sony WH-1000XM5" on any page
T+0.1s  → Floating "🔍 Scout it" pill appears near cursor
T+0.2s  → User clicks the pill (page title, URL, and JSON-LD schema collected)
T+0.3s  → Side panel opens → all 4 cards show shimmer skeletons
           Status: "🔍 Searching the web for Sony WH-1000XM5..."
           [If not a product → info card with hint; if ambiguous → clickable suggestion buttons]
T+1.5s  → 💰 Prices card populates (Amazon, Flipkart, Croma — with bank offers & confidence)
T+2.5s  → ⭐ Reviews card populates (pros, cons, sentiment, numeric rating)
T+3.0s  → 🏆 Best Deal card populates with CTA button
T+3.5s  → 🤖 AI Summary typewriters in word by word
T+5.0s  → Status: "Done ✓" — all cards complete
```

---

## Design

**Aesthetic:** Dark, premium, utility-tool. Inspired by Raycast and Linear.

| Element | Style |
|---------|-------|
| Background | `#0f0f10` deep charcoal |
| Card background | `#1a1a1f` |
| Accent | `#f59e0b` amber/gold |
| Text primary | `#f0f0f0` |
| Font (prices) | JetBrains Mono |
| Font (body) | Inter |
| Skeleton loader | Shimmer `#1f1f27` → `#2a2a35` |
| Best deal card | Amber left border |
| Buy buttons | Ghost style with amber hover |
| AI Summary | Typewriter animation |

---

## Error Handling

| Scenario | Behaviour |
|----------|-----------|
| No API key | Panel shows warning with "Open Settings" button; auto-refreshes when key is saved |
| API error | Error card with retry button |
| JSON parse fail | Raw Gemini response rendered in summary card |
| No prices found | Graceful empty state message |
| Not a product | Info card with hint to select a specific product or model name |
| Ambiguous selection | Clarification card with clickable suggestion buttons (each re-runs the search) |
| Low-confidence price | ⚠️ indicator shown — price is from a search snippet, not a live page |
| Selection too short / generic | Scout button not shown (must look like a product name) |

---

## Privacy

- Your API key is stored **only in Chrome's local sync storage** (`chrome.storage.sync`)
- API calls go **directly from your browser to Google's Gemini API** — no proxy, no backend, no data collection
- No analytics, no tracking

---

## Publishing to Chrome Web Store

### Step 1 — One-time developer registration
1. Go to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole)
2. Pay the **$5 one-time registration fee**
3. Verify your account

### Step 2 — Host your privacy policy
The store requires a public privacy policy URL. Options:
- **GitHub Pages** (recommended — free): push to `main`, enable Pages in repo settings → your policy lives at `https://YOUR_USERNAME.github.io/PriceScouter/privacy-policy.html`
- Any public URL works (Notion, personal site, etc.)

Update the `YOUR_USERNAME` link in [privacy-policy.html](privacy-policy.html) before publishing.

### Step 3 — Create the store package

```bash
npm run package      # builds dist/ then zips it → pricescout.zip
```

### Step 4 — Prepare store assets

Chrome Web Store requires these before submission:

| Asset | Size | Notes |
|-------|------|-------|
| Screenshots | 1280×800 or 640×400 | 1–5 required. Show the Scout button + side panel. |
| Small promo tile | 440×280 | Optional but strongly recommended — shown in search |
| Large promo tile | 920×680 | Optional |
| Store icon | 128×128 | Use `pricescout/icons/icon128.png` |

Tools to create assets: Figma, Canva, or screenshot the extension in action.

### Step 5 — Submit

1. Go to the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) → **New Item**
2. Upload `pricescout.zip`
3. Fill in the listing:

| Field | Suggested value |
|-------|----------------|
| **Name** | PriceScout |
| **Short description** | AI-powered product price & review research via text selection |
| **Category** | Shopping |
| **Language** | English |
| **Privacy policy URL** | Your hosted `privacy-policy.html` URL |

4. Upload screenshots and promo images
5. Set visibility to **Public**
6. Submit for review — Google typically reviews in **1–3 business days**

### Step 6 — After approval

Update `version` in `pricescout/manifest.json` and `package.json` for each release, then repeat Step 3–5.

---

## Development

### Running the test suite

Open `tests/runner.html` directly in Chrome (no build step needed):

```
PriceScouter/tests/runner.html  ← open in Chrome via File → Open File
```

The test runner covers all pure utility functions — `sanitiseURL`, `tryParseJSON`, `getSentimentClass`, and `sanitiseQuery` — across 44 cases including security edge cases (XSS schemes, bidi overrides, zero-width injection).

### Regenerating icons

Requires Node.js + `canvas` package:

```bash
npm install canvas
node scripts/generate-icons.js
```

---

## License

MIT — see [LICENSE](LICENSE)

---

*Built with Gemini 3 Flash · Chrome Extension MV3 · No backend required*
