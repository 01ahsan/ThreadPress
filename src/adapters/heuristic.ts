// The generic reader: finds a conversation on a page ThreadPress has never seen, and on a known
// site whose layout changed. It looks for no site's class names, only for the shapes every chat
// UI shares.
//
// It works in two ways, in order:
//   1. Blocks that name their own author. Almost every chat UI marks a turn somewhere as the
//      person's or the assistant's: data-message-author-role="user" (ChatGPT), <user-query>
//      (Gemini), data-testid="assistant-message" (Claude, Grok), class="chat-content-item-user"
//      (Kimi). The author is read from the clearest mark on the block or inside it, so a vague
//      wrapper (an id of "response-1" around the person's own question) cannot mislabel a turn.
//   2. Failing that, the repeated blocks of the thread (articles, list items, "message" or
//      "bubble" classes), with the roles taken from which side of the thread each block sits on,
//      or simply alternating from the first question.
//
// Nothing here reads outside the page's main region: no sidebar, no account menu, no composer.

import type { Role } from '../ir/types';
import type { SiteSpec } from './spec';

/** Author words, strongest first. A stronger word on a block beats a weaker one around it. */
const SIGNALS: { re: RegExp; role: Role; strength: number }[] = [
  { re: /(^|[^a-z])(user|human)([^a-z]|$)/i, role: 'user', strength: 3 },
  { re: /(^|[^a-z])(assistant|chatbot|bot|model|llm)([^a-z]|$)/i, role: 'assistant', strength: 3 },
  { re: /(^|[^a-z])(you|me|my|mine|sender|sent|outgoing)([^a-z]|$)/i, role: 'user', strength: 2 },
  {
    re: /(^|[^a-z])(ai|gpt|claude|gemini|grok|copilot|deepseek|kimi)([^a-z]|$)/i,
    role: 'assistant',
    strength: 2,
  },
  { re: /(^|[^a-z])(prompt|question|query|request)([^a-z]|$)/i, role: 'user', strength: 1 },
  {
    re: /(^|[^a-z])(response|answer|reply|completion|incoming|received)([^a-z]|$)/i,
    role: 'assistant',
    strength: 1,
  },
];

/** A turn heading some sites render for screen readers only, e.g. "You said:" / "ChatGPT said:". */
const USER_LABEL = /^\s*(you|user|me)\b.{0,12}$/i;
const ASSISTANT_LABEL =
  /^\s*(assistant|chatgpt|claude|gemini|grok|copilot|deepseek|kimi|perplexity|mistral|qwen|bot|ai)\b.{0,12}$/i;

/** Blocks that are part of the furniture around a message, never the message. */
const CHROME_RE =
  /(^|[^a-z])(action|actions|toolbar|menu|button|copy|share|like|dislike|vote|rate|feedback|avatar|icon|timestamp|time-?stamp|skeleton|placeholder|spinner|loading|scroll|composer|input|editor|footer|header-bar|branding)([^a-z]|$)/i;

/** Repeated blocks of a thread, for pages where nothing names an author. Most specific first. */
const SHAPE_GROUPS: string[][] = [
  ['[data-message-id]', '[data-msg-id]', '[data-message-index]', '[data-turn-id]'],
  [
    '[class*="chat-turn"]',
    '[class*="conversation-turn"]',
    '[class*="message-row"]',
    '[class*="message-item"]',
  ],
  ['[class*="message"]', '[class*="msg-"]'],
  ['[class*="bubble"]'],
  ['article'],
  ['[role="listitem"]'],
];

/** Page furniture that is never part of a conversation. */
const OUTSIDE =
  'header, nav, aside, footer, form, [role="navigation"], [role="banner"], [role="complementary"], [role="search"], [role="toolbar"], [role="dialog"], [role="menu"], [role="menubar"], [role="tablist"], threadpress-panel, threadpress-launcher, threadpress-msg';
const COMPOSER = '[contenteditable="true"], [contenteditable=""], [role="textbox"], textarea, input';

/**
 * A safety valve only: a page with more elements than this is not scanned further. It is set far
 * above the longest chat anyone exports, because cutting a conversation short is worse than being
 * slow. What keeps the scan quick is that every step below walks the page a fixed number of
 * times; nothing compares blocks against each other pairwise.
 */
const SCAN_LIMIT = 200_000;

/** The region a conversation lives in, narrowest first. */
function conversationRoot(doc: Document): Element {
  for (const sel of ['[role="log"]', 'main', '[role="main"]', '#__next', '#root']) {
    const el = doc.querySelector(sel);
    if (el && (el.textContent ?? '').trim().length > 20) return el;
  }
  return doc.body ?? doc.documentElement;
}

/** Everything about an element that could name its author (attribute names included). */
function signature(el: Element): string {
  const parts = [el.localName];
  for (const a of Array.from(el.attributes)) {
    if (a.name === 'class' || a.name === 'id' || a.name === 'aria-label' || a.name.startsWith('data-'))
      parts.push(`${a.name} ${a.value}`);
  }
  return parts.join(' ');
}

