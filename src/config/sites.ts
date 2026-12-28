// Single source of truth for every chat site ThreadPress runs on by itself.
// Verified 2026-12-28. When a site moves, change it here and nowhere else.
//
// A site is listed here only so the content script is injected automatically and the floating
// button appears without being asked for. Sites that are not listed still work: clicking the
// ThreadPress toolbar icon injects the same code into the current tab (activeTab), and the
// generic reader in src/adapters/heuristic.ts finds the conversation without a site adapter.

export type SiteId =
  | 'chatgpt'
  | 'claude'
  | 'gemini'
  | 'grok'
  | 'deepseek'
  | 'kimi'
  | 'perplexity'
  | 'copilot'
  | 'mistral'
  | 'qwen'
  | 'zai'
  | 'metaai'
  | 'poe'
  | 'you'
  | 'huggingface'
  | 'openrouter'
  | 'lmarena'
  | 't3chat'
  | 'duck'
  | 'phind';

export interface SiteConfig {
  /** 'unknown' is the generic reader on a site with no adapter of its own. */
  id: SiteId | 'unknown';
  /** Human-readable name, used only in export metadata (never in the product name). */
  label: string;
  /** Exact hostnames the site is served from. */
  hosts: string[];
  /** Optional path prefix when the chat lives under a larger site (Grok on x.com). */
  pathPrefix?: Partial<Record<string, string>>;
  /** Hosts serving images in chats; used only when the user opts into embedding images. */
  imageHosts?: string[];
}

/** A site with a tuned adapter in src/adapters/sites.ts. */
export type KnownSite = SiteConfig & { id: SiteId };

export const SITES: readonly KnownSite[] = [
  {
    id: 'chatgpt',
    label: 'ChatGPT',
    hosts: ['chatgpt.com', 'chat.openai.com'],
    imageHosts: [
      'files.oaiusercontent.com',
      'files09.oaiusercontent.com',
      'sdmntprwestus.oaiusercontent.com',
    ],
  },
  {
    id: 'claude',
    label: 'Claude',
    hosts: ['claude.ai'],
    imageHosts: ['claude.ai'],
  },
  {
    id: 'gemini',
    label: 'Gemini',
    hosts: ['gemini.google.com'],
    imageHosts: ['lh3.googleusercontent.com'],
  },
  {
    id: 'grok',
    label: 'Grok',
    hosts: ['grok.com', 'x.com'],
    pathPrefix: { 'x.com': '/i/grok' },
    imageHosts: ['assets.grok.com', 'pbs.twimg.com'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    hosts: ['chat.deepseek.com'],
    imageHosts: ['chat.deepseek.com'],
  },
  {
    id: 'kimi',
    label: 'Kimi',
    hosts: ['www.kimi.com', 'kimi.com', 'kimi.moonshot.cn'],
    imageHosts: ['www.kimi.com', 'kimi.moonshot.cn'],
  },
  // Read by the generic reader (no tuned adapter): listed so the button appears by itself.
  { id: 'perplexity', label: 'Perplexity', hosts: ['www.perplexity.ai', 'perplexity.ai'] },
  {
    id: 'copilot',
    label: 'Copilot',
    hosts: ['copilot.microsoft.com', 'github.com'],
    pathPrefix: { 'github.com': '/copilot' },
  },
  { id: 'mistral', label: 'Le Chat', hosts: ['chat.mistral.ai'] },
  { id: 'qwen', label: 'Qwen', hosts: ['chat.qwen.ai', 'chat.qwenlm.ai'] },
  { id: 'zai', label: 'Z.ai', hosts: ['chat.z.ai'] },
  { id: 'metaai', label: 'Meta AI', hosts: ['www.meta.ai', 'meta.ai'] },
  { id: 'poe', label: 'Poe', hosts: ['poe.com'] },
  { id: 'you', label: 'You.com', hosts: ['you.com'] },
  {
    id: 'huggingface',
    label: 'HuggingChat',
    hosts: ['huggingface.co'],
    pathPrefix: { 'huggingface.co': '/chat' },
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    hosts: ['openrouter.ai'],
    pathPrefix: { 'openrouter.ai': '/chat' },
  },
  { id: 'lmarena', label: 'LMArena', hosts: ['lmarena.ai'] },
  { id: 't3chat', label: 'T3 Chat', hosts: ['t3.chat'] },
  { id: 'duck', label: 'Duck.ai', hosts: ['duck.ai'] },
  { id: 'phind', label: 'Phind', hosts: ['www.phind.com'] },
];

/** Where users report a broken site. Opened only when the user clicks the link. */
export const ISSUES_URL = 'https://github.com/01ahsan/ThreadPress/issues/new';

export function siteForUrl(url: URL): KnownSite | undefined {
  return SITES.find((site) => {
    if (!site.hosts.includes(url.hostname)) return false;
    const prefix = site.pathPrefix?.[url.hostname];
    return !prefix || url.pathname.startsWith(prefix);
  });
}

export function siteById(id: SiteId): KnownSite {
  const site = SITES.find((s) => s.id === id);
  if (!site) throw new Error(`Unknown site: ${id}`);
  return site;
}

/** The site shape used when nothing is known about the page: the host stands in for a name. */
export function unknownSite(url: URL): SiteConfig {
  return { id: 'unknown', label: url.hostname.replace(/^www\./, ''), hosts: [url.hostname] };
}
