# חיפוש טבלאי בסגנון בר-אילן – תוסף לאוצריא

תוסף לאוצריא למי שמגיע מתוכנת בר-אילן (פרויקט השו"ת): אותו סידור ואותן אפשרויות, בצבעים ובגופנים של אוצריא,
במצב בהיר ובמצב כהה.

* מזהה: `community.yahel.table-search`, גרסה 3.0.0. דרישה: אוצריא 0.9.98.3 ומעלה.
* מבוסס על התוסף המקורי מאת יהל, סנאי ויפל, ועל גרסת ההמשך 0.8.0 שלו.
* נתוני השורשים מהתנ"ך: ראו `plugin/LICENSE-DATA.txt` (CC BY 4.0).
* הרשאות: `search.fulltext.read`, `reader.open`, `library.books.read`, `navigation.write`, `network.localhost`.
* התקנה: באוצריא, תוספים ← התקנה מקובץ ← `dist/bar-ilan-table-search-3.0.0.otzplugin`.

## המסך

* **סרגל סוגי החיפוש (מימין):** ניסוח חופשי, חיפוש קל, חיפוש טבלאי, חיפוש מתקדם, המאגרים המשתתפים.
* **טופס (באמצע):** טבלת מרכיבים, מרחקים, מאפייני המרכיב ומאפייני החיפוש.
* **עמודת פעולות (משמאל):** בצע חיפוש, שאילתות קודמות, חיפושים שמורים, משפחות, דוגמאות.

## תצוגת הטבלה

* ארבעה מרכיבים (ואפשר להוסיף), "וגם" ביניהם, ובכל אחד מילה ושלוש חלופות "או".
* רווח עובר לשדה הבא, חצים נעים בין השדות, Enter מחפש, הדבקה של כמה מילים ממלאת כמה שדות.
* Alt+אות להוספת מאפיין; האות מופיעה ליד השדה, ולחיצה עליה מסירה אותה.
* לחיצה על כותרת מרכיב בוחרת את הטור, Ctrl+לחיצה בוחרת כמה שדות, "סימון כל הרכיבים" מחיל על הכול.
* `{{ביטוי}}`: כמה מילים כחלופה אחת במקום מרכיב אחד או כמה.
* מרחקים בין כל שני טורים עם כיוון (↔ או לפי הסדר), או טווח מילים, משפט, פסקה, מסמך.
* "תצוגת רצף": אותו חיפוש כשורת מילים, עם מאפיינים נפרדים גם לכל מילה בחלופה ומרחקים בתוך ביטוי.

## מה שאין בבר-אילן ויש כאן

קידומות ארמיות, תבנית ארמית, שגיאות כתיב, ניקוד, טעמים, צורות השורש, וקבוצות מאפיינים שמורות (בתצוגת רצף).

## עדיין לא נתמך, או מקורב

* חיפוש שנשמר (פ) כמרכיב של חיפוש אחר: האות מוצגת ומושבתת.
* תיבות סימון לכל תוצאה ("נפה תוצאות") והכפתור "הצג ניקוד" בתוצאות.
* `{{ביטוי}}` בתוך שורת התחביר המתקדם, ומרחק מינימלי (`[4:4-]`).
* "ניהול הצורות" מסתיר שורות שלמות, ופועל על השורות שהתוסף בדק.
* ניסוח חופשי אינו חיפוש לפי משמעות.
* שורשים מחוץ לתנ"ך מקורבים (לפי תבניות).

---

## Developer notes (English / Deutsch)

**Layout**

```
plugin/            only this folder is packed into the .otzplugin
  manifest.json, index.html, css/app.css
  js/core/         pure functions, no DOM (UMD; loaded in the WebView and by node --test)
    model.js       TableQuery model, Bar-Ilan property letters, normalisation
    syntax.js      Bar-Ilan advanced syntax <-> TableQuery
    compile.js     TableQuery -> search.query params / reader.openSearchTab request + warnings
    wordregex.js   Otzaria word options -> regex (port of the engine's hebrew_query.rs, v7.2.0)
    regex.js       columns -> one /…/ (wildcards, or a sub-pattern per alternative)
    verify.js      exact checks on result lines (options per alternative, distance per pair)
    forms.js       חיפוש קל / מתקדם -> TableQuery
    chain.js       the sheet (words, alternatives, phrases, distances), search plan and merging
    roots.js       root forms (with data/tanakh-roots.js)
  js/*.js          host wrapper, theme, storage, streaming session, library tree
  js/ui/*.js       views and dialogs
  js/app.js        state, wiring, search flow, restore
tests/             node --test (reference examples, parser, validation)
tools/serve.mjs    dev server that injects tools/mock/otzaria-mock.js (mock host)
research/          git-ignored: Bar-Ilan material, screenshots (never committed or packed)
```

**Commands**

```powershell
node --test tests/*.test.js        # unit tests (model, syntax, compiler, forms); or: npm test
node tools/serve.mjs               # http://localhost:5178/?theme=dark  (mock host; &fail=search or &fail=fulltext simulate errors)
otzaria pack-plugin plugin -o dist/bar-ilan-table-search-3.0.0.otzplugin --force
# without an installed Otzaria: <otzaria repo>\build\windows\x64\runner\Release\otzaria.exe pack-plugin …
```

**Design decisions / Hinweise**

* Distances use Bar-Ilan counting in the UI; the compiler subtracts 1 (Otzaria counts words in between).
* What Otzaria cannot express in one query (different options per alternative, a separate distance per pair in any
  order) is compiled as a broader engine query plus a `verify` spec. `js/core/verify.js` then checks each result line.
  A column whose word is not in the line at all keeps the hit; a column that is there but not exact drops it. Up to
  2,000 lines are fetched and checked (`VERIFY_FETCH_LIMIT` in `app.js`). Assumption, not verified in Otzaria: the
  `text` of a `search.query` hit is the whole line, and `anyOrder` with distance d keeps every chain whose consecutive
  words are at most d apart.
  `anyOrder` is never sent together with `customSpacing` or a `proximityScope` (Otzaria rejects that).
* Word options go to `options` when every column has the same set, otherwise to `wordOptions` keyed
  `"{word}_{index}"` with the normalised word (״→", ׳→').
* Engine path: `searchTarget()` in `js/app.js` is the only switch (`'plugin'` = streamed `search.query`,
  `'regex'` = `runRegex()`). `runRegex()` delegates to `runRegexSearch()` in `js/regex-search.js`, which uses
  the **undocumented** `search.fullText` regex pass-through. When that throws `RegexSearchUnavailable`, the app
  opens the same `/…/` in Otzaria's search tab. `compile()` prepares `params` and `tab` for every regex query, so
  moving to another path (for example a future `search.query` that accepts regexes) changes only these
  functions.
* Streaming: the loop only buffers chunks. Rendering happens in `requestAnimationFrame`, and cancelling calls
  `iterator.return()` (`js/session.js`).
* Colours, fonts and sizes come only from `plugin.boot` / `theme.changed`. The `:root` hex values are defaults.
  The CSS has no shadows, uses radius 8, `em` sizes and logical properties, and `pack-plugin` reports
  "העיצוב תואם לתיעוד".
* Icons inside the page are inline SVG drawn for this plugin. The tab icon `document_table_search_24_regular` is
  in Otzaria's Fluent resolver map (`lib/plugins/utils/fluent_icon_resolver.dart`).
* Nicht geprüft: echter Lauf in Otzaria (nur Mock-Host im Browser), die Regex-Durchreichung von search.fullText zur Laufzeit, Verhalten der Engine bei
  `negativeCustomSpacing`/`negativeDistance` zusammen mit `anyOrder`, Regex-Ausführung im nativen Tab.

**CI / Release** (`.github/workflows/release.yml`)

* **Every push to `master`** (and a manual *Run workflow*) runs `node --test tests/*.test.js` and then the official
  `Otzaria/otzaria-plugin-validator@v1` on `plugin/`. The action validates and builds the `.otzplugin`, and **publishes it to
  otzaria.org** with the secrets `OTZARIA_USER` and `OTZARIA_PASSWORD`. After that the workflow creates the GitHub release
  `v<version from plugin/manifest.json>` with the `.otzplugin` and its SHA-256.
* Version not increased: the action skips the store upload because the store already has that version, and the release
  step skips too because the release `v<version>` already exists. To publish a new version, raise `version` in
  `plugin/manifest.json` and push.
* Secrets missing: the action only validates and builds, and publishes nothing. The GitHub release is still created for
  a new version.
* Pull requests run only the tests and the validator (`publish: 'false'`), and upload the `.otzplugin` as a workflow
  artifact. They never publish.
* Local check without Otzaria: `npx --yes github:Otzaria/otzaria-plugin-validator#v1 plugin --publish false`.
