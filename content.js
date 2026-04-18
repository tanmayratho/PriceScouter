// content.js - Injected on all pages: selection listener + floating button

(function () {
  let scoutBtn = null;
  let lastQuery = "";
  let lastTriggerTime = 0;
  const DEBOUNCE_MS = 500;

  function removeButton() {
    if (scoutBtn) {
      scoutBtn.remove();
      scoutBtn = null;
    }
  }

  function createButton(x, y, selectedText) {
    removeButton();

    scoutBtn = document.createElement("div");
    scoutBtn.id = "pricescout-btn";
    scoutBtn.innerHTML = `<span class="ps-icon">🔍</span><span class="ps-label">Scout it</span>`;
    scoutBtn.setAttribute("data-query", selectedText);

    // Position near cursor, keep within viewport
    const btnWidth = 120;
    const btnHeight = 36;
    let left = x + 10;
    let top = y - btnHeight - 10;

    if (left + btnWidth > window.innerWidth - 10) {
      left = window.innerWidth - btnWidth - 10;
    }
    if (top < 10) {
      top = y + 10;
    }

    scoutBtn.style.left = `${left + window.scrollX}px`;
    scoutBtn.style.top = `${top + window.scrollY}px`;

    scoutBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const query = scoutBtn.getAttribute("data-query");
      chrome.runtime.sendMessage({ type: "SCOUT", query });
      removeButton();
    });

    document.body.appendChild(scoutBtn);
  }

  document.addEventListener("mouseup", (e) => {
    // Small delay so selection is finalized
    setTimeout(() => {
      const selection = window.getSelection();
      const selectedText = selection ? selection.toString().trim() : "";

      if (!selectedText || selectedText.length < 3) {
        removeButton();
        return;
      }

      const now = Date.now();
      if (selectedText === lastQuery && now - lastTriggerTime < DEBOUNCE_MS) {
        return;
      }

      lastQuery = selectedText;
      lastTriggerTime = now;

      createButton(e.clientX, e.clientY, selectedText);
    }, 10);
  });

  document.addEventListener("mousedown", (e) => {
    if (scoutBtn && !scoutBtn.contains(e.target)) {
      removeButton();
    }
  });

  // Clean up on scroll to avoid stale position
  document.addEventListener("scroll", removeButton, { passive: true });
})();
