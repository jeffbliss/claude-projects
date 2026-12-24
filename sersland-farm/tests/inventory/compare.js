#!/usr/bin/env node
/*
 * Compares two inventories written by collect.js, and can join several into one.
 *
 *   node tests/inventory/compare.js NEW.json [BASELINE.json]     what the baseline has that NEW has not, and the reverse
 *   node tests/inventory/compare.js --merge OUT.json A.json B.json ...   one list from several part runs of the same build
 *
 * BASELINE defaults to baseline.json beside this file. Items are matched by id. An item that is in both lists under
 * another name is listed as renamed, not as missing. The exit code is 1 when anything in the baseline is missing.
 *
 *   --kinds=control,link    look at these kinds only
 *   --skip=REGEX            leave out ids that match (for things taken away on purpose)
 *   --seen                  also list what the baseline met on the running pages and NEW has only in its sources
 */
'use strict';
const fs = require('fs');
const path = require('path');

const argv = process.argv.slice(2);
const opt = Object.fromEntries(argv.filter((a) => a.startsWith('--')).map((a) => { const [k, v] = a.slice(2).split('='); return [k, v == null ? true : v]; }));
const files = argv.filter((a) => !a.startsWith('--'));
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const KINDS = ['page', 'page-part', 'photo-year', 'view', 'overlay', 'switch', 'control', 'tool', 'tool-part', 'card', 'story', 'download', 'link', 'message', 'data'];
const order = (a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.id.localeCompare(b.id, 'en', { numeric: true });

if (opt.merge) {
  // One list from several runs: an item met on the running pages in any of them counts as met.
  const [out, ...parts] = files;
  if (!out || !parts.length) { console.error('Usage: node tests/inventory/compare.js --merge OUT.json A.json B.json ...'); process.exit(2); }
  const all = new Map();
  for (const f of parts) for (const it of read(f)) {
    const had = all.get(it.id);
    if (!had) { all.set(it.id, { ...it }); continue; }
    const stat = /static/.test(had.seen) || /static/.test(it.seen), run = /runtime/.test(had.seen) || /runtime/.test(it.seen);
    had.seen = stat && run ? 'static+runtime' : stat ? 'static' : 'runtime';
    if (it.where && it.where.length > (had.where || '').length) had.where = it.where;
  }
  const list = [...all.values()].sort(order);
  fs.writeFileSync(out, JSON.stringify(list, null, 1) + '\n');
  console.log('Wrote ' + out + ': ' + list.length + ' items from ' + parts.length + ' lists');
  process.exit(0);
}

if (!files.length) { console.error('Usage: node tests/inventory/compare.js NEW.json [BASELINE.json]'); process.exit(2); }
const want = (it) => (!opt.kinds || String(opt.kinds).split(',').includes(it.kind)) && !(opt.skip && new RegExp(opt.skip).test(it.id));
const fresh = read(files[0]).filter(want), base = read(files[1] || path.join(__dirname, 'baseline.json')).filter(want);
const byId = (list) => new Map(list.map((it) => [it.id, it]));
const now = byId(fresh), was = byId(base);
const plain = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const missing = base.filter((it) => !now.has(it.id)), added = fresh.filter((it) => !was.has(it.id));
// A thing that kept its words but changed its id (it moved in the menu, say) is said to have moved, not to be gone.
const names = new Map();
for (const it of added) if (plain(it.name)) names.set(it.kind + '|' + plain(it.name), it);
const moved = [], gone = [];
for (const it of missing) { const to = names.get(it.kind + '|' + plain(it.name)); if (to) moved.push([it, to]); else gone.push(it); }
const movedTo = new Set(moved.map(([, to]) => to.id));
const renamed = base.filter((it) => now.has(it.id) && plain(now.get(it.id).name) !== plain(it.name));
const thinner = base.filter((it) => now.has(it.id) && /runtime/.test(it.seen) && !/runtime/.test(now.get(it.id).seen));

console.log('kind          baseline   new  missing  moved  renamed  added');
for (const k of KINDS) {
  const n = (list) => list.filter((it) => (it.kind || it[0].kind) === k).length;
  if (n(base) || n(fresh)) console.log(k.padEnd(12) + String(n(base)).padStart(10) + String(n(fresh)).padStart(6) + String(n(gone)).padStart(9) + String(n(moved)).padStart(7) + String(n(renamed)).padStart(9) + String(n(added.filter((it) => !movedTo.has(it.id)))).padStart(7));
}
const show = (title, list, line) => { if (list.length) { console.log('\n' + title + ' (' + list.length + '):'); for (const x of list) console.log('  ' + line(x)); } };
show('In the baseline, not in the new list', gone, (it) => it.id + '   ' + it.name + '   [' + it.where + ']');
show('Same words, another id', moved, ([a, b]) => a.id + '  ->  ' + b.id + '   ' + a.name);
show('Same id, other words', renamed, (it) => it.id + '   "' + it.name + '"  ->  "' + now.get(it.id).name + '"');
show('New', added.filter((it) => !movedTo.has(it.id)), (it) => it.id + '   ' + it.name + '   [' + it.where + ']');
if (opt.seen) show('Met on the running pages at baseline, only in the sources now', thinner, (it) => it.id + '   ' + it.name);
console.log('\n' + (gone.length ? gone.length + ' baseline item' + (gone.length > 1 ? 's are' : ' is') + ' missing.' : 'Nothing in the baseline is missing.'));
process.exit(gone.length ? 1 : 0);
