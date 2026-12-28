// Extension content script. It runs by itself on the sites in src/config/sites.ts, and is injected
// into any other tab when the user clicks the ThreadPress toolbar icon (see background.ts).
// Shows a small floating button on conversation pages; the toolbar icon and the keyboard
// shortcut open the same panel.
import { detect } from '../export-flow';
import { mountLauncher } from '../ui/launcher';
import { startMessageButtons } from '../ui/message-buttons';
import { mountPanel, type Mounted } from '../ui/mount';

// The toolbar icon injects this file into tabs where it may already be running. Running twice
// would mount two panels, so the first copy claims the page and later copies stop here.
const CLAIM = '__threadpressRunning';
const page = window as unknown as Record<string, boolean | undefined>;
if (!page[CLAIM]) {
  page[CLAIM] = true;
  start();
}

function start(): void {
  let panel: Mounted | null = null;
  const toggle = () => {
    if (panel) panel.toggle();
    else panel = mountPanel(document, new URL(location.href));
  };

  chrome.runtime.onMessage.addListener((message: unknown) => {
    if (message === 'threadpress:toggle') toggle();
  });

  // Chat sites are single-page apps: re-check whether a conversation is open as the user navigates.
  const launcher = mountLauncher(document, toggle);
  let lastUrl = '';
  let lastVisible = false;
  const refresh = () => {
    const url = new URL(location.href);
    const adapter = detect(document, url);
    // A page counts as a conversation when messages can be read from it, or when the site itself
    // says this is a chat page (its layout may have changed; the generic reader still tries).
    const visible = !!adapter && (adapter.count() > 0 || adapter.isConversationPage());
    if (visible !== lastVisible || url.href !== lastUrl) launcher.setVisible(visible);
    lastVisible = visible;
    lastUrl = url.href;
  };
  refresh();
  setInterval(refresh, 1500);

  // An Export icon next to each message's own Copy button.
  startMessageButtons(document, () => detect(document, new URL(location.href)), {
    onMore: () => {
      if (!panel) toggle();
      else panel.show();
    },
  });
}
