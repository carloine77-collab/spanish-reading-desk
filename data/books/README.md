# Book content schema

The library is a static, version-controlled content collection. Add a book by:

1. Adding a metadata entry to `data/library.json`.
2. Adding one chapter JSON file per chapter under `data/books/<book-id>/`.
3. Keeping the Spanish source text and Chinese translation in separate fields/files.
4. Giving every paragraph a permanent `id` and one or more `alignmentIds`.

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
          "path": "./data/books/stable-book-id/chapter-01.json"
        }
      ]
    }
  ]
}
```

## Chapter data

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
      "paragraphs": [
        {
          "id": "p-0001",
          "alignmentIds": ["a-0001"],
          "original": "Spanish source paragraph.",
          "translation": "对应的中文译文。"
        },
        {
          "id": "p-0002",
          "alignmentIds": ["a-0002", "a-0003"],
          "original": "A paragraph aligned with two translation units.",
          "translation": "第一部分译文。"
        }
      ]
    }
  ]
}
```

A shared `alignmentId` can occur on multiple source paragraphs and multiple translation paragraphs. This supports one-to-one, one-to-many, many-to-one, and many-to-many alignment. Keep paragraph IDs stable when editing translations; do not recycle IDs for different passages.

For larger works, `original.json` and `translation.json` may be stored separately and joined by stable paragraph IDs. The reader's initial schema keeps both language strings in the chapter object for straightforward rendering; the ingestion workflow can emit a split representation later without changing the paragraph identity contract.

## Personal data boundary

Never store personal highlights, annotations, vocabulary, chapter notes, or reading positions in these static content files. Those records belong to browser IndexedDB and are keyed by book/chapter/paragraph IDs.
