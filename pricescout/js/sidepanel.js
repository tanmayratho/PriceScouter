// sidepanel.js - Gemini streaming + progressive rendering
import {
  MAX_QUERY_LENGTH,
  MAX_KEY_LENGTH,
  MIN_QUERY_LENGTH,
  FETCH_TIMEOUT_MS,
  TYPEWRITER_SPEED_MS,
  STATUS_MESSAGES,
} from "./constants.js";

import {
  sanitiseURL,
  sanitiseQuery,
  tryParseJSON,
  getSentimentClass,
  UserError,
} from "./utils.js";

// ─── Gemini endpoint ──────────────────────────────────────────────────────────
// API key goes in the x-goog-api-key request header — NOT in the URL.
// URLs appear in browser devtools, server access logs, and proxy logs.
const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:streamGenerateContent?alt=sse";

// ─── DOM refs ─────────────────────────────────────────────────────────────────

const queryText    = /** @type {HTMLElement}       */ (document.getElementById("queryText"));
const statusDot    = /** @type {HTMLElement}       */ (document.getElementById("statusDot"));
const statusText   = /** @type {HTMLElement}       */ (document.getElementById("statusText"));
const noKeyWarning = /** @type {HTMLElement}       */ (document.getElementById("noKeyWarning"));
const errorCard    = /** @type {HTMLElement}       */ (document.getElementById("errorCard"));
const errorMessage = /** @type {HTMLElement}       */ (document.getElementById("errorMessage"));
const retryBtn     = /** @type {HTMLButtonElement} */ (document.getElementById("retryBtn"));
const resultCards  = /** @type {HTMLElement}       */ (document.getElementById("resultCards"));
const pricesBody   = /** @type {HTMLElement}       */ (document.getElementById("pricesBody"));
const reviewsBody  = /** @type {HTMLElement}       */ (document.getElementById("reviewsBody"));
const dealBody     = /** @type {HTMLElement}       */ (document.getElementById("dealBody"));
const summaryBody  = /** @type {HTMLElement}       */ (document.getElementById("summaryBody"));
const pricesBadge  = /** @type {HTMLElement}       */ (document.getElementById("pricesBadge"));
const reviewsBadge = /** @type {HTMLElement}       */ (document.getElementById("reviewsBadge"));
const searchForm   = /** @type {HTMLFormElement}   */ (document.getElementById("searchForm"));
const searchInput  = /** @type {HTMLInputElement}  */ (document.getElementById("searchInput"));
const settingsBtn    = /** @type {HTMLButtonElement} */ (document.getElementById("settingsBtn"));
const goToSettings   = /** @type {HTMLButtonElement} */ (document.getElementById("goToSettingsBtn"));
const notProductCard      = /** @type {HTMLElement} */ (document.getElementById("notProductCard"));
const notProductMsg       = /** @type {HTMLElement} */ (document.getElementById("notProductMsg"));
const clarifyCard         = /** @type {HTMLElement} */ (document.getElementById("clarifyCard"));
const clarifyMsg          = /** @type {HTMLElement} */ (document.getElementById("clarifyMsg"));
const suggestionsContainer = /** @type {HTMLElement} */ (document.getElementById("suggestionsContainer"));

// ─── Module state ─────────────────────────────────────────────────────────────
let currentQuery     = "";
let currentApiKey    = "";
/** @type {{pageTitle:string, pageUrl:string, productSchema:string|null} | null} */
let currentContext   = null;
let activeController = null; // AbortController for the in-flight Gemini request
let stopTypewriter   = null; // Cancellation function for the active typewriter

// ─── Init ─────────────────────────────────────────────────────────────────────
async function init() {
  try {
    const [sessionData, { geminiKey }] = await Promise.all([
      chrome.storage.session.get(["scoutQuery", "scoutContext"]),
      chrome.storage.sync.get("geminiKey"),
    ]);

    currentApiKey = typeof geminiKey === "string" ? geminiKey.slice(0, MAX_KEY_LENGTH) : "";

    if (!currentApiKey) {
      showNoKey();
      return;
    }

    if (sessionData.scoutQuery && typeof sessionData.scoutQuery === "string") {
      currentQuery   = sessionData.scoutQuery.trim().slice(0, MAX_QUERY_LENGTH);
      currentContext = sessionData.scoutContext ?? null;
      startScout(currentQuery, currentApiKey, currentContext);
    } else {
      setStatus("Ready — select text on any page to scout", "idle");
    }
  } catch (err) {
    console.error("[PriceScout] Storage read failed:", err);
    showError("Failed to load settings. Try closing and reopening the panel.");
  }
}

