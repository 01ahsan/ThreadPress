// How each supported site lays out a conversation. Each role lists several selectors,
// newest layout first, so one renamed class rarely breaks an export.
// Last checked: 2026-10-25. When a site changes, see docs/fixing-a-site.md.

import type { SiteId } from '../config/sites';
import { stripSuffix, type SiteSpec } from './spec';

const text = (doc: Document, sel: string) => doc.querySelector(sel)?.textContent?.trim() || undefined;

/** ChatGPT's hidden turn headings, e.g. "You said:" / "ChatGPT said:". */
const TURN_LABEL = /^\s*(you said|chatgpt said|chatgpt)\s*:?\s*$/i;

/**
 * Current ChatGPT layout (checked on chatgpt.com, 2026-10-25): each question/answer exchange is
 * one "group" container holding two blocks. Each block starts with a hidden heading ("You said:"
 * / "ChatGPT said:"); the answer's block carries data-content-search-unit-key and its heading
 * data-conversation-role. A message is the block around its heading, never the shared group.
 */
function chatgptTurns(doc: Document): { el: Element; role: 'user' | 'assistant' }[] {
  const out: { el: Element; role: 'user' | 'assistant' }[] = [];
  const root = doc.querySelector('.thread-scroll-container') ?? doc.querySelector('main') ?? doc.body;
  for (const h of Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6, [data-conversation-role]'))) {
    const attr = (h.getAttribute('data-conversation-role') ?? '').toLowerCase();
    const label = h.textContent ?? '';
    const role =
      attr === 'user' || attr === 'assistant'
        ? attr
        : TURN_LABEL.test(label)
          ? /you said/i.test(label)
            ? 'user'
            : 'assistant'
          : null;
    if (!role) continue;
    const turn =
      h.closest(
        '[data-content-search-unit-key], [data-message-author-role], article, [data-testid^="conversation-turn"], [data-turn]',
      ) ?? (h.parentElement !== root ? h.parentElement : null);
    if (turn) out.push({ el: turn, role });
  }
  return out;
}

/**
 * Tuned descriptions, one per site that needs one. A site in src/config/sites.ts with no entry
 * here is read by the generic reader (src/adapters/heuristic.ts), which needs no selectors.
 */
