const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { scan, walk, isLocked } = require('../src/scanx.js'), { ScanError } = require('../src/scan.js'), { build, zip, rels } = require('../tools/make-samplex.cjs');
const file = fs.readFileSync(path.join(__dirname, '../samples/toy-shop-budget.xlsx'));
const pick = (r, id) => (r.findings.find(f => f.id === id) || { items: [] }).items, reason = why => e => e instanceof ScanError && e.message === why;
let r; test.before(async () => { r = await scan(file); });
const items = id => pick(r, id), texts = id => items(id).map(i => i.text);

/** A small workbook from the inside of <worksheet>, plus other parts */
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const small = (sheet, more = [], links = [], head = []) => zip([['_rels/.rels', rels([['a', 'officeDocument', 'xl/workbook.xml'], ...head])], ['xl/workbook.xml', `<workbook ${NS}><sheets><sheet name="S" sheetId="1" r:id="s"/></sheets></workbook>`], ['xl/_rels/workbook.xml.rels', rels([['s', 'worksheet', 'worksheets/sheet1.xml'], ...links])], ['xl/worksheets/sheet1.xml', `<worksheet ${NS}>${sheet}</worksheet>`], ...more]);
const ids = x => x.findings.map(f => f.id);

test('the stored sample is the one the tool writes', () => assert.ok(build().equals(file)));
test('xlsx: reads sheets and their state', () => assert.deepEqual(r.sheets.map(s => [s.name, s.state, s.cells]), [['Budget', 0, 22], ['Orders', 0, 93], ['Shimla plan', 1, 6], ['Cost price', 2, 12]]));
test('xlsx: tells very hidden sheets apart', () => { assert.deepEqual(texts('hidden'), ['Shimla plan', 'Cost price']); assert.match(items('hidden')[1].detail, /Very hidden/); assert.doesNotMatch(items('hidden')[0].detail, /Very/); });
test('xlsx: finds values copied from another workbook', () => { const [c] = items('copies'); assert.match(c.text, /Salary review\.xlsx$/); assert.equal(c.count, 9); assert.deepEqual(c.values[1], ['B1', 98000]); assert.match(c.detail, /sheet Salaries/); });
test('xlsx: finds the rows behind a pivot table', () => { const [p] = items('pivot'); assert.equal(p.count, 3); assert.deepEqual(p.values, ['Customer', 'Phone', 'Town', 'Spent']); });
test('xlsx: counts hidden rows and columns and the cells in them', () => assert.deepEqual(items('rows').map(i => i.detail), ['6 hidden rows, 1 hidden column with 18 filled cells']));
test('xlsx: finds cells painted out of sight', () => { assert.equal(items('pale')[0].count, 2); assert.match(items('pale')[0].detail, /A9, A10/); });
test('xlsx: finds a value under a merged cell', () => assert.match(items('under')[0].detail, /1 cell, such as B1/));
test('xlsx: finds a cropped picture, a hidden text box and a rule that hides cells', () => {
  assert.deepEqual(items('crops').map(i => [i.text, i.detail]), [['Shop front', 'Budget, cut off: 50% at the bottom']]); assert.deepEqual(items('shapes').map(i => [i.text, i.detail]), [['Draft: the Kochi shop closes in March', 'Budget, text in a hidden shape']]);
  assert.deepEqual(items('rules').map(i => [i.text, i.detail]), [['Budget, C3:C6', 'Can give the text the colour of its background. 4 filled cells there now']]);
});
test('xlsx: finds people, mail, printer, properties, names, comments and unused text', () => {
  assert.deepEqual(texts('people').sort(), ['Asha', 'Imran (accounts)', 'Little Lantern Toys (made up)', 'Mr Bose']); assert.deepEqual(texts('mail').sort(), ['Budget for the bank, please hide the Shimla sheet', 'asha@toyshop.example']);
  assert.deepEqual(texts('printers'), ['\\\\TOYSHOP-2\\Laser by the kettle']); assert.deepEqual(texts('props'), ['LOAN-0042']); assert.deepEqual(texts('names'), ['LoanLimit']);
  assert.match(items('notes')[0].detail, /cell C6, by Mr Bose/); assert.deepEqual(texts('orphans'), ['Old note: do not tell the bank about the Shimla lease']);
});
test('xlsx: finds the folder, the link and the linked workbook', () => assert.deepEqual(texts('paths'), ['C:\\Users\\asha.k\\Desktop\\For the bank\\', 'https://toyshop.example/private/kites?key=made-up', 'file:///D:\\Asha\\Private\\Salary review.xlsx']));
test('xlsx: reads the dates', () => assert.equal(r.saved.toISOString(), '2026-11-01T12:45:00.000Z'));
test('xlsx: every place is the zip part it names, and every byte has a kind', () => { assert.equal(r.kinds.length, file.length); for (const f of r.findings) for (const i of f.items) for (const p of i.places) assert.equal(file.readUInt32LE(p.offset), 0x04034B50, f.id); assert.match(r.partAt(items('printers')[0].places[0].offset), /printerSettings1/); });
test('xlsx: does not change the file', async () => { const copy = Buffer.from(file); await scan(copy); assert.ok(copy.equals(file)); });

