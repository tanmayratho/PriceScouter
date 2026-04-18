// sidepanel.js - Core logic: Gemini streaming + progressive rendering

const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:streamGenerateContent";

// ─── DOM refs ───────────────────────────────────────────────────────────────
const queryText     = document.getElementById("queryText");
const statusDot     = document.getElementById("statusDot");
const statusText    = document.getElementById("statusText");
const noKeyWarning  = document.getElementById("noKeyWarning");
const errorCard     = document.getElementById("errorCard");
const errorMessage  = document.getElementById("errorMessage");
const retryBtn      = document.getElementById("retryBtn");
const resultCards   = document.getElementById("resultCards");
const pricesBody    = document.getElementById("pricesBody");
const reviewsBody   = document.getElementById("reviewsBody");
const dealBody      = document.getElementById("dealBody");
const summaryBody   = document.getElementById("summaryBody");
const pricesBadge   = document.getElementById("pricesBadge");
const reviewsBadge  = document.getElementById("reviewsBadge");
const searchForm    = document.getElementById("searchForm");
const searchInput   = document.getElementById("searchInput");
const settingsBtn   = document.getElementById("settingsBtn");
const goToSettings  = document.getElementById("goToSettingsBtn");

// ─── State ───────────────────────────────────────────────────────────────────
let currentQuery = "";
let currentApiKey = "";

// ─── Init ────────────────────────────────────────────────────────────────────
async function init() {
  const [{ scoutQuery }, { geminiKey }] = await Promise.all([
    chrome.storage.session.get("scoutQuery"),
    chrome.storage.sync.get("geminiKey"),
  ]);

  currentApiKey = geminiKey || "";

  if (!geminiKey) {
    showNoKey();
    return;
  }

  if (scoutQuery) {
    currentQuery = scoutQuery;
    startScout(scoutQuery, geminiKey);
  } else {
    setStatus("Ready — select text on any page to scout", "idle");
  }
}

// Listen for new queries while panel is open
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "session" && changes.scoutQuery) {
    const newQuery = changes.scoutQuery.newValue;
    if (newQuery && newQuery !== currentQuery) {
      currentQuery = newQuery;
      chrome.storage.sync.get("geminiKey", ({ geminiKey }) => {
        if (!geminiKey) { showNoKey(); return; }
        currentApiKey = geminiKey;
        startScout(newQuery, geminiKey);
      });
    }
  }
});

// ─── UI Helpers ──────────────────────────────────────────────────────────────
function setStatus(msg, state = "idle") {
  statusText.textContent = msg;
  statusDot.className = "ps-status-dot";
  if (state === "active") statusDot.classList.add("active");
  if (state === "done")   statusDot.classList.add("done");
  if (state === "error")  statusDot.classList.add("error");
}

function showNoKey() {
  noKeyWarning.style.display  = "flex";
  resultCards.style.display   = "none";
  errorCard.style.display     = "none";
  setStatus("API key required", "error");
}

function showError(msg) {
  errorCard.style.display    = "flex";
  resultCards.style.display  = "none";
  noKeyWarning.style.display = "none";
  errorMessage.textContent   = msg;
  setStatus("Error", "error");
}

function resetSkeletons() {
  const skeletonHTML = `
    <div class="ps-skeleton"></div>
    <div class="ps-skeleton ps-skeleton-sm"></div>
    <div class="ps-skeleton ps-skeleton-sm"></div>`;
  const skeletonHTMLShort = `
    <div class="ps-skeleton"></div>
    <div class="ps-skeleton ps-skeleton-sm"></div>`;

  pricesBody.innerHTML  = skeletonHTML;
  reviewsBody.innerHTML = skeletonHTML;
  dealBody.innerHTML    = skeletonHTMLShort;
  summaryBody.innerHTML = `
    <div class="ps-skeleton"></div>
    <div class="ps-skeleton"></div>
    <div class="ps-skeleton ps-skeleton-sm"></div>`;

  pricesBadge.textContent  = "";
  reviewsBadge.textContent = "";
}

