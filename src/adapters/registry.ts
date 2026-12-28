import { siteForUrl, ISSUES_URL, type SiteId } from '../config/sites';
import { VERSION } from '../version';
import { GENERIC_SPEC } from './heuristic';
import { SPECS } from './sites';
import { createSpecAdapter } from './spec';
import type { Adapter, AdapterContext } from './types';

/**
 * The reader for the current page:
 *   1. the site's own adapter, when it finds messages;
 *   2. otherwise the generic reader (a layout that changed, or a site with no adapter), keeping
 *      the site's name in the export when the site is a known one;
 *   3. null when the page holds no conversation at all.
 */
export function adapterFor(ctx: AdapterContext): Adapter | null {
  const site = siteForUrl(ctx.url);
  const spec = site ? SPECS[site.id] : undefined;
  const tuned = spec ? createSpecAdapter(spec, ctx) : null;
  if (tuned && tuned.count() > 0) return tuned;
  const generic = createSpecAdapter(GENERIC_SPEC, ctx, site);
  if (generic.count() > 0) return generic;
  return tuned;
}

export function adapterForSite(id: SiteId, ctx: AdapterContext): Adapter {
  const spec = SPECS[id];
  return spec ? createSpecAdapter(spec, ctx) : createSpecAdapter(GENERIC_SPEC, ctx);
}

/**
 * Opens the "A site doesn't export correctly" issue form, prefilled with only the site, a page
 * shape with conversation IDs removed, and the ThreadPress version. Nothing is sent automatically.
 */
export function brokenSiteIssueUrl(url: URL, siteLabel: string): string {
  const pathShape = url.pathname.replace(/[0-9a-f-]{8,}|[A-Za-z0-9_-]{16,}/g, ':id');
  const q = new URLSearchParams({
    template: 'site-broken.yml',
    title: `Layout changed: ${siteLabel}`,
    // Field ids from .github/ISSUE_TEMPLATE/site-broken.yml.
    what: `ThreadPress could not find the messages on ${url.hostname} (page shape ${pathShape}).`,
    version: VERSION,
  });
  return `${ISSUES_URL}?${q.toString()}`;
}
