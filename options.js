// options.js - Reads/writes API key to chrome.storage.sync

const apiKeyInput = document.getElementById("apiKey");
const saveBtn     = document.getElementById("saveBtn");
const clearBtn    = document.getElementById("clearBtn");
const toggleVis   = document.getElementById("toggleVis");
const toast       = document.getElementById("toast");

let toastTimer = null;

function showToast(msg, type = "success") {
  clearTimeout(toastTimer);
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
  if (!key.startsWith("AIza")) {
    showToast("That doesn't look like a valid Gemini API key.", "error");
    return;
  }
  chrome.storage.sync.set({ geminiKey: key }, () => {
    showToast("✓ API key saved successfully!");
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
  const isPassword = apiKeyInput.type === "password";
  apiKeyInput.type  = isPassword ? "text" : "password";
  toggleVis.textContent = isPassword ? "🙈" : "👁";
});

// Save on Enter
apiKeyInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveBtn.click();
});
