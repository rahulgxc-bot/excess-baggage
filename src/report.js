/* Excess Baggage: writes one page about a scanned file, to keep with a story, a request or a release.
 * The page has no scripts and loads nothing. Unless all is true, it repeats no name, text or place from the file. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./tags.js')); else root.ExcessBaggageReport = factory(root.ExcessBaggageTags);
})(typeof self !== 'undefined' ? self : this, function (tags) {
  'use strict';
  const { TAGS, ORDER, count, fixOf } = tags;
  const MOST = 200;      // things listed under one heading
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const num = n => n.toLocaleString('en-US');
  const day = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const upper = s => s[0].toUpperCase() + s.slice(1);

  function report(result, { name = '', digest = '', all = false, when = new Date() } = {}) {
    const found = [...result.findings].sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
    const facts = [['File', all ? name : `Name left out, ${(/\.(\w{1,5})(?: \(.*\))?$/.exec(name) || ['', 'unknown type'])[1]}`], ['Size', `${num(result.size)} bytes`], digest && ['SHA-256', digest], ['Sheets', num(result.sheets.length)],
      all && result.created && ['Made', day(result.created)], all && result.saved && ['Last saved', day(result.saved)], ['Checked', `${day(when)}, with Excess Baggage 0.3`]].filter(Boolean);
    const part = f => {
      const [n, word] = count(f), t = TAGS[f.id], items = all ? `<ul>${f.items.slice(0, MOST).map(i => `<li><b>${esc(i.text)}</b> ${esc(i.detail || '')}</li>`).join('')}</ul>${f.items.length > MOST ? `<p>The first ${MOST} of ${num(f.items.length)} are listed.</p>` : ''}` : '';
      return `<section><h2>${num(n)} ${esc(word)}</h2><p>${esc(t.why)}</p>${items}<p class="fix"><b>How to leave it behind:</b> ${esc(fixOf(f.id, result.packed))}</p></section>`;
    };
    const lead = found.length ? `This file carries ${num(found.length)} ${found.length === 1 ? 'kind of thing' : 'kinds of things'} that its cells don’t show.` : 'These checks found nothing extra in this file.';
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Excess Baggage report</title>
<style>
body { margin: 0 auto; max-width: 46em; padding: 32px 24px 56px; color: #17222c; background: #fff; font: 16px/1.5 "Helvetica Neue", Arial, sans-serif; }
h1 { font-size: 27px; line-height: 1.2; margin: 0 0 18px; } h2 { font-size: 19px; line-height: 1.3; margin: 0 0 4px; }
table { border-collapse: collapse; margin: 0 0 26px; } th { text-align: left; font-weight: 400; color: #51616e; padding: 3px 20px 3px 0; vertical-align: top; white-space: nowrap; } td { padding: 3px 0; overflow-wrap: anywhere; }
section { border-top: 1px solid #c4d0d9; padding: 14px 0 6px; break-inside: avoid-page; } p { margin: 0 0 8px; } ul { margin: 0 0 10px; padding-left: 20px; } li { overflow-wrap: anywhere; }
.limits { border-top: 3px solid #17222c; margin-top: 18px; padding-top: 12px; }
@media print { body { padding: 0; font-size: 11pt; } }
</style></head><body>
<h1>${esc(lead)}</h1>
<table>${facts.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${esc(v)}</td></tr>`).join('')}</table>
${found.map(part).join('\n')}
<div class="limits"><p>${all ? 'This report repeats names and texts from the file. Treat it as privately as the file itself.' : 'This report leaves out the names, texts and places that were found. Scan the file again to see them.'}</p>
<p>A short list, or an empty one, does not mean that a file is safe to share. The scanner does not read what a picture shows, what macros do, or when a colour rule applies.</p></div>
</body></html>
`;
  }
  /** "Budget 2026.xlsx" becomes "excess-baggage-report.html". The file's own name can be private, so it stays out. */
  const fileName = () => 'excess-baggage-report.html';
  return { report, fileName };
});
