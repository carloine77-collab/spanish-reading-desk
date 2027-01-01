# Spanish Reading Desk

A personal Spanish digital library for bilingual reading, vocabulary collection, text annotations, and portable reading archives.

## Product principles

- Reading-first interface; no streaks, tasks, gamification, or study plans.
- Static book content is maintained in GitHub by Codex.
- Vocabulary, highlights, annotations, chapter notes, reading progress, and per-book daily reading-time records are stored locally in browser IndexedDB.
- Reading time is counted only while a book's reader is open in the active, visible browser tab; daily totals and lifetime totals appear in the reader and on the shelf.
- No AI API, translation API, server, user account, or cloud sync.
- Personal records are independent of static book content and must survive content updates.

## Project structure

```text
index.html
styles.css
js/
  app.js
  storage.js
data/
  library.json
  books/
    README.md
    <book-id>/
      chapter-01.json
      original.json
      translation.json
```

See [data/books/README.md](./data/books/README.md) for the content schema and paragraph alignment contract.

## Local preview

Serve the repository root using any static file server. For example:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`. Opening `index.html` directly as a file is not supported because the browser must fetch JSON content files.

## GitHub Pages

The repository is public. To publish the static site, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. The repository workflow validates the JavaScript/JSON files and deploys the root directory after each push to `main`. The first deployment will run after Pages is enabled in Settings. The site will be available at:

`https://carloine77-collab.github.io/spanish-reading-desk/`

If Pages is not enabled for the repository, GitHub may take a few minutes to publish the first deployment. After changing repository visibility, push a new commit to `main` to trigger a fresh Pages deployment.

## Personal data and backups

IndexedDB stores the user's vocabulary, highlights, annotations, independent paragraph/chapter notes, and reading progress. Use **导出与备份 → 导出完整备份 JSON** before clearing browser data or moving to another browser/device. Import merges records by stable IDs/keys; it does not replace static source files.

Browser-local data is not automatically shared across devices or browsers. The backup JSON is the migration mechanism in this version.

## Content maintenance workflow

1. User supplies source material to Codex outside the reading interface.
2. Codex preserves the Spanish source and prepares the Chinese translation.
3. Codex creates stable paragraph IDs and alignment IDs.
4. Codex updates `data/library.json` and the corresponding book data files.
5. The shelf reads the updated manifest and displays new materials automatically.

Do not add an upload control to the reading workbench. Do not put personal annotations or progress into Git-tracked content files.

## Current implementation status

- P0: static library manifest, book/chapter navigation, split content schema.
- P1: bilingual/original/translation modes, stable alignment hover, typography controls.
- P2: Spanish word selection and deduplicated vocabulary list.
- P3: source-text highlights in four colors, linked and independent annotations, edit/delete.
- P4: TXT/CSV/Markdown exports.
- P5: IndexedDB reading progress and full personal-data backup/restore.

This is the initial implementation baseline. It has not yet been browser-tested against a populated sample book; the repository intentionally starts with an empty shelf rather than fabricated reading content.
