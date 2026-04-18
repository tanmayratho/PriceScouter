// background.js - Service worker: message router

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type === "SCOUT") {
    chrome.storage.session.set({ scoutQuery: msg.query }, () => {
      chrome.sidePanel.open({ tabId: sender.tab.id });
    });
  }
});

// Open side panel when extension icon is clicked
chrome.action.onClicked.addListener((tab) => {
  chrome.sidePanel.open({ tabId: tab.id });
});