// Listen for new queries arriving while the panel is already open
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "session" || !changes.scoutQuery) return;

  const raw = changes.scoutQuery.newValue;
  if (typeof raw !== "string") return;

  const query = raw.trim().slice(0, MAX_QUERY_LENGTH);
  if (!query || query === currentQuery) return;

  currentQuery = query;

  chrome.storage.session.get("scoutContext", ({ scoutContext }) => {
    currentContext = scoutContext ?? null;
    chrome.storage.sync.get("geminiKey", ({ geminiKey }) => {
      if (typeof geminiKey !== "string" || !geminiKey) { showNoKey(); return; }
      currentApiKey = geminiKey.slice(0, MAX_KEY_LENGTH);
      startScout(currentQuery, currentApiKey, currentContext);
    });
  });
});

// Re-init when the API key is saved from the options page
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync" || !changes.geminiKey) return;
  const newKey = changes.geminiKey.newValue;
  if (typeof newKey === "string" && newKey) {
    currentApiKey = newKey.slice(0, MAX_KEY_LENGTH);
    // If we were showing the "no key" warning, start scouting now
    if (currentQuery) {
      startScout(currentQuery, currentApiKey, currentContext);
    } else {
      hideAllStates();
      setStatus("Ready — select text on any page to scout", "idle");
    }
  }
});

// ─── UI helpers ───────────────────────────────────────────────────────────────
/** @param {string} msg @param {"idle"|"active"|"done"|"error"} state */
function setStatus(msg, state = "idle") {
  statusText.textContent = msg; // textContent — no injection risk
  statusDot.className    = "ps-status-dot";
  if (state !== "idle") statusDot.classList.add(state);
}

function hideAllStates() {
  noKeyWarning.classList.add("ps-hidden");
  errorCard.classList.add("ps-hidden");
  notProductCard.classList.add("ps-hidden");
  clarifyCard.classList.add("ps-hidden");
  resultCards.classList.add("ps-hidden");
}

function showNoKey() {
  hideAllStates();
  noKeyWarning.classList.remove("ps-hidden");
  setStatus("API key required", "error");
}

/** @param {string} userFacingMsg */
function showError(userFacingMsg) {
  hideAllStates();
  errorCard.classList.remove("ps-hidden");
  errorMessage.textContent = userFacingMsg;
  setStatus("Error", "error");
}

/** @param {string} msg - Gemini's explanation of what was selected instead */
function showNotAProduct(msg) {
  hideAllStates();
  notProductCard.classList.remove("ps-hidden");
  notProductMsg.textContent = msg;
  setStatus("Not a product", "idle");
}

/**
 * @param {string} msg
 * @param {string[]} suggestions
 */
function showClarification(msg, suggestions) {
  hideAllStates();
  clarifyCard.classList.remove("ps-hidden");
  clarifyMsg.textContent = msg || "Did you mean one of these?";
  setStatus("Needs clarification", "idle");

  // Build suggestion buttons — each scouts that specific term
  const fragment = document.createDocumentFragment();
  suggestions.forEach((s) => {
    if (typeof s !== "string" || !s.trim()) return;
    const btn       = document.createElement("button");
    btn.className   = "ps-suggestion-btn";
    btn.textContent = s;
    btn.addEventListener("click", () => {
      currentQuery   = s.trim().slice(0, MAX_QUERY_LENGTH);
      currentContext = null;
      startScout(currentQuery, currentApiKey, null);
    });
    fragment.appendChild(btn);
  });
  suggestionsContainer.replaceChildren(fragment);
}

function resetSkeletons() {
  // All strings here are static — no user data
  pricesBody.innerHTML  = skeletonHTML(3);
  reviewsBody.innerHTML = skeletonHTML(3);
  dealBody.innerHTML    = skeletonHTML(2);
  summaryBody.innerHTML = skeletonHTML(3);
  pricesBadge.textContent  = "";
  reviewsBadge.textContent = "";
}

