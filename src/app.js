(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props || {}); e.append(...kids.filter(k => k !== null && k !== undefined)); return e; };
  const many = (n, one, more) => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;
  const COLORS = { 1: [232, 121, 28], 2: [63, 154, 58], 3: [58, 121, 189], 4: [29, 43, 58] };

  const { TAGS, ORDER, count, fixOf } = ExcessBaggageTags;

  let bytes, result, cols, rows, fileName = '', open = null, picked = null;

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
    if (index !== null && items[0].places[0] && !result.packed) showBytes(items[0].places[0].offset, items[0].places.reduce((n, p) => n + p.length, 0)); else $('bytes').hidden = true;
  }
  /** The first copied cells, laid out as they stood in the other workbook */
  function preview(id, it) {
    if (!it.values) return null;
    if (id !== 'copies' || !it.values.length) return el('div', { className: 'values', textContent: it.values.slice(0, 14).join(', ') + (it.values.length > 14 ? ' …' : '') });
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
      const t = TAGS[f.id], [n, word] = count(f), on = open === f.id;
      const li = el('li', { className: 'tag' + (on ? ' open' : '') });
      li.style.setProperty('--kind', `var(--${t.kind})`);
      const b = el('button', { type: 'button', onclick: () => choose(f.id) }, el('b', { textContent: n.toLocaleString('en-US') }), el('span', { textContent: word }));
      b.dataset.key = f.id; b.setAttribute('aria-expanded', on);
      li.append(b);
      if (on) li.append(el('div', { className: 'inside' }, el('p', { textContent: t.why }),
        el('ul', null, ...f.items.slice(0, 300).map((it, i) => {
          const x = el('button', { type: 'button', onclick: () => choose(f.id, i) }, el('strong', { textContent: it.text }), el('small', { textContent: it.detail }));
          x.dataset.key = f.id + i; x.setAttribute('aria-pressed', picked === i);
          return el('li', null, x, i < 20 ? preview(f.id, it) : null);
        })),
        f.items.length > 300 ? el('p', { textContent: `The first 300 of ${f.items.length.toLocaleString('en-US')} are listed.` }) : null,
        el('div', { className: 'fix' }, el('strong', { textContent: 'How to leave it behind' }), fixOf(f.id, result.packed)),
        t.rate >= 1 && !result.packed ? el('p', { className: 'common', style: 'margin:10px 0 0', textContent: `${t.rate > 99 ? 'Almost all' : Math.round(t.rate) + ' in 100'} of the old office files we tested carry this.` }) : null));
      return li;
    }));
    if (focus) { const again = $('tags').querySelector(`[data-key="${CSS.escape(focus)}"]`); if (again) again.focus({ preventScroll: true }); }
    const list = $('tags').querySelector('.inside ul'); if (list) list.scrollTop = scroll;
  }

  // ---- a new file
  const REASONS = {
    'not-xls': 'This is not an Excel file. Some programs give web pages or text files the ending .xls.',
    'no-workbook': 'This file has the right container but no Excel workbook inside. It may be a Word or Outlook file.',
    locked: 'This file has a password, so nothing inside can be read.',
    xlsb: 'This is a binary workbook (.xlsb). Save it as .xlsx in Excel, then scan that copy. The copy may carry less than the original.',
    ods: 'This is an OpenDocument file (.ods). This scanner reads .xls, .xlsx and .xlsm.',
    'too-large': 'The file unpacks to more than 256 MB, so this page stopped reading it.',
    damaged: 'The file’s own map of its contents is damaged, so it can’t be read.',
  };
  let turn = 0;
  async function load(buffer, name) {
    const next = new Uint8Array(buffer), mine = ++turn;
    let r; try { r = next[0] === 0x50 && next[1] === 0x4B ? await ExcessBaggageX.scan(next) : ExcessBaggage.scan(next); } catch (e) {
      if (mine !== turn) return;
      const why = e.message === 'no-workbook' && ExcessBaggageX.isLocked(next) ? 'locked' : e.message;
      $('oops').textContent = `${name}: ${REASONS[why] || 'The file can’t be read. It may be damaged.'}`; $('oops').hidden = false; return;
    }
    if (mine !== turn) return;            // another file was chosen in the meantime
    $('oops').hidden = true; bytes = next; result = r; fileName = name; open = picked = null; $('bytes').hidden = true;
    r.findings.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
    const day = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    $('facts').textContent = [`${name}, ${many(Math.max(1, Math.round(r.size / 1024)), 'KB', 'KB')}, ${r.version}, ${many(r.sheets.length, 'sheet', 'sheets')}.`, r.created && `Made ${day(r.created)}.`, r.saved && `Saved ${day(r.saved)}.`, r.printed && `Printed ${day(r.printed)}.`].filter(Boolean).join(' ');
    const n = r.findings.length;
    $('verdict').textContent = r.encrypted ? 'This file has a password, so only its outside can be read.' : n ? `This file carries ${many(n, 'kind of thing', 'kinds of things')} you can’t see in its cells.` : 'These checks found nothing extra in this file.';
    $('save').hidden = r.encrypted;
    draw(); renderTags();
    const film = $('film'); film.classList.remove('scanning'); void film.offsetWidth; film.classList.add('scanning');
  }
  const take = f => { if (f) f.arrayBuffer().then(b => load(b, f.name)); };
  const sample = () => load(Uint8Array.from(atob(SAMPLE), c => c.charCodeAt(0)).buffer, 'toy-shop-budget.xls (made up)');

  // ---- a report to keep. It is made here, and saved by the browser like any download.
  $('report').onclick = async () => {
    const mine = turn, name = fileName, found = result, all = $('details').checked;
    const digest = globalThis.crypto && crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('') : '';
    if (mine !== turn) return;
    const html = ExcessBaggageReport.report(found, { name, digest, all, when: new Date() });
    const a = el('a', { href: URL.createObjectURL(new Blob([html], { type: 'text/html' })), download: ExcessBaggageReport.fileName(name) });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };

  $('pick').onclick = () => $('file').click();
  $('file').onchange = e => { take(e.target.files[0]); e.target.value = ''; };
  $('sample').onclick = sample;
  $('samplex').onclick = () => load(Uint8Array.from(atob(SAMPLEX), c => c.charCodeAt(0)).buffer, 'toy-shop-budget.xlsx (made up)');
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
