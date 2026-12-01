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
//
// Usage: node scripts/validate_site.mjs   (from the repo root, after a build)
// Exits non-zero with a list of problems if any check fails.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const ARCHIVE = path.join(ROOT, 'src/content/docs/guidesnotincluded_archive');
const DIST = path.join(ROOT, 'dist');
const BASE = '/guidesnotincluded/';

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
  'Reformatted from HTML to Markdown', // "indicate changes"
  '[Attribution & licensing](attribution.md)',
];
const guides = readdirSync(ARCHIVE).filter((f) => f.endsWith('.md') && f !== 'attribution.md');
if (guides.length === 0) fail(`no archived guides found in ${rel(ARCHIVE)}`);
for (const f of guides) {
  const text = readFileSync(path.join(ARCHIVE, f), 'utf8');
  const missing = FOOTER_PARTS.filter((s) => !text.includes(s));
  if (missing.length) fail(`${f}: per-page attribution footer is missing: ${missing.join(' | ')}`);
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

  for (const file of html) {
    const page = readFileSync(file, 'utf8');
    const name = rel(file);

    // --- 1b. Site-wide copyright footer on every page ------------------------
    if (!page.includes('class="gni-copyright"') || !page.includes('CC BY-NC-SA 4.0') || !page.includes('Some Random Finn')) {
      fail(`${name}: site-wide copyright footer (Footer.astro) is missing`);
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
  }
}

if (errors.length) {
  console.error(`Site validation FAILED (${errors.length} problem${errors.length > 1 ? 's' : ''}):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('Site validation passed.');