/** @param {number} n @returns {string} */
function skeletonHTML(n) {
  return Array.from({ length: n }, (_, i) =>
    `<div class="ps-skeleton${i > 0 ? " ps-skeleton-sm" : ""}"></div>`
  ).join("\n");
}

// ─── Prompt ───────────────────────────────────────────────────────────────────
/**
 * @param {string} query
 * @param {{pageTitle:string, pageUrl:string, productSchema:string|null} | null} context
 * @returns {string}
 */
function buildPrompt(query, context) {
  // sanitiseQuery strips control chars, bidi overrides, and zero-width chars
  // to reduce the prompt-injection surface area.
  const safe      = sanitiseQuery(query);
  const safeTitle = context?.pageTitle ? sanitiseQuery(context.pageTitle) : "";
  const safeUrl   = context?.pageUrl   ? sanitiseQuery(context.pageUrl)   : "";
  const schema    = context?.productSchema ?? null;

  const contextBlock = (safeTitle || safeUrl || schema) ? `
PAGE CONTEXT (use this to resolve the exact product variant — it is more reliable than the selection alone):
${safeTitle ? `- Page title: ${safeTitle}` : ""}
${safeUrl   ? `- Page URL:   ${safeUrl}`   : ""}
${schema    ? `- Product schema (JSON-LD, first 1000 chars): ${sanitiseQuery(schema)}` : ""}
` : "";

  return `You are PriceScout, a shopping research assistant that behaves like a deal-hunter using Google. When given a product name, your job is to actively find the LOWEST legitimate current price across major Indian retailers — not just the first prices you see.

CRITICAL: Response must be raw JSON only. No markdown, no code fences, no text before or after. Start with { and end with }.

Input: ${safe}
${contextBlock}
STEP 1 — VALIDATE INPUT

A valid shoppable input is a specific, identifiable product that can be purchased online.

VALID examples:
- "iPhone 15 Pro 256GB" (specific product + variant)
- "Fastrack NS38065PP02" (brand + model number)
- "Sony WH-1000XM5" (brand + model)
- "Nike Air Force 1 white size 9" (brand + product + variant)
- "Dyson V15 Detect" (brand + specific product line)

INVALID — return not_a_product:
- Generic categories ("laptop", "shoes", "headphones")
- Shopping queries ("best phones under 30000", "cheap running shoes")
- Sentences or phrases from articles ("the iPhone 15 is great")
- UI labels ("Add to Cart", "Buy Now", "See more")
- Just a price ("₹2,235") or just a model number without brand ("NS38065PP02")
- Person names, place names, URLs, email addresses
- Ambiguous single words that could mean other things ("Apple", "Tide", "Dove") UNLESS page context confirms shopping intent

INVALID — return: {"error": "not_a_product", "message": "Brief explanation."}

AMBIGUOUS — return needs_clarification if:
- A brand name alone without a product ("Fastrack", "Samsung")
- A product line without a specific model ("iPhone", "Galaxy S")
- A truncated selection ending mid-word
- Multiple very different products could match

AMBIGUOUS — return: {"error": "needs_clarification", "message": "Brief explanation of why it's unclear", "suggestions": ["Most likely full product name", "Second interpretation"]}

Use page context as tiebreaker:
- Selection on amazon.in / flipkart.com / brand site → lean toward shoppable
- Selection on a news site, blog, or social media → be strict, prose is usually not shoppable intent
- "Apple" on apple.com → company/product context → shoppable
- "Apple" on bigbasket.com → fruit → not_a_product

STEP 2 — HUNT FOR PRICES (behave like a human googling for the best deal)
Search multiple times with different queries to find the lowest price:
- "<product> price India"
- "<product> lowest price"
- "<product> Amazon India"
- "<product> Flipkart"
- "<product> Croma Reliance Digital Vijay Sales"
- "<product> deal offer discount"

Check AT LEAST these retailers: Amazon.in, Flipkart, Croma, Reliance Digital, Vijay Sales, Tata CLiQ. Also check price comparison sites like Smartprix, MySmartPrice, Pricee, and 91mobiles for leads on cheaper listings you might have missed.

RULES for prices:
- Only include the EXACT product (same model, storage, color variant). Reject accessories, refurbished units, or different variants.
- Only include in-stock listings from authorized sellers.
- Include current bank offers / instant discounts in a separate field — do NOT bake them into the base price.
- If you find the same price on multiple sites, include all of them.

CRITICAL — MRP vs SELLING PRICE:
Indian e-commerce sites show two prices:
  - MRP (Maximum Retail Price): the crossed-out "original" price — do NOT report this
  - Selling price: the actual current price the customer pays — report ONLY this

For the 3 cheapest candidates, use url_context to load the actual product page and verify:
  1. The live selling price (not the crossed-out MRP)
  2. That the item is in stock
  3. That it is the correct product variant
Set "confidence": "high" if you fetched the live page, "low" if you only have a search snippet.

STEP 3 — RETURN JSON
{
  "product_identified": "Exact product name and variant you searched for",
  "prices": [
    {
      "store": "Flipkart",
      "price": "₹23,499",
      "price_numeric": 23499,
      "bank_offer": "Extra ₹2,000 off with HDFC cards",
      "effective_price_numeric": 21499,
      "in_stock": true,
      "confidence": "high",
      "url": "https://..."
    }
  ],
  "reviews": {
    "sentiment": "Very Positive",
    "rating_numeric": 4.5,
    "pros": ["..."],
    "cons": ["..."]
  },
  "best_deal": {
    "store": "...",
    "price": "...",
    "price_numeric": 0,
    "url": "...",
    "reason": "Why this is the best — lowest price, or slightly higher but with better offer/warranty/delivery"
  },
  "price_range": {
    "lowest": 21499,
    "highest": 26999,
    "median": 24490
  },
  "summary": "2-3 sentences: is this a good time to buy, or wait for a sale?"
}

SELF-CHECK:
- Did you search at least 4 different queries?
- Did you check at least 5 retailers?
- Did you use url_context to verify the 3 cheapest prices are SELLING prices, not MRP?
- Is best_deal.price_numeric actually the minimum of prices[].price_numeric (or effective_price_numeric if bank offers count)?
- Did you reject accessories/wrong variants?`;
}

