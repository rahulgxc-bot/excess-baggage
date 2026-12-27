// Counts what a folder or list of .xls files carries. Prints totals only, never names or contents.
const fs = require('fs'), { scan } = require('../src/scan.js');
const list = fs.readFileSync(process.argv[2], 'utf8').trim().split('\n');
const base = process.argv[3] || '';
const n = {}, err = {}, sum = {}; let ok = 0, shown = 0;
for (const f of list) {
  let r; try { r = scan(fs.readFileSync(base + f)); } catch (e) { const k = e.code === 'ENOENT' ? 'file missing' : e.constructor.name + ': ' + e.message.slice(0, 80); err[k] = (err[k] || 0) + 1; if (e.constructor.name !== 'ScanError' && e.code !== 'ENOENT' && ++shown < 6) console.error(e.stack.split('\n').slice(0, 3).join('\n')); continue; }
  ok++; if (r.encrypted) n.encrypted = (n.encrypted || 0) + 1;
  for (const x of r.findings) { n[x.id] = (n[x.id] || 0) + 1; sum[x.id] = (sum[x.id] || 0) + (x.items.some(i => i.count !== undefined) ? x.items.reduce((a, i) => a + (i.count || 0), 0) : x.items.length); }
}
console.log({ files: list.length, read: ok, errors: err });
for (const k of Object.keys(n).sort((a, b) => n[b] - n[a])) console.log(k.padEnd(10), String(n[k]).padStart(5), (100 * n[k] / ok).toFixed(1).padStart(6) + '%', sum[k] || '');