test('a plain workbook has nothing to report', async () => assert.deepEqual(ids(await scan(small('<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>'))), []));
test('white text on a dark background and text in a table style are not called hidden', async () => {
  const styles = fill => ['xl/styles.xml', `<styleSheet ${NS}><fonts><font><color rgb="FFFFFFFF"/></font></fonts><fills><fill>${fill}</fill></fills><cellXfs><xf fontId="0" fillId="0"/></cellXfs></styleSheet>`], link = ['t', 'styles', 'styles.xml'], cell = '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>';
  assert.deepEqual(ids(await scan(small(cell, [styles('<patternFill patternType="solid"><fgColor rgb="FF112233"/></patternFill>')], [link]))), []);
  assert.deepEqual(ids(await scan(small(cell, [styles('<patternFill patternType="none"/>')], [link]))), ['pale']);
  assert.deepEqual(ids(await scan(small(cell, [styles('<patternFill patternType="none"/>'), ['xl/worksheets/_rels/sheet1.xml.rels', rels([['q', 'table', '../tables/t.xml']])], ['xl/tables/t.xml', `<table ${NS} ref="A1:B3"/>`]], [link]))), []);
});
test('cells and rows without an address are counted from the last one', async () => { const x = await scan(small('<sheetData><row><c><v>1</v></c><c><v>2</v></c></row><row hidden="1"><c/><c><v>3</v></c></row></sheetData>')); assert.equal(x.sheets[0].cells, 3); assert.match(pick(x, 'rows')[0].detail, /1 hidden row with 1 filled cell$/); });
test('a filter is named beside hidden rows', async () => assert.match(pick(await scan(small('<sheetData><row r="2" hidden="1"><c r="A2"><v>1</v></c></row></sheetData><autoFilter ref="A1:A2"/>')), 'rows')[0].detail, /filter is on/));
test('pivot lists are reported when the rows are gone', async () => {
  const x = await scan(small('<sheetData/>', [['xl/p.xml', `<pivotCacheDefinition ${NS}><cacheFields><cacheField name="Patient"><sharedItems><s v="A"/><s v="B"/></sharedItems></cacheField></cacheFields></pivotCacheDefinition>`]], [['p', 'pivotCacheDefinition', 'p.xml']]));
  assert.deepEqual(ids(x), ['lists']); assert.match(pick(x, 'lists')[0].detail, /2 different values/);
});
test('a threaded comment is counted once, with its real author', async () => {
  const x = await scan(small('<sheetData/>', [['xl/worksheets/_rels/sheet1.xml.rels', rels([['c', 'comments', '../c.xml'], ['t', 'http://schemas.microsoft.com/office/2017/10/relationships/threadedComment', '../t.xml']])], ['xl/c.xml', `<comments ${NS}><authors><author>tc={1}</author></authors><commentList><comment ref="A1" authorId="0"><text><t>[Threaded comment] hello</t></text></comment></commentList></comments>`], ['xl/t.xml', '<ThreadedComments><threadedComment ref="A1" personId="{9}"><text>hello</text></threadedComment></ThreadedComments>'], ['xl/persons.xml', '<personList><person displayName="Meena" id="{9}" userId="S::meena@toyshop.example::7"/></personList>']], [['w', 'http://schemas.microsoft.com/office/2017/10/relationships/person', 'persons.xml']]));
  assert.deepEqual(pick(x, 'notes').map(i => [i.text, i.detail]), [['hello', 'S, cell A1, by Meena']]); assert.ok(pick(x, 'people').some(i => i.text === 'meena@toyshop.example'));
});
test('a password in a database connection is not repeated', async () => { const x = await scan(small('<sheetData/>', [['xl/connections.xml', `<connections ${NS}><connection name="q"><dbPr connection="Data Source=srv-1;Initial Catalog=Pay;User ID=sa;Password=made-up-word"/></connection></connections>`]], [['q', 'connections', 'connections.xml']])); assert.deepEqual(pick(x, 'paths').map(i => i.text), ['srv-1', 'Pay']); assert.ok(!JSON.stringify(x.findings).includes('made-up-word')); });
test('finds macros, files placed inside and a wrong address for the properties', async () => { const x = await scan(small('<sheetData/>', [['xl/vbaProject.bin', 'x'], ['xl/embeddings/Book1.xlsx', 'x'], ['docProps/core.xml', '<cp:coreProperties xmlns:cp="c" xmlns:dc="d"><dc:creator>Asha</dc:creator></cp:coreProperties>']], [], [['c', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', '/xl/docProps/core.xml']])); assert.deepEqual(ids(x).sort(), ['inside', 'macros', 'people']); });
test('reads UTF-16 parts, entities, CDATA and single quotes', () => { const got = []; walk("<a b='1 > 0'><!-- <x> --><c>&#x20B9;&amp;<![CDATA[<raw>]]></c></a>", (n, a) => got.push([n, a.b]), (n, t) => got.push([n, t])); assert.deepEqual(got, [['a', '1 > 0'], ['c', undefined], ['c', '₹&<raw>'], ['a', '']]); });
test('says why other files are not read', async () => {
  await assert.rejects(scan(Buffer.from('PK\x03\x04 nothing')), reason('damaged')); await assert.rejects(scan(zip([['word/document.xml', '<w/>']])), reason('no-workbook')); await assert.rejects(scan(zip([['mimetype', 'x']])), reason('ods'));
  await assert.rejects(scan(zip([['_rels/.rels', rels([['a', 'officeDocument', 'xl/workbook.bin']])], ['xl/workbook.bin', 'x']])), reason('xlsb'));
  assert.equal(isLocked(Buffer.from('EncryptedPackage', 'utf16le')), true); assert.equal(isLocked(file), false);
});
test('a zip bomb is stopped', async () => { await assert.rejects(scan(small('<sheetData/>' + ' '.repeat(260 * 1024 * 1024))), reason('too-large')); });
test('damaged files end in a result or a ScanError, and in good time', async () => {
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n; const start = Date.now(); let read = 0, refused = 0;
  for (let i = 0; i < 400; i++) { const bad = Buffer.from(i % 3 ? file : file.subarray(0, 30 + rnd(file.length - 30))); for (let k = 0; k < 1 + rnd(12); k++) bad[i % 2 ? bad.length - 1 - rnd(Math.min(bad.length, 1600)) : rnd(bad.length)] = rnd(256); try { await scan(bad); read++; } catch (e) { if (!(e instanceof ScanError)) throw e; refused++; } }
  assert.equal(read + refused, 400); assert.ok(Date.now() - start < 60000);
});
test('damaged XML inside a good zip never ends in another error', async () => {
  let seed = 5; const rnd = n => (seed = (seed * 48271) % 2147483647) % n; const good = '<cols><col min="2" max="3" hidden="1"/></cols><sheetData><row r="1" hidden="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><f>1+1</f><v>2</v></c></row></sheetData><mergeCells><mergeCell ref="A1:B2"/></mergeCells>';
  for (let i = 0; i < 400; i++) { const t = [...good]; for (let k = 0; k < 1 + rnd(6); k++) t[rnd(t.length)] = '<>"/= 9A:'[rnd(9)]; await scan(small(t.join(''))).catch(e => { if (!(e instanceof ScanError)) throw e; }); }
});

// ---- drawings, charts and rules
const X = 'xmlns:xdr="x" xmlns:a="a" xmlns:c="c" xmlns:r="r" xmlns:mc="m" xmlns:a14="n"';
const drawn = (body, more = [], links = []) => scan(small('<sheetData/><drawing r:id="d"/>', [['xl/worksheets/_rels/sheet1.xml.rels', rels([['d', 'drawing', '../drawings/d.xml']])], ['xl/drawings/d.xml', `<xdr:wsDr ${X}>${body}</xdr:wsDr>`], ['xl/drawings/_rels/d.xml.rels', rels(links)], ...more]));
const picture = cut => `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="P"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="i"/><a:srcRect ${cut}/></xdr:blipFill></xdr:pic>`, image = [[['xl/media/i.png', 'x']], [['i', 'image', '../media/i.png']]];
test('a picture that is not cropped, or was made larger, is not reported', async () => { for (const cut of ['', 'l="0" b="0"', 'l="-9000"', 'r="400"']) assert.deepEqual(ids(await drawn(picture(cut), ...image)), [], cut); });
test('a crop is read in thousandths and in percent', async () => { for (const cut of ['l="12500"', 'l="12.5%"']) assert.match(pick(await drawn(picture(cut), ...image), 'crops')[0].detail, /cut off: 13% at the left$/); });
test('visible shapes and form buttons are not called hidden, and older copies are not counted twice', async () => {
  const shape = (more, inner = '') => `<xdr:sp><xdr:nvSpPr><xdr:cNvPr id="1" name="Box" ${more}>${inner}</xdr:cNvPr></xdr:nvSpPr><xdr:txBody><a:p><a:r><a:t>pay</a:t></a:r></a:p></xdr:txBody></xdr:sp>`;
  assert.deepEqual(ids(await drawn(shape(''))), []); assert.deepEqual(ids(await drawn(shape('hidden="1"', '<a:extLst><a:ext><a14:compatExt spid="_x0000_s1025"/></a:ext></a:extLst>'))), []);
  assert.equal(pick(await drawn(`<mc:AlternateContent><mc:Choice>${shape('hidden="1"')}</mc:Choice><mc:Fallback>${shape('hidden="1"')}</mc:Fallback></mc:AlternateContent>`), 'shapes').length, 1);
});
const chart = f => drawn('<xdr:graphicFrame><xdr:nvGraphicFramePr><xdr:cNvPr id="1" name="C"/></xdr:nvGraphicFramePr><a:graphic><a:graphicData><c:chart r:id="i"/></a:graphicData></a:graphic></xdr:graphicFrame>', [['xl/charts/c.xml', `<c:chartSpace ${X}><c:ser><c:tx><c:v>typed name</c:v></c:tx><c:val><c:numRef><c:f>${f}</c:f><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>5</c:v></c:pt><c:pt idx="1"><c:v>6</c:v></c:pt><c:pt idx="2"><c:v>7</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:chartSpace>`]], [['i', 'chart', '../charts/c.xml']]);
test('a chart that keeps numbers from elsewhere is reported', async () => {
  const [c] = pick(await chart('[1]Pay!$B$1:$B$3'), 'copies'); assert.equal(c.count, 3); assert.match(c.detail, /3 values kept by the chart, from another workbook/);
  assert.match(pick(await chart('#REF!'), 'copies')[0].detail, /a place that is gone/); assert.deepEqual(ids(await chart('S!$B$1:$B$3')), []);
});
test('a rule is reported only when it can hide a cell', async () => {
  const rule = (dxf, style = '') => scan(small('<sheetData><row r="1"><c r="A1" s="0"><v>1</v></c></row></sheetData><conditionalFormatting sqref="A1:A9"><cfRule dxfId="0"/></conditionalFormatting>', [['xl/styles.xml', `<styleSheet ${NS}><fonts><font/></fonts><fills><fill><patternFill ${style ? 'patternType="solid"><fgColor rgb="' + style + '"/></patternFill>' : '/>'}</fill></fills><cellXfs><xf fontId="0" fillId="0"/></cellXfs><dxfs><dxf>${dxf}</dxf></dxfs></styleSheet>`]], [['t', 'styles', 'styles.xml']]));
  const white = '<font><color rgb="FFFFFFFF"/></font>', red = '<fill><patternFill><bgColor rgb="FFFF0000"/></patternFill></fill>';
  assert.deepEqual(ids(await rule(white)), ['rules']); assert.deepEqual(ids(await rule('<numFmt numFmtId="170" formatCode=";;;"/>')), ['rules']); assert.deepEqual(ids(await rule('<font><color rgb="FFFF0000"/></font>' + red)), ['rules']);
  assert.deepEqual(ids(await rule(white + red)), []); assert.deepEqual(ids(await rule(white, 'FF112233')), []); assert.deepEqual(ids(await rule(red)), []);
});
test('black text on a black background is found, however the black is written', async () => {
  for (const fg of ['<fgColor rgb="FF000000"/>', '<fgColor theme="1"/>', '<fgColor indexed="64"/>', '<fgColor indexed="8"/>', '']) for (const ink of ['', '<color theme="1"/>', '<color rgb="FF000000"/>', '<color auto="1"/>']) {
    const x = await scan(small('<sheetData><row r="1"><c r="A1" s="1"><v>1</v></c><c r="B1"><v>2</v></c></row></sheetData>', [['xl/styles.xml', `<styleSheet ${NS}><fonts><font>${ink}</font></fonts><fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid">${fg}</patternFill></fill></fills><cellXfs><xf fontId="0" fillId="0"/><xf fontId="0" fillId="1"/></cellXfs></styleSheet>`], ['xl/theme.xml', '<theme><clrScheme><dk1><sysClr val="windowText" lastClr="000000"/></dk1><lt1><sysClr val="window" lastClr="FFFFFF"/></lt1></clrScheme></theme>']], [['t', 'styles', 'styles.xml'], ['h', 'theme', 'theme.xml']]));
    assert.deepEqual(ids(x), ['pale'], fg + ink); assert.match(pick(x, 'pale')[0].detail, /1 cell, such as A1/);
  }
});