// ─── Prompt Builder ──────────────────────────────────────────────────────────
function buildPrompt(query) {
  return `You are PriceScout, a shopping research assistant with web access.
Product: "${query}"

Search the web for current pricing and reviews. Return ONLY valid JSON in the exact structure below.
Output sections in order: prices first, then reviews, then best_deal, then summary.

{
  "prices": [
    { "store": "Amazon", "price": "₹24,990", "url": "https://..." },
    { "store": "Flipkart", "price": "₹23,499", "url": "https://..." },
    { "store": "Croma", "price": "₹25,000", "url": "https://..." }
  ],
  "reviews": {
    "sentiment": "Very Positive",
    "rating": "4.5/5",
    "pros": ["Excellent ANC", "Long battery life", "Comfortable fit"],
    "cons": ["Expensive", "No 3.5mm jack on USB-C model"]
  },
  "best_deal": {
    "store": "Flipkart",
    "price": "₹23,499",
    "url": "https://...",
    "reason": "Lowest current price with same-day delivery available"
  },
  "summary": "2-3 sentence human verdict on whether this product is worth buying right now."
}

Return ONLY the JSON. No preamble, no markdown fences, no explanation.`;
}

// ─── Stream Processing ───────────────────────────────────────────────────────
async function startScout(query, apiKey) {
  noKeyWarning.style.display  = "none";
  errorCard.style.display     = "none";
  resultCards.style.display   = "flex";

  queryText.textContent = query;
  resetSkeletons();
  setStatus(`Searching the web for "${query}"...`, "active");

  let fullText = "";
  let pricesDone = false, reviewsDone = false, dealDone = false, summaryDone = false;

  try {
    const response = await fetch(
      `${GEMINI_ENDPOINT}?key=${apiKey}&alt=sse`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: buildPrompt(query) }] }],
          tools: [{ google_search: {} }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 1500,
          },
        }),
      }
    );

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Gemini API error ${response.status}: ${errBody}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      const chunk = decoder.decode(value, { stream: true });

      // SSE lines: "data: {...}"
      const lines = chunk.split("\n");
      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr || jsonStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const part = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (part) fullText += part;
        } catch (_) {
          // Partial JSON chunk — accumulate and continue
        }
      }

      // Progressive rendering triggers
      if (!pricesDone && fullText.includes('"reviews"')) {
        const prices = extractSection("prices", fullText);
        if (prices) {
          renderPrices(prices);
          pricesDone = true;
          setStatus("Found prices — reading reviews...", "active");
        }
      }

      if (!reviewsDone && fullText.includes('"best_deal"')) {
        const reviews = extractSection("reviews", fullText);
        if (reviews) {
          renderReviews(reviews);
          reviewsDone = true;
          setStatus("Reviews loaded — finding best deal...", "active");
        }
      }

      if (!dealDone && fullText.includes('"summary"')) {
        const deal = extractSection("best_deal", fullText);
        if (deal) {
          renderBestDeal(deal);
          dealDone = true;
          setStatus("Writing AI verdict...", "active");
        }
      }
    }

    // Final pass: parse complete JSON
    const finalData = tryParseJSON(fullText);

    if (finalData) {
      if (!pricesDone && finalData.prices)     renderPrices(finalData.prices);
      if (!reviewsDone && finalData.reviews)   renderReviews(finalData.reviews);
      if (!dealDone && finalData.best_deal)    renderBestDeal(finalData.best_deal);
      if (finalData.summary && !summaryDone) {
        typewriteSummary(finalData.summary);
        summaryDone = true;
      }
    } else {
      // Fallback: render raw text in summary
      summaryBody.innerHTML = `<p class="ps-summary-text">${escapeHTML(fullText)}</p>`;
      summaryDone = true;
    }

    setStatus("Done ✓", "done");

  } catch (err) {
    console.error("PriceScout error:", err);
    showError(err.message || "An unexpected error occurred. Please try again.");
  }
}

// ─── JSON Utilities ──────────────────────────────────────────────────────────
function tryParseJSON(text) {
  // Strip markdown fences if present
  const cleaned = text
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  // Find JSON object boundaries
  const start = cleaned.indexOf("{");
  const end   = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1) return null;

  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch (_) {
    return null;
  }
}

function extractSection(key, text) {
  try {
    // Build a partial object up to the next key and attempt parse
    const keyIdx = text.indexOf(`"${key}"`);
    if (keyIdx === -1) return null;

    // Find the next top-level key after this one to delimit the slice
    const nextKeys = ["prices", "reviews", "best_deal", "summary"].filter(k => k !== key);
    let endIdx = text.length;
    for (const nk of nextKeys) {
      const nkIdx = text.indexOf(`"${nk}"`, keyIdx + key.length + 2);
      if (nkIdx !== -1 && nkIdx < endIdx) endIdx = nkIdx;
    }

    const slice = `{${text.slice(keyIdx, endIdx).replace(/,\s*$/, "")}}`;
    const parsed = JSON.parse(slice);
    return parsed[key];
  } catch (_) {
    return null;
  }
}

