// content.js - Injected on all pages: selection listener + floating button
//
// esbuild bundles this as IIFE format, so:
// - Imports below are resolved and inlined at build time (no runtime module loader)
// - The duplicate MAX_QUERY_LENGTH constant that previously lived here is gone
// - The manual IIFE wrapper is removed — esbuild adds its own

import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH } from "./constants.js";

const DEBOUNCE_MS = 500;

// Common UI phrases that are never products — exact lowercase match
const UI_PHRASE_BLOCKLIST = new Set([
  "buy now", "add to cart", "click here", "read more", "learn more",
  "sign up", "log in", "sign in", "get started", "view all", "see more",
  "shop now", "order now", "free trial", "download now", "subscribe now",
  "out of stock", "in stock", "add to wishlist", "compare", "share",
]);

/**
 * Returns true if the selected text is likely a product, brand, or model name.
 * Used to gate the Scout button — avoids showing it on random sentence selections.
 *
 * Positive signals (show button):
 *   - Contains digits         → model numbers: "WH-1000XM5", "RTX 4090", "iPhone 15"
 *   - Contains a hyphen       → model pattern: "WH-1000XM5", "AirPods Pro 2nd-gen"
 *   - Mixed/upper case        → brand names: "MacBook", "PlayStation", "OnePlus"
 *   - Short phrase (≤4 words) → likely a name not a sentence
 *
 * Negative signals (hide button):
 *   - All lowercase           → common prose, not a product name
 *   - Too many words (>6)     → sentence fragment
 *   - Ends with punctuation   → end of a sentence
 *   - Matches UI blocklist    → "Buy Now", "Add to Cart", etc.
 *
 * @param {string} text - Already trimmed, length-capped selection
 * @returns {boolean}
 */
function looksLikeProduct(text) {
  // Strip trailing punctuation — product titles on Amazon/Flipkart often end
  // with a colon or period that shouldn't disqualify the selection.
  const cleaned = text.replace(/[.!?,;:]+$/, "").trim();
  const words   = cleaned.split(/\s+/);

  // Length guards
  if (cleaned.length < MIN_QUERY_LENGTH) return false;
  if (cleaned.length > 300)              return false; // hard cap — full MAX_QUERY_LENGTH
  if (words.length > 20)                 return false; // block wall-of-text paragraph selections

  // Blocklist check (case-insensitive)
  if (UI_PHRASE_BLOCKLIST.has(cleaned.toLowerCase())) return false;

  // Strong positive: contains a digit (model numbers, versions, years with context)
  if (/\d/.test(cleaned)) return true;

  // Strong positive: hyphen between alphanumerics (model number pattern)
  if (/[A-Za-z0-9]-[A-Za-z0-9]/.test(cleaned)) return true;

  // Strong positive: has an uppercase letter after the first character (CamelCase / brand)
  if (/[A-Z]/.test(cleaned.slice(1))) return true;

  // Weak positive: phrase starting with a capital — brand/product name heuristic
  // e.g. "Nike Air Max", "Fastrack Streetwear Quartz Analog Grey Dial Watch"
  if (/^[A-Z]/.test(cleaned)) return true;

  // Everything else (plain lowercase, long sentences) → don't show button
  return false;
}

/** @type {HTMLDivElement | null} */
let scoutBtn        = null;
let lastQuery       = "";
let lastTriggerTime = 0;

function removeButton() {
  if (scoutBtn) {
    scoutBtn.remove();
    scoutBtn = null;
  }
}

/** @param {number} x @param {number} y @param {string} selectedText */
function createButton(x, y, selectedText) {
  removeButton();

  scoutBtn    = document.createElement("div");
  scoutBtn.id = "pricescout-btn";

  const icon       = document.createElement("span");
  icon.className   = "ps-icon";
  icon.textContent = "🔍";

  const label       = document.createElement("span");
  label.className   = "ps-label";
  label.textContent = "Scout it";

  scoutBtn.appendChild(icon);
  scoutBtn.appendChild(label);

  // Position near cursor, clamped to viewport
  const btnWidth  = 120;
  const btnHeight = 36;
  let left = x + 10;
  let top  = y - btnHeight - 10;

  if (left + btnWidth > window.innerWidth - 10) left = window.innerWidth - btnWidth - 10;
  if (top < 10) top = y + 10;

  scoutBtn.style.left = `${left + window.scrollX}px`;
  scoutBtn.style.top  = `${top  + window.scrollY}px`;

  // Query lives in closure — never written to a DOM attribute
  scoutBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    // Collect page context to help the LLM identify the exact product variant
    let productSchema = null;
    try {
      const schemaEl = document.querySelector('script[type="application/ld+json"]');
      if (schemaEl) productSchema = schemaEl.textContent?.slice(0, 1000) ?? null;
    } catch { /* ignore */ }

    try {
      chrome.runtime.sendMessage({
        type:          "SCOUT",
        query:         selectedText,
        pageTitle:     document.title.slice(0, 200),
        pageUrl:       window.location.href.slice(0, 500),
        productSchema,
      });
    } catch {
      // Extension context gone — silently ignore
    }
    removeButton();
  });

  document.body.appendChild(scoutBtn);
}

document.addEventListener("mouseup", (e) => {
  // Small delay lets the browser finalise the selection range
  setTimeout(() => {
    const selection    = window.getSelection();
    const selectedText = selection ? selection.toString().trim() : "";

    if (selectedText.length < MIN_QUERY_LENGTH || !looksLikeProduct(selectedText)) {
      removeButton();
      return;
    }

    const query = selectedText.slice(0, MAX_QUERY_LENGTH);
    const now   = Date.now();

    if (query === lastQuery && now - lastTriggerTime < DEBOUNCE_MS) return;

    lastQuery       = query;
    lastTriggerTime = now;
    createButton(e.clientX, e.clientY, query);
  }, 10);
});

document.addEventListener("mousedown", (e) => {
  if (scoutBtn && !scoutBtn.contains(/** @type {Node} */ (e.target))) removeButton();
});

document.addEventListener("scroll", removeButton, { passive: true });
