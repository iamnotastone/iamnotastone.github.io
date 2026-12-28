#!/usr/bin/env node
// Publish a project's web files into this site.
//
//   node publish.mjs <project>            copy, commit and push
//   node publish.mjs <project> --dry-run  show what would be published, change nothing
//
// Publishable projects are the entries in projects.json that have a "publish" block:
//   folder   the folder this site serves it from (iamnotastone.com/<folder>/)
//   source   the project's git repo on this machine
//   exclude  paths in that repo that must never be published (notes, scripts, raw data)
//   rewrite  [from, to] text replacements applied to .html/.js/.css files, so the
//            published copy names its own address
//
// Only what is COMMITTED in the source repo is published. Uncommitted and
// untracked files are left out.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = path.dirname(fileURLToPath(import.meta.url));
const [name, ...flags] = process.argv.slice(2);
const dryRun = flags.includes('--dry-run');
const catalog = JSON.parse(fs.readFileSync(path.join(hub, 'projects.json'), 'utf8'));
const config = Object.fromEntries(
  catalog.projects.filter((p) => p.publish).map((p) => [p.publish.folder, p.publish]),
);

if (!name || !config[name]) {
  console.error(`Usage: node publish.mjs <folder> [--dry-run]\nFolders: ${Object.keys(config).join(', ')}`);
  process.exit(1);
}
if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
  console.error(`Project name "${name}" must be lowercase letters, digits and dashes.`);
  process.exit(1);
}

// ref: the branch or commit to publish (default: whatever is checked out).
// root: publish only this folder of the source (for example a built site/ folder).
const { source, ref = 'HEAD', root = '', exclude = [], rewrite = [] } = config[name];
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

// What is being published. A remote ref (origin/...) is fetched first, so GitHub's latest is used.
if (ref.startsWith('origin/')) git(source, 'fetch', '--quiet', 'origin');
const sha = git(source, 'rev-parse', '--short', ref);
const subject = git(source, 'log', '-1', '--format=%s', ref);
const pending = ref === 'HEAD' ? git(source, 'status', '--porcelain', '--untracked-files=no') : '';
if (ref !== 'HEAD') console.log(`Publishing ${ref}, not the checked-out branch.`);
if (pending) {
  console.warn(`Note: ${source} has uncommitted changes. They are NOT included:\n${pending}\n`);
}

// Export the committed files, minus the excluded paths, into a temp folder.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `publish-${name}-`));
const out = path.join(tmp, 'out');
fs.mkdirSync(out);
// A path with * is a glob: ** matches any number of folders.
const pathspec = ['.', ...exclude.map((p) => (p.includes('*') ? `:(exclude,glob)${p}` : `:(exclude)${p}`))];
const tar = execFileSync('git', ['archive', '--format=tar', root ? `${ref}:${root}` : ref, '--', ...pathspec], {
  cwd: source,
  maxBuffer: 2 ** 31 - 1,
});
fs.writeFileSync(path.join(tmp, 'site.tar'), tar);
execFileSync('tar', ['-xf', '../site.tar'], { cwd: out });