// ─── Render Functions ─────────────────────────────────────────────────────────
function renderPrices(prices) {
  if (!Array.isArray(prices) || prices.length === 0) {
    pricesBody.innerHTML = `<p class="ps-no-prices">No prices found — try searching manually.</p>`;
    return;
  }

  pricesBadge.textContent = `${prices.length} stores`;

  pricesBody.innerHTML = prices.map(p => `
    <div class="ps-price-row">
      <span class="ps-price-store">${escapeHTML(p.store || "Unknown")}</span>
      <div class="ps-price-right">
        <span class="ps-price-amount">${escapeHTML(p.price || "—")}</span>
        ${p.url && p.url !== "https://..." ? `<a href="${escapeAttr(p.url)}" target="_blank" class="ps-price-link">Buy →</a>` : ""}
      </div>
    </div>
  `).join("");
}

function renderReviews(reviews) {
  if (!reviews) return;

  const sentiment = reviews.sentiment || "Mixed";
  const sentimentClass = getSentimentClass(sentiment);
  const rating = reviews.rating || "";
  const pros = Array.isArray(reviews.pros) ? reviews.pros : [];
  const cons = Array.isArray(reviews.cons) ? reviews.cons : [];

  reviewsBadge.textContent = rating;

  reviewsBody.innerHTML = `
    <div class="ps-review-meta">
      <span class="ps-sentiment ${sentimentClass}">${escapeHTML(sentiment)}</span>
      ${rating ? `<span class="ps-rating">★ ${escapeHTML(rating)}</span>` : ""}
    </div>
    ${pros.length ? `
      <div class="ps-chips-label">Pros</div>
      <div class="ps-chips-row">
        ${pros.map(p => `<span class="ps-chip ps-chip-pro">✓ ${escapeHTML(p)}</span>`).join("")}
      </div>` : ""}
    ${cons.length ? `
      <div class="ps-chips-label">Cons</div>
      <div class="ps-chips-row">
        ${cons.map(c => `<span class="ps-chip ps-chip-con">✗ ${escapeHTML(c)}</span>`).join("")}
      </div>` : ""}
  `;
}

function renderBestDeal(deal) {
  if (!deal) return;

  dealBody.innerHTML = `
    <div class="ps-deal-store">${escapeHTML(deal.store || "Best Option")}</div>
    <div class="ps-deal-price">${escapeHTML(deal.price || "—")}</div>
    ${deal.reason ? `<div class="ps-deal-reason">${escapeHTML(deal.reason)}</div>` : ""}
    ${deal.url && deal.url !== "https://..." ? `<a href="${escapeAttr(deal.url)}" target="_blank" class="ps-deal-cta">Get This Deal →</a>` : ""}
  `;
}

function typewriteSummary(text) {
  if (!text) return;

  summaryBody.innerHTML = `<p class="ps-summary-text" id="summaryTyped"></p><span class="ps-cursor" id="typeCursor"></span>`;
  const el = document.getElementById("summaryTyped");
  const cursor = document.getElementById("typeCursor");

  let i = 0;
  const speed = 18; // ms per character

  function type() {
    if (i < text.length) {
      el.textContent += text[i];
      i++;
      setTimeout(type, speed);
    } else {
      cursor.remove();
    }
  }

  type();
}

// ─── Utilities ────────────────────────────────────────────────────────────────
function escapeHTML(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  // Only allow http/https URLs to prevent XSS via javascript: etc.
  const s = String(str).trim();
  if (!/^https?:\/\//i.test(s)) return "#";
  return s.replace(/"/g, "&quot;");
}

function getSentimentClass(sentiment) {
  const s = sentiment.toLowerCase();
  if (s.includes("negative") || s.includes("poor") || s.includes("bad")) return "negative";
  if (s.includes("mixed") || s.includes("neutral") || s.includes("average")) return "mixed";
  return ""; // positive (default green)
}

// ─── Event Listeners ─────────────────────────────────────────────────────────
settingsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

goToSettings?.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

retryBtn.addEventListener("click", () => {
  if (currentQuery && currentApiKey) {
    startScout(currentQuery, currentApiKey);
  }
});

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = searchInput.value.trim();
  if (!val) return;
  searchInput.value = "";
  currentQuery = val;
  chrome.storage.session.set({ scoutQuery: val });

  chrome.storage.sync.get("geminiKey", ({ geminiKey }) => {
    if (!geminiKey) { showNoKey(); return; }
    currentApiKey = geminiKey;
    startScout(val, geminiKey);
  });
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
init();
