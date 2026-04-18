// constants.js - Single source of truth for all shared constants
// Imported as an ES module by background.js and sidepanel.js.
// content.js (classic content script) keeps its own copy — marked with a sync comment.

/** Maximum characters allowed in a product query */
export const MAX_QUERY_LENGTH = 300;

/** Maximum characters allowed for a stored API key */
export const MAX_KEY_LENGTH = 200;

/** Minimum characters required to trigger the Scout button */
export const MIN_QUERY_LENGTH = 3;

/** Abort a Gemini fetch after this many milliseconds */
export const FETCH_TIMEOUT_MS = 30_000;

/** Milliseconds between each character in the typewriter animation */
export const TYPEWRITER_SPEED_MS = 18;

/**
 * Cosmetic status messages shown as the SSE stream accumulates characters.
 * `at` is the character-count threshold that triggers each message.
 */
/**
 * @type {Array<{at: number, text: string, state: "idle"|"active"|"done"|"error"}>}
 */
export const STATUS_MESSAGES = [
  { at: 100,  text: "Searching the web...",       state: "active" },
  { at: 400,  text: "Reading prices...",           state: "active" },
  { at: 800,  text: "Analysing reviews...",        state: "active" },
  { at: 1200, text: "Finding the best deal...",    state: "active" },
  { at: 1600, text: "Writing AI verdict...",       state: "active" },
];
