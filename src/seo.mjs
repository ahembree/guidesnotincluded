// SPDX-License-Identifier: MIT
// Search-engine policy for the archive, shared by astro.config.mjs (sitemap),
// src/routeData.ts (<head> tags) and scripts/validate_site.mjs (CI checks).
// Keys/values are page slugs relative to the site base ('' = home page).

/**
 * Archived pages that duplicate another page. They stay built and reachable,
 * but their rel=canonical points at the primary copy so search engines
 * consolidate ranking onto it, and they are left out of the sitemap.
 * @type {Record<string, string>}
 */
export const CANONICAL_OVERRIDES = {
  home: '', // the original site's /home, identical to the home page
  'copy-of-the-early-game': 'the-early-game', // draft of the published guide
  'copy-of-getting-more-water': 'getting-to-space-dlc', // draft of the published guide
};

/**
 * Pages with nothing worth indexing (empty or unfinished in the original, and
 * the 404 page). Marked `noindex, follow` and left out of the sitemap.
 * @type {string[]}
 */
export const NOINDEX = ['guides', 'copy-of-wip', '404'];

/**
 * Pages kept out of the on-site search index: `home` returned every homepage
 * hit twice, and `guides` has no content.
 * @type {string[]}
 */
export const SEARCH_EXCLUDE = ['home', 'guides'];

/** Appended to guide <title>s that don't already name the game. */
export const GAME_NAME = 'Oxygen Not Included';

/** @param {string} slug */
export const isIndexable = (slug) => !NOINDEX.includes(slug) && !(slug in CANONICAL_OVERRIDES);
