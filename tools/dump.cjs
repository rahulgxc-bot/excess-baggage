// One JSON line per file, for comparing with other readers. For local checks only: it holds names.
const fs = require('fs'), { scan } = require('../src/scan.js');
for (const f of fs.readFileSync(process.argv[2], 'utf8').trim().split('\n')) {
  let r; try { r = scan(fs.readFileSync(process.argv[3] + f)); } catch { continue; }
  const get = id => (r.findings.find(x => x.id === id) || { items: [] }).items;
  console.log(JSON.stringify({ f, enc: r.encrypted, v: r.version, sheets: r.sheets, people: get('people').map(i => [i.text, i.detail]), copies: get('copies').map(i => [i.text, i.detail, i.count, i.values.slice(0, 3)]), pivot: get('pivot').length, nst: r.streams.length, hid: get('rows').map(i => [i.text, i.detail]), saved: r.saved }));
}
