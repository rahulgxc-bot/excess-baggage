/* Excess Baggage: what each finding means, in plain words. Shared by the page and the report. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(); else root.ExcessBaggageTags = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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
  // Tags that only newer files have, in the place where they belong in the list
  const NEWER = {
    lists: { after: 'pivot', kind: 'numbers', title: '', why: 'The rows behind a pivot table are gone, but its lists of different values are still here. They can hold every customer name once.', fix: 'In PivotTable Options, Data, set “Number of items to retain per field” to None, refresh, then save.', one: 'column of values kept by a pivot table', more: 'columns of values kept by a pivot table' },
    inside: { after: 'lists', kind: 'numbers', why: 'A chart or table pasted from another file can bring the whole file with it. A data model holds full tables.', fix: 'Paste as a picture or as values, and delete the object.', one: 'whole file or model inside', more: 'whole files or models inside' },
    crops: { after: 'inside', kind: 'machine', why: 'Cropping only hides the edges of a picture. The whole picture is still in the file, and anyone can turn the cropping off.', fix: 'Select the picture, choose Picture Format, Compress Pictures, and tick “Delete cropped areas of pictures”.', one: 'picture with cut-off parts still inside', more: 'pictures with cut-off parts still inside' },
    pale: { after: 'hidden', kind: 'numbers', why: 'These cells hold something, but white text on white or a blank number format keeps it out of sight.', fix: 'Select the cells, press Ctrl+1, and set the number format to General and the font colour to Automatic.', total: i => i.reduce((n, x) => n + x.count, 0), one: 'cell painted out of sight', more: 'cells painted out of sight' },
    under: { after: 'pale', kind: 'numbers', why: 'Excel shows only the first cell of a merged block. Some programs leave old values in the others.', fix: 'Select the block, choose Unmerge Cells, and delete what appears.', total: i => i.reduce((n, x) => n + x.count, 0), one: 'value under a merged cell', more: 'values under merged cells' },
    notes: { after: 'under', kind: 'words', why: 'Comments and notes travel with the file, on hidden sheets too.', fix: 'Use Review, Delete, or Inspect Document.', one: 'comment', more: 'comments' },
    rules: { after: 'under', kind: 'machine', why: 'A conditional format can turn a cell the colour of its background, or give it a number format that shows nothing. This page does not work out when a rule applies.', fix: 'Use Home, Conditional Formatting, Manage Rules, and look at each rule for the whole sheet.', one: 'rule that can put cells out of sight', more: 'rules that can put cells out of sight' },
    shapes: { after: 'notes', kind: 'words', why: 'A shape or text box can be switched off and stay in the file with its text.', fix: 'Use Home, Find & Select, Selection Pane. Hidden shapes have no open eye beside them.', one: 'hidden shape', more: 'hidden shapes' },
    names: { after: 'rows', kind: 'machine', why: 'A hidden name can hold a value or a place in the workbook, and Excel’s Name Manager does not list it.', fix: 'Inspect Document finds hidden names. Look at each one before you remove it, because add-ins use them too.', one: 'hidden name', more: 'hidden names' },
    props: { after: 'paths', kind: 'words', why: 'Other programs, such as a document system, wrote these into the file’s properties.', fix: 'Use File, Info, Properties, Advanced Properties, Custom.', one: 'property added by a program', more: 'properties added by programs' },
  };
  const ORDER = Object.keys(TAGS);
  for (const id in NEWER) { ORDER.splice(ORDER.indexOf(NEWER[id].after) + 1, 0, id); TAGS[id] = { rate: 0, ...NEWER[id] }; }
  // The steps differ where a newer file is already .xlsx
  const FIX = { people: 'Use File, Info, Check for Issues, Inspect Document.', printers: 'Use File, Info, Check for Issues, Inspect Document.', mail: 'Use File, Info, Properties, Advanced Properties, Custom.', macros: 'Save a copy as .xlsx. It leaves macros behind.' };

  /** How many things a finding holds, with the right word: [3, 'names of people and firms'] */
  function count(f) { const t = TAGS[f.id], n = t.total ? t.total(f.items) : f.items.length; return [n, n === 1 ? t.one : t.more]; }
  const fixOf = (id, packed) => (packed && FIX[id]) || TAGS[id].fix;
  return { TAGS, ORDER, count, fixOf };
});
