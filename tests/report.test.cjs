const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { report, fileName } = require('../src/report.js'), { TAGS, ORDER, count, fixOf } = require('../src/tags.js'), { scan } = require('../src/scan.js'), x = require('../src/scanx.js');
const read = f => fs.readFileSync(path.join(__dirname, '../samples', f)), when = new Date(Date.UTC(2026, 11, 31));
let newer, older; test.before(async () => { newer = await x.scan(read('toy-shop-budget.xlsx')); older = scan(read('toy-shop-budget.xls')); });
const make = (r, o) => report(r, { name: 'Shimla secret.xlsx', digest: 'ab12', when, ...o });
const seen = html => html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('every finding of both samples has words and a place in the order', () => { for (const r of [newer, older]) for (const f of r.findings) { assert.ok(TAGS[f.id], f.id); assert.ok(ORDER.includes(f.id)); assert.ok(count(f)[0] > 0 && count(f)[1]); assert.ok(fixOf(f.id, r.packed)); } });
test('the short report repeats nothing from the file, and not its name', () => {
  for (const r of [newer, older]) {
    const text = seen(make(r)); let checked = 0;
    // Words of our own explanations are taken out first, so that a plain word such as a sheet called "Orders" can't hide a leak
    const ours = new Set(seen(make({ ...r, findings: r.findings.map(f => ({ id: f.id, items: f.items.map(i => ({ ...i, text: '', detail: '', values: [] })) })) })).split(/\s+/));
    const left = text.split(/\s+/).filter(w => !ours.has(w)); assert.deepEqual(left, []);
    for (const f of r.findings) for (const i of f.items) { assert.ok(!text.includes(i.text), i.text); checked++; } assert.ok(checked > 10); assert.ok(!text.includes('Shimla')); assert.match(text, /Name left out, xlsx/);
  }
});
test('the full report lists each thing and says that it is private', () => { const text = seen(make(newer, { all: true })); for (const f of newer.findings) for (const i of f.items) assert.ok(text.includes(i.text), i.text); assert.match(text, /as privately as the file itself/); assert.match(text, /Shimla secret\.xlsx/); });
test('both reports give the checksum, the size, the day and the limits', () => { for (const all of [true, false]) { const t = seen(make(newer, { all })); assert.match(t, /ab12/); assert.ok(t.includes(`${newer.size.toLocaleString('en-US')} bytes`)); assert.match(t, /31 December 2026/); assert.match(t, /does not mean that a file is safe/); } });
test('text from a file can not become part of the page', () => {
  const evil = '<img src=x onerror=alert(1)>"\'&', r = { ...newer, findings: [{ id: 'people', items: [{ text: evil, detail: evil, places: [] }] }] }, html = make(r, { all: true, name: evil + '.xlsx' });
  assert.ok(!html.includes('<img')); assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;&quot;&#39;&amp;')); assert.match(html, /default-src 'none'/); assert.ok(!/<script/i.test(html));
});
test('a clean file gets a report that promises nothing', () => { const t = seen(make({ ...newer, findings: [] })); assert.match(t, /found nothing extra/); assert.match(t, /empty one, does not mean/); });
test('a long list is cut, and the report says so', () => { const items = Array.from({ length: 450 }, (_, i) => ({ text: `n${i}`, detail: '' })), t = seen(make({ ...newer, findings: [{ id: 'names', items }] }, { all: true })); assert.match(t, /The first 200 of 450 are listed/); assert.ok(!t.includes('n200')); });
test('the name of the saved report does not repeat the name of the file', () => assert.equal(fileName('Shimla secret.xlsx'), 'excess-baggage-report.html'));
