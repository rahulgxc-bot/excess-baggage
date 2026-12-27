// Writes samples/toy-shop-budget.xls, record by record. Every name, number and path in it is made up.
const fs = require('fs'), path = require('path');
const u8 = n => Buffer.from([n & 255]), u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n & 0xFFFF); return b; };
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; }, f64 = n => { const b = Buffer.alloc(8); b.writeDoubleLE(n); return b; };
const cat = (...a) => Buffer.concat(a.map(x => (typeof x === 'number' ? u8(x) : x)));
const wide = s => /[^\0-\xFF]/.test(s);
const chars = s => (wide(s) ? cat(1, Buffer.from(s, 'utf16le')) : cat(0, Buffer.from(s, 'latin1')));
const str8 = s => cat(s.length, chars(s)), str16 = s => cat(u16(s.length), chars(s));
const rec = (id, ...body) => { const b = cat(...body); return cat(u16(id), u16(b.length), b); };

// ---- shared text
const texts = [], textIds = new Map(); let textUses = 0;
const T = s => { textUses++; if (!textIds.has(s)) { textIds.set(s, texts.length); texts.push(s); } return textIds.get(s); };
const cell = {
  text: (r, c, s, xf = 15) => rec(0xFD, u16(r), u16(c), u16(xf), u32(T(s))),
  num: (r, c, n, xf = 15) => rec(0x203, u16(r), u16(c), u16(xf), f64(n)),
  /** =[Salary review 2004.xls]Salaries!<cell> */
  linked: (r, c, value, row, col) => { const f = cat(0x5A, u16(0), u16(row), u16(col)); return rec(0x06, u16(r), u16(c), u16(15), f64(value), u16(0), u32(0), u16(f.length), f); },
};
const sheetBof = rec(0x809, u16(0x600), u16(0x10), u16(0x0DBB), u16(0x07CC), u32(0), u32(6));
const eof = rec(0x0A), window2 = on => rec(0x23E, u16(on ? 0x6B6 : 0xB6), u16(0), u16(0), u16(0x40), u16(0), u16(0), u16(0), u32(0));
const devmode = name => { const b = Buffer.alloc(220); Buffer.from(name, 'utf16le').copy(b, 0, 0, 62); b.writeUInt16LE(0x401, 64); b.writeUInt16LE(220, 68); return b; };

const PRINTER = '\\\\TOYSHOP-2\\Laser by the kettle';
let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF) % n;
const toys = ['Wooden train', 'Kite, red', 'Spinning top', 'Paper boat kit', 'Marble run', 'Tin robot', 'Puppet theatre', 'Yo-yo'];
const towns = ['Nashik', 'Mysuru', 'Shimla', 'Kochi', 'Udaipur'];

const budget = () => cat(sheetBof, rec(0x4D, u16(0), devmode(PRINTER)), rec(0x7D, u16(0), u16(0), u16(6200), u16(15), u16(0), u16(0)), rec(0x200, u32(0), u32(12), u16(0), u16(3), u16(0)),
  cell.text(0, 0, 'Toy shop budget, October'), cell.text(1, 0, 'Line'), cell.text(1, 1, 'Plan'), cell.text(1, 2, 'Actual'),
  cell.text(2, 0, 'Stock'), cell.num(2, 1, 180000), cell.num(2, 2, 171400), cell.text(3, 0, 'Rent'), cell.num(3, 1, 42000), cell.num(3, 2, 42000),
  cell.text(4, 0, 'Wages'), cell.num(4, 1, 96000), cell.linked(4, 2, 98500, 6, 2), cell.text(5, 0, 'Festival stall'), cell.num(5, 1, 25000), cell.num(5, 2, 31250),
  rec(0x1C, u16(5), u16(2), u16(0), u16(1), str16('Imran (accounts)'), 0), window2(true), eof);
const orders = () => {
  const rows = [cell.text(0, 0, 'Order'), cell.text(0, 1, 'Town'), cell.text(0, 2, 'Toy'), cell.text(0, 3, 'Pieces'), cell.text(0, 4, 'Amount')];
  const heights = [];
  for (let r = 1; r <= 420; r++) {
    if (r >= 40 && r < 52) heights.push(rec(0x208, u16(r), u16(0), u16(5), u16(255), u16(0), u16(0), u32(0x20 | 0x100)));
    rows.push(cell.num(r, 0, 5000 + r), cell.text(r, 1, towns[rnd(5)]), cell.text(r, 2, toys[rnd(8)]), cell.num(r, 3, 1 + rnd(40)), cell.num(r, 4, 100 * (3 + rnd(170))));
  }
  return cat(sheetBof, rec(0x200, u32(0), u32(421), u16(0), u16(5), u16(0)), ...heights, ...rows, window2(false), eof);
};
const hiddenSheet = () => cat(sheetBof, rec(0x200, u32(0), u32(5), u16(0), u16(2), u16(0)), cell.text(0, 0, 'If we close the Shimla shop'), cell.text(1, 0, 'Rent saved'), cell.num(1, 1, 18500),
  cell.text(2, 0, 'Notice pay'), cell.num(2, 1, 54000), cell.text(3, 0, 'Tell the team after Diwali'), window2(false), eof);
