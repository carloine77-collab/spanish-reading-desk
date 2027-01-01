# Book content schema

Static book content is version-controlled in GitHub. The Spanish source and Chinese translation are stored in separate files. Personal reading records must never be written into these files.

## Library manifest

```json
{
  "schemaVersion": 1,
  "books": [
    {
      "id": "stable-book-id",
      "title": "Book title",
      "author": "Author name",
      "cover": null,
      "coverColor": "#e8e6dc",
      "chapters": [
        {
          "id": "chapter-01",
          "title": "Chapter title",
          "path": "./data/books/stable-book-id/chapter-01.json",
          "originalPath": "./data/books/stable-book-id/original.json",
          "translationPath": "./data/books/stable-book-id/translation.json"
        }
      ]
    }
  ]
}
```

## Chapter structure and alignment

The chapter file contains section structure and separate paragraph-ID lists for each language. The IDs need not match between languages. A shared `alignmentId` connects corresponding units, allowing one-to-one, one-to-many, many-to-one, and many-to-many alignment.

`chapter-01.json`:

```json
{
  "schemaVersion": 1,
  "bookId": "stable-book-id",
  "chapterId": "chapter-01",
  "title": "Chapter title",
  "sections": [
    {
      "id": "section-01",
      "title": "Section heading",
      "originalParagraphs": ["es-p-0001", "es-p-0002"],
      "translationParagraphs": ["zh-p-0001"]
    }
  ]
}
```

`original.json`:

```json
{
  "paragraphs": [
    {
      "id": "es-p-0001",
      "alignmentIds": ["align-0001"],
      "text": "Spanish source paragraph."
    },
    {
      "id": "es-p-0002",
      "alignmentIds": ["align-0002"],
      "text": "A second Spanish paragraph."
    }
  ]
}
```

`translation.json`:

```json
{
  "paragraphs": [
    {
      "id": "zh-p-0001",
      "alignmentIds": ["align-0001", "align-0002"],
      "text": "与前面两个西语段落对应的中文译文。"
    }
  ]
}
```

A paragraph's ID is permanent. Keep it stable when revising a translation or correcting text; never recycle an ID for a different passage. Every paragraph has one or more alignment IDs. Matching alignment IDs drive hover highlighting.

For compatibility, the reader also accepts a compact chapter format in which each paragraph object contains `id`, `alignmentIds`, `original`, and `translation`; the split-file format above is preferred because the source and translation remain separate.

## Personal data boundary

Highlights, annotations, chapter notes, vocabulary, and reading progress are stored only in browser IndexedDB. Their records reference stable book, chapter, and paragraph IDs. Updating or replacing static book files must not delete or overwrite these IndexedDB records.
