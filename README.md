<p align="center"><a href="https://rahulgxc-bot.github.io/excess-baggage/"><img src="docs/social.png" alt="Excess Baggage: a suitcase drawn from the bytes of an Excel file" width="100%"></a></p>

# Excess Baggage

**An airport scanner for Excel files.** Put an `.xlsx`, `.xlsm` or `.xls` file in and see what it still carries: names, hidden sheets, printers, and numbers copied from files you never sent.

**[Open the scanner](https://rahulgxc-bot.github.io/excess-baggage/)**. It starts with a made-up sample, so you can look around without a file of your own.

Everything happens in your browser. The page is one HTML file with no dependencies, and its own security policy stops it from sending anything.

<p align="center"><img src="docs/page.png" alt="The toy shop sample with the copied salary table open" width="100%"></p>

## What it finds in newer files (.xlsx, .xlsm)

- Values copied from other workbooks, also the ones a chart keeps for itself, and the full rows or lists behind a pivot table
- The cut-off parts of cropped pictures, which stay in the file
- Hidden and very hidden sheets, and hidden rows and columns with the number of filled cells in them
- Cells painted out of sight: text in the colour of its background, or a number format that shows nothing. Rules (conditional formats) that can do the same are listed too
- Shapes and text boxes that are switched off, with their text
- Values left under merged cells
- Comments, hidden names, and text that no cell shows any more
- Names of people, the folder the file was saved in, links, database servers, printers and e-mail details
- Whole files placed inside, data models and macros

This matters most when a spreadsheet is about to be published. In September 2023 the UK's Information Commissioner [asked public bodies to stop answering information requests with original spreadsheets](https://ico.org.uk/about-the-ico/media-centre/news-and-blogs/2023/09/information-commissioner-calls-on-public-authorities-to-stop-using-spreadsheets-in-foi-responses), after hidden personal data was sent out. WhatDoTheyKnow [checks spreadsheets on its own site](https://www.mysociety.org/2024/09/11/proactive-steps-to-prevent-data-breaches-by-public-authorities/) for several of these things. Excel's Document Inspector finds many of them too. This page does it without Excel, shows what is inside, and sends the file nowhere.

<p align="center"><img src="docs/page-xlsx.png" alt="The newer toy shop sample with the cropped picture open" width="100%"></p>

## A report to keep

**Save a report** writes one HTML page with the size and checksum of the file, what was found, and how to leave each thing behind. It has no scripts and loads nothing. The report leaves out the file's name and every name, text and place that was found, so it can go on record. Tick the box to put them in. Then the report is as private as the file.

In Node:

```js
const { report } = require('./src/report.js');
fs.writeFileSync('report.html', report(result, { name: 'budget.xlsx' }));
```

## One old file in six carries numbers from another file

When a formula points at another workbook, Excel keeps a copy of the cells it read. The copy travels with your file.

I ran the scanner over a sample of 2,999 real `.xls` files that became public in the Enron case:

| What the file carried | Files | Share |
|---|---:|---:|
| Names of people or firms | 2,997 | 99.9% |
| The name of a printer | 2,801 | 93.4% |
| Hidden rows or columns | 981 | 32.7% |
| Paths of other files, or links | 652 | 21.7% |
| **Values copied from another workbook** | **473** | **15.8%** |
| Macros | 393 | 13.1% |
| Hidden sheets | 252 | 8.4% |
| Leftover text that nothing uses | 226 | 7.5% |
| The full data behind a pivot table | 57 | 1.9% |
| E-mail details written by Outlook | 3 | 0.1% |

The 473 files held 1,480,161 copied values. Half of them held 214 or more.

The files are office files from around 2000, so the shares say little about files made today. This repository holds no Enron file and no name or value from one.

## Try it

Use the [web page](https://rahulgxc-bot.github.io/excess-baggage/), open `index.html`, or use the scanner in Node 22 or later:

```js
const { scan } = require('./src/scan.js');
const result = scan(require('fs').readFileSync('samples/toy-shop-budget.xls'));
for (const f of result.findings) console.log(f.id, f.items.map(i => i.text));
```

For newer files the call is the same, but it returns a promise:

```js
const { scan } = require('./src/scanx.js');
scan(require('fs').readFileSync('samples/toy-shop-budget.xlsx')).then(r => console.log(r.findings));
```

Both samples are made up. `npm run sample` writes them again.

## How the picture works

Each dot is one byte, in the order it sits in the file. The colours follow a baggage scanner: orange for words, green for numbers, blue for Excel's own machinery, black for bytes that nothing uses. Choose a tag and red boxes show where that thing sits. Click any spot to read its bytes and the name of the record.

An `.xlsx` file is a zip. Its parts are packed, so the picture shows which part holds a thing, and its bytes don't read as text.

An `.xls` file is a small file system with a stream of records inside. The scanner reads both, following Microsoft's published [MS-XLS](https://learn.microsoft.com/en-us/openspecs/office_file_formats/ms-xls/) and [MS-CFB](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/) documents.

## How it was checked

| Check on the Enron sample | Compared with | Result |
|---|---|---|
| Author, last author, company, number of streams | olefile | same in all 2,999 files |
| Hidden and very hidden sheets | xlrd | same in all 2,999 files |
| Number of copied values | a second reader written in Python | 1,480,161 in both |
| Number of macros | olevba | same in all 305 files compared |

The `.xlsx` scanner was compared with openpyxl on 339 test files from PhpSpreadsheet, Docling and LakhProof. openpyxl opened 328 of them:

| Check | Same result | Why the others differ |
|---|---|---|
| Names and states of sheets | 326 of 328 | openpyxl lists no sheet in two unusual files |
| Number of filled cells | 325 | openpyxl drops values under merged cells in one file, and an empty text in two |
| Number of comments | 327 | openpyxl counts a comment and its reply as one |
| Number of hidden rows | 328 | |
| Who saved the file last | 327 | openpyxl misses a name kept in an unusual place |

For version 0.3, a second reader written in Python on lxml counted cropped pictures, hidden shapes and chart values from elsewhere in 315 test files. Both gave the same counts in 311. The second reader could not read two files, and neither could read the other two. Three files held cropped pictures, six pictures in all. None held a hidden shape or chart values from elsewhere, so those two were checked only on made-up files. LibreOffice opened the made-up `.xlsx` sample and saved it again, and the scanner found the cropped picture, the hidden text box and the colour rule in that copy too.

Those are files made for testing, so they say nothing about how common these things are. None of them held values copied from another workbook. That part was checked only on the made-up sample and on two copies written by LibreOffice.

`npm test` runs 60 tests. Some of them damage the samples in many ways and expect a result or a clear error each time.

## What it can miss

- It does not read `.xlsb` or `.ods` files.
- A file with a password shows only its outside, or nothing.
- In `.xlsx` files it does not read what a picture shows or what macros do. It lists rules that can hide a cell, but does not work out when they apply. It stops at 256 MB of unpacked data.
- In `.xls` files, copied values, comments' authors and pivot table paths are read from Excel 97 and later.
- It counts macros. It does not say if they are safe.
- A clean result means that these checks found nothing. It does not mean that the file is safe to share.

## Build

```
npm test          # the tests
npm run sample    # writes the samples again
npm run build     # puts everything into index.html
```

Made with help from AI. MIT licence. The [Overpass](https://github.com/RedHatOfficial/Overpass) fonts are under the SIL Open Font License, see `fonts/`.
