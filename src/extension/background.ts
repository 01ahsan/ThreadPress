// Toolbar button and keyboard shortcut: show the panel on the current page.
//
// On the sites in src/config/sites.ts the content script is already running, so this just asks it
// to open. Anywhere else there is no content script, so the same file is injected into the tab the
// user is looking at. Clicking the button (or pressing the shortcut) is what grants access to that
// one tab (activeTab); ThreadPress asks for no standing permission to read any site.

const BLOCKED_TITLE = 'ThreadPress cannot run on this page. Open an AI chat and try again.';

/** Asks the content script to toggle the panel. False when no content script answered. */
async function ask(tabId: number): Promise<boolean> {
  try {
    await chrome.tabs.sendMessage(tabId, 'threadpress:toggle');
    return true;
  } catch {
    return false;
  }
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function toggle(tabId: number | undefined): Promise<void> {
  if (tabId === undefined) return;
  const clear = () => chrome.action.setBadgeText({ tabId, text: '' });
  if (await ask(tabId)) {
    await clear();
    return;
  }
  // No content script here yet: put it in this tab, then open the panel.
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  } catch {
    // Pages no extension may touch: browser settings, the extension stores, the PDF viewer.
    await chrome.action.setBadgeText({ tabId, text: '!' });
    await chrome.action.setTitle({ tabId, title: BLOCKED_TITLE });
    return;
  }
  // The script registers its listener as it starts; give it a moment to be ready.
  for (let tries = 0; tries < 20; tries++) {
    if (await ask(tabId)) {
      await clear();
      return;
    }
    await wait(50);
  }
  await chrome.action.setBadgeText({ tabId, text: '!' });
  await chrome.action.setTitle({ tabId, title: BLOCKED_TITLE });
}

chrome.action.onClicked.addListener((tab) => void toggle(tab.id));

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'toggle-panel') void toggle(tab?.id);
});