// ─── Streaming fetch ──────────────────────────────────────────────────────────
/**
 * @param {string} query
 * @param {string} apiKey
 * @param {{pageTitle:string, pageUrl:string, productSchema:string|null} | null} [context]
 */
async function startScout(query, apiKey, context = null) {
  // Cancel any in-flight request and any running typewriter
  if (activeController) { activeController.abort(); activeController = null; }
  if (stopTypewriter)   { stopTypewriter(); stopTypewriter = null; }

  hideAllStates();
  resultCards.classList.remove("ps-hidden");

  queryText.textContent = query; // textContent — safe
  resetSkeletons();
  setStatus(`Searching for "${query}"...`, "active");

  activeController = new AbortController();
  const { signal } = activeController;

  // Hard timeout — abort if Gemini hasn't finished within FETCH_TIMEOUT_MS
  const timeoutId = setTimeout(() => activeController?.abort(), FETCH_TIMEOUT_MS);

  let fullText   = "";
  let charsTotal = 0;
  let statusIdx  = 0;
  let sseBuffer  = ""; // holds incomplete SSE lines that span two read() chunks

  try {
    const response = await fetch(GEMINI_ENDPOINT, {
      method:  "POST",
      signal,
      headers: {
        "Content-Type":    "application/json",
        "x-goog-api-key":  apiKey, // key in header, never in the URL
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: buildPrompt(query, context) }] }],
        tools:    [{ google_search: {} }, { url_context: {} }],
        generationConfig: {
          temperature:     0.3,
          maxOutputTokens: 3000,
        },
      }),
    });

    if (!response.ok) {
      // Surface only the status code — never the raw body (may contain
      // quota details, project IDs, or other internal API metadata).
      const code = response.status;
      if (code === 400)             throw new UserError("Invalid request. Check your query and try again.");
      if (code === 401 || code === 403) throw new UserError("API key rejected. Please check your key in Settings.");
      if (code === 429)             throw new UserError("Rate limit reached. Wait a moment and try again.");
      if (code >= 500)              throw new UserError("Gemini service error. Try again in a few seconds.");
      throw new UserError(`Request failed (${code}). Please try again.`);
    }

    const reader  = response.body.getReader();
    const decoder = new TextDecoder("utf-8");

    // ── Stream loop ───────────────────────────────────────────────────────────
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      // Buffer partial lines — an SSE "data: {...}" line can span two chunks
      sseBuffer += decoder.decode(value, { stream: true });
      const lines = sseBuffer.split("\n");
      sseBuffer   = lines.pop(); // keep the last (possibly incomplete) line

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const jsonStr = line.slice(6).trim();
        if (!jsonStr || jsonStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const part   = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (typeof part === "string") {
            fullText   += part;
            charsTotal += part.length;
          }
        } catch {
          // Malformed SSE envelope — skip silently, don't crash the stream
        }
      }

      // Advance cosmetic status messages as characters accumulate
      while (
        statusIdx < STATUS_MESSAGES.length &&
        charsTotal >= STATUS_MESSAGES[statusIdx].at
      ) {
        const s = STATUS_MESSAGES[statusIdx++];
        setStatus(s.text, s.state);
      }
    }

    // Flush any remaining buffered line after the stream closes
    if (sseBuffer.startsWith("data: ")) {
      try {
        const parsed = JSON.parse(sseBuffer.slice(6).trim());
        const part   = parsed?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof part === "string") fullText += part;
      } catch { /* ignore */ }
    }

    // ── Parse once at end ─────────────────────────────────────────────────────
    const data = tryParseJSON(fullText);

    // Gemini classified the selection as not a shoppable product
    if (data?.error === "not_a_product") {
      showNotAProduct(
        typeof data.message === "string" && data.message
          ? data.message
          : "That doesn't look like a product name. Try selecting a brand or model."
      );
      return;
    }

    // Gemini needs the user to clarify which product they meant
    if (data?.error === "needs_clarification") {
      const suggestions = Array.isArray(data.suggestions)
        ? data.suggestions.filter((s) => typeof s === "string" && /** @type {string} */ (s).trim())
        : [];
      showClarification(
        typeof data.message === "string" && data.message
          ? data.message
          : "Could you be more specific?",
        suggestions
      );
      return;
    }

    if (data) {
      renderPrices(data.prices, data.price_range);
      renderReviews(data.reviews);
      renderBestDeal(data.best_deal);
      stopTypewriter = typewriteSummary(
        typeof data.summary === "string" ? data.summary : ""
      );
    } else {
      // JSON parse failed — clear all skeleton cards so nothing is left hanging
      pricesBody.textContent  = "No prices found — try searching manually.";
      reviewsBody.textContent = "No review data available.";
      dealBody.textContent    = "Could not determine best deal.";
      summaryBody.textContent =
        fullText.trim() || "No results returned. Try a more specific product name.";
    }

    setStatus("Done ✓", "done");

  } catch (err) {
    if (err.name === "AbortError") {
      // Distinguish user-triggered cancellation from our timeout
      if (signal.aborted && !activeController) {
        showError("Search timed out after 30 seconds. Please try again.");
      }
      return; // user-triggered abort — no error UI
    }

    const msg = err instanceof UserError
      ? err.message
      : "An unexpected error occurred. Please try again.";

    console.error("[PriceScout]", err); // full error for devtools only
    showError(msg);
  } finally {
    clearTimeout(timeoutId);
    activeController = null;
  }
}

