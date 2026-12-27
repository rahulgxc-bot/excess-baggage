/* Excess Baggage: reads an old Excel file (.xls) byte by byte and lists what it still carries.
 * No dependencies. Works in a browser and in Node. The file is only read, never changed. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ExcessBaggage = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FREE = 0xFFFFFFFF, END = 0xFFFFFFFE, FATSECT = 0xFFFFFFFD, DIFSECT = 0xFFFFFFFC;
  const SIG = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

  class ScanError extends Error {}

  // ---------------------------------------------------------------- compound file

  function readContainer(bytes) {
    for (let i = 0; i < 8; i++) if (bytes[i] !== SIG[i]) throw new ScanError('not-xls');
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const shift = v.getUint16(30, true);
    if (shift !== 9 && shift !== 12) throw new ScanError('damaged');
    const size = 1 << shift, per = size / 4;
    const count = Math.max(0, Math.ceil((bytes.length - size) / size));
    const at = s => (s + 1) * size;
    const u32 = o => (o + 4 <= bytes.length ? v.getUint32(o, true) : FREE);
    const owner = new Array(count).fill(null);           // which part of the file uses each sector

    // Where the allocation table is
    const fatSectors = [];
    for (let i = 0; i < 109; i++) {
      const s = u32(76 + i * 4);
      if (s < count) fatSectors.push(s);
    }
    let dif = v.getUint32(68, true);
    for (let guard = 0; dif < count && guard <= count; guard++) {
      owner[dif] = { type: 'table' };
      for (let i = 0; i < per - 1; i++) {
        const s = u32(at(dif) + i * 4);
        if (s < count) fatSectors.push(s);
      }
      dif = u32(at(dif) + (per - 1) * 4);
    }
    const fat = new Uint32Array(Math.max(count, fatSectors.length * per)).fill(FREE);
    fatSectors.forEach((s, n) => {
      owner[s] = { type: 'table' };
      for (let i = 0; i < per; i++) fat[n * per + i] = u32(at(s) + i * 4);
    });

    const chain = (start, table, limit) => {
      const out = [], seen = new Set();
      for (let s = start; s < limit && !seen.has(s); s = table[s]) { seen.add(s); out.push(s); }
      return out;
    };
    const claim = (sectors, info) => sectors.forEach((s, i) => { if (!owner[s]) owner[s] = { ...info, index: i }; });

    // Directory
    const dirChain = chain(v.getUint32(48, true), fat, count);
    claim(dirChain, { type: 'directory' });
    const entries = [];
    for (const s of dirChain) for (let k = 0; k < size / 128; k++) {
      const o = at(s) + k * 128;
      if (o + 128 > bytes.length) break;
      const len = v.getUint16(o + 64, true);
      let name = '';
      for (let i = 0; i + 2 < Math.min(len, 64); i += 2) name += String.fromCharCode(v.getUint16(o + i, true));
      entries.push({
        id: entries.length, name, type: bytes[o + 66], left: u32(o + 68), right: u32(o + 72), child: u32(o + 76),
        start: u32(o + 116), size: u32(o + 120), offset: o, path: null,
      });
    }
    const rootEntry = entries[0];
    if (!rootEntry) throw new ScanError('damaged');
    // The tree gives each stream its folder. An explicit stack keeps odd files from recursing for ever.
    const stack = [[rootEntry.child, '']], visited = new Set([0]);
    while (stack.length) {
      const [id, folder] = stack.pop();
      if (id >= entries.length || visited.has(id)) continue;
      visited.add(id);
      const e = entries[id];
      e.path = folder + e.name;
      stack.push([e.left, folder], [e.right, folder]);
      if (e.type === 1) stack.push([e.child, e.path + '/']);
    }

    // Small streams share one container
    const miniChain = chain(rootEntry.start, fat, count);
    const miniFatChain = chain(v.getUint32(60, true), fat, count);
    claim(miniFatChain, { type: 'table' });
    const miniFat = new Uint32Array(miniFatChain.length * per).fill(FREE);
    miniFatChain.forEach((s, n) => { for (let i = 0; i < per; i++) miniFat[n * per + i] = u32(at(s) + i * 4); });
    claim(miniChain, { type: 'mini' });
    const miniOffset = m => {
      const s = miniChain[Math.floor(m * 64 / size)];
      return s === undefined ? -1 : at(s) + (m * 64) % size;
    };
    const miniOwner = new Array(Math.floor(miniChain.length * size / 64)).fill(null);

    const streams = [];
    for (const e of entries) {
      if (e.type !== 2 || e.path === null) continue;
      const small = e.size < 4096;
      const unit = small ? 64 : size;
      const sectors = small ? chain(e.start, miniFat, miniOwner.length) : chain(e.start, fat, count);
      if (!small) claim(sectors, { type: 'stream', stream: e.path });
      else sectors.forEach(m => { miniOwner[m] = e.path; });
      const offsets = sectors.map(s => (small ? miniOffset(s) : at(s)));
      const length = Math.min(e.size, offsets.length * unit);
      const data = new Uint8Array(length);
      offsets.forEach((o, i) => {
        if (o >= 0 && i * unit < length) data.set(bytes.subarray(o, Math.min(o + Math.min(unit, length - i * unit), bytes.length)), i * unit);
      });
      streams.push({ path: e.path, name: e.name, size: length, data, unit, offsets });
    }
    // Bytes that no stream uses: free sectors, and the tail of the last sector of each stream
    const unused = [];
    for (let s = 0; s < count; s++) if (!owner[s]) {
      owner[s] = { type: 'free' };
      unused.push({ offset: at(s), length: Math.min(size, bytes.length - at(s)), kind: 'free' });
    }
    for (const st of streams) {
      const last = st.offsets[Math.floor((st.size - 1) / st.unit)], used = st.size % st.unit;
      if (st.size && used && last >= 0) unused.push({ offset: last + used, length: Math.min(st.unit - used, Math.max(0, bytes.length - last - used)), kind: 'tail' });
    }
    miniOwner.forEach((p, m) => { const o = miniOffset(m); if (!p && o >= 0 && m * 64 < rootEntry.size) unused.push({ offset: o, length: 64, kind: 'free' }); });
    return { size, count, owner, streams, unused, entries };
  }

  /** The place in the file of byte `pos` of a stream. */
  function fileOffset(stream, pos) {
    const o = stream.offsets[Math.floor(pos / stream.unit)];
    return o === undefined || o < 0 ? -1 : o + (pos % stream.unit);
  }

  // ---------------------------------------------------------------- records

  // What a record holds, in the scanner's colours: words, numbers, or Excel's own machinery.
  const WORDS = 'words', NUMBERS = 'numbers', MACHINE = 'machine';
  const RECORDS = {
    0x0006: ['FORMULA', NUMBERS, 'A formula and its last result'], 0x000A: ['EOF', MACHINE, 'End of a part'],
    0x000C: ['CALCCOUNT', MACHINE], 0x000D: ['CALCMODE', MACHINE], 0x000E: ['PRECISION', MACHINE],
    0x000F: ['REFMODE', MACHINE], 0x0010: ['DELTA', MACHINE], 0x0011: ['ITERATION', MACHINE],
    0x0012: ['PROTECT', MACHINE, 'Sheet or workbook protection'], 0x0013: ['PASSWORD', MACHINE, 'A 16-bit check of the protection password'],
    0x0014: ['HEADER', WORDS, 'Text at the top of each printed page'], 0x0015: ['FOOTER', WORDS, 'Text at the foot of each printed page'],
    0x0016: ['EXTERNCOUNT', MACHINE], 0x0017: ['EXTERNSHEET', MACHINE, 'Which sheets the formulas refer to'],
    0x0018: ['NAME', WORDS, 'A defined name'], 0x001C: ['NOTE', WORDS, 'A cell comment, with its author'],
    0x001D: ['SELECTION', MACHINE, 'The cell that was selected when the file was saved'],
    0x0022: ['DATE1904', MACHINE], 0x0023: ['EXTERNNAME', WORDS, 'A name in another workbook'],
    0x002F: ['FILEPASS', MACHINE, 'The file is encrypted'], 0x0031: ['FONT', MACHINE, 'A font'],
    0x003C: ['CONTINUE', MACHINE, 'The rest of the record before it'], 0x003D: ['WINDOW1', MACHINE, 'Window size and position'],
    0x0040: ['BACKUP', MACHINE], 0x0042: ['CODEPAGE', MACHINE], 0x004D: ['PLS', WORDS, 'Printer settings, with the printer’s name'],
    0x0051: ['DCONREF', WORDS, 'Where a pivot table took its data from'], 0x0055: ['DEFCOLWIDTH', MACHINE],
    0x0059: ['XCT', NUMBERS, 'How many rows of another workbook are kept'], 0x005A: ['CRN', NUMBERS, 'Values copied from another workbook'],
    0x005C: ['WRITEACCESS', WORDS, 'The name of the person who saved the file last'], 0x005D: ['OBJ', MACHINE, 'A drawn object'],
    0x007D: ['COLINFO', MACHINE, 'Column widths, and which columns are hidden'], 0x0085: ['BOUNDSHEET', WORDS, 'A sheet’s name, and if it is hidden'],
    0x008C: ['COUNTRY', MACHINE], 0x0092: ['PALETTE', MACHINE], 0x00A1: ['SETUP', MACHINE, 'Page setup'],
    0x00BD: ['MULRK', NUMBERS, 'Several numbers in a row'], 0x00BE: ['MULBLANK', MACHINE, 'Empty formatted cells'],
    0x00E0: ['XF', MACHINE, 'A cell format'], 0x00E5: ['MERGECELLS', MACHINE], 0x00EB: ['MSODRAWINGGROUP', MACHINE, 'Pictures'],
    0x00EC: ['MSODRAWING', MACHINE, 'Shapes'], 0x00FC: ['SST', WORDS, 'All the text of the workbook, each text once'],
    0x00FD: ['LABELSST', WORDS, 'A cell that shows a text'], 0x00FF: ['EXTSST', MACHINE], 0x0160: ['USESELFS', MACHINE],
    0x01AE: ['SUPBOOK', WORDS, 'The path of a linked workbook, and its sheet names'], 0x01B6: ['TXO', WORDS, 'Text in a box or a comment'],
    0x01B8: ['HLINK', WORDS, 'A link'], 0x0200: ['DIMENSIONS', MACHINE], 0x0201: ['BLANK', MACHINE, 'An empty formatted cell'],
    0x0203: ['NUMBER', NUMBERS, 'A number'], 0x0204: ['LABEL', WORDS, 'A text'], 0x0205: ['BOOLERR', NUMBERS],
    0x0207: ['STRING', WORDS, 'The text result of a formula'], 0x0208: ['ROW', MACHINE, 'A row’s height, and if it is hidden'],
    0x0221: ['ARRAY', NUMBERS], 0x0225: ['DEFAULTROWHEIGHT', MACHINE], 0x023E: ['WINDOW2', MACHINE], 0x027E: ['RK', NUMBERS, 'A number, packed small'],
    0x0293: ['STYLE', MACHINE, 'A cell style'], 0x041E: ['FORMAT', MACHINE, 'A number format'], 0x04BC: ['SHRFMLA', NUMBERS, 'A formula shared by several cells'],
    0x0809: ['BOF', MACHINE, 'Start of a part'], 0x00C6: ['SXDB', MACHINE, 'Pivot table data: how many rows'], 0x00C7: ['SXFDB', WORDS, 'A column of a pivot table’s data'],
    0x00C9: ['SXNUM', NUMBERS], 0x00CD: ['SXSTRING', WORDS], 0x00C8: ['SXDBB', NUMBERS],
  };

  function readRecords(data) {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength), out = [];
    for (let p = 0; p + 4 <= data.length;) {
      const id = v.getUint16(p, true), len = v.getUint16(p + 2, true);
      if (id === 0 && len === 0) break;                    // padding after the last part
      if (p + 4 + len > data.length) break;
      out.push({ id, pos: p, len });
      p += 4 + len;
    }
    return out;
  }

  class Reader {
    constructor(data, pos = 0, end = data.length) { this.d = data; this.p = pos; this.end = end; }
    get left() { return this.end - this.p; }
    u8() { return this.p < this.end ? this.d[this.p++] : (this.p++, 0); }
    u16() { return this.u8() | this.u8() << 8; }
    u32() { return (this.u16() + this.u16() * 65536); }
    f64() { const b = new Uint8Array(8); for (let i = 0; i < 8; i++) b[i] = this.u8(); return new DataView(b.buffer).getFloat64(0, true); }
    chars(n, wide) { let s = ''; for (let i = 0; i < n && this.p < this.end; i++) s += String.fromCharCode(wide ? this.u16() : this.u8()); return s; }
    /** Text with a 1 or 2 byte length and the flag byte of Excel 97 */
    text(lenBytes) { const n = lenBytes === 1 ? this.u8() : this.u16(); return n ? this.chars(n, this.u8() & 1) : (this.left > 0 && this.p++, ''); }
  }

  /** The shared strings, which may run over CONTINUE records. Returns null for a table that does not add up. */
  function readSst(data, records, index) {
    const parts = [records[index]];
    for (let i = index + 1; i < records.length && records[i].id === 0x3C; i++) parts.push(records[i]);
    let k = 0, p = parts[0].pos + 4, end = p + parts[0].len;
    const next = () => { if (++k >= parts.length) return false; p = parts[k].pos + 4; end = p + parts[k].len; return true; };
    const u8 = () => { while (p >= end) if (!next()) throw new ScanError('sst'); return data[p++]; };
    const u16 = () => u8() | u8() << 8, u32 = () => u16() + u16() * 65536;
    const out = [];
    try {
      u32();
      const unique = u32();
      for (let n = 0; n < unique; n++) {
        while (p >= end) if (!next()) throw new ScanError('sst');
        const pos = p, len = u16();
        let flags = u8(), wide = flags & 1, s = '';
        const runs = flags & 8 ? u16() : 0, ext = flags & 4 ? u32() : 0;
        for (let i = 0; i < len; i++) {
          if (p >= end) { if (!next()) throw new ScanError('sst'); wide = data[p++] & 1; }
          s += String.fromCharCode(wide ? u16() : u8());
        }
        for (let skip = runs * 4 + ext; skip > 0;) {
          if (p >= end && !next()) throw new ScanError('sst');
          const step = Math.min(skip, end - p); p += step; skip -= step;
        }
        out.push({ text: s, pos, len: Math.max(1, (p > pos ? p : pos + 3) - pos) });
      }
    } catch (e) { if (!(e instanceof ScanError)) throw e; return { strings: out, complete: false }; }
    return { strings: out, complete: true };
  }

  /** Excel writes a path with control characters in place of drives and slashes. */
  function decodePath(s) {
    if (s[0] !== '\x01') return s;
    let out = '';
    for (let i = 1; i < s.length; i++) {
      const c = s[i];
      if (c === '\x01') { const d = s[++i] || ''; out += d === '@' ? '\\\\' : d + ':\\'; }
      else if (c === '\x02') out += '\\';
      else if (c === '\x03') out += '\\';
      else if (c === '\x04') out += '..\\';
      else if (c === '\x05') i++;
      else if (c >= ' ') out += c;
    }
    return out;
  }

  // ---------------------------------------------------------------- document properties

  function readProperties(data) {
    const r = {}, v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const u32 = o => (o + 4 <= data.length ? v.getUint32(o, true) : 0);
    if (data.length < 48 || v.getUint16(0, true) !== 0xFFFE) return r;
    const sections = Math.min(u32(24), 2);
    for (let s = 0; s < sections; s++) {
      const base = u32(28 + s * 20 + 16), n = Math.min(u32(base + 4), 500);
      const names = {}, props = [];
      let page = 1252;
      for (let i = 0; i < n; i++) props.push([u32(base + 8 + i * 8), base + u32(base + 12 + i * 8)]);
      const cp = props.find(p => p[0] === 1);
      if (cp && cp[1] + 6 <= data.length) page = v.getUint16(cp[1] + 4, true);
      const bytesText = (o, len) => {
        const part = data.subarray(o, Math.min(o + len, data.length));
        if (page === 1200) { let t = ''; for (let i = 0; i + 1 < part.length; i += 2) t += String.fromCharCode(part[i] | part[i + 1] << 8); return t.replace(/\0[^]*$/, ''); }
        let t; try { t = new TextDecoder(page === 65001 ? 'utf-8' : page === 10000 ? 'macintosh' : 'windows-' + page).decode(part); } catch { t = new TextDecoder('windows-1252').decode(part); }
        return t.replace(/\0[^]*$/, '');
      };
      const dict = props.find(p => p[0] === 0);
      if (dict && s === 1) {
        let o = dict[1] + 4;
        for (let i = 0, c = Math.min(u32(dict[1]), 200); i < c && o < data.length; i++) {
          const id = u32(o), len = u32(o + 4), size = page === 1200 ? len * 2 : len;
          names[id] = bytesText(o + 8, size);
          o += 8 + size; if (page === 1200) o += (4 - (o - dict[1]) % 4) % 4;
        }
      }
      for (const [id, o] of props) {
        if (id < 2 || o + 8 > data.length) continue;
        const type = v.getUint16(o, true);
        let value = null;
        if (type === 30) value = bytesText(o + 8, u32(o + 4));
        else if (type === 31) { value = ''; for (let i = 0; i < u32(o + 4) - 1 && o + 9 + i * 2 < data.length; i++) value += String.fromCharCode(v.getUint16(o + 8 + i * 2, true)); value = value.replace(/\0[^]*$/, ''); }
        else if (type === 64 && o + 12 <= data.length) { const t = u32(o + 8) * 4294967296 + u32(o + 4); value = t > 1e16 && t < 1.6e17 ? new Date(t / 1e4 - 11644473600000) : null; }
        else if (type === 3) value = v.getInt32(o + 4, true);
        else if (type === 11) value = u32(o + 4) !== 0;
        if (value !== null && value !== '') r[s === 1 ? 'custom:' + (names[id] || id) : id] = { value, pos: o };
      }
    }
    return r;
  }

  /** Runs of text that a person could read, in one or two bytes a letter. */
  function readableRuns(bytes, from, to, min = 6) {
    const out = [], ok = c => (c >= 32 && c < 127);
    for (let i = from; i < to;) {
      let j = i;
      while (j < to && ok(bytes[j])) j++;
      if (j - i >= min) { out.push({ text: String.fromCharCode(...bytes.subarray(i, Math.min(j, i + 400))), offset: i, length: j - i }); i = j; continue; }
      let k = i;
      while (k + 1 < to && ok(bytes[k]) && bytes[k + 1] === 0) k += 2;
      if ((k - i) / 2 >= min) { let t = ''; for (let q = i; q < Math.min(k, i + 800); q += 2) t += String.fromCharCode(bytes[q]); out.push({ text: t, offset: i, length: k - i }); i = k; continue; }
      i = Math.max(i + 1, j > i ? j : i + 1);
    }
    return out.filter(r => /[A-Za-z]{3}/.test(r.text) && new Set(r.text).size > 3);
  }

  /** The source text of a macro module: a compressed part that starts with the word Attribute. */
  function moduleSource(d) {
    for (let i = 0; i + 12 < d.length; i++) {
      if (d[i] !== 1 || (d[i + 2] & 0x70) !== 0x30 || d[i + 3] !== 0) continue;
      if (String.fromCharCode(...d.subarray(i + 4, i + 12)) !== 'Attribut') continue;
      let out = [], p = i + 1;
      while (p + 2 < d.length) {
        const head = d[p] | d[p + 1] << 8, end = Math.min(p + (head & 0xFFF) + 3, d.length), from = out.length;
        if ((head & 0x7000) !== 0x3000) break;
        p += 2;
        if (!(head & 0x8000)) { for (; p < end; p++) out.push(d[p]); continue; }
        while (p < end) {
          const flags = d[p++];
          for (let bit = 0; bit < 8 && p < end; bit++) {
            if (!(flags >> bit & 1)) { out.push(d[p++]); continue; }
            const token = d[p] | d[p + 1] << 8; p += 2;
            let bits = 4; while ((1 << bits) < out.length - from) bits++;
            const back = (token >> (16 - bits)) + 1; let len = (token & (0xFFFF >> bits)) + 3;
            if (back > out.length) return null;
            while (len-- > 0) out.push(out[out.length - back]);
          }
        }
      }
      let text = ''; for (const c of out) text += String.fromCharCode(c);
      return text;
    }
    return null;
  }

  // Words that Office itself leaves behind say nothing about the file
  const NOISE = /^\*?\\?G?\{[0-9A-F]|Root Entry|SummaryInformation|^\W*(Workbook|Worksheets?|Sheet\d+|ThisWorkbook|Compatibility Pack|Attribut)\W*$|\.(TLB|OLB|DLL|EXE)\b|#.*#|OLE Automation|^Microsoft /i;

  // ---------------------------------------------------------------- the scan

  const cellName = (row, col) => { let s = ''; for (let c = col + 1; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s; return s + (row + 1); };
  const clean = s => s.replace(/[\0-\x1F]+/g, ' ').trim();

  function scan(input) {
    const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    if (bytes[0] === 0x50 && bytes[1] === 0x4B) throw new ScanError('xlsx');
    const box = readContainer(bytes);
    const book = box.streams.find(s => s.path === 'Workbook') || box.streams.find(s => /^book$/i.test(s.path)) || box.streams.find(s => /^workbook$/i.test(s.path));
    if (!book) throw new ScanError('no-workbook');
    const { data } = book, records = readRecords(data);
    const findings = [];
    const place = (stream, pos, len) => {
      const out = [];
      for (let p = pos, left = len; left > 0;) {
        const step = Math.min(left, stream.unit - (p % stream.unit)), o = fileOffset(stream, p);
        if (o >= 0) out.push({ offset: o, length: step });
        p += step; left -= step;
      }
      return out;
    };
    const add = (id, items) => { if (items.length) findings.push({ id, items }); };
    const item = (text, detail, places) => ({ text, detail: detail || '', places });
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const biff8 = records[0] && records[0].id === 0x809 && v.getUint16(4, true) === 0x600;
    const encrypted = records.some(r => r.id === 0x2F);
    const rec = r => new Reader(data, r.pos + 4, r.pos + 4 + r.len);
    const spot = r => place(book, r.pos, r.len + 4);

    // Sheets
    const sheets = [];
    let user = null;
    const globalsEnd = records.findIndex(r => r.id === 0x0A);
    const globals = records.slice(0, globalsEnd < 0 ? records.length : globalsEnd);
    if (!encrypted) for (const r of globals) {
      if (r.id === 0x85) {
        const q = rec(r), start = q.u32(), state = q.u8() & 3, type = q.u8();
        const name = biff8 ? q.text(1) : q.chars(q.u8(), false);
        sheets.push({ name, start, state, type, rec: r, cells: 0, hiddenRows: [], hiddenCols: [] });
      }
      if (r.id === 0x5C) {
        const q = rec(r);
        const name = clean(biff8 ? q.text(2) : q.chars(q.u8(), false));
        if (name && !/[^\x20-\u024F\u0900-\u097F]/.test(name)) user = item(name, '', place(book, r.pos, Math.min(r.len + 4, 7 + name.length * 2)));
      }
    }

    // Text table: find texts that no cell uses any more
    const sstAt = biff8 && !encrypted ? records.findIndex(r => r.id === 0xFC) : -1;
    const sst = sstAt >= 0 ? readSst(data, records, sstAt) : null;
    const used = new Set();

    const comments = [], links = [], printers = new Map(), copied = [], linkBooks = [], pivotRefs = [];
    let sheet = null, xct = null, supbook = null;
    const byStart = new Map(sheets.map(s => [s.start, s]));
    if (!encrypted) for (const r of records) {
      if (r.id === 0x809 && byStart.has(r.pos)) sheet = byStart.get(r.pos);
      const q = rec(r);
      switch (r.id) {
        case 0xFD: if (r.len >= 10) { used.add(v.getUint32(r.pos + 10, true)); if (sheet) sheet.cells++; } break;
        case 0x06: case 0x203: case 0x204: case 0x27E: case 0x205: if (sheet) sheet.cells++; break;
        case 0xBD: if (sheet) sheet.cells += Math.max(0, (r.len - 6) / 6); break;
        case 0x208: if (sheet && r.len >= 14 && v.getUint16(r.pos + 16, true) & 0x20) sheet.hiddenRows.push(r); break;
        case 0x7D: if (sheet && r.len >= 10 && v.getUint16(r.pos + 12, true) & 1) { r.first = v.getUint16(r.pos + 4, true); r.last = Math.min(255, v.getUint16(r.pos + 6, true)); if (r.first < 256) sheet.hiddenCols.push(r); } break;
        case 0x1C: if (biff8 && r.len > 11) {
          const row = q.u16(), col = q.u16(); q.u16(); q.u16();
          const author = clean(q.text(2));
          if (author) comments.push({ author, cell: cellName(row, col), sheet, r });
        } break;
        case 0x4D: {
          q.u16();
          const name = clean(biff8 ? q.chars(32, true).replace(/\0[^]*$/, '') : q.chars(32, false).replace(/\0[^]*$/, ''));
          if (name.length > 2 && /^[\x20-\x7E]+$/.test(name)) {
            if (!printers.has(name)) printers.set(name, []);
            printers.get(name).push(...place(book, r.pos, Math.min(r.len + 4, biff8 ? 70 : 38)));
          }
        } break;
        case 0x1AE: {
          supbook = { sheets: [], path: '' };
          if (r.len > 4 && biff8) {
            const n = q.u16(), cch = q.u16();
            supbook.path = decodePath(q.chars(cch, q.u8() & 1));
            for (let i = 0; i < n && q.left > 2; i++) supbook.sheets.push(q.text(2));
            if (/[\0]/.test(supbook.path)) supbook.path = supbook.path.replace(/\0/g, ' | ');
            linkBooks.push({ path: supbook.path, r });
          }
        } break;
        case 0x17: if (!biff8 && r.len > 2) {
          const n = q.u8(), s = q.chars(n, false);
          if (s[0] === '\x01' && s.length > 2) { const p = decodePath(s); if (/[\\.]/.test(p)) linkBooks.push({ path: p, r }); }
        } break;
        case 0x59: xct = { sheet: supbook && supbook.sheets[r.len >= 4 ? v.getUint16(r.pos + 6, true) : 0] || '', book: supbook ? supbook.path : '' }; break;
        case 0x5A: if (biff8) {
          const last = q.u8(), first = q.u8(), row = q.u16(), values = [];
          for (let c = first; c <= last && q.left > 0; c++) {
            const t = q.u8();
            if (t === 1) values.push([cellName(row, c), +q.f64().toPrecision(12)]);
            else if (t === 2) values.push([cellName(row, c), clean(q.text(2))]);
            else if (t === 4) { values.push([cellName(row, c), !!q.u8()]); q.p += 7; }
            else q.p += 8;
          }
          if (values.length) copied.push({ ...(xct || { sheet: '', book: '' }), values, r });
        } break;
        case 0x1B8: {
          for (const run of readableRuns(data, r.pos + 4, r.pos + 4 + r.len)) if (/^([a-z]:\\|\\\\|https?:|mailto:|file:)/i.test(run.text)) links.push({ text: run.text, r });
        } break;
        case 0x51: if (biff8 && r.len > 9) {
          q.p += 6; const n = q.u16(), s = q.chars(n, q.u8() & 1);
          if (s[0] === '\x01') pivotRefs.push(decodePath(s));
        } break;
        default:
      }
    }

    // ---- people
    const props = {}, propPlaces = (st, p) => place(st, p.pos, 8 + (typeof p.value === 'string' ? p.value.length : 4));
    for (const st of box.streams) if (/^\x05(Document)?SummaryInformation$/.test(st.path)) {
      const doc = /Document/.test(st.path), set = readProperties(st.data);
      for (const k in set) props[(doc && !k.startsWith('custom') ? 'doc:' : '') + k] = { ...set[k], stream: st };
    }
    const prop = (key, detail) => (props[key] && String(props[key].value).trim() ? [item(props[key].value, detail, propPlaces(props[key].stream, props[key]))] : []);
    const people = [...prop('4', 'Made the file'), ...prop('8', 'Saved it last')];
    if (user && !people.some(p => p.detail === 'Saved it last' && p.text === user.text)) people.push({ ...user, detail: 'Name in the Excel that saved it' });
    const authors = new Map();
    for (const c of comments) { if (!authors.has(c.author)) authors.set(c.author, []); authors.get(c.author).push(c); }
    for (const [name, list] of authors) people.push(item(name, `Wrote ${list.length} comment${list.length > 1 ? 's' : ''}`, list.flatMap(c => spot(c.r))));
    people.push(...prop('doc:15', 'Company'), ...prop('doc:14', 'Manager'));
    // One line a person, however many places hold the name
    const byName = new Map();
    for (const p of people) {
      const same = byName.get(p.text.trim().toLowerCase());
      if (!same) byName.set(p.text.trim().toLowerCase(), p);
      else { same.detail += ', ' + p.detail[0].toLowerCase() + p.detail.slice(1); same.places = same.places.concat(p.places); }
    }
    add('people', [...byName.values()]);

    // ---- e-mail trail that Outlook leaves in a file that was sent for review
    const mail = [];
    for (const k in props) if (/^custom:_(AuthorEmail|AuthorEmailDisplayName|EmailSubject|PreviousAdHocReviewCycleID)$/.test(k) && typeof props[k].value === 'string' && !/Cycle/.test(k)) {
      const label = { 'custom:_AuthorEmail': 'E-mail address of the sender', 'custom:_AuthorEmailDisplayName': 'Name of the sender', 'custom:_EmailSubject': 'Subject of the e-mail' }[k];
      mail.push(item(props[k].value, label, propPlaces(props[k].stream, props[k])));
    }
    add('mail', mail);

    // ---- copies of other workbooks
    const byBook = new Map();
    for (const c of copied) {
      const key = c.book + '\0' + c.sheet;
      if (!byBook.has(key)) byBook.set(key, { ...c, values: [], recs: [] });
      const b = byBook.get(key); b.values.push(...c.values); b.recs.push(c.r);
    }
    add('copies', [...byBook.values()].map(b => ({
      ...item(b.book || 'Another workbook', `${b.values.length} value${b.values.length > 1 ? 's' : ''}${b.sheet ? ' from sheet ' + b.sheet : ''}`, b.recs.flatMap(spot)), count: b.values.length, values: b.values.slice(0, 60),
    })));

    // ---- pivot table data
    const pivots = [];
    for (const st of box.streams) if (/^_SX_DB_CUR\//.test(st.path)) {
      const rs = readRecords(st.data), q = new DataView(st.data.buffer, st.data.byteOffset, st.data.byteLength);
      const db = rs.find(r => r.id === 0xC6 && r.len >= 4);
      if (!db || encrypted) continue;
      const fields = rs.filter(r => r.id === 0xC7 && r.len > 17).map(r => new Reader(st.data, r.pos + 18, r.pos + 4 + r.len).text(2)).filter(Boolean);
      const rows = q.getUint32(db.pos + 4, true);
      const kept = rs.some(r => r.id === 0xC8) || rs.filter(r => r.id === 0xC9 || r.id === 0xCD).length > 0;
      if (rows > 0 && rows < 1e7 && kept) pivots.push({ ...item(`${rows.toLocaleString('en-US')} rows, ${fields.length} columns`, 'A full copy of the data behind a pivot table', place(st, 0, st.size)), count: rows, values: fields.slice(0, 60) });
    }
    add('pivot', pivots);

    // ---- hidden things
    const hidden = sheets.filter(s => s.state && s.type !== 6 && s.type !== 2);
    add('hidden', hidden.map(s => ({ ...item(s.name, `${s.state === 2 ? 'Very hidden sheet, not in Excel’s Unhide list' : 'Hidden sheet'}, ${Math.round(s.cells).toLocaleString('en-US')} filled cells`, spot(s.rec)), count: Math.round(s.cells) })));
    add('rows', sheets.filter(s => !s.state && (s.hiddenRows.length || s.hiddenCols.length)).map(s => {
      const cols = s.hiddenCols.reduce((n, r) => n + r.last - r.first + 1, 0), parts = [];
      if (s.hiddenRows.length) parts.push(`${s.hiddenRows.length} hidden row${s.hiddenRows.length > 1 ? 's' : ''}`);
      if (cols) parts.push(`${cols} hidden column${cols > 1 ? 's' : ''}`);
      return item(s.name, parts.join(', '), [...s.hiddenRows, ...s.hiddenCols].flatMap(spot));
    }));

    // ---- texts that no cell shows
    const orphans = sst && sst.complete ? sst.strings.filter((s, i) => !used.has(i) && s.text.trim()) : [];
    add('orphans', orphans.map(s => item(clean(s.text), 'No cell uses this text', place(book, s.pos, s.len))));

    // ---- where the file has been
    const paths = new Map(), path = (t, d, p) => { t = clean(t); if (t && !paths.has(t)) paths.set(t, item(t, d, p)); };
    for (const b of linkBooks) if (/\\|\/|\.\w{2,4}$/.test(b.path)) path(b.path, 'A workbook its formulas use', spot(b.r));
    for (const l of links) path(l.text, 'A link in a cell', spot(l.r));
    add('paths', [...paths.values()]);
    add('printers', [...printers].map(([name, p]) => item(name, 'Printer', p)));

    // ---- bytes that belong to nothing
    const scraps = [];
    for (const u of box.unused) for (const run of readableRuns(bytes, u.offset, u.offset + u.length)) if (!NOISE.test(run.text)) scraps.push(item(run.text.slice(0, 160), u.kind === 'free' ? 'In a part of the file that nothing uses' : 'After the end of a stream', [{ offset: run.offset, length: run.length }]));
    add('scraps', scraps);

    const macros = [];
    for (const st of box.streams) if (/^_VBA_PROJECT(_CUR)?\/VBA\/(?!_VBA_PROJECT$|dir$|__SRP)/i.test(st.path)) {
      const code = moduleSource(st.data), subs = code ? (code.match(/^\s*(?:(?:Public|Private|Friend|Static)\s+)*(?:Sub|Function|Property\s+\w+)\s+\w+/gim) || []) : [];
      if (subs.length) macros.push(item(st.name, `${subs.length} macro${subs.length > 1 ? 's' : ''}`, place(st, 0, st.size)));
    }
    add('macros', macros);

    // ---- the picture: what each byte is (0 empty or unknown, 1 words, 2 numbers, 3 machinery, 4 unused)
    const CODE = { words: 1, numbers: 2, machine: 3 }, kinds = new Uint8Array(bytes.length).fill(3);
    box.owner.forEach((o, i) => {
      const from = (i + 1) * box.size;
      const code = o.type === 'free' ? 4 : o.type === 'mini' || /SummaryInformation$/.test(o.stream || '') ? 1 : /^_SX/.test(o.stream || '') ? 2 : 3;
      kinds.fill(code, from, from + box.size);
    });
    for (const u of box.unused) kinds.fill(4, u.offset, u.offset + u.length);
    if (!encrypted) {
      let last = 3;
      for (const r of records) {
        const code = r.id === 0x3C ? last : CODE[(RECORDS[r.id] || [0, MACHINE])[1]];
        last = code;
        for (const p of place(book, r.pos, r.len + 4)) kinds.fill(code, p.offset, p.offset + p.length);
      }
    }

    const date = k => (props[k] && props[k].value instanceof Date && !isNaN(props[k].value) ? props[k].value : null);
    return {
      size: bytes.length, version: biff8 ? 'Excel 97 to 2003' : 'Excel 5 or 95', encrypted, sheets: sheets.map(s => ({ name: s.name, state: s.state, cells: Math.round(s.cells) })),
      created: date('12'), saved: date('13'), printed: date('11'), app: props['18'] ? props['18'].value : '',
      findings, kinds, sectorSize: box.size, streams: box.streams.map(s => ({ path: s.path, size: s.size })), records: records.length,
      /** The record at a place in the file, for the byte view */
      partAt(offset) {
        if (offset < box.size) return 'File header';
        const o = box.owner[Math.floor((offset - box.size) / box.size)];
        if (!o) return '';
        return { stream: 'Stream ' + clean(o.stream || ''), free: 'Unused part of the file', table: 'Map of the file’s sectors', directory: 'List of the file’s streams', mini: 'Small streams' }[o.type];
      },
      recordAt(offset) {
        const i = Math.floor((offset - box.size) / box.size), o = box.owner[i];
        if (!o || o.type !== 'stream' || o.stream !== book.path || encrypted) return null;
        const pos = o.index * box.size + (offset % box.size);
        let lo = 0, hi = records.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (records[mid].pos <= pos) lo = mid; else hi = mid - 1; }
        const r = records[lo];
        if (!r || pos >= r.pos + r.len + 4) return null;
        const info = RECORDS[r.id] || [];
        return { id: r.id, name: info[0] || 'Record 0x' + r.id.toString(16).toUpperCase().padStart(4, '0'), kind: info[1] || MACHINE, about: info[2] || '', start: r.pos, length: r.len + 4, at: pos - r.pos };
      },
    };
  }

  return { scan, ScanError, decodePath, readableRuns, cellName };
});
