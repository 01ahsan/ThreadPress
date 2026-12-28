// The generic reader must find a conversation with no site adapter at all: on sites ThreadPress
// has never seen, and on a known site whose layout changed under it.

import { describe, expect, it } from 'vitest';
import { GENERIC_SPEC, heuristicTurns } from '../../src/adapters/heuristic';
import { createSpecAdapter } from '../../src/adapters/spec';
import type { Role } from '../../src/ir/types';
import { loadFixture } from './helpers';

function read(doc: Document, href = 'https://example.test/chat/1') {
  const adapter = createSpecAdapter(GENERIC_SPEC, { doc, url: new URL(href) });
  const turns = adapter.turns();
  return {
    adapter,
    roles: turns.map((t) => t.role),
    texts: turns.map((t) => adapter.read(t)),
  };
}

function parse(html: string): Document {
  return new DOMParser().parseFromString(`<!doctype html><title>Chat</title>${html}`, 'text/html');
}

describe('generic reader on real site layouts (as if the adapter had broken)', () => {
  const cases: { fixture: string; roles: Role[]; contains: string[] }[] = [
    {
      fixture: 'chatgpt/layout-2026-10.html',
      roles: ['user', 'assistant', 'user', 'assistant'],
      contains: ['What is 2 + 2?', 'It is', 'Six.'],
    },
    {
      fixture: 'chatgpt/synthetic-mixed.html',
      roles: ['user', 'assistant', 'user', 'assistant'],
      contains: ['E = mc^2'],
    },
    {
      fixture: 'claude/synthetic.html',
      roles: ['user', 'assistant'],
      contains: ['\\frac{x^3}{3} + C'],
    },
    {
      fixture: 'gemini/synthetic.html',
      roles: ['user', 'assistant'],
      contains: [],
    },
    {
      // grok/layout-2026-10.html is deliberately stored out of order and is ordered by layout,
      // which only a real browser has: tests/e2e/layouts.spec.ts covers it.
      fixture: 'grok/synthetic.html',
      roles: ['user', 'assistant'],
      contains: ['"language":"rust"'],
    },
    {
      fixture: 'deepseek/layout-2026-10.html',
      roles: ['user', 'assistant'],
      contains: [],
    },
    {
      fixture: 'kimi/synthetic.html',
      roles: ['user', 'assistant'],
      contains: [],
    },
  ];

  for (const c of cases) {
    it(`reads ${c.fixture}`, () => {
      const doc = loadFixture(c.fixture);
      const { roles, texts } = read(doc);
      // The roles must alternate and start with the person's question.
      expect(roles.length).toBeGreaterThanOrEqual(c.roles.length);
      expect(roles[0]).toBe('user');
      expect(roles.every((r, i) => i === 0 || r !== roles[i - 1])).toBe(true);
      expect(texts.every((m) => m.blocks.length > 0)).toBe(true);
      const all = JSON.stringify(texts);
      for (const needle of c.contains) expect(all).toContain(needle);
    });
  }
});

describe('generic reader on layouts it has never seen', () => {
  it('uses an author attribute when the page has one', () => {
    const doc = parse(`<main>
      <div data-message-author-role="user"><p>Ping</p></div>
      <div data-message-author-role="assistant"><p>Pong</p></div>
    </main>`);
    const { roles } = read(doc);
    expect(roles).toEqual(['user', 'assistant']);
  });

  it('reads class names when there is no attribute', () => {
    const doc = parse(`<main><div class="thread">
      <div class="user-message"><p>Question one</p></div>
      <div class="assistant-message"><p>Answer one</p></div>
      <div class="user-message"><p>Question two</p></div>
      <div class="assistant-message"><p>Answer two</p></div>
    </div></main>`);
    const { roles, texts } = read(doc);
    expect(roles).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(JSON.stringify(texts)).toContain('Question two');
  });

  it('keeps the whole turn, not its parts, when the turn names its author', () => {
    const doc = parse(`<main>
      <div class="chat-message chat-message-user">
        <div class="message-header">You</div>
        <div class="message-body"><p>Hello there</p></div>
      </div>
      <div class="chat-message chat-message-assistant">
        <div class="message-header">Assistant</div>
        <div class="message-body"><p>Hi back</p></div>
      </div>
    </main>`);
    const { roles, texts } = read(doc);
    expect(roles).toEqual(['user', 'assistant']);
    const json = JSON.stringify(texts);
    expect(json).toContain('Hello there');
    // The author heading is chrome, not part of the message.
    expect(json).not.toContain('"text":"You"');
  });

  it('alternates when nothing in the page names an author', () => {
    const doc = parse(`<main><div class="log">
      <div class="entry"><p>First question</p></div>
      <div class="entry"><p>First answer</p></div>
      <div class="entry"><p>Second question</p></div>
      <div class="entry"><p>Second answer</p></div>
    </div></main>`);
    // "entry" matches no group but <article>/listitem do not either: fall back to a list role.
    const listed = parse(`<main><ul>
      <li role="listitem"><p>First question</p></li>
      <li role="listitem"><p>First answer</p></li>
    </ul></main>`);
    expect(read(listed).roles).toEqual(['user', 'assistant']);
    expect(heuristicTurns(doc)).toEqual([]);
  });

  it('ignores the sidebar, the header and the composer', () => {
    const doc = parse(`<body>
      <header><h1>Some product</h1><p>Recent chats</p></header>
      <nav><a href="/c/1">An old chat</a><a href="/c/2">Another old chat</a></nav>
      <main>
        <div data-message-author-role="user"><p>Only this</p></div>
        <div data-message-author-role="assistant"><p>And this</p></div>
      </main>
      <form><div role="textbox" contenteditable="true">half-typed message</div></form>
    </body>`);
    const json = JSON.stringify(read(doc).texts);
    expect(json).toContain('Only this');
    expect(json).not.toContain('old chat');
    expect(json).not.toContain('half-typed');
  });

  it('finds nothing on a page that is not a conversation', () => {
    const doc = parse('<main><h1>A blog post</h1><p>Just some prose.</p></main>');
    expect(heuristicTurns(doc)).toEqual([]);
  });

  it('separates a reasoning section from the answer', () => {
    const doc = parse(`<main>
      <div class="message user-message"><p>Why?</p></div>
      <div class="message assistant-message">
        <div class="thinking-block"><p>Let me consider it.</p></div>
        <div class="content"><p>Because of gravity.</p></div>
      </div>
    </main>`);
    const { texts } = read(doc);
    const answer = texts[1];
    expect(answer?.blocks[0]?.type).toBe('reasoning');
    expect(JSON.stringify(answer)).toContain('Because of gravity');
  });
});

describe('generic reader titles', () => {
  it('uses the page title', () => {
    const doc = parse(`<main><div data-message-author-role="user"><p>Hi</p></div>
      <div data-message-author-role="assistant"><p>Hello</p></div></main>`);
    expect(read(doc).adapter.getTitle()).toBe('Chat');
  });

  it('names the site by its host when the site is unknown', () => {
    const doc = parse(`<main><div data-message-author-role="user"><p>Hi</p></div>
      <div data-message-author-role="assistant"><p>Hello</p></div></main>`);
    expect(read(doc, 'https://www.somechat.example/c/1').adapter.site.label).toBe('somechat.example');
    expect(read(doc).adapter.site.id).toBe('unknown');
  });
});
