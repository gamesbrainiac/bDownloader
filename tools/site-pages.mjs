#!/usr/bin/env node
// Makes the website's pages for authors of plugins, site/plugins/*.html, from docs/plugins/*.md.
// Usage: node tools/site-pages.mjs [--check]
//
// It knows the Markdown that those pages use. Anything else is an error, so no page is published half-read.
// With --check it changes nothing. Exit 0 = made, or up to date, 1 = --check found a difference, 2 = could not run.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const PAGES = [
  { name: 'tutorial', short: 'Tutorial', about: 'Write a plugin for bDownloader: from nothing to a plugin that downloads a file from a file host.' },
  { name: 'guide', short: 'Guide', about: 'How plugins for bDownloader do what file hosts need: waits, captchas, accounts, link lists and errors.' },
  { name: 'reference', short: 'Reference', about: 'Every type and function of the SDK for bDownloader plugins, with its fields, values and limits.' },
];

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function address(href) {
  if (/^https:\/\/[^\s"<>]+$/.test(href) || /^#[a-z0-9_-]+$/.test(href)) return href;
  const [, name, part = ''] = /^([a-z]+)\.md(#[a-z0-9_-]+)?$/.exec(href) ?? [];
  if (PAGES.some((page) => page.name === name)) return `${name}.html${part}`;
  throw new Error(`a link that the website cannot follow: ${href}`);
}

function inline(text) {
  let out = '';
  let rest = text;
  while (rest) {
    const match = /`([^`]+)`|\*\*(.+?)\*\*|\[((?:`[^`]*`|[^\]`])+)\]\(([^)]*)\)/.exec(rest);
    const plain = match ? rest.slice(0, match.index) : rest;
    if (/[`]|\*\*|\]\(|<[a-z!/]/i.test(plain)) throw new Error(`text that is not understood: ${plain}`);
    out += escape(plain);
    if (!match) break;
    if (match[1] !== undefined) out += `<code>${escape(match[1])}</code>`;
    else if (match[2] !== undefined) out += `<strong>${inline(match[2])}</strong>`;
    else out += `<a href="${address(match[4])}">${inline(match[3])}</a>`;
    rest = rest.slice(match.index + match[0].length);
  }
  return out;
}

const cells = (line) => line.slice(1, -1).split('|').map((cell) => inline(cell.trim()));
const slug = (text) => text.toLowerCase().replace(/[^a-z0-9 _-]/g, '').replaceAll(' ', '-');