// Rewrite addresses in text files, and add the visit counter and a home link to every page.
const textFile = /\.(html?|js|mjs|css|xml|txt|webmanifest)$/i;
const COUNTER = '<script id="gc" data-goatcounter="https://iamnotastone.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>';
// A small pebble in the bottom-left corner that links home to iamnotastone.com.
// It is left out of pages shown inside another page (iframes) and out of print.
// all: initial keeps the tool's own styles from changing it.
const HOME_LINK = `<script>
(function () {
  if (window.top !== window.self || document.querySelector('.ins-home')) return;
  var css = '.ins-home{all:initial;position:fixed;left:12px;bottom:12px;z-index:2147483000;display:flex;align-items:center;' +
    'padding:6px;border-radius:999px;background:rgba(244,241,234,.92);box-shadow:0 1px 4px rgba(0,0,0,.3);cursor:pointer;' +
    'font:14px/1 Georgia,"Times New Roman",serif;color:#2b2925;opacity:.75;transition:opacity .15s}' +
    '.ins-home:hover,.ins-home:focus-visible{opacity:1}.ins-home:focus-visible{outline:2px solid #b4532a;outline-offset:2px}' +
    '.ins-home i{all:initial;display:block;width:22px;height:15px;background:#8a8378;' +
    'border-radius:55% 45% 50% 50%/60% 60% 40% 40%}' +
    '.ins-home b{all:initial;font:inherit;color:inherit;max-width:0;overflow:hidden;white-space:nowrap;transition:max-width .2s}' +
    '.ins-home:hover b,.ins-home:focus-visible b{max-width:12em;padding:0 6px 0 8px}' +
    '@media print{.ins-home{display:none}}';
  var style = document.createElement('style');
  style.textContent = css;
  var a = document.createElement('a');
  a.className = 'ins-home';
  a.href = '/';
  a.setAttribute('aria-label', 'I am not a stone: more tools and curiosities');
  a.innerHTML = '<i></i><b>I am not a stone</b>';
  document.head.appendChild(style);
  document.body.appendChild(a);

  // Sit in the first corner where it covers no button, link, field or drawing.
  var busy = 'a,button,input,select,textarea,label,summary,canvas,svg,video,iframe,[role=button],[onclick],[tabindex]';
  var corners = [['left', 'bottom'], ['right', 'bottom'], ['right', 'top'], ['left', 'top']];
  function covered() {
    var r = a.getBoundingClientRect();
    var pts = [[r.left - 4, r.top - 4], [r.right + 4, r.top - 4], [r.left - 4, r.bottom + 4], [r.right + 4, r.bottom + 4],
      [r.left + r.width / 2, r.top + r.height / 2]];
    return pts.some(function (p) {
      return document.elementsFromPoint(p[0], p[1]).some(function (el) {
        return !a.contains(el) && el.closest && el.closest(busy) && !el.closest('.ins-home');
      });
    });
  }
  function place() {
    for (var i = 0; i < corners.length; i++) {
      a.style.left = a.style.right = a.style.top = a.style.bottom = 'auto';
      a.style[corners[i][0]] = '12px';
      a.style[corners[i][1]] = '12px';
      if (!covered()) return;
    }
    a.style.left = a.style.bottom = '12px';
    a.style.right = a.style.top = 'auto';
  }
  var timer;
  function later() { clearTimeout(timer); timer = setTimeout(place, 200); }
  place();
  window.addEventListener('load', later);
  window.addEventListener('resize', later);
  setTimeout(place, 1500);
})();
</script>`;
const forwards = (html) => /http-equiv=["']?refresh/i.test(html) || (html.length < 2000 && html.includes('location.replace('));
const beforeBody = (html, snippet) => {
  const at = html.search(/<\/body>/i);
  return at === -1 ? html + '\n' + snippet + '\n' : html.slice(0, at) + snippet + '\n' + html.slice(at);
};
// Pages that already load GoatCounter, or only forward elsewhere, are left alone.
const addCounter = (html) => (html.includes('gc.zgo.at') || forwards(html) ? html : beforeBody(html, COUNTER));
const addHomeLink = (html) => (html.includes('ins-home') || forwards(html) ? html : beforeBody(html, HOME_LINK));
let files = 0;
let bytes = 0;
let rewritten = 0;
let counted = 0;
let linked = 0;
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { walk(full); continue; }
    files += 1;
    bytes += fs.statSync(full).size;
    if (!textFile.test(entry.name)) continue;
    const before = fs.readFileSync(full, 'utf8');
    let after = before;
    for (const [from, to] of rewrite) after = after.split(from).join(to);
    if (after !== before) rewritten += 1;
    if (/\.html?$/i.test(entry.name)) {
      const withCounter = addCounter(after);
      if (withCounter !== after) { after = withCounter; counted += 1; }
      const withLink = addHomeLink(after);
      if (withLink !== after) { after = withLink; linked += 1; }
    }
    if (after !== before) fs.writeFileSync(full, after);
  }
})(out);

console.log(`${name} @ ${sha} "${subject}"`);
console.log(`${files} files, ${(bytes / 1048576).toFixed(1)} MB, addresses rewritten in ${rewritten} files, counter added to ${counted} pages, home link to ${linked}`);

if (!fs.existsSync(path.join(out, 'index.html'))) {
  console.error('No index.html at the top of the published files. Nothing was changed.');
  process.exit(1);
}

if (dryRun) {
  console.log(`Dry run: nothing changed. Exported copy is in ${out}`);
  process.exit(0);
}

// Replace this site's copy, commit and push.
const hubPending = git(hub, 'status', '--porcelain');
if (hubPending) {
  console.error(`This site repo has uncommitted changes. Commit them first:\n${hubPending}`);
  process.exit(1);
}
git(hub, 'pull', '--ff-only', '--quiet');
const target = path.join(hub, name);
fs.rmSync(target, { recursive: true, force: true });
fs.cpSync(out, target, { recursive: true });
fs.rmSync(tmp, { recursive: true, force: true });

git(hub, 'add', '-A', '--', name);
if (!git(hub, 'status', '--porcelain', '--', name)) {
  console.log('Already up to date. Nothing to publish.');
  process.exit(0);
}
git(hub, 'commit', '--quiet', '-m', `Publish ${name} @ ${sha}\n\n${subject}`);
git(hub, 'push', '--quiet');
console.log(`Published. Live in about a minute at https://iamnotastone.com/${name}/`);