const veryHidden = () => cat(sheetBof, rec(0x200, u32(0), u32(9), u16(0), u16(2), u16(0)), ...toys.flatMap((t, i) => [cell.text(i, 0, t), cell.num(i, 1, 40 + i * 35)]), window2(false), eof);
const bodies = [['Budget', 0, budget()], ['Orders', 0, orders()], ['Shimla plan', 1, hiddenSheet()], ['Cost price', 2, veryHidden()]];

// ---- values of another workbook, kept for the one formula that points at it
const staff = [['Name', 'Role', 'Monthly pay', 'New pay'], ['Farah D.', 'Shop lead', 31000, 34000], ['Joseph K.', 'Sales', 22500, 23500], ['Lata P.', 'Sales', 21000, 21000], ['Dev R.', 'Repairs', 24000, 27500], ['', '', '', ''], ['Total', '', 98500, 106000]];
const kept = v => (typeof v === 'number' ? cat(1, f64(v)) : v === '' ? cat(0, Buffer.alloc(8)) : cat(2, str16(v)));
const book = '\x01\x01DAsha\x03Private\x03Salary review 2004.xls';
const links = cat(rec(0x1AE, u16(1), str16(book), str16('Salaries')), rec(0x59, u16(staff.length), u16(0)), ...staff.map((row, r) => rec(0x5A, 3, 0, u16(r), ...row.map(kept))),
  rec(0x1AE, u16(4), u16(0x0401)), rec(0x17, u16(1), u16(0), u16(0), u16(0)));

const font = rec(0x31, u16(200), u16(0), u16(0x7FFF), u16(400), u16(0), 0, 0, 0, 0, str8('Arial'));
const xf = style => rec(0xE0, u16(0), u16(0), u16(style ? 0xFFF5 : 1), 0x20, 0, 0, style ? 0xF4 : 0, u32(0), u32(0), u16(0x20C0));
const who = (() => { const b = Buffer.alloc(112, 0x20); str16('Asha (toy shop)').copy(b); return rec(0x5C, b); })();
const sst = () => rec(0xFC, u32(textUses), u32(texts.length), ...texts.map(str16));
const globals = starts => cat(rec(0x809, u16(0x600), u16(5), u16(0x0DBB), u16(0x07CC), u32(0), u32(6)), who, rec(0x42, u16(1200)), rec(0x3D, u16(0), u16(0), u16(15000), u16(9000), u16(0x38), u16(0), u16(0), u16(1), u16(600)),
  font, font, font, font, ...Array.from({ length: 15 }, () => xf(true)), xf(false), rec(0x293, u16(0x8000), 0, 0xFF), ...bodies.map(([n, st], i) => rec(0x85, u32(starts[i]), st, 0, str8(n))), links, sst(), eof);
let at = globals([0, 0, 0, 0]).length; const starts = bodies.map(b => { const s = at; at += b[2].length; return s; });
const workbook = cat(globals(starts), ...bodies.map(b => b[2]));

// ---- properties
const FMT = { sum: 'e0859ff2f94f6810ab9108002b27b3d9', doc: '02d5cdd59c2e1b10939708002b2cf9ae', custom: '05d5cdd59c2e1b10939708002b2cf9ae' };
const lp = s => { const b = Buffer.from(s + '\0', 'latin1'); return cat(u32(30), u32(b.length), b, Buffer.alloc((4 - b.length % 4) % 4)); };
const time = iso => { const t = BigInt(Date.parse(iso) + 11644473600000) * 10000n, b = Buffer.alloc(8); b.writeBigUInt64LE(t); return cat(u32(64), b); };
const section = props => { let o = 8 + props.length * 8; const idx = [], body = []; for (const [id, b] of props) { idx.push(u32(id), u32(o)); body.push(b); o += b.length; } return cat(u32(o), u32(props.length), ...idx, ...body); };
const propertySet = list => { let o = 28 + list.length * 20; const head = [], body = []; for (const [f, p] of list) { const s = section(p); head.push(Buffer.from(FMT[f], 'hex'), u32(o)); body.push(s); o += s.length; } return cat(u16(0xFFFE), u16(0), u32(0x00020005), Buffer.alloc(16), u32(list.length), ...head, ...body); };
const page = [1, cat(u32(2), u16(1252), u16(0))];
const summary = propertySet([['sum', [page, [4, lp('Asha')], [8, lp('Imran (accounts)')], [11, time('2004-10-29T10:12:00Z')], [12, time('2003-04-02T04:30:00Z')], [13, time('2004-11-01T12:45:00Z')], [18, lp('Microsoft Excel')]]]]);
const names = [[2, '_EmailSubject'], [3, '_AuthorEmail'], [4, '_AuthorEmailDisplayName']];
const dict = cat(u32(names.length), ...names.map(([i, n]) => cat(u32(i), u32(n.length + 1), Buffer.from(n + '\0', 'latin1'))));
const docSummary = propertySet([['doc', [page, [14, lp('Mr Bose')], [15, lp('Little Lantern Toys (made up)')]]],
  ['custom', [[0, cat(dict, Buffer.alloc((4 - dict.length % 4) % 4))], page, [2, lp('Budget for the bank, please hide the Shimla sheet')], [3, lp('asha@toyshop.example')], [4, lp('Asha')]]]]);

