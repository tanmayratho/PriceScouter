// background.js - Service worker: message router
import { MAX_QUERY_LENGTH, MIN_QUERY_LENGTH } from "./constants.js";

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type !== "SCOUT") return;

  // Only accept messages from content scripts running inside a real tab.
  // sender.tab is absent for messages from extension pages or other extensions.
  if (!sender.tab?.id) return;

  // Validate query type and bounds before touching storage
  if (typeof msg.query !== "string") return;
  const query = msg.query.trim().slice(0, MAX_QUERY_LENGTH);
  if (query.length < MIN_QUERY_LENGTH) return;

  const context = {
    pageTitle:     typeof msg.pageTitle     === "string" ? msg.pageTitle     : "",
    pageUrl:       typeof msg.pageUrl       === "string" ? msg.pageUrl       : "",
    productSchema: typeof msg.productSchema === "string" ? msg.productSchema : null,
  };

  chrome.storage.session.set({ scoutQuery: query, scoutContext: context }, () => {
    chrome.sidePanel.open({ tabId: sender.tab.id });
  });
});

// Open side panel when the toolbar icon is clicked
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});