// ─── Render functions ─────────────────────────────────────────────────────────
// All render functions use createElement + textContent — no innerHTML with
// untrusted data anywhere in this section.

/** @param {import("./utils.js").PriceEntry[] | unknown} prices @param {import("./utils.js").PriceRange | unknown} priceRange */
function renderPrices(prices, priceRange) {
  if (!Array.isArray(prices) || prices.length === 0) {
    pricesBody.textContent = "No prices found — try searching manually.";
    return;
  }

  pricesBadge.textContent = `${prices.length} stores`;
  const fragment = document.createDocumentFragment();

  prices.forEach((p) => {
    const isOutOfStock = p.in_stock === false;

    const row = document.createElement("div");
    row.className = "ps-price-row" + (isOutOfStock ? " ps-price-row-oos" : "");

    const left = document.createElement("div");
    left.className = "ps-price-left";

    const storeRow = document.createElement("div");
    storeRow.className = "ps-price-store-row";

    const store       = document.createElement("span");
    store.className   = "ps-price-store";
    store.textContent = typeof p.store === "string" ? p.store : "Unknown";
    storeRow.appendChild(store);

    if (p.confidence === "low") {
      const warn       = document.createElement("span");
      warn.className   = "ps-price-warn";
      warn.title       = "Snippet price — may be MRP, not actual selling price. Click Buy to verify.";
      warn.textContent = "⚠️";
      storeRow.appendChild(warn);
    }

    left.appendChild(storeRow);

    // Bank offer shown below store name
    if (typeof p.bank_offer === "string" && p.bank_offer) {
      const offer       = document.createElement("span");
      offer.className   = "ps-bank-offer";
      offer.textContent = p.bank_offer;
      left.appendChild(offer);
    }

    const right       = document.createElement("div");
    right.className   = "ps-price-right";

    const priceWrap = document.createElement("div");
    priceWrap.className = "ps-price-wrap";

    const amount       = document.createElement("span");
    amount.className   = "ps-price-amount";
    amount.textContent = typeof p.price === "string" ? p.price : "—";
    priceWrap.appendChild(amount);

    // Effective price after bank offer
    if (typeof p.effective_price_numeric === "number" &&
        typeof p.price_numeric === "number" &&
        p.effective_price_numeric < p.price_numeric) {
      const eff       = document.createElement("span");
      eff.className   = "ps-effective-price";
      eff.textContent = `₹${p.effective_price_numeric.toLocaleString("en-IN")} w/ offer`;
      priceWrap.appendChild(eff);
    }

    right.appendChild(priceWrap);

    const safeUrl = sanitiseURL(p.url);
    if (safeUrl && !isOutOfStock) {
      const link       = document.createElement("a");
      link.href        = safeUrl;
      link.target      = "_blank";
      link.rel         = "noopener noreferrer";
      link.className   = "ps-price-link";
      link.textContent = "Buy →";
      right.appendChild(link);
    } else if (isOutOfStock) {
      const oos       = document.createElement("span");
      oos.className   = "ps-oos-label";
      oos.textContent = "Out of stock";
      right.appendChild(oos);
    }

    row.appendChild(left);
    row.appendChild(right);
    fragment.appendChild(row);
  });

  // Price range bar
  const pr = /** @type {import("./utils.js").PriceRange} */ (priceRange);
  if (pr && typeof pr.lowest === "number" && typeof pr.highest === "number") {
    const range       = document.createElement("div");
    range.className   = "ps-price-range";
    range.textContent =
      `Range: ₹${pr.lowest.toLocaleString("en-IN")} – ₹${pr.highest.toLocaleString("en-IN")}` +
      (typeof pr.median === "number"
        ? `  ·  Median: ₹${pr.median.toLocaleString("en-IN")}`
        : "");
    fragment.appendChild(range);
  }

  pricesBody.replaceChildren(fragment);
}

