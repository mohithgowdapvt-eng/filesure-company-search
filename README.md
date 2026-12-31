# FileSure company search

Open **FileSure.html** in a modern browser for a self-contained offline preview. You can also extract the complete folder and open **index.html**. No installation or account is needed.

This review copy contains 600 fictional companies. It is not connected to an official register. The full dataset travels with the page. No queries or records are sent to an external service.

## Quick checks

| Try this | What to expect |
| --- | --- |
| Empty search | All 600 companies, newest incorporation first. Kaveriya Electricals Limited appears first with ₹4,82,00,000 in paid-up capital. |
| Highest paid-up capital, then Lowest paid-up capital | The first amount changes from ₹4,99,00,000 to ₹2,00,000. |
| Aarohan Foods Pvt Ltd | Four results. The current registrations in Delhi and Maharashtra appear first, followed by the two companies with a matching former name. |
| Aarohna Foods Pvt Ltd | Four possible matches under a visible correction. Select the correction to accept it. |
| AarohanFoodsPvtLtd or Aarohan Foods (P) Ltd | The same four company numbers in the same order. |
| Everline Foods Pvt Lttd, Everline Foods Pvt Lyd or Everline Foods Pvt Ld | One possible match for Everline Foods Pvt Ltd, the former name of Quillon Agro India Private Limited. |
| 1ndrayani Chemicals Private Limited or 1ndrayaniChemicalsPrivateLimited | Three possible matches for Indrayani Chemicals Private Limited. The original query stays visible until you accept the suggestion. |
| Indrayani Chemicals Private Limited | Three Rajasthan companies. Choosing Active leaves two, each with a different number and incorporation date. |
| U56674RJ1991PTC160417 | One exact result for Indrayani Chemicals Private Limited. |
| U56674RJ1991PTC160418 | One possible match, with a warning. The input stays unchanged and the registered CIN ends in 417. |
| RJ1991PTC | Two partial matches. Selecting Active leaves only Indrayani Chemicals Private Limited. |
| U56674RJ1991PTC160499 | No match because two digits differ. |
| AarohnaFoodsPvtLtd | Four possible matches, including two former names. |
| EverlienFoodsPvtLtd | One possible match through the former name Everline Foods Pvt Ltd. |
| Aarohan Foods Pvt Ltd with Delhi and Active | A filter-specific message. Clear filters to keep the search and restore four results. |

## How it works

- The original CSV is the source of truth. The CSV reader preserves the registered names and former names for display.
- The full company number (CIN) is the unique key. A complete exact match wins even if a filter hides it. Case and outer whitespace are ignored. A match that ignores internal spaces or hyphens is labelled. The search box retains the original entry.
- Partial CINs require at least six consecutive characters. Prefixes, middle sections and suffixes all work. If there is no direct or partial match, a 20–22 character input may differ from a stored CIN by one substitution, insertion, deletion or adjacent swap. We list every tied candidate separately, with a warning. A single candidate is still tentative. Check the full number, name and incorporation date before use. A mistyped number that is itself a valid CIN will retrieve that exact record.
- For full matches, current names rank above equivalent former names. Each group puts literal spellings first, then spacing and punctuation variants, then expanded abbreviations such as PvtLtd, P Ltd and (P) Ltd. Partial matches, including reversed whole words, appear only when neither group has a full match. Explicit legal forms and India remain significant. Repeated names stay separate.
- Spelling suggestions check one word or one joined phrase against the supplied names. An extra, missing or substituted letter in Pvt or Ltd requires a full current or former name match. For example, Everline Foods Pvt Lyd finds one company while Foods Pvt Lyd yields no guesses. The search also recognises a swapped pair of adjacent letters. Multiple independent spelling mistakes are outside this version's scope.
- State and status filters apply together. Each new search starts with Best match. An empty search starts with Newest first. Changing the order returns to page one. Filtering and paging keep the selection.
- Sort by compares registered names A–Z, incorporation dates or the numeric rupee amounts across all matching companies before splitting them into pages. Ties preserve the original ranking. Best match restores that ranking, which is CSV order when there is no query.
- Paid-up capital comes from `paid_up_capital_inr` and uses Indian digit grouping. Missing amounts display as a dash and sort last in both directions. Zero displays as ₹0.
- The supplied names contain no digits. In a spaced name, a digit beside a letter requires another recognised name word and at most two digits in total. For names typed without spaces, a single digit can trigger a suggestion only when the whole string is one edit from a known multiword phrase. Other numeric queries go to CIN search. Review this distinction before adding companies with numbers in their names.

## Source files

| File | Purpose |
| --- | --- |
| index.html, style.css, app.js | Accessible search controls, results, pagination and responsive layout |
| companies.csv, csv.js | Original data and CSV reader |
| search.js | Search, validation, ranking, corrections and filters |
| sort.js | Result ordering, default selection and Indian currency formatting |
| skyline.webp, ARTWORK.md | Local illustration and generation details |
| tests/search.test.cjs, tests/cin.test.cjs | Regression tests for data, name search, filters, CIN matching and warnings |
| tests/sort.test.cjs | Sort defaults, ordering, ties, currency and missing values |
| tests/layout.html | Browser checks for responsive layouts, sorting, filters and every amount on all 60 pages |
| build.cjs | Generates the two offline files |
| snapshot.js, FileSure.html | Generated local data for index.html and the standalone preview |

## Testing and updates

With Node.js 20 or newer, run these commands in the extracted directory. No npm packages are needed.

```sh
node --test
node build.cjs
```

The test suite includes expected counts and examples for this specific CSV. If you replace the data, keep the same headers, check the test expectations and run the build again. Do not edit the generated snapshot or standalone file by hand.

When served over HTTP, index.html reads companies.csv directly. When opened as a local file, it reads snapshot.js. FileSure.html always includes its own copy of the data and artwork.

To review the HTTP version on your own computer, run `python -m http.server 8000 --bind 127.0.0.1` from this directory if Python is installed. Open http://127.0.0.1:8000/ for the site or http://127.0.0.1:8000/tests/layout.html for the browser regression checks. The checks load the built preview at several widths and require a local HTTP server so they can inspect the rendered page. Stop the server with Ctrl+C.

