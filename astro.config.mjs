// SPDX-License-Identifier: MIT
// @ts-check
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, passthroughImageService } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import starlight from '@astrojs/starlight';
import { isIndexable } from './src/seo.mjs';

// Deployed as a GitHub project page, so the site lives under a /base/ subpath.
const SITE = 'https://ahembree.github.io';
const BASE = '/guidesnotincluded';

// The crawler writes cross-page links as relative `.md` paths (e.g.
// `pipes-and-pumps.md`), which are convenient for editing/GitHub but which
// Starlight does not resolve in page bodies. Rewrite them to real routed URLs
// at build time so the prose links work without altering the content.
function remarkRelativeMdLinks() {
  return (/** @type {any} */ tree, /** @type {any} */ file) => {
    // Slugs are relative to the archive folder (its name is stripped by the
    // loader's generateId), so resolve relative `.md` links against the same root.
    const docsRoot = path.resolve(
      file.cwd ?? process.cwd(),
      'src/content/docs/guidesnotincluded_archive'
    );
    const fileDir = file.path ? path.dirname(file.path) : docsRoot;
    const rewrite = (/** @type {string} */ url) => {
      // Leave external, protocol-relative, root-absolute, and pure-anchor links.
      if (/^([a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(url)) return url;
      const m = url.match(/^(.*?)\.md(#.*)?$/i);
      if (!m) return url;
      const hash = m[2] ?? '';
      const absNoExt = path.resolve(fileDir, m[1]);
      let slug = path.relative(docsRoot, absNoExt).split(path.sep).join('/');
      if (slug === 'index' || slug === '') return `${BASE}/${hash}`;
      if (slug.endsWith('/index')) slug = slug.slice(0, -'/index'.length);
      return `${BASE}/${slug}/${hash}`;
    };
    const visit = (/** @type {any} */ node) => {
      if ((node.type === 'link' || node.type === 'definition') && typeof node.url === 'string') {
        node.url = rewrite(node.url);
      }
      if (Array.isArray(node.children)) node.children.forEach(visit);
    };
    visit(tree);
  };
}

// Sitemap <lastmod>: each page's Wayback capture date (`archived` front matter),
// the only date the archive knows. Keyed by slug ('' = home page).
const ARCHIVE_DIR = 'src/content/docs/guidesnotincluded_archive';
const lastmod = Object.fromEntries(
  readdirSync(ARCHIVE_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const m = readFileSync(path.join(ARCHIVE_DIR, f), 'utf8').match(/^archived:\s*(\d{4}-\d{2}-\d{2})/m);
      return [f === 'index.md' ? '' : f.slice(0, -3), m?.[1]];
    })
);
const slugOf = (/** @type {string} */ url) =>
  new URL(url).pathname.slice(BASE.length).replace(/^\/|\/$/g, '');

// The crawler could only recover each image's upload filename as its alt text
// ("ONI_SPOM_small__gasses.png"). Screen readers spell that out character by
// character, so turn it into words at build time ("ONI SPOM small gasses").
// Real alt text and empty (decorative) alts are left alone.
function remarkReadableImageAlt() {
  const visit = (/** @type {any} */ node) => {
    if (node.type === 'image' && typeof node.alt === 'string') {
      const m = node.alt.match(/^(.*)\.(png|jpe?g|gif|webp|avif|svg)$/i);
      if (m) node.alt = m[1].replace(/[_\-\s]+/g, ' ').trim();
    }
    if (Array.isArray(node.children)) node.children.forEach(visit);
  };
  return (/** @type {any} */ tree) => visit(tree);
}

export default defineConfig({
  site: SITE,
  base: BASE,
  // The archive's images are already web-optimised AVIF from the original Wix
  // site; serve them as-is instead of re-encoding ~460 files on every build.
  image: { service: passthroughImageService() },
  // Astro 6.4+ takes extra remark/rehype plugins under `processor`. `unified()`
  // from @astrojs/markdown-remark keeps the default pipeline (GFM, Smartypants)
  // and Starlight's own markdown plugins, adding ours on top.
  markdown: { processor: unified({ remarkPlugins: [remarkRelativeMdLinks, remarkReadableImageAlt] }) },
  integrations: [
    // Listed explicitly (Starlight then skips its built-in one) so the sitemap
    // can leave out noindex/duplicate pages (src/seo.mjs) and carry <lastmod>.
    sitemap({
      filter: (page) => isIndexable(slugOf(page)),
      serialize: (item) => {
        const date = lastmod[slugOf(item.url)];
        return date ? { ...item, lastmod: date } : item;
      },
    }),
    starlight({
      title: 'Guides Not Included',
      description:
        'An archived copy of guidesnotincluded.com — Oxygen Not Included builds, ' +
        'guides, and resources. Restored from the Internet Archive.',
      // Shows when each page's file was last changed in this repository (from git
      // history, so CI must check out with full history: fetch-depth 0). Labelled
      // "Last edited in this archive" in src/content/i18n/en.json so it isn't
      // mistaken for the author's own edit date.
      lastUpdated: true,
      // "Edit page" link on every page, opening that page's Markdown file in
      // GitHub's editor (which forks + opens a pull request for non-collaborators).
      editLink: { baseUrl: 'https://github.com/ahembree/guidesnotincluded/edit/main/' },
      pagination: false,
      // The custom 404 page is src/pages/404.astro (uses <StarlightPage>).
      disable404Route: true,
      customCss: ['./src/styles/custom.css'],
      // Per-route <head> tweaks for search engines (title, canonical, robots).
      routeMiddleware: './src/routeData.ts',
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/ahembree/guidesnotincluded',
        },
      ],
      // Restore the per-page social/JSON-LD meta (was overrides/main.html) and
      // the site-wide CC BY-NC-SA / Klei copyright line (was mkdocs `copyright`).
      components: {
        Head: './src/components/Head.astro',
        Footer: './src/components/Footer.astro',
      },
      // Mirrors the hand-curated MkDocs `nav:`. guides.md and home.md are
      // intentionally left out (empty / duplicate of the homepage) but still build.
      sidebar: [
        { label: 'Home', link: '/' },
        {
          label: 'Start here',
          items: [
            { label: 'The very early game', slug: 'the-very-early-game' },
            { label: 'The early game', slug: 'the-early-game' },
            {
              label: "Complete beginner's guide",
              slug: 'complete-beginners-completely-incomplete-guide-to-oxygen-not-included',
            },
            { label: "Things I wish I'd known", slug: 'things-i-wish-id-known-when-i-started' },
            { label: 'Base game vs Spaced Out', slug: 'base-game-versus-spaced-out-dlc' },
          ],
        },
        {
          label: 'Duplicants',
          items: [
            { label: 'Choosing duplicants', slug: 'choosing-duplicants' },
            { label: 'How many dupes?', slug: 'how-many-dupes-should-you-have' },
            { label: 'Atmo suits', slug: 'atmo-suit-basics' },
          ],
        },
        {
          label: 'Core mechanics',
          items: [
            { label: 'Pipes and pumps', slug: 'pipes-and-pumps' },
            { label: 'Liquid lock basics', slug: 'liquid-lock-basics' },
            { label: 'Liquid lock (build)', slug: 'liquid-lock' },
          ],
        },
        {
          label: 'Oxygen (SPOMs)',
          items: [
            { label: 'What is a SPOM?', slug: 'to-know-the-spom-is-to-love-the-spom' },
            { label: 'SPOM — 1 kg/s', slug: 'spom-1kg-s' },
            { label: 'SPOM — Full Rodriguez', slug: 'spom-3kg-s' },
          ],
        },
        {
          label: 'Water & germs',
          items: [
            { label: 'Getting more water', slug: 'getting-more-water' },
            { label: 'Decontaminating germy water', slug: 'decontaminating-germy-water-francis' },
            { label: 'Recycling toilet water', slug: 'recycling-toilet-water' },
            { label: 'Dealing with slimelung', slug: 'dealing-with-slimelung' },
          ],
        },
        {
          label: 'Cooling & heat',
          items: [
            { label: 'Heat transfer basics', slug: 'heat-transfer-basics' },
            { label: 'AETN cooling loop (build)', slug: 'anti-entropy-thermo-nullifier' },
            { label: 'AETN cooling (guide)', slug: 'anti-entropy-thermo-nullifier-cooling' },
            { label: 'Aquatuner + steam turbine loop', slug: 'aquatuner-steam-turbine-cooling-loo' },
            { label: 'Thermo aquatuner cooling loop', slug: 'thermo-aquatuner-steam-turbine-cooling-loop' },
          ],
        },
        {
          label: 'Power & automation',
          items: [
            { label: 'Getting started with automation', slug: 'getting-started-with-automation' },
            { label: 'Carbon skimmer automation', slug: 'carbon-skimmer-automation-jahws' },
            { label: 'Taming a hydrogen vent', slug: 'hydrogen-vent-taming' },
          ],
        },
        {
          label: 'Resources & industry',
          items: [
            { label: 'Getting steel', slug: 'getting-steel' },
            { label: 'Oil, petroleum & plastic', slug: 'getting-oil-petroleum-and-plastic' },
            { label: 'Oil well with liquid lock', slug: 'oil-well-with-liquid-lock' },
            { label: 'Taming metal volcanoes', slug: 'taming-metal-volcanos' },
            { label: 'Mini industry', slug: 'mini-industry' },
          ],
        },
        {
          label: 'Ranching',
          items: [
            { label: 'Ranching basics', slug: 'ranching-basics' },
            { label: 'Drecko ranching (plastic)', slug: 'low-tech-plastic-drecko-ranching' },
          ],
        },
        {
          label: 'Space & Spaced Out (DLC)',
          items: [
            { label: 'Getting to space', slug: 'getting-to-space-dlc' },
            { label: 'Spaced Out research', slug: 'spaced-out-research-guide' },
            { label: 'Dealing with meteor showers', slug: 'dealing-with-meteor-showers' },
            { label: 'Liquid hydrogen & oxygen', slug: 'liquid-hydrogen-oxygen-small' },
          ],
        },
        {
          label: 'Drafts & duplicates',
          items: [
            { label: 'The early game (draft)', slug: 'copy-of-the-early-game' },
            { label: 'Getting to space (draft)', slug: 'copy-of-getting-more-water' },
            { label: 'Work in progress', slug: 'copy-of-wip' },
            // The original /builds page holds an unfinished power primer, not a builds index.
            { label: 'Power basics (unfinished)', slug: 'builds' },
          ],
        },
        {
          label: 'About this archive',
          items: [
            { label: 'Attribution & licensing', slug: 'attribution' },
            { label: 'Guide feedback', slug: 'guide-feedback' },
          ],
        },
      ],
    }),
  ],
});
