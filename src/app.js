(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
  const many = (n, one, more) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
  const COLORS = { 1: [232, 121, 28], 2: [63, 154, 58], 3: [58, 121, 189], 4: [29, 43, 58] };

  // What each tag says. `rate` is the share of the 2,999 surveyed files that carried it.
  const inspect = 'Save a copy as .xlsx, then use File, Info, Check for Issues, Inspect Document.';
  const TAGS = {
    copies: { kind: 'numbers', title: 'Numbers from other files', why: 'A formula once pointed at another workbook, so Excel kept a copy of the cells it read. Anyone who has your file has these values too.', fix: 'Turn off “Save external link values” under File, Options, Advanced, then save. Or use Data, Edit Links, Break Link.', rate: 15.8, total: i => i.reduce((n, x) => n + x.count, 0), one: 'value from another file', more: 'values from other files' },
    pivot: { kind: 'numbers', title: '', why: 'A pivot table keeps the full data it was made from, even when that sheet is gone.', fix: 'In PivotTable Options, Data, turn off “Save source data with file”, then save.', rate: 1.9, total: i => i.reduce((n, x) => n + x.count, 0), one: 'row behind a pivot table', more: 'rows behind a pivot table' },
    hidden: { kind: 'numbers', why: 'The sheet is not shown, but it is all here. A “very hidden” sheet does not even appear in Excel’s Unhide list.', fix: 'Right-click a sheet tab and choose Unhide, then delete what should not travel. Very hidden sheets show up in the macro editor (Alt+F11).', rate: 8.4, one: 'hidden sheet', more: 'hidden sheets' },
    mail: { kind: 'words', why: 'Outlook wrote these into the file when it was sent for review.', fix: inspect, rate: 0.1, one: 'detail of an e-mail', more: 'details of an e-mail' },
    people: { kind: 'words', why: 'Excel writes down who made the file, who saved it last and who wrote each comment.', fix: inspect, rate: 99.9, one: 'name', more: 'names of people and firms' },
    paths: { kind: 'words', why: 'Links show folder names, server names and the titles of files that you did not send.', fix: 'Use Data, Edit Links, Break Link, and remove links in cells that you do not need.', rate: 21.7, one: 'place it points to', more: 'places it points to' },
    printers: { kind: 'words', why: 'Page setup keeps the name of the printer, often with the name of the computer it is connected to.', fix: inspect, rate: 93.4, one: 'printer', more: 'printers' },
    rows: { kind: 'machine', why: 'Rows and columns with no height or width still hold their cells.', fix: 'Select the whole sheet, right-click a row number and choose Unhide. Do the same with a column letter.', rate: 32.7, one: 'sheet with hidden rows or columns', more: 'sheets with hidden rows or columns' },
    orphans: { kind: 'words', why: 'The text is still in the file’s text table, but no cell shows it.', fix: 'Open the file in Excel and save it again.', rate: 0, one: 'text that no cell shows', more: 'texts that no cell shows' },
    macros: { kind: 'words', why: 'The file has macros. This page only counts them. It does not run them or judge them.', fix: 'Saving a copy as .xlsx leaves macros behind.', rate: 13.1, one: 'module with macros', more: 'modules with macros' },
    scraps: { kind: 'unused', why: 'No part of Excel reads these bytes, but the text in them can still be read.', fix: 'Open the file in Excel and use Save As to write a new copy.', rate: 7.5, one: 'leftover piece of text', more: 'leftover pieces of text' },
  };
  const ORDER = Object.keys(TAGS);

  let bytes, result, cols, rows, open = null, picked = null;

  // ---- the picture: one dot a byte, sectors laid out as tiles of 32 by 16
  const TW = 32, TH = 16;
  let step = 1;      // bytes a dot: 1, or more for files too large for a browser's canvas
  const tileAt = offset => { const dot = Math.floor(offset / step), t = Math.floor(dot / 512), b = dot % 512; return [(t % cols) * TW + b % TW, Math.floor(t / cols) * TH + Math.floor(b / TW)]; };
  function draw(places) {
    const c = $('xray');
    if (!places) {
      step = Math.ceil(bytes.length / 12e6);
      const tiles = Math.ceil(bytes.length / step / 512);
      cols = Math.max(4, Math.round(Math.sqrt(tiles * 1.05))); rows = Math.ceil(tiles / cols);
      if (c.width !== cols * TW) c.width = cols * TW;
      if (c.height !== rows * TH) c.height = rows * TH;
    }
    const g = c.getContext('2d'), img = g.createImageData(c.width, c.height), d = img.data;
    const lit = places ? new Uint8Array(bytes.length) : null;
    if (places) for (const p of places) lit.fill(1, p.offset, p.offset + p.length);
    for (let i = 0; i < bytes.length; i += step) {
      const [x, y] = tileAt(i), o = (y * c.width + x) * 4, v = bytes[i];
      const rgb = COLORS[result.kinds[i]] || COLORS[3];
      let a = v ? .34 + .66 * v / 255 : .07;
      if (places) a = lit[i] ? Math.max(.55, a) : a * .22;
      for (let k = 0; k < 3; k++) d[o + k] = Math.round(255 - (255 - rgb[k]) * a);
      d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    marks(places);
  }

  /** Red boxes around the places, as on a baggage screen. Places close together share a box. */
  function marks(places) {
    const svg = $('marks'), W = cols * TW, H = rows * TH; svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('preserveAspectRatio', 'none');
    if (!places || !places.length) return;
    const boxes = [];
    for (const p of places.slice(0, 4000)) {
      const [x0, y0] = tileAt(p.offset), [x1, y1] = tileAt(p.offset + p.length - 1), tx = Math.floor(x0 / TW) * TW;
      const b = y0 === y1 ? [x0, y0, x1 + 1, y1 + 1] : [tx, y0, tx + TW, y1 + 1];
      const near = boxes.find(q => b[0] <= q[2] + TW && b[2] >= q[0] - TW && b[1] <= q[3] + TH && b[3] >= q[1] - TH);
      if (near) { near[0] = Math.min(near[0], b[0]); near[1] = Math.min(near[1], b[1]); near[2] = Math.max(near[2], b[2]); near[3] = Math.max(near[3], b[3]); } else boxes.push(b);
    }
    const pad = Math.max(4, W / 90);
    for (const b of boxes.slice(0, 60)) {
      const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const x = Math.max(0, b[0] - pad), y = Math.max(0, b[1] - pad);
      r.setAttribute('x', x); r.setAttribute('y', y); r.setAttribute('width', Math.min(W, b[2] + pad) - x); r.setAttribute('height', Math.min(H, b[3] + pad) - y);
      svg.append(r);
    }
  }

  // ---- bytes of one place
  function showBytes(offset, length = 0) {
    const box = $('bytes'), from = Math.max(0, Math.floor(offset / 16) * 16 - (length ? 16 : 32)), to = Math.min(bytes.length, from + 192);
    const r = result.recordAt(offset), part = result.partAt(offset);
    const hit = r && !length ? [offset - r.at, offset - r.at + r.length] : [offset, offset + Math.max(1, length)];
    const hex = el('div', { className: 'hex', tabIndex: 0 });
    hex.setAttribute('role', 'region'); hex.setAttribute('aria-label', 'Bytes of the file');
    for (let p = from; p < to; p += 16) {
      hex.append(el('span', { className: 'o', textContent: p.toString(16).toUpperCase().padStart(6, '0') + '  ' }));
      const line = [], text = [];
      for (let i = p; i < p + 16; i++) {
        if (i >= to) { line.push('   '); continue; }
        const cls = `k${bytes[i] ? result.kinds[i] : 0}${i >= hit[0] && i < hit[1] ? ' hit' : ''}`;
        line.push(el('span', { className: cls, textContent: bytes[i].toString(16).toUpperCase().padStart(2, '0') }), ' ');
        text.push(el('span', { className: cls, textContent: bytes[i] >= 32 && bytes[i] < 127 ? String.fromCharCode(bytes[i]) : '·' }));
      }
      hex.append(...line, ' ', ...text, '\n');
    }
    const title = r ? (r.about || 'Excel record') : part || 'Bytes';
    const move = by => () => showBytes(Math.max(0, Math.min(bytes.length - 1, offset + by)), length ? 1 : 0);
    box.replaceChildren(
      el('header', null, el('div', null, el('h2', { textContent: title }), el('p', { textContent: r ? `Record ${r.name}, ${many(r.length, 'byte', 'bytes')} long, at byte ${offset.toLocaleString('en-US')}` : `At byte ${offset.toLocaleString('en-US')}` })),
        el('button', { className: 'plain', type: 'button', textContent: 'Close', onclick: () => { box.hidden = true; } })),
      hex, el('div', { className: 'steps' }, el('button', { className: 'plain', type: 'button', textContent: 'Earlier bytes', onclick: move(-192) }), el('button', { className: 'plain', type: 'button', textContent: 'Later bytes', onclick: move(192) })));
    // On a narrow screen the bytes of a listed thing open below the list, so that the list stays where it is
    const home = length && matchMedia('(max-width: 900px)').matches ? $('tags').parentElement : document.querySelector('.belt');
    if (box.parentElement !== home) home.append(box);
    box.hidden = false;
  }

  // ---- tags
  const placesOf = items => items.flatMap(i => i.places);
  function choose(id, index = null) {
    open = open === id && index === null ? null : id; picked = index;
    const f = result.findings.find(x => x.id === open);
    renderTags();
    if (!f) { draw(); $('bytes').hidden = true; return; }
    const items = index === null ? f.items : [f.items[index]];
    draw(placesOf(items));
    if (index !== null && items[0].places[0]) showBytes(items[0].places[0].offset, items[0].places.reduce((n, p) => n + p.length, 0)); else $('bytes').hidden = true;
  }
  /** The first copied cells, laid out as they stood in the other workbook */
  function preview(id, it) {
    if (!it.values) return null;
    if (id !== 'copies') return el('div', { className: 'values', textContent: it.values.slice(0, 14).join(', ') + (it.values.length > 14 ? ' …' : '') });
    const at = it.values.map(([c, v]) => { const m = /^([A-Z]+)(\d+)$/.exec(c); return { col: m[1], row: +m[2], v }; });
    const order = c => c.length * 100 + c.charCodeAt(c.length - 1) + (c.length > 1 ? (c.charCodeAt(0) - 64) * 26 : 0);
    const cs = [...new Set(at.map(x => x.col))].sort((a, b) => order(a) - order(b)).slice(0, 4), rs = [...new Set(at.map(x => x.row))].sort((a, b) => a - b).slice(0, 7);
    const show = v => (typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 4 }) : String(v));
    const table = el('table', null, el('thead', null, el('tr', null, el('th'), ...cs.map(c => el('th', { textContent: c })))),
      el('tbody', null, ...rs.map(r => el('tr', null, el('th', { textContent: r }), ...cs.map(c => { const x = at.find(q => q.row === r && q.col === c); return el('td', { textContent: x ? show(x.v) : '', className: x && typeof x.v === 'number' ? 'n' : '' }); })))));
    return el('div', { className: 'kept' }, table);
  }
  function renderTags() {
    const focus = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.key;
    const scroll = $('tags').querySelector('.inside ul') ? $('tags').querySelector('.inside ul').scrollTop : 0;
    $('tags').replaceChildren(...result.findings.map(f => {
      const t = TAGS[f.id], n = t.total ? t.total(f.items) : f.items.length, on = open === f.id;
      const li = el('li', { className: 'tag' + (on ? ' open' : '') });
      li.style.setProperty('--kind', `var(--${t.kind})`);
      const b = el('button', { type: 'button', onclick: () => choose(f.id) }, el('b', { textContent: n.toLocaleString('en-US') }), el('span', { textContent: n === 1 ? t.one : t.more }));
      b.dataset.key = f.id; b.setAttribute('aria-expanded', on);
      li.append(b);
      if (on) li.append(el('div', { className: 'inside' }, el('p', { textContent: t.why }),
        el('ul', null, ...f.items.slice(0, 300).map((it, i) => {
          const x = el('button', { type: 'button', onclick: () => choose(f.id, i) }, el('strong', { textContent: it.text }), el('small', { textContent: it.detail }));
          x.dataset.key = f.id + i; x.setAttribute('aria-pressed', picked === i);
          return el('li', null, x, i < 20 ? preview(f.id, it) : null);
        })),
        f.items.length > 300 ? el('p', { textContent: `The first 300 of ${f.items.length.toLocaleString('en-US')} are listed.` }) : null,
        el('div', { className: 'fix' }, el('strong', { textContent: 'How to leave it behind' }), t.fix),
        t.rate >= 1 ? el('p', { className: 'common', style: 'margin:10px 0 0', textContent: `${t.rate > 99 ? 'Almost all' : Math.round(t.rate) + ' in 100'} of the old office files we tested carry this.` }) : null));
      return li;
    }));
    if (focus) { const again = $('tags').querySelector(`[data-key="${CSS.escape(focus)}"]`); if (again) again.focus({ preventScroll: true }); }
    const list = $('tags').querySelector('.inside ul'); if (list) list.scrollTop = scroll;
  }

  // ---- a new file
  const REASONS = {
    xlsx: 'This is a newer Excel file (.xlsx). This scanner reads the old .xls format only.',
    'not-xls': 'This is not an .xls file from Excel 5 or later. Some programs give web pages or text files the ending .xls.',
    'no-workbook': 'This file has the right container but no Excel workbook inside. It may be an old Word or Outlook file.',
    damaged: 'The file’s own map of its contents is damaged, so it can’t be read.',
  };
  function load(buffer, name) {
    const next = new Uint8Array(buffer);
    let r; try { r = ExcessBaggage.scan(next); } catch (e) {
      $('oops').textContent = `${name}: ${REASONS[e.message] || 'The file can’t be read. It may be damaged.'}`; $('oops').hidden = false; return;
    }
    $('oops').hidden = true; bytes = next; result = r; open = picked = null; $('bytes').hidden = true;
    r.findings.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
    const day = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    $('facts').textContent = [`${name}, ${many(Math.max(1, Math.round(r.size / 1024)), 'KB', 'KB')}, ${r.version}, ${many(r.sheets.length, 'sheet', 'sheets')}.`, r.created && `Made ${day(r.created)}.`, r.saved && `Saved ${day(r.saved)}.`, r.printed && `Printed ${day(r.printed)}.`].filter(Boolean).join(' ');
    const n = r.findings.length;
    $('verdict').textContent = r.encrypted ? 'This file has a password, so only its outside can be read.' : n ? `This file carries ${many(n, 'kind of thing', 'kinds of things')} you can’t see in its cells.` : 'These checks found nothing extra in this file.';
    draw(); renderTags();
    const film = $('film'); film.classList.remove('scanning'); void film.offsetWidth; film.classList.add('scanning');
  }
  const take = f => { if (f) f.arrayBuffer().then(b => load(b, f.name)); };
  const sample = () => load(Uint8Array.from(atob(SAMPLE), c => c.charCodeAt(0)).buffer, 'toy-shop-budget.xls (made up)');

  $('pick').onclick = () => $('file').click();
  $('file').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
  $('sample').onclick = sample;
  $('xray').onclick = e => {
    const b = $('xray').getBoundingClientRect(), x = Math.floor((e.clientX - b.left) / b.width * cols * TW), y = Math.floor((e.clientY - b.top) / b.height * rows * TH);
    const offset = ((Math.floor(y / TH) * cols + Math.floor(x / TW)) * 512 + (y % TH) * TW + x % TW) * step;
    if (offset >= 0 && offset < bytes.length) showBytes(offset);
  };
  addEventListener('dragover', e => { e.preventDefault(); $('lane').classList.add('drop'); });
  addEventListener('dragleave', e => { if (!e.relatedTarget) $('lane').classList.remove('drop'); });
  addEventListener('drop', e => { e.preventDefault(); $('lane').classList.remove('drop'); take(e.dataTransfer.files[0]); });
  sample();
})();