interface Signal {
  role: Role;
  strength: number;
}

/** What an element says about its own author, or null when it says nothing. */
function signalOf(el: Element, cache: Map<Element, Signal | null>): Signal | null {
  const hit = cache.get(el);
  if (hit !== undefined) return hit;
  const sig = signature(el);
  let best: Signal | null = null;
  let tied = false;
  for (const { re, role, strength } of SIGNALS) {
    if (!re.test(sig)) continue;
    if (!best || strength > best.strength) {
      best = { role, strength };
      tied = false;
    } else if (strength === best.strength && role !== best.role) {
      tied = true;
    }
  }
  // "user" and "assistant" both in the same block's markup: it names a pair, not one author.
  const out = best && !tied ? best : null;
  cache.set(el, out);
  return out;
}

function isChrome(el: Element): boolean {
  return CHROME_RE.test(signature(el));
}

/**
 * `composers` are the page's text boxes, found once: a block holding one is the message box, not a
 * message. (Searching each block's own subtree instead would read the whole page once per block.)
 */
function plausible(el: Element, root: Element, composers: Element[]): boolean {
  if (!root.contains(el) || el === root) return false;
  if (el.closest(OUTSIDE)) return false;
  if (el.matches(COMPOSER)) return false;
  if (composers.some((c) => el.contains(c))) return false;
  if (isChrome(el)) return false;
  return (el.textContent ?? '').trim().length > 0 || !!el.querySelector('img');
}

/** The marked blocks directly inside `el`: those with no other marked block between them and it. */
function innerMost(el: Element, marked: Set<Element>): Element[] {
  const out: Element[] = [];
  const walk = (parent: Element) => {
    for (const child of Array.from(parent.children)) {
      if (marked.has(child)) out.push(child);
      else walk(child);
    }
  };
  walk(el);
  return out;
}

/**
 * The author of a turn: the clearest author word on the block itself or anywhere inside it.
 * A weak word on the block (an id of "response-7" around the person's question) loses to the
 * explicit mark inside it (data-testid="user-message").
 */
function roleOfTurn(el: Element, cache: Map<Element, Signal | null>, marked?: Set<Element>): Role | null {
  let best = signalOf(el, cache);
  let tied = false;
  const consider = (s: Signal | null) => {
    if (!s) return;
    if (!best || s.strength > best.strength) {
      best = s;
      tied = false;
    } else if (s.strength === best.strength && s.role !== best.role) {
      tied = true;
    }
  };
  // The marked blocks inside this one, which is where a clearer mark would be. Without a marked
  // set (the thread-shape path below) the block's own markup is all there is.
  if (marked) for (const d of innerMost(el, marked)) consider(signalOf(d, cache));
  if (best && !tied) return best.role;
  // Nothing in the markup: a heading the site renders for screen readers may still say.
  for (const h of Array.from(el.querySelectorAll('h1, h2, h3, h4, h5, h6, [class*="sr-only"]')).slice(0, 8)) {
    const t = (h.textContent ?? '').trim();
    if (USER_LABEL.test(t)) return 'user';
    if (ASSISTANT_LABEL.test(t)) return 'assistant';
  }
  return null;
}

/**
 * Turns found from blocks that name their own author. A block holding turns of both authors is a
 * container, not a turn, so the search goes on inside it.
 */
function labelledTurns(root: Element, cache: Map<Element, Signal | null>): { el: Element; role: Role }[] {
  const composers = Array.from(root.querySelectorAll(COMPOSER));
  const all = root.getElementsByTagName('*');
  const marked = new Set<Element>();
  for (let i = 0; i < all.length && i < SCAN_LIMIT; i++) {
    const el = all[i] as Element;
    if (signalOf(el, cache) && plausible(el, root, composers)) marked.add(el);
  }
  if (!marked.size) return [];
  const out: { el: Element; role: Role }[] = [];
  const take = (els: Element[], depth: number) => {
    for (const el of els) {
      const inside = innerMost(el, marked);
      const roles = new Set(inside.map((i) => roleOfTurn(i, cache, marked)).filter(Boolean));
      // Both authors inside: this is a stretch of the thread, not one turn.
      if (depth < 6 && inside.length > 1 && roles.size > 1) {
        take(inside, depth + 1);
        continue;
      }
      const role = roleOfTurn(el, cache, marked);
      if (role) out.push({ el, role });
    }
  };
  take(
    Array.from(marked).filter((el) => {
      for (let p = el.parentElement; p; p = p.parentElement) if (marked.has(p)) return false;
      return true;
    }),
    0,
  );
  return out;
}

