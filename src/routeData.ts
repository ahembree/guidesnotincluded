// SPDX-License-Identifier: MIT
// Starlight route middleware: adjusts the <head> tags Starlight generates
// (title, canonical, og:url) and adds the robots directive. The extra social
// and JSON-LD tags live in src/components/Head.astro.
import { defineRouteMiddleware } from '@astrojs/starlight/route-data';
import { CANONICAL_OVERRIDES, GAME_NAME, NOINDEX, SEARCH_EXCLUDE } from './seo.mjs';

const SITE_NAME = 'Guides Not Included';

export const onRequest = defineRouteMiddleware((context) => {
  const route = context.locals.starlightRoute;
  const { head, id } = route;
  const title = route.entry.data.title;

  if (SEARCH_EXCLUDE.includes(id)) route.entry.data.pagefind = false;

  // Most guide titles ("Liquid lock", "SPOM, 1kg/s") never name the game, so
  // searches for "oxygen not included <topic>" had nothing to match in <title>.
  const titleTag = head.find((t) => t.tag === 'title');
  if (titleTag && id !== '404' && !title.toLowerCase().includes(GAME_NAME.toLowerCase())) {
    titleTag.content = `${title} – ${GAME_NAME} | ${SITE_NAME}`;
  }

  // Duplicate pages point their canonical (and og:url) at the primary copy.
  if (id in CANONICAL_OVERRIDES && context.site) {
    const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');
    const target = CANONICAL_OVERRIDES[id];
    const href = new URL(base + (target ? `${target}/` : ''), context.site).href;
    for (const t of head) {
      if (t.tag === 'link' && t.attrs?.rel === 'canonical') t.attrs.href = href;
      if (t.tag === 'meta' && t.attrs?.property === 'og:url') t.attrs.content = href;
    }
  }

  head.push({
    tag: 'meta',
    attrs: {
      name: 'robots',
      content: NOINDEX.includes(id)
        ? 'noindex, follow'
        : 'index, follow, max-image-preview:large, max-snippet:-1',
    },
  });
});
