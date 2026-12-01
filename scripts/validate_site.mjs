#!/usr/bin/env node
// SPDX-License-Identifier: MIT
//
// Post-build checks for CI (run after `pnpm build`). They cover what a
// successful `astro build` does not:
//
//   1. Licence compliance (CC BY-NC-SA 4.0, see CLAUDE.md):
//      - every archived guide page keeps its per-page attribution footer;
//      - every built page renders the site-wide copyright footer;
//      - no monetisation or ad-tech scripts appear in the output (NC).
//   2. Site integrity:
//      - the custom 404 page and the home page exist;
//      - every internal link, image and asset in dist/ resolves to a file.
//   3. Search-engine metadata (policy in src/seo.mjs):
//      - every page has a title, description, robots directive, one canonical
//        URL, and a social image that resolves;
//      - indexable pages carry valid JSON-LD and are self-canonical; noindex and
//        duplicate pages are marked as such;
//      - the sitemap lists exactly the indexable pages; robots.txt points at it.
//
// Usage: node scripts/validate_site.mjs   (from the repo root, after a build)
// Exits non-zero with a list of problems if any check fails.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { CANONICAL_OVERRIDES, NOINDEX, SEARCH_EXCLUDE, isIndexable } from '../src/seo.mjs';

const ROOT = process.cwd();
const ARCHIVE = path.join(ROOT, 'src/content/docs/guidesnotincluded_archive');
const DIST = path.join(ROOT, 'dist');
const BASE = '/guidesnotincluded/';
const ORIGIN = 'https://ahembree.github.io';

const errors = [];
const fail = (msg) => errors.push(msg);

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const rel = (p) => path.relative(ROOT, p);

// --- 1a. Per-page attribution footer on every archived guide -----------------
// attribution.md is the attribution/licensing page itself, not a crawled guide.
const FOOTER_PARTS = [
  'Original work © Some Random Finn',
  'https://creativecommons.org/licenses/by-nc-sa/4.0/',
  'https://web.archive.org/web/', // Wayback snapshot link (provenance)
  '`https://www.guidesnotincluded[.]com', // original URL credited, defanged + unlinked
  '**Security note:**', // why it is not a link
  'Reformatted from HTML to Markdown', // "indicate changes"
  '[Attribution & licensing](attribution.md)',
];
const guides = readdirSync(ARCHIVE).filter((f) => f.endsWith('.md') && f !== 'attribution.md');
if (guides.length === 0) fail(`no archived guides found in ${rel(ARCHIVE)}`);
for (const f of guides) {
  const text = readFileSync(path.join(ARCHIVE, f), 'utf8');
  const missing = FOOTER_PARTS.filter((s) => !text.includes(s));
  if (missing.length) fail(`${f}: per-page attribution footer is missing: ${missing.join(' | ')}`);
  // The original domain is offline and could be re-registered: never link it,
  // and link the Wayback replay rather than the raw `id_` capture (whose links
  // point back at the live domain).
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, '');
  if (/\]\(https?:\/\/(www\.)?guidesnotincluded\.com/i.test(body)) fail(`${f}: links to the original (offline) domain`);
  if (/\]\(https:\/\/web\.archive\.org\/web\/\d+id_\//.test(body)) fail(`${f}: links a raw id_ Wayback capture; use the replay URL`);
}
if (!existsSync(path.join(ARCHIVE, 'attribution.md'))) fail('attribution.md (licence page) is missing');