/** The HTML of a page's text, and its headings of the second level. */
export function body(markdown) {
  const lines = markdown.trimEnd().split('\n');
  const out = [];
  const sections = [];
  // As GitHub does: the second heading with the same words ends in -1.
  const used = new Map();
  const idOf = (text) => {
    const id = slug(text);
    const before = used.get(id) ?? 0;
    used.set(id, before + 1);
    return before ? `${id}-${before}` : id;
  };
  const starts = /^(#|```|\||- |\d+\. |<!--|>|~~~)/;
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    let match;
    if (!line.trim() || /^<!--.*-->$/.test(line)) i += 1;
    else if ((match = /^(#{1,3}) (.+)$/.exec(line))) {
      const level = match[1].length;
      const id = idOf(match[2]);
      if (level === 2) sections.push({ id, title: inline(match[2]) });
      out.push(level === 1 ? `<h1>${inline(match[2])}</h1>` : `<h${level} id="${id}">${inline(match[2])}</h${level}>`);
      i += 1;
    } else if (/^```[a-z]+$/.test(line)) {
      const end = lines.indexOf('```', i);
      if (end < 0) throw new Error(`line ${i + 1}: the block has no end`);
      out.push(`<pre><code>${escape(lines.slice(i + 1, end).join('\n'))}</code></pre>`);
      i = end + 1;
    } else if (/^ {4}\S/.test(line) && !lines[i - 1]?.trim() && out.at(-1)?.startsWith('<p>')) {
      // After a list it could belong to the last item, so it is not understood there.
      const code = [];
      while (/^ {4}/.test(lines[i] ?? '')) code.push(lines[i++].slice(4));
      out.push(`<pre><code>${escape(code.join('\n'))}</code></pre>`);
    } else if (line.startsWith('|')) {
      const rows = [];
      while (lines[i]?.startsWith('|')) rows.push(lines[i++]);
      if (!/^\|(-+\|)+$/.test(rows[1] ?? '')) throw new Error(`line ${i}: a table without a heading`);
      const head = cells(rows[0]).map((cell) => `<th scope="col">${cell}</th>`).join('');
      const rest = rows.slice(2).map((row) => `<tr>${cells(row).map((cell) => `<td>${cell}</td>`).join('')}</tr>`);
      out.push(`<table>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${rest.join('\n')}\n</tbody>\n</table>`);
    } else if ((match = /^(- |\d+\. )/.exec(line))) {
      const mark = match[1] === '- ' ? /^- / : /^\d+\. /;
      const items = [];
      while (i < lines.length && mark.test(lines[i])) {
        let item = lines[i++].replace(mark, '');
        while (/^ {2,3}\S/.test(lines[i] ?? '') && !starts.test(lines[i].trim())) item += ` ${lines[i++].trim()}`;
        items.push(`<li>${inline(item)}</li>`);
      }
      const tag = match[1] === '- ' ? 'ul' : 'ol';
      out.push(`<${tag}>\n${items.join('\n')}\n</${tag}>`);
    } else if (/^\S/.test(line) && !starts.test(line)) {
      const text = [];
      while (lines[i]?.trim() && !starts.test(lines[i])) text.push(lines[i++].trim());
      out.push(`<p>${inline(text.join(' '))}</p>`);
    } else throw new Error(`line ${i + 1} is not understood: ${line}`);
  }
  return { html: out.join('\n'), sections };
}

export function page({ name, about }, markdown) {
  const title = /^# (.+)$/m.exec(markdown)[1];
  const { html, sections } = body(markdown);
  const at = html.indexOf('</h1>') + 5;
  const pages = PAGES.map((p) => `<a href="${p.name}.html"${p.name === name ? ' aria-current="page"' : ''}>${p.short}</a>`);
  return `<!DOCTYPE html>
<!-- Made by tools/site-pages.mjs from docs/plugins/${name}.md. Do not edit. -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${escape(title)} - bDownloader</title>
<meta name="description" content="${escape(about)}">
<link rel="icon" href="../icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="../style.css">
<link rel="stylesheet" href="pages.css">
</head>
<body>
<a class="skip" href="#main">Skip to the content</a>
<header class="top">
  <div class="wrap">
    <a class="brand" href="../"><img src="../icon.svg" alt="" width="28" height="28"> bDownloader</a>
    <nav aria-label="Plugins">${pages.join(' ')}</nav>
  </div>
</header>
<main id="main" class="wrap doc" tabindex="-1">
${html.slice(0, at)}
<p class="small"><strong>In development.</strong> bDownloader has no release yet. This page is for when there is one.</p>
<nav aria-label="On this page">
<ul>
${sections.map((s) => `<li><a href="#${s.id}">${s.title}</a></li>`).join('\n')}
</ul>
</nav>${html.slice(at)}
</main>
</body>
</html>
`;
}

function main() {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--check')) {
    console.error('usage: node tools/site-pages.mjs [--check]');
    return 2;
  }
  let status = 0;
  for (const entry of PAGES) {
    const from = `docs/plugins/${entry.name}.md`;
    const to = `site/plugins/${entry.name}.html`;
    let made;
    try {
      made = page(entry, readFileSync(join(root, from), 'utf8'));
    } catch (error) {
      console.error(`site-pages: ${from}: ${error.message}`);
      return 2;
    }
    if (args.length) {
      let now;
      try {
        now = readFileSync(join(root, to), 'utf8');
      } catch {}
      if (now !== made) {
        console.error(`site-pages: ${to} is not what ${from} makes; run node tools/site-pages.mjs`);
        status = 1;
      }
    } else {
      mkdirSync(join(root, 'site/plugins'), { recursive: true });
      writeFileSync(join(root, to), made);
      console.log(`site-pages: wrote ${to}`);
    }
  }
  return status;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
