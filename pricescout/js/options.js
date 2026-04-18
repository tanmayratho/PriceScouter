// options.js - Reads/writes API key to chrome.storage.sync

const apiKeyInput = /** @type {HTMLInputElement}  */ (document.getElementById("apiKey"));
const saveBtn     = /** @type {HTMLButtonElement} */ (document.getElementById("saveBtn"));
const clearBtn    = /** @type {HTMLButtonElement} */ (document.getElementById("clearBtn"));
const toggleVis   = /** @type {HTMLButtonElement} */ (document.getElementById("toggleVis"));
const toast       = /** @type {HTMLElement}       */ (document.getElementById("toast"));

/** @type {ReturnType<typeof setTimeout> | null} */
let toastTimer = null;

/** @param {string} msg @param {"success"|"error"} [type] */
function showToast(msg, type = "success") {
  clearTimeout(toastTimer ?? undefined);
  toast.textContent = msg;
  toast.className   = `toast ${type}`;
  toastTimer = setTimeout(() => {
    toast.className = "toast";
  }, 3000);
}

// Load existing key on page open
chrome.storage.sync.get("geminiKey", ({ geminiKey }) => {
  if (geminiKey) {
    apiKeyInput.value = geminiKey;
  }
});

// Save key
saveBtn.addEventListener("click", () => {
  const key = apiKeyInput.value.trim();
  if (!key) {
    showToast("Please enter an API key.", "error");
    return;
  }
  if (key.length > 200) {
    showToast("Key is too long. Please paste a valid API key.", "error");
    return;
  }
  chrome.storage.sync.set({ geminiKey: key }, () => {
    showToast("✓ API key saved successfully!");
    setTimeout(() => window.close(), 1200);
  });
});

// Clear key
clearBtn.addEventListener("click", () => {
  chrome.storage.sync.remove("geminiKey", () => {
    apiKeyInput.value = "";
    showToast("API key cleared.", "success");
  });
});

// Toggle visibility
toggleVis.addEventListener("click", () => {
  const isPassword      = apiKeyInput.type === "password";
  apiKeyInput.type      = isPassword ? "text" : "password";
  toggleVis.textContent = isPassword ? "🙈" : "👁";
});

// Save on Enter
apiKeyInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveBtn.click();
});
