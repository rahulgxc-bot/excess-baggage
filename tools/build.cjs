// Puts the scanner, the page, the fonts and the sample into one file: index.html
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..'), read = (f, e) => fs.readFileSync(path.join(root, f), e || 'utf8');
const font = (family, file, weight) => `@font-face{font-family:"${family}";src:url(data:font/woff2;base64,${read('fonts/' + file, 'base64')}) format("woff2");font-weight:${weight};font-display:swap}`;
const safe = s => s.replace(/<\/script/gi, '<\\/script');
const parts = { '/*FONTS*/': font('Overpass', 'overpass-latin-wght-normal.woff2', '100 900') + font('Overpass Mono', 'overpass-mono-latin-400-normal.woff2', '400'), '/*SCAN*/': safe(read('src/scan.js')), '/*SCANX*/': safe(read('src/scanx.js')), '/*TAGS*/': safe(read('src/tags.js')), '/*REPORT*/': safe(read('src/report.js')), '/*SAMPLEX*/': read('samples/toy-shop-budget.xlsx', 'base64'), '/*SAMPLE*/': read('samples/toy-shop-budget.xls', 'base64'), '/*APP*/': safe(read('src/app.js')) };
let html = read('src/page.html');
for (const k in parts) html = html.split(k).join(parts[k]);
fs.writeFileSync(path.join(root, 'index.html'), html); console.log('index.html', html.length);
