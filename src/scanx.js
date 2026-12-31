/* Excess Baggage: reads a newer Excel file (.xlsx, .xlsm) and lists what it still carries.
 * No dependencies. Works in a browser and in Node 20 or later. The file is only read, never changed. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./scan.js'));
  else root.ExcessBaggageX = factory(root.ExcessBaggage);
})(typeof self !== 'undefined' ? self : this, function (old) {
  'use strict';

  const { ScanError, cellName } = old;

  const MOST = 256 * 1024 * 1024;      // unpacked bytes read from one file, so that a zip bomb can't fill the memory

  // ---------------------------------------------------------------- zip

  function readZip(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), n = bytes.length;
    let end = -1;
    for (let p = n - 22; p >= Math.max(0, n - 65557); p--) if (v.getUint32(p, true) === 0x06054B50) { end = p; break; }
    if (end < 0) throw new ScanError('damaged');
    const count = v.getUint16(end + 10, true), parts = new Map();
    let p = v.getUint32(end + 16, true);
    for (let i = 0; i < count; i++) {
      if (p + 46 > n || v.getUint32(p, true) !== 0x02014B50) throw new ScanError('damaged');
      const nameLen = v.getUint16(p + 28, true), local = v.getUint32(p + 42, true), packed = v.getUint32(p + 20, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/').replace(/^\//, '');
      if (local + 30 > n || v.getUint32(local, true) !== 0x04034B50) throw new ScanError('damaged');
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      if (from + packed > n) throw new ScanError('damaged');
      if (!name.endsWith('/')) parts.set(name.toLowerCase(), { name, method: v.getUint16(p + 10, true), locked: v.getUint16(p + 8, true) & 1, offset: local, length: from + packed - local, from, packed });
      p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return parts;
  }

  async function unpack(bytes, part, budget) {
    const raw = bytes.subarray(part.from, part.from + part.packed);
    if (part.locked || (part.method !== 0 && part.method !== 8)) throw new ScanError('damaged');
    if (part.method === 0) return raw;
    const chunks = []; let size = 0;
    const reader = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    for (;;) {
      let step; try { step = await reader.read(); } catch { throw new ScanError('damaged'); }
      if (step.done) break;
      size += step.value.length; budget.left -= step.value.length;
      if (budget.left < 0) { reader.cancel().catch(() => {}); throw new ScanError('too-large'); }
      chunks.push(step.value);
    }
    const out = new Uint8Array(size); let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  }

  // ---------------------------------------------------------------- xml

  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  const plain = s => (s.includes('&') ? s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w{2,4}));/gi, (m, h, d, n) => { const c = h ? parseInt(h, 16) : d ? +d : -1; return c >= 0 ? (c <= 0x10FFFF ? String.fromCodePoint(c) : '') : ENT[n] || m; }) : s);
  const bare = s => s.slice(s.indexOf(':') + 1);
  /** Calls open(name, attributes) and close(name, text). Names come without their prefix. text is the text directly inside. */
  function walk(xml, open, close) {
    const texts = [''];
    for (let p = 0; p < xml.length;) {
      let lt = xml.indexOf('<', p); if (lt < 0) lt = xml.length;
      if (lt > p) texts[texts.length - 1] += plain(xml.slice(p, lt));
      if (lt === xml.length) return;
      if (xml.startsWith('<!--', lt)) { const e = xml.indexOf('-->', lt); if (e < 0) return; p = e + 3; continue; }
      if (xml.startsWith('<![CDATA[', lt)) { const e = xml.indexOf(']]>', lt); if (e < 0) return; texts[texts.length - 1] += xml.slice(lt + 9, e); p = e + 3; continue; }
      let gt = lt + 1, quote = '';
      for (; gt < xml.length; gt++) { const c = xml[gt]; if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break; }
      if (gt >= xml.length) return;
      p = gt + 1;
      const c = xml[lt + 1];
      if (c === '?' || c === '!') continue;
      if (c === '/') { const t = texts.length > 1 ? texts.pop() : ''; if (close) close(bare(xml.slice(lt + 2, gt).trim()), t); continue; }
      const self = xml[gt - 1] === '/', inside = xml.slice(lt + 1, self ? gt - 1 : gt), sp = inside.search(/\s/), name = bare(sp < 0 ? inside : inside.slice(0, sp)), raw = sp < 0 ? '' : inside.slice(sp);
      const attrs = {}; let m; const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      while ((m = re.exec(raw))) attrs[bare(m[1])] = plain(m[2] !== undefined ? m[2] : m[3]);
      open(name, attrs);
      if (self) { if (close) close(name, ''); } else texts.push('');
    }
  }
  const yes = v => v === '1' || v === 'true';
  const decode = b => ((b[0] === 0xFF && b[1] === 0xFE) || (b[0] === 0x3C && !b[1]) ? new TextDecoder('utf-16le') : (b[0] === 0xFE && b[1] === 0xFF) || (!b[0] && b[1] === 0x3C) ? new TextDecoder('utf-16be') : new TextDecoder()).decode(b);
  const many = (n, one, more) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more || one + 's'}`;
  const clean = s => String(s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

  function join(folder, target) {
    if (target.startsWith('/')) return target.slice(1);
    const out = folder ? folder.split('/') : [];
    for (const s of target.split('/')) if (s === '..') out.pop(); else if (s && s !== '.') out.push(s);
    return out.join('/');
  }
  function split(ref) { const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref || ''); return m ? [+m[2] - 1, [...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1] : null; }
  function area(ref) { const [a, b] = String(ref).split(':').map(split); return a ? [a[0], a[1], (b || a)[0], (b || a)[1]] : null; }
  const within = (q, r, c) => r >= q[0] && r <= q[2] && c >= q[1] && c <= q[3];

  // ---------------------------------------------------------------- scan

  async function scan(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    const parts = readZip(bytes), budget = { left: MOST };
    const has = n => parts.has(n.toLowerCase());
    const xml = async n => (has(n) ? decode(await unpack(bytes, parts.get(n.toLowerCase()), budget)) : '');
    const spot = n => { const p = parts.get(String(n).toLowerCase()); return p ? [{ offset: p.offset, length: p.length }] : []; };
    const rels = async part => {
      const cut = part.lastIndexOf('/'), folder = part.slice(0, Math.max(0, cut)), out = new Map();
      walk(await xml(`${folder ? folder + '/' : ''}_rels/${part.slice(cut + 1)}.rels`), (n, a) => {
        if (n === 'Relationship' && a.Id) out.set(a.Id, { kind: (a.Type || '').split('/').pop(), out: a.TargetMode === 'External', target: a.TargetMode === 'External' ? a.Target || '' : join(folder, a.Target || '') });
      });
      return out;
    };
    const kindOf = (map, kind) => [...map.values()].filter(r => r.kind === kind);

    const top = await rels(''), main = kindOf(top, 'officeDocument')[0];
    if (!main || !has(main.target)) throw new ScanError(has('mimetype') ? 'ods' : 'no-workbook');
    if (/\.bin$/i.test(main.target)) throw new ScanError('xlsb');
    const book = main.target, links = await rels(book);
    const findings = [], add = (id, items) => { if (items.length) findings.push({ id, items }); };
    const item = (text, detail, places) => ({ text: clean(text) || '(no name)', detail, places });

    // ---- the workbook part
    const sheets = [], names = [], paths = new Map(), props = {}; let root = '', name = null;
    const path = (t, d, p) => { t = clean(t); if (t && !paths.has(t)) paths.set(t, item(t, d, p)); };
    walk(await xml(book), (n, a) => {
      if (!root) root = n;
      if (n === 'sheet') sheets.push({ name: a.name || '', state: { hidden: 1, veryhidden: 2 }[(a.state || '').toLowerCase()] || 0, id: a.id, cells: 0, rows: new Set(), cols: [], inside: 0, pale: [], filter: null });
      else if (n === 'definedName') name = yes(a.hidden) && !/^_xlnm\./i.test(a.name || '') ? a : null;
      else if (n === 'absPath' && a.url) path(a.url, 'The folder it was last saved in', spot(book));
    }, (n, t) => { if (n === 'definedName' && name) { names.push(item(name.name, t.slice(0, 160), spot(book))); name = null; } });
    if (root !== 'workbook') throw new ScanError('no-workbook');

    // ---- styles: which ones paint a cell so that nobody sees it
    const theme = []; const themePart = kindOf(links, 'theme')[0];
    if (themePart) { let on = false; walk(await xml(themePart.target), (n, a) => { if (n === 'clrScheme') on = true; else if (on && (n === 'srgbClr' || n === 'sysClr') && theme.length < 12) theme.push((a.lastClr || a.val || '').toUpperCase().slice(-6)); }, n => { if (n === 'clrScheme') on = false; }); }
    // Excel counts theme colours as light 1, dark 1, light 2, dark 2, while the theme lists dark before light
    const THEME = i => theme[[1, 0, 3, 2][i] ?? i];
    const colour = a => (a.tint && +a.tint ? null : a.rgb ? a.rgb.toUpperCase().slice(-6) : a.theme !== undefined ? THEME(+a.theme) || null : ['1', '9', '65'].includes(a.indexed) ? 'FFFFFF' : ['0', '8', '64'].includes(a.indexed) ? '000000' : null);
    const fonts = [], fills = [], papers = [], formats = {}, invisible = new Map(), dxfs = []; const stylePart = kindOf(links, 'styles')[0];
    if (stylePart) {
      let list = '', xf = 0;
      walk(await xml(stylePart.target), (n, a) => {
        if (['fonts', 'fills', 'cellXfs', 'cellStyleXfs', 'dxfs', 'numFmts'].includes(n)) list = n;
        else if (list === 'numFmts' && n === 'numFmt') formats[a.numFmtId] = a.formatCode || '';
        else if (list === 'fonts' && n === 'font') fonts.push('000000');
        else if (list === 'fonts' && n === 'color') fonts[fonts.length - 1] = yes(a.auto) ? '000000' : colour(a);
        else if (list === 'fills' && n === 'patternFill') fills.push(a.patternType === 'solid' ? 'unknown' : !a.patternType || a.patternType === 'none' ? 'FFFFFF' : 'pattern');
        else if (list === 'fills' && n === 'gradientFill') fills.push('pattern');
        else if (list === 'fills' && n === 'fgColor' && fills[fills.length - 1] === 'unknown') fills[fills.length - 1] = colour(a) || 'other';
        else if (list === 'cellXfs' && n === 'xf') {
          const ink = fonts[+a.fontId || 0], fill = fills[+a.fillId || 0] ?? 'FFFFFF', paper = fill === 'unknown' ? '000000' : fill;   // a plain fill with no colour is black
          papers.push(paper);
          if (/^;;;/.test(formats[a.numFmtId] || '')) invisible.set(xf, 'a number format that shows nothing');
          else if (ink && ink === paper) invisible.set(xf, 'the same colour for the text and its background');
          xf++;
        }
        // The styles that rules use. Here a plain fill keeps its colour in bgColor.
        else if (list === 'dxfs' && n === 'dxf') dxfs.push({ ink: null, paper: null, blank: false, in: '' });
        else if (list === 'dxfs' && dxfs.length) {
          const d = dxfs[dxfs.length - 1];
          if (n === 'font' || n === 'fill' || n === 'border') d.in = n;
          else if (n === 'numFmt') d.blank = /^;;;/.test(a.formatCode || '');
          else if (n === 'color' && d.in === 'font') d.ink = colour(a);
          else if (n === 'patternFill' && a.patternType && a.patternType !== 'solid' && a.patternType !== 'none') d.paper = 'pattern';
          else if (n === 'gradientFill') d.paper = 'pattern';
          else if (n === 'bgColor' && d.in === 'fill' && d.paper !== 'pattern') d.paper = colour(a) || 'other';
        }
      }, n => { if (n === list) list = ''; });
    }

    // ---- shared texts
    const strings = [], used = new Set(); const sst = kindOf(links, 'sharedStrings')[0];
    if (sst) { let s = null, aid = 0; walk(await xml(sst.target), n => { if (n === 'si') s = ''; else if (n === 'rPh') aid++; }, (n, t) => { if (n === 't' && s !== null && !aid) s += t; else if (n === 'rPh') aid--; else if (n === 'si') { strings.push(s || ''); s = null; } }); }

    // ---- sheets
    const people = new Map(), notes = [], printers = new Map(), crops = [], shapes = [], rules = [], drawn = [];
    const person = (t, d, p) => { t = clean(t); if (!t) return; if (!people.has(t)) people.set(t, { roles: new Map(), places: [] }); const q = people.get(t); q.roles.set(d, (q.roles.get(d) || 0) + 1); if (p[0] && !q.places.some(x => x.offset === p[0].offset)) q.places.push(...p); };
    const cards = new Map();
    for (const r of kindOf(links, 'person')) walk(await xml(r.target), (n, a) => { if (n === 'person') { cards.set(a.id, a.displayName || ''); person(a.displayName || a.userId, 'listed as a person who comments', spot(r.target)); if (/@/.test(a.userId || '')) person(a.userId.split('::').find(x => x.includes('@')) || a.userId, 'sign-in name of a person who comments', spot(r.target)); } });
    /** Pictures, shapes and charts on one sheet */
    async function drawing(part, where) {
      const mine = await rels(part), stack = []; let old = 0, text = false;      // old: inside the copy kept for older programs
      walk(await xml(part), (n, a) => {
        if (n === 'Fallback') old++;
        else if (old) return;
        else if (['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame'].includes(n)) stack.push({ kind: n, name: '', off: false, control: false, text: '', cut: null, image: '' });
        else if (!stack.length) return;
        const o = stack[stack.length - 1];
        if (n === 'cNvPr') { o.name = o.name || a.name || ''; o.off = o.off || yes(a.hidden); }
        else if (n === 'compatExt') o.control = true;                              // a button or box from the form tools, drawn elsewhere
        else if (n === 'blip' && a.embed && mine.get(a.embed)) o.image = mine.get(a.embed).target;
        else if (n === 'srcRect') o.cut = ['l', 't', 'r', 'b'].map(k => (/%$/.test(a[k] || '') ? parseFloat(a[k]) : (+a[k] || 0) / 1000));
        else if (n === 't') text = true;
        else if (n === 'chart' && a.id && mine.get(a.id)) drawn.push([mine.get(a.id).target, where]);
      }, (n, t) => {
        if (n === 'Fallback') old--;
        else if (old || !stack.length) return;
        else if (n === 't' && text) { stack[stack.length - 1].text += (stack[stack.length - 1].text ? ' ' : '') + t; text = false; }
        else if (n === stack[stack.length - 1].kind) {
          const o = stack.pop();
          if (o.off && !o.control) shapes.push(item(o.text || o.name, `${where}, ${o.kind === 'pic' ? 'a hidden picture' : o.kind === 'graphicFrame' ? 'a hidden chart or other object' : o.text ? 'text in a hidden shape' : 'a hidden shape'}`, spot(o.kind === 'pic' && has(o.image) ? o.image : part)));
          if (o.kind === 'pic' && o.cut && o.image && has(o.image) && o.cut.some(x => x >= 0.5)) {
            const sides = ['left', 'top', 'right', 'bottom'].map((x, i) => o.cut[i] >= 0.5 && `${Math.round(o.cut[i])}% at the ${x}`).filter(Boolean);
            crops.push(item(o.name, `${where}, cut off: ${sides.join(', ')}`, spot(o.image)));
          }
        }
      });
    }
    for (const s of sheets) {
      const link = links.get(s.id); s.part = link && !link.out ? link.target : '';
      s.type = link ? link.kind : ''; if (!s.part) continue;
      const mine = await rels(s.part), skip = [];
      if (s.type !== 'worksheet') { for (const d of kindOf(mine, 'drawing')) await drawing(d.target, s.name); continue; }
      for (const t of kindOf(mine, 'table')) walk(await xml(t.target), (n, a) => { if (n === 'table' && area(a.ref)) skip.push(area(a.ref)); });
      let row = -1, col = -1, cell = null, full = false; const hide = new Set(), filled = new Map(), merges = []; let zone = '';
      walk(await xml(s.part), (n, a) => {
        if (n === 'c') { const at = split(a.r); if (at) [row, col] = at; else col++; cell = a; full = false; }
        else if (n === 'row') { row = a.r ? +a.r - 1 : row + 1; col = -1; if (yes(a.hidden)) hide.add(row); }
        else if (n === 'col' && yes(a.hidden)) s.cols.push([+a.min - 1, Math.min(+a.max, 16384) - 1]);
        else if (n === 'mergeCell' && area(a.ref)) merges.push(area(a.ref));
        else if (n === 'conditionalFormatting') zone = a.sqref || '';
        else if (n === 'cfRule' && a.dxfId !== undefined && dxfs[+a.dxfId]) {
          const d = dxfs[+a.dxfId], areas = zone.split(/\s+/).map(area).filter(Boolean); let n = 0, seen = d.blank;
          for (const [k, style] of filled) if (areas.some(q => within(q, Math.floor(k / 16384), k % 16384))) { n++; if (d.ink && d.ink === (d.paper || papers[style] || 'FFFFFF')) seen = true; }
          if (seen || (d.ink && d.ink === d.paper)) rules.push(item(`${s.name}, ${zone.slice(0, 120)}`, `${d.blank ? 'Can show nothing at all' : 'Can give the text the colour of its background'}. ${many(n, 'filled cell')} there now`, spot(s.part)));
        }
        else if (n === 'autoFilter') s.filter = a.ref || null;
        else if (n === 'hyperlink' && a.id && mine.get(a.id) && mine.get(a.id).out) path(mine.get(a.id).target, `A link in a cell of ${s.name}`, spot(s.part));
        else if (n === 'f' || n === 'is') full = true;
      }, (n, t) => {
        if (n === 'v' && cell) { if (t !== '') full = true; if (cell.t === 's') used.add(+t); }
        else if (n === 'c' && cell) {
          if (full) {
            s.cells++; filled.set(row * 16384 + col, +cell.s || 0);
            if (hide.has(row) || s.cols.some(c => col >= c[0] && col <= c[1])) s.inside++;
            const why = invisible.get(+cell.s || 0);
            if (why && !skip.some(q => within(q, row, col))) s.pale.push([cellName(row, col), why]);
          }
          cell = null;
        }
      });
      s.rows = hide;
      // Excel shows only the first cell of a merged block. Some programs leave values in the others.
      s.under = [];
      for (const q of merges) {
        const first = q[0] * 16384 + q[1], wide = q[3] - q[1] + 1;
        const at = (q[2] - q[0] + 1) * wide <= filled.size ? Array.from({ length: (q[2] - q[0] + 1) * wide }, (_, i) => (q[0] + Math.floor(i / wide)) * 16384 + q[1] + i % wide) : [...filled.keys()].filter(k => within(q, Math.floor(k / 16384), k % 16384));
        for (const k of at) if (k !== first && filled.has(k)) s.under.push(cellName(Math.floor(k / 16384), k % 16384));
      }
      for (const d of kindOf(mine, 'drawing')) await drawing(d.target, s.name);
      for (const c of kindOf(mine, 'comments')) {
        const who = []; let at = null, text = '';
        walk(await xml(c.target), (n, a) => { if (n === 'comment') { at = a; text = ''; } }, (n, t) => {
          if (n === 'author') who.push(t);
          else if (n === 't' && at) text += t;
          else if (n === 'comment' && at) {
            const by = who[+at.authorId] || '';
            // A threaded comment leaves a copy here under a made-up author, "tc=" and an id
            if (!/^tc=/.test(by)) { person(by, 'wrote a comment', spot(c.target)); notes.push(item(text, `${s.name}, cell ${at.ref}${by ? ', by ' + clean(by) : ''}`, spot(c.target))); }
            at = null;
          }
        });
      }
      for (const c of kindOf(mine, 'threadedComment')) { let at = null; walk(await xml(c.target), (n, a) => { if (n === 'threadedComment') at = a; }, (n, t) => { if (n === 'text' && at) { const by = cards.get(at.personId) || ''; person(by, 'wrote a comment', spot(c.target)); notes.push(item(t, `${s.name}, cell ${at.ref}${by ? ', by ' + clean(by) : ''}`, spot(c.target))); } }); }
      for (const p of kindOf(mine, 'printerSettings')) if (has(p.target)) {
        const b = await unpack(bytes, parts.get(p.target.toLowerCase()), budget), t = new TextDecoder('utf-16le').decode(b.subarray(0, 64)).split('\0')[0];
        if (/^[\x20-\uD7FF]{3,}$/.test(t)) printers.set(t, [...(printers.get(t) || []), ...spot(p.target)]);
      }
    }

    // ---- copies of other workbooks
    const copies = [];
    for (const r of kindOf(links, 'externalLink')) {
      const target = [...(await rels(r.target)).values()].find(x => x.out), where = target ? decodeURI2(target.target) : '';
      const titles = [], sets = new Map(); let set = null, at = null;
      walk(await xml(r.target), (n, a) => {
        if (n === 'sheetName') titles.push(a.val || ''); else if (n === 'sheetData') { set = +a.sheetId || 0; if (!sets.has(set)) sets.set(set, []); } else if (n === 'cell') at = a;
      }, (n, t) => { if (n === 'v' && at && set !== null) sets.get(set).push([at.r || '', !at.t || at.t === 'n' ? +t : at.t === 'b' ? t === '1' : t]); else if (n === 'cell') at = null; else if (n === 'sheetData') set = null; });
      if (where) path(where, 'A workbook its formulas use', spot(r.target));
      for (const [i, values] of sets) if (values.length) copies.push({ ...item(where || 'Another workbook', `${many(values.length, 'value')}${titles[i] ? ' from sheet ' + titles[i] : ''}`, spot(r.target)), count: values.length, values: values.filter(x => split(x[0])).slice(0, 60) });
    }
    // A chart keeps its own copy of the numbers it draws, also when they come from another workbook or a sheet that is gone
    for (const [part, where] of drawn) {
      let from = '', inside = 0, n = 0; const by = new Map();
      walk(await xml(part), a => { if (/Cache$|^lvl$/.test(a)) inside++; }, (a, t) => {
        if (/Cache$|^lvl$/.test(a)) { inside--; if (!inside && n && from) { const k = by.get(from) || 0; by.set(from, k + n); } if (!inside) n = 0; }
        else if (a === 'f') from = /\[[^\]]+\]/.test(t) ? 'another workbook' : /#REF!/.test(t) ? 'a place that is gone' : '';
        else if (a === 'v' && inside && t !== '') n++;
      });
      for (const [k, count] of by) copies.push({ ...item(`Chart on ${where}`, `${many(count, 'value')} kept by the chart, from ${k}`, spot(part)), count });
    }
    add('copies', copies);

    // ---- pivot table data
    const pivots = [], lists = [];
    for (const r of kindOf(links, 'pivotCacheDefinition')) {
      const fields = []; let kept = 0, rows = 0;
      walk(await xml(r.target), (n, a) => { if (n === 'cacheField') { fields.push({ name: a.name || '', n: 0 }); } else if (fields.length && 'snbdem'.includes(n) && n.length === 1) { fields[fields.length - 1].n++; kept++; } else if (n === 'worksheetSource' && a.id) return; });
      const rec = kindOf(await rels(r.target), 'pivotCacheRecords')[0];
      if (rec) walk(await xml(rec.target), n => { if (n === 'r') rows++; });
      const heads = fields.map(f => f.name).filter(Boolean);
      if (rows) pivots.push({ ...item(`${many(rows, 'row')}, ${many(fields.length, 'column')}`, 'A full copy of the data behind a pivot table', [...spot(r.target), ...spot(rec.target)]), count: rows, values: heads.slice(0, 60) });
      else if (kept) for (const f of fields) if (f.n) lists.push(item(f.name, `${many(f.n, 'different value')} kept, though the rows are gone`, spot(r.target)));
    }
    add('pivot', pivots); add('lists', lists);

    // ---- hidden things
    add('hidden', sheets.filter(s => s.state).map(s => ({ ...item(s.name, `${s.state === 2 ? 'Very hidden sheet, not in Excel’s Unhide list' : 'Hidden sheet'}, ${many(s.cells, 'filled cell')}`, spot(s.part)), count: s.cells })));
    add('rows', sheets.filter(s => !s.state && (s.rows.size || s.cols.length)).map(s => {
      const cols = s.cols.reduce((n, c) => n + c[1] - c[0] + 1, 0);
      return item(s.name, [s.rows.size && many(s.rows.size, 'hidden row'), cols && many(cols, 'hidden column')].filter(Boolean).join(', ') + ` with ${many(s.inside, 'filled cell')}${s.rows.size && s.filter ? '. A filter is on, so it may hide some of them' : ''}`, spot(s.part));
    }));
    add('pale', sheets.filter(s => s.pale.length).map(s => ({ ...item(s.name, `${many(s.pale.length, 'cell')}, such as ${s.pale.slice(0, 5).map(x => x[0]).join(', ')}: ${[...new Set(s.pale.map(x => x[1]))].join('; ')}`, spot(s.part)), count: s.pale.length })));
    add('under', sheets.filter(s => s.under && s.under.length).map(s => ({ ...item(s.name, `${many(s.under.length, 'cell')}, such as ${s.under.slice(0, 5).join(', ')}`, spot(s.part)), count: s.under.length })));
    add('rules', rules); add('shapes', shapes); add('crops', crops);
    add('names', names); add('notes', notes);
    if (sst) add('orphans', strings.map((t, i) => [t, i]).filter(([t, i]) => t.trim() && !used.has(i)).map(([t]) => item(t.slice(0, 300), 'No cell uses this text', spot(sst.target))));

    // ---- people, mail and dates
    // Some programs write a wrong address for these two parts, so the usual place is tried as well
    const doc = (kind, usual) => { const r = kindOf(top, kind)[0]; return r && has(r.target) ? r : has(usual) ? { target: usual } : null; };
    const core = doc('core-properties', 'docProps/core.xml'), app = doc('extended-properties', 'docProps/app.xml'), custom = kindOf(top, 'custom-properties')[0], extra = [], mail = [];
    if (core) walk(await xml(core.target), () => {}, (n, t) => { props[n] = t; });
    if (props.creator) person(props.creator, 'made the file', spot(core.target));
    if (props.lastModifiedBy) person(props.lastModifiedBy, 'saved it last', spot(core.target));
    if (app) walk(await xml(app.target), () => {}, (n, t) => { if (n === 'Company') person(t, 'company', spot(app.target)); else if (n === 'Manager') person(t, 'manager', spot(app.target)); else if (n === 'Application') props.app = t; });
    if (custom) { let at = null; walk(await xml(custom.target), (n, a) => { if (n === 'property') at = a.name || ''; }, (n, t) => {
      if (n === 'property') at = null; else if (at !== null && n !== 'Properties' && t.trim()) {
        const label = { _AuthorEmail: 'E-mail address of the sender', _AuthorEmailDisplayName: 'Name of the sender', _EmailSubject: 'Subject of the e-mail' }[at];
        if (label) mail.push(item(t, label, spot(custom.target))); else if (at !== '_AdHocReviewCycleID' && at !== '_PreviousAdHocReviewCycleID' && at !== '_NewReviewCycle') extra.push(item(t.slice(0, 160), `Property ${clean(at)}`, spot(custom.target)));
      } }); }
    add('mail', mail);
    add('people', [...people].map(([t, q]) => { const d = [...q.roles].map(([r, n]) => (r === 'wrote a comment' ? `wrote ${many(n, 'comment')}` : r)).join(', '); return item(t, d[0].toUpperCase() + d.slice(1), q.places); }));

    // ---- where the file has been
    for (const r of kindOf(links, 'connections')) walk(await xml(r.target), (n, a) => {
      if (n === 'connection' && a.sourceFile) path(a.sourceFile, `Connection ${a.name || ''}`, spot(r.target));
      // Only the server, file and database. A password in the text is not repeated.
      if (n === 'dbPr' && a.connection) for (const m of a.connection.matchAll(/(?:^|;)\s*(Data Source|Server|Initial Catalog|Database|DBQ)\s*=\s*([^;]+)/gi)) path(m[2], `${m[1]} of a database connection`, spot(r.target));
      if ((n === 'webPr' || n === 'textPr') && (a.url || a.sourceFile)) path(a.url || a.sourceFile, 'Source of a connection', spot(r.target));
    });
    add('paths', [...paths.values()]); add('printers', [...printers].map(([t, p]) => item(t, 'Printer', p))); add('props', extra);

    // ---- files inside the file
    const packed = [];
    for (const p of parts.values()) {
      if (/^xl\/embeddings\//i.test(p.name)) packed.push(item(p.name.split('/').pop(), `A whole file placed inside, ${many(Math.max(1, Math.round(p.packed / 1024)), 'KB', 'KB')} packed`, spot(p.name)));
      else if (/^xl\/model\//i.test(p.name)) packed.push(item('Data model', `Tables loaded by Power Pivot, ${many(Math.max(1, Math.round(p.packed / 1024)), 'KB', 'KB')} packed`, spot(p.name)));
    }
    add('inside', packed);
    add('macros', [...parts.values()].filter(p => /(^|\/)vbaProject\.bin$/i.test(p.name)).map(p => item(p.name.split('/').pop(), 'Macros, not opened by this page', spot(p.name))));

    // ---- the picture: each part of the zip gets the colour of what it holds. The bytes are packed, so they can't be read as text.
    const kinds = new Uint8Array(bytes.length).fill(4), order = [...parts.values()].sort((a, b) => a.offset - b.offset);
    for (const p of order) kinds.fill(/sharedstrings|docprops|comment|person|externallink.*rels|printersettings/i.test(p.name) ? 1 : /worksheets\/[^/]+$|externallink|pivotcache|embeddings|model\//i.test(p.name) ? 2 : 3, p.offset, p.offset + p.length);
    const lastPart = order[order.length - 1], tail = lastPart ? lastPart.offset + lastPart.length : 0;
    kinds.fill(3, tail);                                  // the list of parts at the end of the zip
    const day = k => { const d = new Date(props[k] || NaN); return isNaN(d) ? null : d; };
    const partOf = o => order.find(p => o >= p.offset && o < p.offset + p.length);
    return {
      size: bytes.length, version: 'Excel 2007 or later', packed: true, encrypted: false, sheets: sheets.map(s => ({ name: s.name, state: s.state, cells: s.cells })),
      created: day('created'), saved: day('modified'), printed: day('lastPrinted'), app: props.app || '', findings, kinds, sectorSize: 512, records: parts.size, streams: order.map(p => ({ path: p.name, size: p.packed })),
      partAt: o => (partOf(o) ? `Part ${partOf(o).name}` : o >= tail ? 'List of the parts' : 'Between two parts'), recordAt: () => null,
    };
  }
  function decodeURI2(s) { try { return decodeURIComponent(s); } catch { return s; } }

  /** Tells whether an old container holds a newer workbook with a password */
  const isLocked = bytes => { const want = 'EncryptedPackage', n = Math.min(bytes.length, 1 << 24); outer: for (let i = 0; i + 32 <= n; i += 2) { for (let k = 0; k < 16; k++) if (bytes[i + k * 2] !== want.charCodeAt(k) || bytes[i + k * 2 + 1]) continue outer; return true; } return false; };

  return { scan, walk, isLocked };
});
