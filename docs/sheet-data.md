# Sheet data contract (`sheet-data/1`)

## Page size budget

Measured 2026-11-07 with `scripts/probe-size.mjs`:

- A 147,429-character JSON block (one code block, 74 rich-text chunks of up to 2,000 characters) round-trips through
  the Notion API unchanged.
- The same page read through the claude.ai Notion connector's `notion-fetch` (what live sheets use) arrives whole:
  the fenced block parses and its last entry is present. No truncation flag.

So a compiled Sheet Data page may use one block up to `MAX_JSON_CHARS` (190,000 characters, `src/notion/pages.mjs`).
The writer refuses anything larger (`PageTooLargeError`); the compiler then splits rules text into a Sheet Rules page.
