const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { scan, ScanError, decodePath, cellName } = require('../src/scan.js');
const file = fs.readFileSync(path.join(__dirname, '../samples/toy-shop-budget.xls')), r = scan(file);
const items = id => (r.findings.find(f => f.id === id) || { items: [] }).items, texts = id => items(id).map(i => i.text);
const reason = why => e => e instanceof ScanError && e.message === why;

test('reads sheets and their state', () => assert.deepEqual(r.sheets.map(s => [s.name, s.state, s.cells]), [['Budget', 0, 16], ['Orders', 0, 2105], ['Shimla plan', 1, 6], ['Cost price', 2, 16]]));
test('finds the hidden sheets and tells very hidden ones apart', () => { assert.deepEqual(texts('hidden'), ['Shimla plan', 'Cost price']); assert.match(items('hidden')[1].detail, /Very hidden/); });
test('finds values copied from another workbook', () => {
  const [c] = items('copies');
  assert.equal(c.text, 'D:\\Asha\\Private\\Salary review 2004.xls'); assert.equal(c.count, 23); assert.match(c.detail, /sheet Salaries/);
  assert.deepEqual(c.values.find(v => v[0] === 'D7'), ['D7', 106000]);
});
test('finds the data behind a pivot table', () => { const [p] = items('pivot'); assert.equal(p.count, 64); assert.deepEqual(p.values, ['Customer', 'Phone', 'Town', 'Spent']); });
test('lists each person once, with everything they did', () => {
  assert.deepEqual(texts('people'), ['Asha', 'Imran (accounts)', 'Asha (toy shop)', 'Little Lantern Toys (made up)', 'Mr Bose']);
  assert.equal(items('people')[1].detail, 'Saved it last, wrote 1 comment');
});
test('finds what Outlook wrote', () => assert.deepEqual(texts('mail').sort(), ['Asha', 'Budget for the bank, please hide the Shimla sheet', 'asha@toyshop.example']));
test('finds the printer', () => assert.deepEqual(texts('printers'), ['\\\\TOYSHOP-2\\Laser by the kettle']));
test('counts hidden rows', () => assert.deepEqual(items('rows').map(i => i.detail), ['12 hidden rows']));
test('reads text in parts that nothing uses', () => assert.equal(texts('scraps')[0], 'Draft: we may miss the rent in January'));
test('reads the dates', () => assert.equal(r.saved.toISOString(), '2004-11-01T12:45:00.000Z'));
test('every place points at the bytes of its text', () => {
  const at = i => Buffer.concat(i.places.map(p => file.subarray(p.offset, p.offset + p.length))).toString('latin1').replace(/\0/g, '');
  for (const [id, n] of [['scraps', 2], ['printers', 1], ['mail', 3], ['hidden', 2]]) for (const i of items(id).slice(0, n)) assert.ok(at(i).includes(i.text), `${id}: ${i.text}`);
});
test('names the record at a place', () => { const c = items('copies')[0].places[0], x = r.recordAt(c.offset); assert.equal(x.name, 'CRN'); assert.equal(x.at, 0); assert.equal(r.recordAt(3), null); assert.equal(r.partAt(3), 'File header'); });
test('gives every byte a kind', () => { assert.equal(r.kinds.length, file.length); assert.deepEqual([...new Set(r.kinds)].sort(), [1, 2, 3, 4]); });
test('does not change the file', () => { const copy = Buffer.from(file); scan(copy); assert.ok(copy.equals(file)); });
test('decodes the paths Excel writes', () => {
  assert.equal(decodePath('\x01\x01Ca\x03b.xls'), 'C:\\a\\b.xls'); assert.equal(decodePath('\x01\x01@srv\x03x\x03b.xls'), '\\\\srv\\x\\b.xls');
  assert.equal(decodePath('\x01\x04b.xls'), '..\\b.xls'); assert.equal(decodePath('plain.xls'), 'plain.xls');
});
test('names cells', () => assert.deepEqual([cellName(0, 0), cellName(9, 25), cellName(0, 26), cellName(65535, 255)], ['A1', 'Z10', 'AA1', 'IV65536']));
test('says why other files are not read', () => {
  assert.throws(() => scan(Buffer.from('PK\x03\x04aaaaaaaaaaaaaaaa')), reason('xlsx')); assert.throws(() => scan(Buffer.from('<html>')), reason('not-xls')); assert.throws(() => scan(Buffer.alloc(0)), reason('not-xls'));
  const other = Buffer.from(file); const p = other.indexOf(Buffer.from('Workbook', 'utf16le')); other.write('X', p, 'latin1'); assert.throws(() => scan(other), reason('no-workbook'));
});
test('a file with a password shows no sheets or copies', () => {
  const locked = Buffer.from(file); const p = file.indexOf(Buffer.from([0x42, 0, 2, 0, 0xB0, 4])); assert.ok(p > 0); locked[p] = 0x2F;
  const x = scan(locked); assert.equal(x.encrypted, true); assert.equal(x.sheets.length, 0); assert.ok(!x.findings.some(f => ['copies', 'hidden', 'printers', 'pivot'].includes(f.id)));
});
test('damaged files end in a result or a ScanError, and in good time', () => {
  let seed = 11; const rnd = n => (seed = (seed * 48271) % 2147483647) % n; const start = Date.now(); let read = 0, refused = 0;
  for (let i = 0; i < 600; i++) {
    const bad = Buffer.from(i % 3 ? file : file.subarray(0, 512 + rnd(file.length - 512)));
    for (let k = 0; k < 1 + rnd(30); k++) bad[rnd(i % 2 ? 1536 : bad.length)] = rnd(256);
    try { scan(bad); read++; } catch (e) { if (!(e instanceof ScanError)) throw e; refused++; }
  }
  assert.equal(read + refused, 600); assert.ok(Date.now() - start < 60000);
});