/** @param {import("./utils.js").ReviewData | unknown} reviews */
function renderReviews(reviews) {
  if (!reviews || typeof reviews !== "object") return;

  const r         = /** @type {import("./utils.js").ReviewData} */ (reviews);
  const sentiment = typeof r.sentiment      === "string" ? r.sentiment : "Mixed";
  const rating    = typeof r.rating_numeric === "number" ? `${r.rating_numeric}/5` : "";
  const pros      = Array.isArray(r.pros) ? r.pros.filter(x => typeof x === "string") : [];
  const cons      = Array.isArray(r.cons) ? r.cons.filter(x => typeof x === "string") : [];

  reviewsBadge.textContent = rating;
  const fragment = document.createDocumentFragment();

  // Sentiment + rating row
  const meta     = document.createElement("div");
  meta.className = "ps-review-meta";

  const sentEl       = document.createElement("span");
  sentEl.className   = `ps-sentiment ${getSentimentClass(sentiment)}`.trim();
  sentEl.textContent = sentiment;
  meta.appendChild(sentEl);

  if (rating) {
    const ratingEl       = document.createElement("span");
    ratingEl.className   = "ps-rating";
    ratingEl.textContent = `★ ${rating}`;
    meta.appendChild(ratingEl);
  }
  fragment.appendChild(meta);

  /** @param {string} labelText @param {string[]} items @param {string} chipClass */
  function appendChips(labelText, items, chipClass) {
    if (!items.length) return;
    const label       = document.createElement("div");
    label.className   = "ps-chips-label";
    label.textContent = labelText;
    fragment.appendChild(label);

    const row       = document.createElement("div");
    row.className   = "ps-chips-row";
    items.forEach((text) => {
      const chip       = document.createElement("span");
      chip.className   = `ps-chip ${chipClass}`;
      chip.textContent = `${chipClass.includes("pro") ? "✓" : "✗"} ${text}`;
      row.appendChild(chip);
    });
    fragment.appendChild(row);
  }

  appendChips("Pros", pros, "ps-chip-pro");
  appendChips("Cons", cons, "ps-chip-con");
  reviewsBody.replaceChildren(fragment);
}