// ---- the data a deleted pivot table left behind
const field = n => rec(0xC7, u16(1), u16(0), u16(0), u16(0), u16(0), u16(0), u16(0), str16(n));
const pivotNames = ['Customer', 'Phone', 'Town', 'Spent'];
const people = ['Kabir', 'Noor', 'Tara', 'Vivek', 'Zoya', 'Anu', 'Mohit', 'Sara'];
const pivot = cat(rec(0xC6, u32(64), u16(1), u16(0x21), u16(0x1FFF), u16(4), u16(4), u16(0), u16(1), str16('Asha')), ...pivotNames.map(field),
  ...Array.from({ length: 64 }, (_, i) => cat(rec(0xCD, str16(people[i % 8] + ' ' + 'ABCDEFGH'[i >> 3] + '.')), rec(0xCD, str16('00000 ' + String(10000 + i * 7))), rec(0xCD, str16(towns[i % 5])), rec(0xC9, f64(250 + rnd(90) * 50)))), eof);

// ---- the container
function container(streams, scraps) {
  const S = 512, pad = (b, n) => cat(b, Buffer.alloc(Math.max(0, n - b.length)));
  const list = streams.map(s => { const b = pad(s.data, 4096); return { ...s, data: b, n: Math.ceil(b.length / S) }; });
  const dirN = Math.ceil((list.length + 2) / 4), data = list.reduce((n, s) => n + s.n, 0) + dirN + scraps.length;
  let fatN = 1; while (fatN * 128 < data + fatN) fatN++;
  const fat = new Uint32Array(fatN * 128).fill(0xFFFFFFFF), out = []; let next = fatN;
  for (let i = 0; i < fatN; i++) fat[i] = 0xFFFFFFFD;
  const put = (b, n) => { const start = next; for (let i = 0; i < n; i++) fat[next + i] = i === n - 1 ? 0xFFFFFFFE : next + i + 1; next += n; out.push(pad(b, n * S)); return start; };
  const half = list[0].n >> 1; void half;
  list.forEach((s, i) => { s.start = put(s.data, s.n); if (i === 0) for (const t of scraps) { out.push(pad(t, S)); next++; } });
  const entry = (name, type, o) => { const b = Buffer.alloc(128); Buffer.from(name, 'utf16le').copy(b); b.writeUInt16LE(name ? name.length * 2 + 2 : 0, 64); b[66] = type; b[67] = 1; b.writeUInt32LE(o.left ?? 0xFFFFFFFF, 68); b.writeUInt32LE(o.right ?? 0xFFFFFFFF, 72); b.writeUInt32LE(o.child ?? 0xFFFFFFFF, 76); if (o.clsid) Buffer.from(o.clsid, 'hex').copy(b, 80); b.writeUInt32LE(o.start ?? 0, 116); b.writeUInt32LE(o.size ?? 0, 120); return b; };
  const [wb, sum, doc, piv] = list;
  const dir = cat(entry('Root Entry', 5, { child: 4, start: 0xFFFFFFFE, clsid: '2008020000000000c000000000000046' }), entry('Workbook', 2, { start: wb.start, size: wb.data.length }),
    entry(sum.name, 2, { start: sum.start, size: sum.data.length, right: 3 }), entry(doc.name, 2, { start: doc.start, size: doc.data.length }),
    entry('_SX_DB_CUR', 1, { left: 1, right: 2, child: 5 }), entry('0001', 2, { start: piv.start, size: piv.data.length }));
  const dirStart = put(dir, dirN);
  const head = Buffer.alloc(S, 0xFF); Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(head); head.fill(0, 8, 24); [[24, 0x3E], [26, 3], [28, 0xFFFE], [30, 9], [32, 6]].forEach(([o, n]) => head.writeUInt16LE(n, o)); head.fill(0, 34, 44);
  [[44, fatN], [48, dirStart], [52, 0], [56, 4096], [60, 0xFFFFFFFE], [64, 0], [68, 0xFFFFFFFE], [72, 0]].forEach(([o, n]) => head.writeUInt32LE(n, o));
  for (let i = 0; i < fatN; i++) head.writeUInt32LE(i, 76 + i * 4);
  return cat(head, Buffer.from(fat.buffer), ...out);
}
const scrap = s => { const b = Buffer.alloc(512); Buffer.from(s, 'latin1').copy(b, 37); return b; };
const file = container([{ name: 'Workbook', data: workbook }, { name: '\x05SummaryInformation', data: summary }, { name: '\x05DocumentSummaryInformation', data: docSummary }, { name: '0001', data: pivot }],
  [scrap('Draft: we may miss the rent in January'), scrap('Old supplier: Bose and Sons, unpaid since June'), Buffer.alloc(512)]);
const to = path.join(__dirname, '..', 'samples', 'toy-shop-budget.xls');
fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, file); console.log(to, file.length);