export const SPECS: Partial<Record<SiteId, SiteSpec>> = {
  chatgpt: {
    site: 'chatgpt',
    // Older layout: role on each message. Current layout (2026): each turn is announced by a
    // hidden heading ("You said:" / "ChatGPT said:"), found by findTurns below.
    user: [
      '[data-content-search-unit-key$=":user"]',
      '[data-message-author-role="user"]',
      '[data-turn="user"]',
    ],
    assistant: [
      '[data-content-search-unit-key$=":assistant"]',
      '[data-message-author-role="assistant"]',
      '[data-turn="assistant"]',
    ],
    findTurns: chatgptTurns,
    userContent: ['[data-user-message-bubble]', '.whitespace-pre-wrap', '[data-message-author-role="user"]'],
    assistantContent: [
      '[data-markdown-text-style="assistant-message"]',
      '[class*="MarkdownRoot"]',
      '.markdown',
      '[data-message-author-role="assistant"]',
    ],
    userIsPlainText: true,
    skip: '[data-testid$="-turn-action-button"], [data-oai-writing-block-surface] > header, [data-oai-writing-block-surface] > button',
    skipIf: (el) => /^h[1-6]$/.test(el.localName) && TURN_LABEL.test(el.textContent ?? ''),
    scroller: ['.thread-scroll-container', '[data-scroll-root]'],
    key: (el) => {
      const own =
        el.getAttribute('data-content-search-unit-key') ??
        el.getAttribute('data-message-id') ??
        el.querySelector('[data-message-id]')?.getAttribute('data-message-id') ??
        el.getAttribute('data-testid');
      if (own) return own;
      // The question's block has no id of its own: use its exchange's id.
      const exchange = el.closest('[data-turn-key]')?.getAttribute('data-turn-key');
      return exchange ? `${exchange}:user` : null;
    },
    model: (el) =>
      (el.getAttribute('data-message-model-slug') ??
        el.querySelector('[data-message-model-slug]')?.getAttribute('data-message-model-slug')) ||
      undefined,
    title: (doc) => stripSuffix(doc.title, 'ChatGPT'),
    // Code blocks show the language as a small label above the code.
    codeLanguage: (pre) => {
      const t = pre.querySelector(':scope > div > div:first-child')?.textContent?.trim();
      return t && /^[\w#+.-]{1,20}$/.test(t) ? t : undefined;
    },
    isConversationPage: (url) => /\/(c|share)\/[\w-]+/.test(url.pathname),
  },

  claude: {
    site: 'claude',
    user: ['[data-testid="user-message"]'],
    assistant: [
      '[data-testid="assistant-message"]',
      '[data-cds="AssistantMessage"]',
      '.font-claude-response',
      '[data-is-streaming]',
    ],
    assistantContent: ['.standard-markdown', '.progressive-markdown', '[class*="markdown"]'],
    skip: '[data-testid="message-actions"], [data-testid="action-bar-copy"], time',
    scroller: ['[data-testid="chat-column-body"]', '[role="log"]'],
    virtualised: true,
    key: (el) => el.getAttribute('data-turn-key'),
    title: (doc) => text(doc, '[data-testid="chat-title-button"]') ?? stripSuffix(doc.title, 'Claude'),
    isConversationPage: (url) => /\/(chat|share)\/[\w-]+/.test(url.pathname),
  },

  gemini: {
    site: 'gemini',
    user: ['user-query'],
    assistant: ['model-response'],
    userContent: ['.query-text'],
    assistantContent: ['message-content .markdown', '.markdown', '.model-response-text', '.response-content'],
    reasoning: ['model-thoughts', 'thinking-overlay', '.thoughts-container'],
    skip: 'mat-icon, .response-footer, message-actions, .cdk-visually-hidden, sources-carousel-inline',
    scroller: ['infinite-scroller.chat-history', '#chat-history'],
    key: (el) => {
      const id = el.closest('.conversation-container')?.id;
      return id ? `${el.localName}:${id}` : null;
    },
    title: (doc) =>
      text(doc, '.conversation.selected .conversation-title') ??
      text(doc, '[data-test-id="conversation-title"]') ??
      stripSuffix(doc.title, 'Gemini', 'Google Gemini'),
    isConversationPage: (url) => /\/(app|gem|share)\/[\w-]+/.test(url.pathname),
  },

  grok: {
    site: 'grok',
    // 2026 (checked on grok.com, 2026-10-26): a virtual list of rows ([data-plane-row]); each row's
    // [id^="response-"] container holds the message (data-testid user-message / assistant-message)
    // and, after it, the message's toolbar. The container is the unit, so the toolbar is included.
    user: [
      '[id^="response-"]:has([data-testid="user-message"])',
      '[id^="response-"]:has(> .items-end) .message-bubble',
      '.items-end .message-bubble',
      '.relative.group.flex.flex-col.justify-center.items-end',
    ],
    assistant: [
      '[id^="response-"]:has([data-testid="assistant-message"])',
      '[id^="response-"]:has(> .items-start) .message-bubble',
      '.items-start .message-bubble',
      '.relative.group.flex.flex-col.justify-center.items-start',
    ],
    userContent: ['.response-content-markdown', '.whitespace-pre-wrap'],
    assistantContent: ['.response-content-markdown', '.markdown'],
    reasoning: ['.thinking-container'],
    // Screen-reader headings ("You", "Grok") and parts the site leaves out when copying.
    skip: '[data-no-copy="true"], .action-buttons',
    scroller: ['[data-testid="chat-transcript-scroller"]'],
    virtualised: true,
    key: (el) => el.closest('[id^="response-"]')?.id ?? null,
    title: (doc) => stripSuffix(doc.title, 'Grok'),
    isConversationPage: (url) => /\/(c|chat|share)\/[\w-]+|\/i\/grok/.test(url.pathname),
  },

  deepseek: {
    site: 'deepseek',
    // 2026 (checked on chat.deepseek.com, 2026-10-26): each message is a virtual-list row
    // ([data-virtual-list-item-key]) holding the .ds-message and, after it, an icon-only toolbar.
    user: [
      '[data-virtual-list-item-key]:has(.ds-message):not(:has(.ds-markdown))',
      '.ds-message:not(:has(.ds-markdown))',
      '._9663006 .fbb737a4',
    ],
    assistant: [
      '[data-virtual-list-item-key]:has(.ds-markdown)',
      '.ds-message:has(.ds-markdown)',
      '._43c05b5',
    ],
    userContent: ['.ds-collapsible-text', '.fbb737a4'],
    assistantContent: [
      '.ds-assistant-message-main-content',
      '.ds-markdown:not(.ds-think-content .ds-markdown)',
    ],
    reasoning: ['.ds-think-content'],
    userIsPlainText: true,
    scroller: ['.ds-virtual-list', '.ds-scroll-area'],
    virtualised: true,
    key: (el) =>
      el.closest('[data-virtual-list-item-key]')?.getAttribute('data-virtual-list-item-key') ?? null,
    title: (doc) => stripSuffix(doc.title, 'DeepSeek'),
    isConversationPage: (url) => /\/(a\/)?(chat|share)\//.test(url.pathname),
    // Toolbar buttons are icons with no labels; the first one is Copy.
    skip: '.ds-button, [role="button"]',
    toolbarAnchor: (turn) => {
      const row = turn.closest('[data-virtual-list-item-key]') ?? turn;
      return (
        Array.from(row.querySelectorAll('.ds-button[role="button"], [role="button"]')).find(
          (b) => !b.closest('.ds-message, .ds-markdown, pre, code'),
        ) ?? null
      );
    },
  },

  kimi: {
    site: 'kimi',
    user: ['.chat-content-item-user', '.segment-user', '.user-content'],
    assistant: ['.chat-content-item-assistant', '.segment-assistant', '.markdown-container'],
    userContent: ['.user-content', '.segment-content-box'],
    assistantContent: ['.markdown-container .markdown', '.markdown'],
    reasoning: ['.thinking-container', '.segment-thinking', '.think-content'],
    skip: '.segment-assistant-actions, .chat-content-item-actions, .toolcall-container',
    userIsPlainText: true,
    virtualised: true,
    title: (doc) => text(doc, '.chat-header-content') ?? stripSuffix(doc.title, 'Kimi', 'Kimi.ai'),
    isConversationPage: (url) => /\/(chat|share)\//.test(url.pathname),
  },
};