// --- Built output ------------------------------------------------------------
if (!existsSync(DIST)) {
  fail('dist/ not found; run `pnpm build` first');
} else {
  const files = walk(DIST);
  const html = files.filter((f) => f.endsWith('.html'));

  // --- 2a. Required pages ----------------------------------------------------
  for (const p of ['index.html', '404.html', 'attribution/index.html']) {
    if (!existsSync(path.join(DIST, p))) fail(`dist/${p} was not built`);
  }
  // Every archived guide should produce a page.
  for (const f of guides) {
    const slug = f.replace(/\.md$/, '');
    const out = slug === 'index' ? 'index.html' : `${slug}/index.html`;
    if (!existsSync(path.join(DIST, out))) fail(`${f}: no built page at dist/${out}`);
  }

  // NC: ad / tracking / monetisation code must never ship.
  const BANNED = [
    /googletagmanager\.com/i,
    /google-analytics\.com/i,
    /googlesyndication\.com|adsbygoogle/i,
    /doubleclick\.net/i,
    /connect\.facebook\.net/i,
    /amazon-adsystem\.com/i,
    /carbonads|buysellads/i,
    /patreon\.com|ko-fi\.com|buymeacoffee\.com/i,
  ];

  const indexable = new Set();
  const editedDates = new Set();
  for (const file of html) {
    const page = readFileSync(file, 'utf8');
    const name = rel(file);

    // --- 1b. Site-wide copyright footer on every page ------------------------
    if (!page.includes('class="gni-copyright"') || !page.includes('CC BY-NC-SA 4.0') || !page.includes('Some Random Finn')) {
      fail(`${name}: site-wide copyright footer (Footer.astro) is missing`);
    }

    // --- 1b'. The offline original domain is never a live link -------------------
    if (/href="https?:\/\/(www\.)?guidesnotincluded\.com/i.test(page)) {
      fail(`${name}: links to the original (offline) domain; show it defanged and link the Wayback copy`);
    }
    if (!page.includes('guidesnotincluded[.]com') || !page.includes('Security note:')) {
      fail(`${name}: defanged original domain / security note is missing`);
    }

    // --- 1c. No monetisation / ad-tech ----------------------------------------
    for (const re of BANNED) if (re.test(page)) fail(`${name}: banned monetisation/ad-tech reference ${re}`);

    // --- 2b. Internal links and assets resolve -------------------------------
    const urls = [...page.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    for (const m of page.matchAll(/\ssrcset="([^"]+)"/g)) {
      urls.push(...m[1].split(',').map((s) => s.trim().split(/\s+/)[0]));
    }
    for (const raw of urls) {
      if (!raw.startsWith(BASE)) continue; // external, anchor, data:, mailto:, ...
      const url = decodeURIComponent(raw.split(/[?#]/)[0]).replace(/&amp;/g, '&');
      const target = path.join(DIST, url.slice(BASE.length));
      const ok =
        (existsSync(target) && statSync(target).isFile()) ||
        existsSync(path.join(target, 'index.html'));
      if (!ok) fail(`${name}: broken internal link/asset ${raw}`);
    }

    // --- 3a. Search-engine metadata ------------------------------------------
    const relPath = path.relative(DIST, file).split(path.sep).join('/');
    const slug = relPath === '404.html' ? '404' : relPath.replace(/(^|\/)index\.html$/, '');
    const pageUrl = `${ORIGIN}${BASE}${slug ? `${slug}/` : ''}`;
    const attr = (re) => page.match(re)?.[1];

    if (!/<title>[^<]+<\/title>/.test(page)) fail(`${name}: missing <title>`);
    if (!attr(/<meta name="description" content="([^"]+)"/)) fail(`${name}: missing meta description`);

    const robots = page.match(/<meta name="robots" content="([^"]*)"/g) ?? [];
    if (robots.length !== 1) fail(`${name}: expected exactly one robots meta tag, found ${robots.length}`);
    const noindex = robots.some((r) => r.includes('noindex'));
    if (noindex !== NOINDEX.includes(slug)) {
      fail(`${name}: robots is ${noindex ? 'noindex' : 'indexable'} but src/seo.mjs says otherwise`);
    }

    const ogImage = attr(/<meta property="og:image" content="([^"]+)"/);
    if (!ogImage?.startsWith(ORIGIN + BASE)) fail(`${name}: og:image missing or not an absolute site URL`);
    else if (!existsSync(path.join(DIST, ogImage.slice((ORIGIN + BASE).length)))) {
      fail(`${name}: og:image does not resolve: ${ogImage}`);
    }

    if (slug !== '404') {
      const canon = [...page.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1]);
      const target = CANONICAL_OVERRIDES[slug];
      const want = target === undefined ? pageUrl : `${ORIGIN}${BASE}${target ? `${target}/` : ''}`;
      if (canon.length !== 1 || canon[0] !== want) {
        fail(`${name}: canonical should be ${want}, found ${canon.join(', ') || 'none'}`);
      }
    }

    // Every page except the 404 shows its "last edited" date (from git history).
    if (slug !== '404') {
      const edited = page.match(/Last edited in this archive:\s*<time datetime="(\d{4}-\d{2}-\d{2})/);
      if (!edited) fail(`${name}: "Last edited in this archive" date is missing`);
      else editedDates.add(edited[1]);
    }

    // Every page except the 404 has an "Edit page" link to its own source file.
    if (slug !== '404') {
      const src = `src/content/docs/guidesnotincluded_archive/${slug || 'index'}.md`;
      if (!page.includes(`href="https://github.com/ahembree/guidesnotincluded/edit/main/${src}"`)) {
        fail(`${name}: "Edit page" link to ${src} is missing`);
      }
    }

    // Search-excluded pages must not be indexed by Pagefind; all others must.
    if (slug !== '404' && page.includes('data-pagefind-body') === SEARCH_EXCLUDE.includes(slug)) {
      fail(`${name}: on-site search indexing does not match SEARCH_EXCLUDE in src/seo.mjs`);
    }
    // Image alt text must not be a bare filename (remarkReadableImageAlt).
    const badAlt = page.match(/<img[^>]*\salt="[^"]*\.(?:png|jpe?g|gif|webp|avif)"/i);
    if (badAlt) fail(`${name}: image alt text is a filename: ${badAlt[0].slice(0, 120)}`);

    const ld = page.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)?.[1];
    if (isIndexable(slug)) {
      indexable.add(pageUrl);
      try {
        const graph = JSON.parse(ld ?? '')['@graph'];
        const types = graph.map((n) => n['@type']);
        // Crawled guides are Articles credited to the author; project pages
        // (attribution) are plain WebPages.
        const isGuide = guides.includes(`${slug || 'index'}.md`);
        const need = slug === '' ? ['WebSite'] : ['WebSite', isGuide ? 'Article' : 'WebPage', 'BreadcrumbList'];
        for (const t of need) if (!types.includes(t)) fail(`${name}: JSON-LD is missing ${t}`);
        // Attribution (BY) must stay machine-readable too.
        const main = graph.find((n) => n['@type'] === 'Article');
        if (main && (main.author?.name !== 'Some Random Finn' || !main.license?.includes('by-nc-sa/4.0'))) {
          fail(`${name}: Article JSON-LD lost the author/licence attribution`);
        }
        if (!ld.includes('Some Random Finn') || !ld.includes('creativecommons.org/licenses/by-nc-sa/4.0/')) {
          fail(`${name}: JSON-LD lost the author/licence attribution`);
        }
      } catch {
        fail(`${name}: JSON-LD missing or invalid`);
      }
    } else if (ld) {
      fail(`${name}: noindex/duplicate page should not carry JSON-LD`);
    }
  }

  // A shallow clone gives every page the date of the newest commit; warn loudly.
  if (existsSync(path.join(ROOT, '.git', 'shallow'))) {
    fail('repository is a shallow clone, so "last edited" dates are wrong; check out with fetch-depth: 0');
  }

  // --- 3b. Sitemap lists exactly the indexable pages; robots.txt links it -----
  const sitemapFile = path.join(DIST, 'sitemap-0.xml');
  if (!existsSync(sitemapFile) || !existsSync(path.join(DIST, 'sitemap-index.xml'))) {
    fail('sitemap-index.xml / sitemap-0.xml was not built');
  } else {
    const locs = new Set([...readFileSync(sitemapFile, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
    for (const u of indexable) if (!locs.has(u)) fail(`sitemap: indexable page missing: ${u}`);
    for (const u of locs) if (!indexable.has(u)) fail(`sitemap: lists a noindex/duplicate/unknown page: ${u}`);
  }
  const robotsTxt = existsSync(path.join(DIST, 'robots.txt')) ? readFileSync(path.join(DIST, 'robots.txt'), 'utf8') : '';
  if (!robotsTxt.includes(`Sitemap: ${ORIGIN}${BASE}sitemap-index.xml`)) {
    fail('robots.txt is missing or does not point at the sitemap');
  }
}

if (errors.length) {
  console.error(`Site validation FAILED (${errors.length} problem${errors.length > 1 ? 's' : ''}):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('Site validation passed.');
