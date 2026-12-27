<p align="center"><a href="https://rahulgxc-bot.github.io/excess-baggage/"><img src="docs/social.png" alt="Excess Baggage: a suitcase drawn from the bytes of an Excel file" width="100%"></a></p>

# Excess Baggage

**An airport scanner for old Excel files.** Put an `.xls` file in and see what it still carries: names, hidden sheets, printers, and numbers copied from files you never sent.

**[Open the scanner](https://rahulgxc-bot.github.io/excess-baggage/)**. It starts with a made-up sample, so you can look around without a file of your own.

Everything happens in your browser. The page is one HTML file with no dependencies, and its own security policy stops it from sending anything.

<p align="center"><img src="docs/page.png" alt="The toy shop sample with the copied salary table open" width="100%"></p>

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

Use the [web page](https://rahulgxc-bot.github.io/excess-baggage/), open `index.html` from a copy of this repository, or use the scanner in Node:

```js
const { scan } = require('./src/scan.js');
const result = scan(require('fs').readFileSync('samples/toy-shop-budget.xls'));
for (const f of result.findings) console.log(f.id, f.items.map(i => i.text));
```

The sample is made up, byte by byte, by `tools/make-sample.cjs`.

## How the picture works

Each dot is one byte, in the order it sits in the file. The colours follow a baggage scanner: orange for words, green for numbers, blue for Excel's own machinery, black for bytes that nothing uses. Choose a tag and red boxes show where that thing sits. Click any spot to read its bytes and the name of the record.

An `.xls` file is a small file system with a stream of records inside. The scanner reads both, following Microsoft's published [MS-XLS](https://learn.microsoft.com/en-us/openspecs/office_file_formats/ms-xls/) and [MS-CFB](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-cfb/) documents.

## How it was checked

| Check on the Enron sample | Compared with | Result |
|---|---|---|
| Author, last author, company, number of streams | olefile | same in all 2,999 files |
| Hidden and very hidden sheets | xlrd | same in all 2,999 files |
| Number of copied values | a second reader written in Python | 1,480,161 in both |
| Number of macros | olevba | same in all 305 files compared |

`npm test` runs 19 tests. One of them damages the sample in 600 ways and expects a result or a clear error each time.

## What it can miss

- It reads `.xls` files from Excel 5 to Excel 2003. It does not read `.xlsx`.
- A file with a password shows only its outside.
- Copied values, comments' authors and pivot table paths are read from Excel 97 and later.
- It counts macros. It does not say if they are safe.
- A clean result means that these checks found nothing. It does not mean that the file is safe to share.

## Build

```
npm test          # the tests
npm run sample    # writes the sample again
npm run build     # puts everything into index.html
```

Made with help from AI. MIT licence. The [Overpass](https://github.com/RedHatOfficial/Overpass) fonts are under the SIL Open Font License, see `fonts/`.
