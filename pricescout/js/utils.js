// utils.js - Pure utility functions (zero DOM, zero Chrome API dependencies)
// Imported by sidepanel.js and directly tested in tests/utils.test.js

// ─── JSDoc type definitions ───────────────────────────────────────────────────

/**
 * @typedef {Object} PriceEntry
 * @property {string}  store                    - Retailer name (e.g. "Amazon")
 * @property {string}  price                    - Formatted price string (e.g. "₹23,499")
 * @property {number}  [price_numeric]          - Raw numeric price
 * @property {string}  [bank_offer]             - Bank offer description
 * @property {number}  [effective_price_numeric] - Price after bank offer
 * @property {boolean} [in_stock]               - Whether the item is in stock
 * @property {"high"|"low"} [confidence]        - "high" if live page fetched, "low" if snippet only
 * @property {string}  [url]                    - Product page URL
 */

/**
 * @typedef {Object} ReviewData
 * @property {string}   sentiment      - e.g. "Very Positive"
 * @property {number}   [rating_numeric] - e.g. 4.5
 * @property {string[]} pros
 * @property {string[]} cons
 */

/**
 * @typedef {Object} BestDeal
 * @property {string} store
 * @property {string} price
 * @property {number} [price_numeric]
 * @property {string} [url]
 * @property {string} [reason]
 */

/**
 * @typedef {Object} PriceRange
 * @property {number} lowest
 * @property {number} highest
 * @property {number} [median]
 */

/**
 * @typedef {Object} ScoutResult
 * @property {string}       [product_identified]
 * @property {PriceEntry[]} prices
 * @property {ReviewData}   reviews
 * @property {BestDeal|null} best_deal
 * @property {PriceRange}   [price_range]
 * @property {string}       summary
 * @property {string}       [error]
 * @property {string}       [message]
 * @property {string[]}     [suggestions]
 */

// ─── URL sanitisation ─────────────────────────────────────────────────────────

/**
 * Validate and return a safe absolute URL, or null.
 *
 * Blocks every non-http(s) scheme (javascript:, data:, blob:, etc.)
 * using the URL constructor as the authoritative parser — regex alone
 * is not sufficient against encoded variants.
 *
 * @param {unknown} raw
 * @returns {string | null}
 */
export function sanitiseURL(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "https://...") return null;

  try {
    const url = new URL(trimmed);
    // Strict allowlist — reject everything that isn't plain web traffic
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.href;
  } catch {
    return null;
  }
}

// ─── JSON parsing ─────────────────────────────────────────────────────────────

/**
 * Parse a Gemini response string into a ScoutResult.
 *
 * Tolerates:
 *  - Accidental markdown fences (```json … ```)
 *  - Leading/trailing prose around the JSON object
 *  - Extraneous whitespace
 *
 * Returns null rather than throwing on any parse failure.
 *
 * @param {string} text - Raw accumulated SSE text from Gemini
 * @returns {ScoutResult | null}
 */
export function tryParseJSON(text) {
  if (!text) return null;

  const cleaned = text
    .replace(/^```json\s*/im, "")
    .replace(/^```\s*/im,     "")
    .replace(/```\s*$/im,     "")
    .trim();

  const start = cleaned.indexOf("{");
  const end   = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  try {
    return /** @type {ScoutResult} */ (JSON.parse(cleaned.slice(start, end + 1)));
  } catch {
    return null;
  }
}

// ─── Sentiment ────────────────────────────────────────────────────────────────

/**
 * Map a sentiment string to its CSS modifier class.
 *
 * @param {string} sentiment
 * @returns {"negative" | "mixed" | ""}
 */
export function getSentimentClass(sentiment) {
  const s = sentiment.toLowerCase();
  if (s.includes("negative") || s.includes("poor") || s.includes("bad")) return "negative";
  if (s.includes("mixed")    || s.includes("neutral") || s.includes("average")) return "mixed";
  return "";
}

// ─── Query sanitisation ───────────────────────────────────────────────────────

/**
 * Sanitise a user query before embedding it in the Gemini prompt.
 *
 * Removes characters that could be leveraged for prompt injection:
 *  - ASCII control characters (includes \n \r \t)
 *  - Unicode line/paragraph separators (\u2028 \u2029)
 *  - Zero-width characters (\u200B–\u200F)
 *  - Bidirectional override characters (\u202A–\u202E) — text-direction attacks
 *  - Invisible formatting characters (\u2060–\u2064, \uFEFF BOM)
 *
 * @param {string} query
 * @returns {string}
 */
export function sanitiseQuery(query) {
  return query
    .replace(/[\u0000-\u001F\u007F]/g, " ")                          // ASCII controls + DEL
    .replace(/[\u2028\u2029]/g, " ")                                  // Unicode line/paragraph sep
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, "") // zero-width + bidi overrides
    .trim();
}

// ─── Typed errors ─────────────────────────────────────────────────────────────

/**
 * An error whose `.message` is safe to display directly in the UI.
 * Internal errors (network failures, unexpected exceptions) should use
 * plain `Error` and be caught separately.
 */
export class UserError extends Error {
  /** @param {string} msg */
  constructor(msg) {
    super(msg);
    this.name = "UserError";
  }
}
