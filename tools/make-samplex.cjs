// Writes samples/toy-shop-budget.xlsx from nothing. Every name and number in it is made up.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', OFF = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/', PKG = 'http://schemas.openxmlformats.org/package/2006/relationships';

/** [name, text or Buffer] pairs into a zip */
function zip(parts) {
  const crc = b => zlib.crc32(b), out = [], dir = []; let at = 0;
  for (const [name, body] of parts) {
    const raw = Buffer.isBuffer(body) ? body : Buffer.from(body), packed = zlib.deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), d = Buffer.alloc(46);
    h.writeUInt32LE(0x04034B50); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x5A21, 12); h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(packed.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014B50); d.writeUInt16LE(20, 4); h.copy(d, 6, 4, 28); d.writeUInt32LE(at, 42);
    out.push(h, n, packed); dir.push(d, n); at += 30 + n.length + packed.length;
  }
  const list = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054B50); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...out, list, end]);
}
const rels = list => HEAD + `<Relationships xmlns="${PKG}">` + list.map(([id, type, target, out]) => `<Relationship Id="${id}" Type="${type.includes('/') ? type : OFF + type}" Target="${esc(target)}"${out ? ' TargetMode="External"' : ''}/>`).join('') + '</Relationships>';

function build() {
  const texts = [], S = t => { let i = texts.indexOf(t); if (i < 0) i = texts.push(t) - 1; return i; };
  const col = c => String.fromCharCode(65 + c);
  const cell = (r, c, v, s = 0) => (v === null ? '' : typeof v === 'object' ? `<c r="${col(c)}${r}" s="${s}"><f>${esc(v.f)}</f><v>${v.v}</v></c>` : typeof v === 'number' ? `<c r="${col(c)}${r}" s="${s}"><v>${v}</v></c>` : `<c r="${col(c)}${r}" s="${s}" t="s"><v>${S(v)}</v></c>`);
  const sheet = (rows, before = '', after = '') => HEAD + `<worksheet ${NS}>${before}<sheetData>` + rows.map(([r, list, more]) => `<row r="${r}"${more || ''}>${list.map((x, c) => (Array.isArray(x) ? cell(r, c, x[0], x[1]) : cell(r, c, x))).join('')}</row>`).join('') + `</sheetData>${after}</worksheet>`;

  const budget = sheet([
    [1, [['Toy shop budget (made up)', 1], 'old title, March']], [2, ['Item', 'Plan', 'Spent']], [3, ['Wooden trains', 120000, 98500]], [4, ['Kites', 45000, 47250]],
    [5, ['Rent', 180000, 180000]], [6, ['Pay', { f: '[1]Salaries!B5', v: 412000 }, 398000]], [7, ['Total', { f: 'SUM(B3:B6)', v: 757000 }, { f: 'SUM(C3:C6)', v: 723750 }]], [9, [['Bank must not see: rent is two months late', 2]]], [10, [['Loan asked for: 600000', 3]]],
  ], '', '<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells><conditionalFormatting sqref="C3:C6"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>B3</formula></cfRule></conditionalFormatting><hyperlinks><hyperlink ref="A4" r:id="rId3"/></hyperlinks><pageSetup orientation="portrait" r:id="rId2"/><drawing r:id="rId5"/><legacyDrawing r:id="rId4"/>');
  const towns = ['Pune', 'Shimla', 'Kochi', 'Surat'];
  const orders = sheet([[1, ['Order', 'Town', 'Amount']], ...Array.from({ length: 30 }, (_, i) => [i + 2, [i + 1, towns[i % 4], 500 + i * 37], i >= 20 && i < 26 ? ' hidden="1"' : ''])], '<cols><col min="4" max="4" width="0" hidden="1"/></cols>');
  const hidden = sheet([[1, ['Shimla plan', 'Cost']], [2, ['New shop', 900000]], [3, ['Fittings', 210000]]]);
  const very = sheet([[1, ['Toy', 'Cost price', 'Sale price']], [2, ['Train', 210, 499]], [3, ['Kite', 35, 120]], [4, ['Drum', 180, 420]]]);
  S('Old note: do not tell the bank about the Shimla lease');                        // no cell uses this one
  const strings = HEAD + `<sst ${NS} count="${texts.length}" uniqueCount="${texts.length}">` + texts.map(t => `<si><t>${esc(t)}</t></si>`).join('') + '</sst>';

  const printer = Buffer.alloc(220); printer.write('\\\\TOYSHOP-2\\Laser by the kettle', 0, 'utf16le');
  const xf = (font, fill, num = 0) => `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>`;
  const styles = HEAD + `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode=";;;"/></numFmts><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color theme="1"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4">${xf(0, 0)}${xf(1, 0)}${xf(2, 0)}${xf(0, 0, 164)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="1"><dxf><font><color rgb="FFFFFFFF"/></font></dxf></dxfs></styleSheet>`;
  const staff = [['Asha', 98000], ['Bose', 84000], ['Imran', 76000], ['Meena', 61000]];
  const link = HEAD + `<externalLink ${NS}><externalBook r:id="rId1"><sheetNames><sheetName val="Salaries"/></sheetNames><sheetDataSet><sheetData sheetId="0">` + staff.map(([n, v], i) => `<row r="${i + 1}"><cell r="A${i + 1}" t="str"><v>${n}</v></cell><cell r="B${i + 1}"><v>${v}</v></cell></row>`).join('') + '<row r="5"><cell r="B5"><v>412000</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>';
  const people = [['Ravi', '00000 11111', 'Pune', 2200], ['Sita', '00000 22222', 'Kochi', 5400], ['John', '00000 33333', 'Surat', 1800]];
  const pivot = HEAD + `<pivotCacheDefinition ${NS} r:id="rId1" refreshedBy="Asha" recordCount="${people.length}"><cacheSource type="worksheet"><worksheetSource ref="A1:D4" sheet="Customers"/></cacheSource><cacheFields count="4">` + ['Customer', 'Phone', 'Town', 'Spent'].map(n => `<cacheField name="${n}" numFmtId="0"><sharedItems/></cacheField>`).join('') + '</cacheFields></pivotCacheDefinition>';
  const records = HEAD + `<pivotCacheRecords ${NS} count="${people.length}">` + people.map(p => '<r>' + p.map(v => (typeof v === 'number' ? `<n v="${v}"/>` : `<s v="${v}"/>`)).join('') + '</r>').join('') + '</pivotCacheRecords>';
  const comments = HEAD + `<comments ${NS}><authors><author>Mr Bose</author></authors><commentList><comment ref="C6" authorId="0"><text><r><t>Imran left in May. Take his pay out before the bank sees this.</t></r></text></comment></commentList></comments>`;
  // A small picture with a dark lower half, which the sheet crops away, and a text box that is switched off
  const W = 120, H = 80, dots = Buffer.concat(Array.from({ length: H }, (_, y) => Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: W * 3 }, (_, i) => (y < H / 2 ? [255, 199, 44] : [35, 48, 59])[i % 3]))])));
  const chunk = (t, b) => { const x = Buffer.concat([Buffer.from(t), b]), h = Buffer.alloc(4), c = Buffer.alloc(4); h.writeUInt32BE(b.length); c.writeUInt32BE(zlib.crc32(x)); return Buffer.concat([h, x, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(dots)), chunk('IEND', Buffer.alloc(0))]);
  const anchor = (r1, r2, body) => `<xdr:twoCellAnchor><xdr:from><xdr:col>4</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r1}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>7</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${r2}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${body}<xdr:clientData/></xdr:twoCellAnchor>`;
  const box = '<a:xfrm><a:off x="2438400" y="0"/><a:ext cx="1828800" cy="571500"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
  const drawing = HEAD + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
    + anchor(1, 4, `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Shop front"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId1"/><a:srcRect b="50000"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr>${box}</xdr:spPr></xdr:pic>`)
    + anchor(5, 8, `<xdr:sp macro="" textlink=""><xdr:nvSpPr><xdr:cNvPr id="3" name="TextBox 2" hidden="1"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:spPr>${box}</xdr:spPr><xdr:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-GB"/><a:t>Draft: the Kochi shop closes in March</a:t></a:r></a:p></xdr:txBody></xdr:sp>`) + '</xdr:wsDr>';
  const vml = '<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"/><v:shape id="_x0000_s1025" type="#_x0000_t202" style="position:absolute;width:108pt;height:60pt;visibility:hidden" fillcolor="#ffffe1"><x:ClientData ObjectType="Note"><x:Anchor>3, 15, 5, 10, 5, 31, 8, 9</x:Anchor><x:Row>5</x:Row><x:Column>2</x:Column></x:ClientData></v:shape></xml>';
  const book = HEAD + `<workbook ${NS} xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="x15" xmlns:x15="http://schemas.microsoft.com/office/spreadsheetml/2010/11/main"><mc:AlternateContent><mc:Choice Requires="x15"><x15ac:absPath url="C:\\Users\\asha.k\\Desktop\\For the bank\\" xmlns:x15ac="http://schemas.microsoft.com/office/spreadsheetml/2010/11/ac"/></mc:Choice></mc:AlternateContent><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Orders" sheetId="2" r:id="rId2"/><sheet name="Shimla plan" sheetId="3" state="hidden" r:id="rId3"/><sheet name="Cost price" sheetId="4" state="veryHidden" r:id="rId4"/></sheets><externalReferences><externalReference r:id="rId8"/></externalReferences><definedNames><definedName name="LoanLimit" hidden="1">600000</definedName></definedNames><pivotCaches><pivotCache cacheId="1" r:id="rId9"/></pivotCaches></workbook>`;
  const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const types = [['xl/workbook.xml', CT + 'sheet.main+xml'], ...[1, 2, 3, 4].map(i => [`xl/worksheets/sheet${i}.xml`, CT + 'worksheet+xml']), ['xl/styles.xml', CT + 'styles+xml'], ['xl/drawings/drawing1.xml', 'application/vnd.openxmlformats-officedocument.drawing+xml'], ['xl/sharedStrings.xml', CT + 'sharedStrings+xml'], ['xl/comments1.xml', CT + 'comments+xml'], ['xl/externalLinks/externalLink1.xml', CT + 'externalLink+xml'], ['xl/pivotCache/pivotCacheDefinition1.xml', CT + 'pivotCacheDefinition+xml'], ['xl/pivotCache/pivotCacheRecords1.xml', CT + 'pivotCacheRecords+xml'], ['docProps/core.xml', 'application/vnd.openxmlformats-package.core-properties+xml'], ['docProps/app.xml', 'application/vnd.openxmlformats-officedocument.extended-properties+xml'], ['docProps/custom.xml', 'application/vnd.openxmlformats-officedocument.custom-properties+xml']];
  const prop = (n, v, i) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${i + 2}" name="${n}"><vt:lpwstr>${v}</vt:lpwstr></property>`;
  return zip([
    ['[Content_Types].xml', HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings"/><Default Extension="png" ContentType="image/png"/><Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' + types.map(([p, t]) => `<Override PartName="/${p}" ContentType="${t}"/>`).join('') + '</Types>'],
    ['_rels/.rels', rels([['rId1', 'officeDocument', 'xl/workbook.xml'], ['rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml'], ['rId3', 'extended-properties', 'docProps/app.xml'], ['rId4', 'custom-properties', 'docProps/custom.xml']])],
    ['xl/workbook.xml', book],
    ['xl/_rels/workbook.xml.rels', rels([...[1, 2, 3, 4].map(i => [`rId${i}`, 'worksheet', `worksheets/sheet${i}.xml`]), ['rId5', 'styles', 'styles.xml'], ['rId6', 'sharedStrings', 'sharedStrings.xml'], ['rId8', 'externalLink', 'externalLinks/externalLink1.xml'], ['rId9', 'pivotCacheDefinition', 'pivotCache/pivotCacheDefinition1.xml']])],
    ['xl/worksheets/sheet1.xml', budget], ['xl/worksheets/sheet2.xml', orders], ['xl/worksheets/sheet3.xml', hidden], ['xl/worksheets/sheet4.xml', very],
    ['xl/worksheets/_rels/sheet1.xml.rels', rels([['rId1', 'comments', '../comments1.xml'], ['rId2', 'printerSettings', '../printerSettings/printerSettings1.bin'], ['rId3', 'hyperlink', 'https://toyshop.example/private/kites?key=made-up', true], ['rId4', 'vmlDrawing', '../drawings/vmlDrawing1.vml'], ['rId5', 'drawing', '../drawings/drawing1.xml']])],
    ['xl/drawings/drawing1.xml', drawing], ['xl/drawings/_rels/drawing1.xml.rels', rels([['rId1', 'image', '../media/image1.png']])], ['xl/media/image1.png', png],
    ['xl/styles.xml', styles], ['xl/sharedStrings.xml', strings], ['xl/comments1.xml', comments], ['xl/drawings/vmlDrawing1.vml', vml], ['xl/printerSettings/printerSettings1.bin', printer],
    ['xl/externalLinks/externalLink1.xml', link], ['xl/externalLinks/_rels/externalLink1.xml.rels', rels([['rId1', 'externalLinkPath', 'file:///D:\\Asha\\Private\\Salary%20review.xlsx', true]])],
    ['xl/pivotCache/pivotCacheDefinition1.xml', pivot], ['xl/pivotCache/_rels/pivotCacheDefinition1.xml.rels', rels([['rId1', 'pivotCacheRecords', 'pivotCacheRecords1.xml']])], ['xl/pivotCache/pivotCacheRecords1.xml', records],
    ['docProps/core.xml', HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:creator>Asha</dc:creator><cp:lastModifiedBy>Imran (accounts)</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">2026-04-02T09:10:00Z</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">2026-11-01T12:45:00Z</dcterms:modified></cp:coreProperties>'],
    ['docProps/app.xml', HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application><Company>Little Lantern Toys (made up)</Company></Properties>'],
    ['docProps/custom.xml', HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">' + [['_EmailSubject', 'Budget for the bank, please hide the Shimla sheet'], ['_AuthorEmail', 'asha@toyshop.example'], ['Matter number', 'LOAN-0042']].map(([n, v], i) => prop(n, v, i)).join('') + '</Properties>'],
  ]);
}
module.exports = { build, zip, rels };
if (require.main === module) { const f = path.join(__dirname, '../samples/toy-shop-budget.xlsx'); fs.writeFileSync(f, build()); console.log(f, fs.statSync(f).size); }