/** @param {import("./utils.js").BestDeal | null | unknown} deal */
function renderBestDeal(deal) {
  if (!deal || typeof deal !== "object") {
    dealBody.textContent = "No deal information available.";
    return;
  }

  const fragment = document.createDocumentFragment();

  const storeEl       = document.createElement("div");
  storeEl.className   = "ps-deal-store";
  storeEl.textContent = typeof deal.store === "string" ? deal.store : "Best Option";
  fragment.appendChild(storeEl);

  const priceEl       = document.createElement("div");
  priceEl.className   = "ps-deal-price";
  priceEl.textContent = typeof deal.price === "string" ? deal.price : "—";
  fragment.appendChild(priceEl);

  if (typeof deal.reason === "string" && deal.reason) {
    const reasonEl       = document.createElement("div");
    reasonEl.className   = "ps-deal-reason";
    reasonEl.textContent = deal.reason;
    fragment.appendChild(reasonEl);
  }

  const safeUrl = sanitiseURL(deal.url);
  if (safeUrl) {
    const cta       = document.createElement("a");
    cta.href        = safeUrl;
    cta.target      = "_blank";
    cta.rel         = "noopener noreferrer";
    cta.className   = "ps-deal-cta";
    cta.textContent = "Get This Deal →";
    fragment.appendChild(cta);
  }

  dealBody.replaceChildren(fragment);
}

/**
 * Animate text into summaryBody character by character.
 * Returns a stop function — call it to cancel mid-animation
 * (e.g. when a new query starts before the previous one finishes).
 *
 * @param {string} text
 * @returns {() => void} stop function
 */
function typewriteSummary(text) {
  summaryBody.innerHTML = "";
  if (!text) return () => {};

  const p      = document.createElement("p");
  p.className  = "ps-summary-text";
  const cursor = document.createElement("span");
  cursor.className = "ps-cursor";

  summaryBody.appendChild(p);
  summaryBody.appendChild(cursor);

  let i        = 0;
  let stopped  = false;
  let timerId  = null;

  function type() {
    if (stopped) return;
    if (i < text.length) {
      p.textContent += text[i++]; // textContent append — safe
      timerId = setTimeout(type, TYPEWRITER_SPEED_MS);
    } else {
      cursor.remove();
      stopTypewriter = null;
    }
  }

  timerId = setTimeout(type, TYPEWRITER_SPEED_MS);

  return function stop() {
    stopped = true;
    clearTimeout(timerId);
  };
}

// ─── Event listeners ──────────────────────────────────────────────────────────
settingsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

goToSettings?.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

retryBtn.addEventListener("click", () => {
  if (currentQuery && currentApiKey) startScout(currentQuery, currentApiKey, currentContext);
});

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const val = searchInput.value.trim().slice(0, MAX_QUERY_LENGTH);
  if (val.length < MIN_QUERY_LENGTH) return;
  searchInput.value  = "";
  currentQuery   = val;
  currentContext = null; // manual search has no page context

  chrome.storage.session.set({ scoutQuery: val });
  chrome.storage.sync.get("geminiKey", ({ geminiKey }) => {
    if (typeof geminiKey !== "string" || !geminiKey) { showNoKey(); return; }
    currentApiKey = geminiKey.slice(0, MAX_KEY_LENGTH);
    startScout(currentQuery, currentApiKey, null);
  });
});

// ─── Boot ─────────────────────────────────────────────────────────────────────
init();