/** Turns found from the repeated blocks of a thread, when nothing in the page names an author. */
function shapedTurns(root: Element): Element[] {
  const composers = Array.from(root.querySelectorAll(COMPOSER));
  for (const group of SHAPE_GROUPS) {
    const found = new Set<Element>();
    for (const sel of group) {
      let els: Element[];
      try {
        els = Array.from(root.querySelectorAll(sel));
      } catch {
        continue;
      }
      for (const el of els) if (plausible(el, root, composers)) found.add(el);
    }
    if (found.size < 2) continue;
    // Keep the innermost of nested matches: an outer one is the list, not a turn.
    const turns = inDocumentOrder(root, found).filter((el) => !innerMost(el, found).length);
    if (turns.length >= 2) return turns;
  }
  return [];
}

/**
 * Roles from which side of the thread each block sits on (the person's turns are usually to the
 * right). Returns null unless both sides are used, so a single-column thread is never split.
 */
function bySide(els: Element[]): Role[] | null {
  const boxes = els.map((el) => el.getBoundingClientRect());
  if (boxes.some((b) => b.width === 0)) return null;
  const left = Math.min(...boxes.map((b) => b.left));
  const right = Math.max(...boxes.map((b) => b.right));
  const width = right - left;
  if (width < 80) return null;
  const roles = boxes.map((b): Role =>
    b.left - left > right - b.right + width * 0.1 ? 'user' : 'assistant',
  );
  return roles.includes('user') && roles.includes('assistant') ? roles : null;
}

/**
 * Puts a set of elements into the order they appear in the page, by walking the page once.
 * (Sorting with compareDocumentPosition compares pairs, which on a long chat costs far more.)
 */
function inDocumentOrder(root: Element, found: Set<Element>): Element[] {
  const out: Element[] = [];
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length && i < SCAN_LIMIT; i++) {
    const el = all[i] as Element;
    if (found.has(el)) out.push(el);
  }
  return out;
}

/** Finds the turns of a conversation on any page. Returns an empty list when there is none. */
export function heuristicTurns(doc: Document): { el: Element; role: Role }[] {
  const root = conversationRoot(doc);
  const cache = new Map<Element, Signal | null>();
  // Both searches below return their blocks in the order the page holds them, which is the order
  // they are read in. Where a site positions rows by coordinates instead (Grok), the adapter in
  // spec.ts puts them in the order they appear on screen.
  const labelled = labelledTurns(root, cache);
  if (labelled.length >= 2) {
    const turns = labelled;
    // Every turn the same author means the marks were not really author marks (Grok's older
    // layout numbers every row "response-N"). The blocks are right, so keep them and tell the
    // authors apart by which side of the thread they sit on, or simply by taking turns.
    if (new Set(turns.map((t) => t.role)).size > 1) return turns;
    const sided = bySide(turns.map((t) => t.el));
    return turns.map((t, i) => ({ el: t.el, role: sided?.[i] ?? (i % 2 === 0 ? 'user' : 'assistant') }));
  }
  const shaped = shapedTurns(root);
  if (shaped.length >= 2) {
    const sided = bySide(shaped);
    return shaped.map((el, i) => ({
      el,
      role: roleOfTurn(el, cache) ?? sided?.[i] ?? (i % 2 === 0 ? 'user' : 'assistant'),
    }));
  }
  return labelled;
}

/**
 * The site description used when no tuned adapter fits. It carries no site-specific selector:
 * every rule below describes chat UIs in general.
 */
export const GENERIC_SPEC: SiteSpec = {
  user: [],
  assistant: [],
  findTurns: heuristicTurns,
  reasoning: [
    '[class*="thinking"]',
    '[class*="reasoning"]',
    '[class*="thought"]',
    '[data-testid*="thinking"]',
    '[data-testid*="reasoning"]',
  ],
  skip: [
    '[class*="toolbar"]',
    '[class*="action-bar"]',
    '[class*="actionbar"]',
    '[class*="-actions"]',
    '[class*="avatar"]',
    '[class*="timestamp"]',
    '[class*="feedback"]',
    '[data-testid*="action"]',
    '[data-testid*="copy"]',
    '[role="toolbar"]',
    '[role="menu"]',
    '.sr-only',
  ].join(', '),
  // Author headings the site renders only for screen readers are not part of the message.
  skipIf: (el) => {
    if (!/^(h[1-6]|span|div|p)$/.test(el.localName)) return false;
    const t = (el.textContent ?? '').trim();
    if (!t || t.length > 24) return false;
    return USER_LABEL.test(t) || ASSISTANT_LABEL.test(t);
  },
  scroller: ['[role="log"]', '[class*="scroll"]', 'main'],
  // Unknown sites are assumed to drop off-screen messages, so the whole chat is read while scrolling.
  virtualised: true,
  key: (el) =>
    el.getAttribute('data-message-id') ??
    el.getAttribute('data-msg-id') ??
    el.getAttribute('data-turn-key') ??
    el.getAttribute('data-id') ??
    el.id ??
    null,
  title: (doc) => doc.title.replace(/\s+/g, ' ').trim() || undefined,
};
