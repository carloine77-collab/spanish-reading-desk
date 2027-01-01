import { getAll, get, put, remove, exportPersonalData, importPersonalData } from "./storage.js?v=20270101-db-3";

const $ = selector => document.querySelector(selector);
const state = { manifest: null, book: null, chapter: null, chapterData: null, sentenceAlignment: null, mode: "parallel", selection: null, editingAnnotationId: null, activeHighlightId: null, annotationCache: [], vocabularyCache: [], readingTimeCache: [], fontSize: 17, lineHeight: 1.9, readingWidth: 1080 };
const COLOR_CLASSES = { yellow: "mark-yellow", blue: "mark-blue", green: "mark-green", pink: "mark-pink" };
const uid = prefix => prefix + "-" + crypto.randomUUID();
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
const chapterKey = (bookId, chapterId) => bookId + "::" + chapterId;
const localDateKey = (date = new Date()) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
function formatDuration(seconds) {
  const totalMinutes = Math.floor(Math.max(0, seconds) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours) return hours + "小时" + (minutes ? " " + minutes + "分钟" : "");
  return totalMinutes + "分钟";
}

async function init() {
  bindNavigation();
  bindReaderControls();
  bindSelectionTools();
  bindVocabulary();
  bindExports();
  bindReadingTimeTracking();
  try {
    const response = await fetch("./data/library.json");
    if (!response.ok) throw new Error("无法读取书架数据");
    state.manifest = await response.json();
    renderLibrary();
    updateVocabularyCount();
    try {
      state.readingTimeCache = await getAll("readingTime");
      renderLibrary();
    } catch (readingTimeError) {
      state.readingTimeCache = [];
      console.error("阅读时长记录暂不可用，书架仍可正常加载。", readingTimeError);
    }
  } catch (error) {
    console.error("书架数据加载失败。", error);
    $("#library-empty").hidden = false;
    $("#library-empty h2").textContent = "书架加载失败";
    $("#library-empty").dataset.error = error?.message || String(error);
  }
}
function bindNavigation() {
  $("#brand-home").addEventListener("click", event => { event.preventDefault(); showView("library"); });
  $("#nav-library").addEventListener("click", () => showView("library"));
  $("#nav-vocabulary").addEventListener("click", () => { showView("vocabulary"); renderVocabulary(); });
  $("#nav-export").addEventListener("click", () => showView("export"));
  $("#back-to-library").addEventListener("click", () => showView("library"));
}
function showView(name) {
  if (name !== "reader") pauseReadingClock();
  for (const id of ["library","reader","vocabulary","export"]) $("#" + id + "-view").hidden = id !== name;
  for (const id of ["library","vocabulary","export"]) $("#nav-" + id)?.classList.toggle("active", id === name);
  hideFloating();
  window.scrollTo({ top: 0, behavior: "instant" });
  if (name === "reader") syncReadingClock();
}
function renderLibrary() {
  const books = state.manifest?.books || [];
  $("#book-count").textContent = String(books.length).padStart(2,"0") + " ITEMS";
  $("#library-empty").hidden = books.length > 0;
  $("#book-grid").innerHTML = books.map((book, index) => {
    const color = book.coverColor || ["#e7e5d9","#e5e9e2","#e9e1dc","#e3e6e9"][index % 4];
    const cover = book.cover ? '<img src="' + esc(book.cover) + '" alt="" loading="lazy">' : '<div class="cover-inner"><span class="cover-number">' + String(index + 1).padStart(2,"0") + '</span><span class="cover-title">' + esc(book.title) + '</span><span class="cover-author">' + esc(book.author || "") + '</span></div>';
    const totalSeconds = state.readingTimeCache.filter(item => item.bookId === book.id).reduce((sum, item) => sum + (Number(item.seconds) || 0), 0);
    return '<button class="book-card" data-book-id="' + esc(book.id) + '" type="button"><div class="book-cover" style="background:' + esc(color) + '">' + cover + '</div><div class="book-meta"><strong>' + esc(book.title) + '</strong><span>' + esc(book.author || "作者未注明") + '</span><span class="book-reading-time">阅读 ' + formatDuration(totalSeconds) + '</span></div></button>';
  }).join("");
  $("#book-grid").querySelectorAll("[data-book-id]").forEach(button => button.addEventListener("click", () => openBook(button.dataset.bookId)));
}
async function openBook(bookId) {
  state.book = state.manifest.books.find(book => book.id === bookId);
  if (!state.book) return;
  $("#reader-title").textContent = state.book.title;
  $("#reader-author").textContent = state.book.author || "";
  $("#chapter-select").innerHTML = (state.book.chapters || []).map(chapter => '<option value="' + esc(chapter.id) + '">' + esc(chapter.title) + '</option>').join("");
  if (!state.book.chapters?.length) {
    state.chapter = null;
    state.chapterData = null;
    showView("reader");
    renderReader();
    return;
  }
  const saved = await get("progress", state.book.id);
  const initial = state.book.chapters.some(ch => ch.id === saved?.chapterId) ? saved.chapterId : state.book.chapters[0].id;
  $("#chapter-select").value = initial;
  // The reader must be visible before restoring its internal scroll panes.
  // A scrollTop assignment inside a hidden view is clamped to zero by the browser.
  state.chapter = null;
  showView("reader");
  await openChapter(initial);
}
async function openChapter(chapterId) {
  const chapterMeta = state.book.chapters.find(ch => ch.id === chapterId);
  if (!chapterMeta) return;
  state.chapter = chapterMeta;
  state.sentenceAlignment = null;
  $("#reader-chapter-label").textContent = chapterMeta.title;
  try {
    const response = await fetch(chapterMeta.path);
    if (!response.ok) throw new Error("章节文件不存在");
    state.chapterData = await response.json();
    if (chapterMeta.originalPath && chapterMeta.translationPath) {
      const [originalResponse, translationResponse] = await Promise.all([fetch(chapterMeta.originalPath), fetch(chapterMeta.translationPath)]);
      if (!originalResponse.ok || !translationResponse.ok) throw new Error("原文或译文文件不存在");
      const [originalData, translationData] = await Promise.all([originalResponse.json(), translationResponse.json()]);
      const originals = new Map((originalData.paragraphs || []).map(p => [p.id, p]));
      const translations = new Map((translationData.paragraphs || []).map(p => [p.id, p]));
      state.chapterData.sections = (state.chapterData.sections || []).map(section => ({
        ...section,
        originalParagraphs: (section.originalParagraphs || []).map(p => typeof p === "string" ? originals.get(p) : { ...originals.get(p.id), ...p }),
        translationParagraphs: (section.translationParagraphs || []).map(p => typeof p === "string" ? translations.get(p) : { ...translations.get(p.id), ...p })
      }));
    }
  } catch (error) {
    state.chapterData = { sections: [] };
    $("#reader-empty").hidden = false;
    $("#reader-empty h2").textContent = "章节加载失败";
  }
  [state.highlightCache, state.annotationCache, state.vocabularyCache] = await Promise.all([getAll("highlights"), getAll("annotations"), getAll("vocabulary")]);
  state.annotationCache = state.annotationCache.filter(n => n.bookId === state.book.id && n.chapterId === state.chapter.id);
  renderReader();
  await restoreScroll();
  await saveProgress();
  await renderAnnotations();
}
function flattenParagraphs(language) {
  const sections = state.chapterData?.sections || [];
  return sections.flatMap(section => {
    const explicit = language === "original" ? section.originalParagraphs : section.translationParagraphs;
    if (explicit) return explicit.map(p => ({ ...p, text: p?.text || "", sectionTitle: section.title || "" }));
    return (section.paragraphs || []).map(p => ({ id: p.id, alignmentIds: p.alignmentIds || [], text: language === "original" ? p.original || "" : p.translation || "", sectionTitle: section.title || "" }));
  }).filter(p => p && p.id);
}
function splitSentences(text, language) {
  if (!text) return [];
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(language === "original" ? "es" : "zh", { granularity: "sentence" });
    return [...segmenter.segment(text)].map(part => ({ start: part.index, end: part.index + part.segment.length }))
      .filter(part => part.end > part.start);
  }
  const boundary = language === "original"
    ? /[.!?…]+(?:["'”»）)]*)?(?:\s+|$)/gu
    : /[。！？!?]+(?:["'”」』）】]*)?/gu;
  const parts = [];
  let start = 0, match;
  while ((match = boundary.exec(text)) !== null) {
    const end = match.index + match[0].length;
    if (end > start) parts.push({ start, end });
    start = end;
  }
  if (start < text.length) parts.push({ start, end: text.length });
  return parts.length ? parts : [{ start: 0, end: text.length }];
}
function alignSentenceGroups(originals, translations) {
  const n = originals.length, m = translations.length;
  if (!n || !m) return [];
  const prefixOriginal = new Float64Array(n + 1);
  const prefixTranslation = new Float64Array(m + 1);
  for (let i = 0; i < n; i++) prefixOriginal[i + 1] = prefixOriginal[i] + originals[i].end - originals[i].start;
  for (let j = 0; j < m; j++) prefixTranslation[j + 1] = prefixTranslation[j] + translations[j].end - translations[j].start;
  const totalOriginal = prefixOriginal[n], totalTranslation = prefixTranslation[m];
  const maxOriginal = Math.min(n, Math.max(3, Math.ceil(n / m) + 1));
  const maxTranslation = Math.min(m, Math.max(3, Math.ceil(m / n) + 1));
  const dp = Array.from({ length: n + 1 }, () => {
    const row = new Float64Array(m + 1);
    row.fill(Infinity);
    return row;
  });
  const back = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
  dp[0][0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const current = dp[i][j];
      if (!Number.isFinite(current)) continue;
      for (let takeOriginal = 1; takeOriginal <= maxOriginal && i + takeOriginal <= n; takeOriginal++) {
        const originalShare = (prefixOriginal[i + takeOriginal] - prefixOriginal[i]) / totalOriginal;
        for (let takeTranslation = 1; takeTranslation <= maxTranslation && j + takeTranslation <= m; takeTranslation++) {
          const translationShare = (prefixTranslation[j + takeTranslation] - prefixTranslation[j]) / totalTranslation;
          const lengthCost = Math.abs(Math.log((originalShare + 0.0001) / (translationShare + 0.0001)));
          const groupingCost = 0.2 * (takeOriginal + takeTranslation - 2) + 0.03 * Math.abs(takeOriginal - takeTranslation);
          const next = current + lengthCost + groupingCost;
          if (next < dp[i + takeOriginal][j + takeTranslation]) {
            dp[i + takeOriginal][j + takeTranslation] = next;
            back[i + takeOriginal][j + takeTranslation] = (takeOriginal - 1) * maxTranslation + takeTranslation;
          }
        }
      }
    }
  }
  const aligned = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    const code = back[i][j];
    if (!code) return [];
    const takeOriginal = Math.floor((code - 1) / maxTranslation) + 1;
    const takeTranslation = (code - 1) % maxTranslation + 1;
    aligned.push({
      original: originals.slice(i - takeOriginal, i),
      translation: translations.slice(j - takeTranslation, j)
    });
    i -= takeOriginal;
    j -= takeTranslation;
  }
  return aligned.reverse();
}
function buildSentenceAlignment(originals, translations) {
  const originalSentences = originals.flatMap(paragraph =>
    splitSentences(paragraph.text || "", "original").map(sentence => ({ ...sentence, paragraphId: paragraph.id }))
  );
  const translationSentences = translations.flatMap(paragraph =>
    splitSentences(paragraph.text || "", "translation").map(sentence => ({ ...sentence, paragraphId: paragraph.id }))
  );
  const pairs = alignSentenceGroups(originalSentences, translationSentences);
  const result = new Map();
  pairs.forEach((pair, index) => {
    const sentenceId = "sentence-" + index;
    for (const [language, sentences] of [["original", pair.original], ["translation", pair.translation]]) {
      for (const sentence of sentences) {
        const key = language + "|" + sentence.paragraphId;
        if (!result.has(key)) result.set(key, []);
        result.get(key).push({ ...sentence, sentenceId });
      }
    }
  });
  return result;
}
function renderSentenceMarkup(text, paragraphId, language) {
  const sentences = state.sentenceAlignment?.get(language + "|" + paragraphId) || splitSentences(text, language).map(sentence => ({ ...sentence, sentenceId: "" }));
  return sentences.map(sentence => {
    const part = text.slice(sentence.start, sentence.end);
    return '<span class="reader-sentence" data-language="' + language + '" data-sentence-id="' + esc(sentence.sentenceId) + '">' +
      renderAnnotatedText(part, paragraphId, language, sentence.start) + '</span>';
  }).join("");
}
function renderReader() {
  // Keep each language pane at its current reading position when interactions
  // (vocabulary, annotations, highlights) cause the reader DOM to be rebuilt.
  const previousScroll = {
    original: $('[data-scroll-language="original"]')?.scrollTop ?? 0,
    translation: $('[data-scroll-language="translation"]')?.scrollTop ?? 0
  };
  const hadReaderPanes = Boolean(document.querySelector('[data-scroll-language="original"]') || document.querySelector('[data-scroll-language="translation"]'));
  const originals = flattenParagraphs("original");
  const translations = flattenParagraphs("translation");
  if (!state.sentenceAlignment) state.sentenceAlignment = buildSentenceAlignment(originals, translations);
  $("#reader-empty").hidden = originals.length > 0 || translations.length > 0;
  $("#reader-content").dataset.mode = state.mode;
  $("#reader-content").style.maxWidth = state.readingWidth + "px";
  $("#reader-content").style.setProperty("--reader-font", state.fontSize + "px");
  $("#reader-content").style.setProperty("--reader-leading", state.lineHeight);
  document.querySelectorAll(".mode-switch button").forEach(button => button.classList.toggle("selected", button.dataset.mode === state.mode));
  const original = originals.map(p => paragraphHTML(p, "original")).join("");
  const translation = translations.map(p => paragraphHTML(p, "translation")).join("");
  $("#reader-content").innerHTML = '<div class="reader-column original"><div class="column-scroll" data-scroll-language="original"><div class="column-label">ESPAÑOL · ORIGINAL</div>' + original + '</div></div><div class="reader-column translation"><div class="column-scroll" data-scroll-language="translation"><div class="column-label">中文 · 译文</div>' + translation + '</div></div>';
  bindColumnScroll();
  updateReadingTimeDisplay();
  bindParagraphHover();
  if (hadReaderPanes) {
    const originalPane = $('[data-scroll-language="original"]');
    const translationPane = $('[data-scroll-language="translation"]');
    if (originalPane) originalPane.scrollTop = previousScroll.original;
    if (translationPane) translationPane.scrollTop = previousScroll.translation;
  }
}
function paragraphHTML(paragraph, language) {
  const text = paragraph.text || "";
  const anchors = paragraph.alignmentIds || [];
  const safeId = esc(paragraph.id);
  const markup = '<p class="reader-paragraph ' + language + '" data-paragraph-id="' + safeId + '" data-language="' + language + '" data-align="' + esc(anchors.join("|")) + '">' + renderSentenceMarkup(text, paragraph.id, language) + '</p>';
  if (language !== "original") return markup;
  const notes = (state.annotationCache || []).filter(note => (note.anchors || []).some(anchor => anchor.paragraphId === paragraph.id));
  const noteButtons = notes.map(note => '<button class="paragraph-note-marker" type="button" data-open-note="' + esc(note.id) + '" title="打开已有批注" aria-label="打开已有批注">▤</button>').join("");
  return '<div class="paragraph-wrap">' + noteButtons + '<button class="paragraph-note-trigger" type="button" data-note-paragraph="' + safeId + '" aria-label="为本段添加笔记">＋ 笔记</button>' + markup + '</div>';
}
async function getParagraphHighlights(paragraphId) {
  return (await getAll("highlights")).filter(item => item.bookId === state.book.id && item.chapterId === state.chapter.id && (item.anchors || []).some(anchor => anchor.paragraphId === paragraphId));
}
function renderAnnotatedText(text, paragraphId, language, textOffset = 0) {
  if (language !== "original") return esc(text);
  const textEnd = textOffset + text.length;
  const ranges = (state.highlightCache || []).filter(item => item.bookId === state.book.id && item.chapterId === state.chapter.id)
    .flatMap(item => (item.anchors || []).filter(a => a.paragraphId === paragraphId && a.start < textEnd && a.end > textOffset)
      .map(a => ({ start: Math.max(0, a.start - textOffset), end: Math.min(text.length, a.end - textOffset), color: item.color, id: item.id })))
    .sort((a,b) => a.start - b.start);
  let html = "", cursor = 0;
  for (const range of ranges) {
    if (range.start < cursor || range.end > text.length || range.start >= range.end) continue;
    html += renderWords(text.slice(cursor, range.start));
    html += '<mark class="' + (COLOR_CLASSES[range.color] || COLOR_CLASSES.pink) + '" data-highlight-id="' + esc(range.id) + '">' + renderWords(text.slice(range.start, range.end)) + '</mark>';
    cursor = range.end;
  }
  html += renderWords(text.slice(cursor));
  return html;
}
function renderWords(text) {
  const saved = new Set((state.vocabularyCache || []).map(item => String(item.key || item.word).toLocaleLowerCase("es").normalize("NFC")));
  return text.split(/([\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*)/u).map(part => {
    if (!/^[\p{L}\p{M}]+(?:['’\-][\p{L}\p{M}]+)*$/u.test(part)) return esc(part);
    const key = part.toLocaleLowerCase("es").normalize("NFC");
    const marked = saved.has(key);
    return '<span class="word' + (marked ? ' word-saved' : '') + '" data-word="' + esc(part) + '" title="' + (marked ? '已在生词本' : '') + '">' + esc(part) + '</span>';
  }).join("");
}
function scrollSentenceIntoView(target, pane) {
  if (!target || !pane) return;
  const targetRect = target.getBoundingClientRect();
  const paneRect = pane.getBoundingClientRect();
  const inset = 14;
  if (targetRect.top >= paneRect.top + inset && targetRect.bottom <= paneRect.bottom - inset) return;
  const delta = targetRect.top - paneRect.top - (pane.clientHeight - targetRect.height) / 2;
  pane.scrollTo({ top: Math.max(0, pane.scrollTop + delta), behavior: "smooth" });
}
function bindParagraphHover() {
  const reader = $("#reader-content");
  if (reader.dataset.sentenceHoverBound !== "true") {
    reader.dataset.sentenceHoverBound = "true";
    reader.addEventListener("pointerover", event => {
      const sentence = event.target.closest?.(".reader-sentence");
      if (!sentence || !reader.contains(sentence)) return;
      const previous = event.relatedTarget?.nodeType === 1 ? event.relatedTarget.closest(".reader-sentence") : null;
      if (previous === sentence) return;
      reader.querySelectorAll(".reader-sentence.linked-hover").forEach(el => el.classList.remove("linked-hover"));
      const sentenceId = sentence.dataset.sentenceId;
      const peers = sentenceId
        ? [...reader.querySelectorAll(".reader-sentence")].filter(el => el.dataset.sentenceId === sentenceId)
        : [sentence];
      peers.forEach(el => el.classList.add("linked-hover"));
      if (!sentenceId) return;
      const sourceLanguage = sentence.dataset.language;
      const targetLanguage = sourceLanguage === "original" ? "translation" : "original";
      const target = peers.find(el => el.dataset.language === targetLanguage);
      const targetPane = reader.querySelector('[data-scroll-language="' + targetLanguage + '"]');
      scrollSentenceIntoView(target, targetPane);
    });
    reader.addEventListener("pointerout", event => {
      const sentence = event.target.closest?.(".reader-sentence");
      if (!sentence || !reader.contains(sentence)) return;
      const next = event.relatedTarget?.nodeType === 1 ? event.relatedTarget.closest(".reader-sentence") : null;
      if (next === sentence) return;
      reader.querySelectorAll(".reader-sentence.linked-hover").forEach(el => el.classList.remove("linked-hover"));
    });
  }
  document.querySelectorAll(".word").forEach(word => word.addEventListener("click", event => {
    event.stopPropagation();
    // Word lookup and vocabulary actions take priority inside highlighted text.
    // Clicking the highlighted mark outside a word still opens its color controls.
    openWordPopover(word.dataset.word, event.clientX, event.clientY);
  }));
  document.querySelectorAll("[data-note-paragraph]").forEach(button => button.addEventListener("click", () => {
    const paragraph = document.querySelector('.reader-paragraph.original[data-paragraph-id="' + CSS.escape(button.dataset.noteParagraph) + '"]');
    if (!paragraph) return;
    const text = paragraph.textContent || "";
    state.selection = { anchors: [{ paragraphId: button.dataset.noteParagraph, start: 0, end: text.length, text }], text };
    openAnnotationDialog();
  }));
  document.querySelectorAll("[data-open-note]").forEach(button => button.addEventListener("click", async event => {
    event.stopPropagation();
    const note = await get("annotations", button.dataset.openNote);
    if (!note) return;
    state.editingAnnotationId = note.id;
    state.selection = { anchors: note.anchors || [], text: note.quote || "" };
    $("#annotation-dialog-title").textContent = "编辑批注";
    $("#annotation-quote").textContent = note.quote || "";
    $("#annotation-text").value = note.text || "";
    $("#annotation-dialog").showModal();
  }));
  document.querySelectorAll("[data-highlight-id]").forEach(mark => mark.addEventListener("click", event => {
    event.stopPropagation(); state.activeHighlightId = mark.dataset.highlightId; openHighlightPopover(event.clientX, event.clientY);
  }));
}
function bindReaderControls() {
  $("#chapter-select").addEventListener("change", event => openChapter(event.target.value));
  document.querySelectorAll(".mode-switch button").forEach(button => button.addEventListener("click", () => { state.mode = button.dataset.mode; renderReader(); }));
  $("#font-size").addEventListener("input", event => { state.fontSize = Number(event.target.value); renderReader(); });
  $("#line-height").addEventListener("input", event => { state.lineHeight = Number(event.target.value) / 10; renderReader(); });
  $("#reading-width").addEventListener("input", event => { state.readingWidth = Number(event.target.value); renderReader(); });
  $("#reader-content").addEventListener("mouseup", handleTextSelection);
  $("#reader-content").addEventListener("keyup", handleTextSelection);
  $("#open-book-notes").addEventListener("click", openChapterNotes);
  $("#save-chapter-note").addEventListener("click", saveChapterNotes);
}
function handleTextSelection(event) {
  if (event.target.closest(".word-popover,.selection-toolbar,.highlight-popover")) return;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || !selection.toString().trim()) { $("#selection-toolbar").hidden = true; return; }
  const range = selection.getRangeAt(0);
  const paragraphs = [...document.querySelectorAll("#reader-content .reader-paragraph.original")];
  const selectedParagraphs = paragraphs.filter(p => range.intersectsNode(p));
  if (!selectedParagraphs.length) return;
  const anchors = [];
  for (const p of selectedParagraphs) {
    const text = p.textContent || "";
    const local = document.createRange();
    local.selectNodeContents(p);
    if (range.compareBoundaryPoints(Range.START_TO_START, local) > 0) local.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, local) < 0) local.setEnd(range.endContainer, range.endOffset);
    const before = document.createRange(); before.selectNodeContents(p); before.setEnd(local.startContainer, local.startOffset);
    const chosen = local.toString();
    const start = before.toString().length;
    if (chosen.length) anchors.push({ paragraphId: p.dataset.paragraphId, start, end: start + chosen.length, text: chosen });
  }
  if (!anchors.length) return;
  state.selection = { anchors, text: anchors.map(a => a.text).join("\n"), rect: range.getBoundingClientRect() };
  $("#selected-text-preview").textContent = state.selection.text;
  const toolbar = $("#selection-toolbar"); toolbar.hidden = false;
  positionFloating(toolbar, event.clientX || state.selection.rect.left, event.clientY || state.selection.rect.top);
  $("#word-popover").hidden = true; $("#highlight-popover").hidden = true;
}
function positionFloating(element, x, y) {
  element.style.left = Math.max(8, Math.min(window.innerWidth - element.offsetWidth - 8, x)) + "px";
  element.style.top = Math.max(8, Math.min(window.innerHeight - element.offsetHeight - 8, y + 12)) + "px";
}
function openWordPopover(word, x, y) {
  state.currentWord = word.normalize("NFC");
  $("#popover-word").textContent = state.currentWord;
  $("#word-popover").hidden = false; $("#selection-toolbar").hidden = true; $("#highlight-popover").hidden = true;
  positionFloating($("#word-popover"), x, y);
}
function openHighlightPopover(x,y) {
  $("#highlight-popover").hidden = false; $("#selection-toolbar").hidden = true; $("#word-popover").hidden = true;
  positionFloating($("#highlight-popover"), x, y);
}
function hideFloating() { ["word-popover","selection-toolbar","highlight-popover"].forEach(id => $("#"+id).hidden = true); }
function bindSelectionTools() {
  $("#close-word-popover").addEventListener("click", hideFloating);
  $("#lookup-word").addEventListener("click", () => {
    if (!state.currentWord) return;
    window.open("https://dle.rae.es/" + encodeURIComponent(state.currentWord), "_blank", "noopener,noreferrer");
    hideFloating();
  });
  $("#add-word").addEventListener("click", async () => {
    const word = state.currentWord;
    const key = word.toLocaleLowerCase("es").normalize("NFC");
    const existing = await get("vocabulary", key);
    await put("vocabulary", { ...(existing || {}), key, word, createdAt: existing?.createdAt || new Date().toISOString() });
    state.vocabularyCache = await getAll("vocabulary");
    if (state.chapterData) renderReader();
    hideFloating(); updateVocabularyCount();
  });
  $("#selection-toolbar").querySelectorAll("[data-selection-action]").forEach(button => button.addEventListener("click", async () => {
    if (!state.selection) return;
    if (button.dataset.selectionAction === "highlight") {
      await createHighlight("pink");
      hideFloating(); window.getSelection()?.removeAllRanges();
    } else openAnnotationDialog();
  }));
  document.querySelectorAll(".highlight-popover [data-color]").forEach(button => button.addEventListener("click", async () => {
    const item = await get("highlights", state.activeHighlightId);
    if (item) { item.color = button.dataset.color; await put("highlights", item); await refreshHighlights(); }
    hideFloating();
  }));
  $("#remove-highlight").addEventListener("click", async () => {
    if (state.activeHighlightId) await remove("highlights", state.activeHighlightId);
    state.activeHighlightId = null; await refreshHighlights(); hideFloating();
  });
  $("#annotation-form").addEventListener("submit", async event => {
    event.preventDefault(); await saveAnnotation();
  });
  $("#annotation-form").querySelector("#save-annotation").addEventListener("click", async event => {
    event.preventDefault(); await saveAnnotation();
  });
}
async function createHighlight(color) {
  const record = { id: uid("highlight"), bookId: state.book.id, chapterId: state.chapter.id, anchors: state.selection.anchors, text: state.selection.text, color, createdAt: new Date().toISOString() };
  await put("highlights", record); await refreshHighlights();
}
function openAnnotationDialog() {
  $("#annotation-dialog-title").textContent = "添加批注";
  $("#annotation-quote").textContent = state.selection?.text || "";
  $("#annotation-text").value = "";
  state.editingAnnotationId = null;
  $("#annotation-dialog").showModal();
}
async function saveAnnotation() {
  const text = $("#annotation-text").value.trim();
  if (!text) return;
  const old = state.editingAnnotationId ? await get("annotations", state.editingAnnotationId) : null;
  const record = { ...(old || {}), id: old?.id || uid("annotation"), bookId: state.book.id, chapterId: state.chapter.id, anchors: old?.anchors || state.selection?.anchors || [], quote: old?.quote || state.selection?.text || "", text, updatedAt: new Date().toISOString(), createdAt: old?.createdAt || new Date().toISOString() };
  await put("annotations", record);
  state.editingAnnotationId = null;
  $("#annotation-dialog").close(); hideFloating(); window.getSelection()?.removeAllRanges(); await renderAnnotations();
}
async function openChapterNotes() {
  const key = chapterKey(state.book.id, state.chapter.id);
  const note = await get("chapterNotes", key);
  $("#chapter-note-text").value = note?.text || "";
  $("#notes-dialog").showModal();
}
async function saveChapterNotes(event) {
  event.preventDefault();
  const key = chapterKey(state.book.id, state.chapter.id);
  await put("chapterNotes", { key, bookId: state.book.id, chapterId: state.chapter.id, text: $("#chapter-note-text").value, updatedAt: new Date().toISOString() });
  $("#notes-dialog").close();
}
async function refreshHighlights() {
  state.highlightCache = await getAll("highlights");
  if (state.chapterData) renderReader();
  await renderAnnotations();
}
async function renderAnnotations() {
  if (!state.book || !state.chapter) return;
  const notes = (await getAll("annotations")).filter(n => n.bookId === state.book.id && n.chapterId === state.chapter.id).sort((a,b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  state.annotationCache = notes;
  if (state.chapterData) renderReader();
  $("#annotation-list").hidden = notes.length === 0;
  $("#annotation-count").textContent = notes.length + " NOTES";
  $("#annotation-items").innerHTML = notes.map(note => '<article class="annotation-item"><blockquote>' + esc(note.quote || "独立批注") + '</blockquote><p>' + esc(note.text) + '</p><div class="annotation-actions"><button type="button" data-edit-note="' + esc(note.id) + '">编辑</button><button type="button" data-delete-note="' + esc(note.id) + '">删除</button></div></article>').join("");
  $("#annotation-items").querySelectorAll("[data-edit-note]").forEach(button => button.addEventListener("click", async () => {
    const note = await get("annotations", button.dataset.editNote);
    if (!note) return;
    state.editingAnnotationId = note.id;
    state.selection = { anchors: note.anchors || [], text: note.quote || "" };
    $("#annotation-dialog-title").textContent = "编辑批注";
    $("#annotation-quote").textContent = note.quote || "";
    $("#annotation-text").value = note.text || "";
    $("#annotation-dialog").showModal();
  }));
  $("#annotation-items").querySelectorAll("[data-delete-note]").forEach(button => button.addEventListener("click", async () => {
    await remove("annotations", button.dataset.deleteNote);
    await renderAnnotations();
  }));
}
async function saveProgress() {
  if (!state.book || !state.chapter || $("#reader-view").hidden) return;
  const progress = {
    bookId: state.book.id,
    chapterId: state.chapter.id,
    originalScrollTop: $('[data-scroll-language="original"]')?.scrollTop || 0,
    translationScrollTop: $('[data-scroll-language="translation"]')?.scrollTop || 0,
    updatedAt: new Date().toISOString()
  };
  await put("progress", progress);
  $("#reading-position").textContent = "阅读位置已保存";
}
let scrollSaveTimer;
function scheduleProgressSave() {
  clearTimeout(scrollSaveTimer);
  scrollSaveTimer = setTimeout(() => {
    scrollSaveTimer = null;
    saveProgress().catch(error => console.error("阅读位置保存失败。", error));
  }, 180);
}
function flushProgressSave() {
  if (!state.book || !state.chapter || $("#reader-view").hidden) return;
  clearTimeout(scrollSaveTimer);
  scrollSaveTimer = null;
  saveProgress().catch(error => console.error("阅读位置保存失败。", error));
}
function bindColumnScroll() {
  document.querySelectorAll(".column-scroll").forEach(pane => pane.addEventListener("scroll", () => {
    if (!state.book || !state.chapter || $("#reader-view").hidden) return;
    scheduleProgressSave();
  }, { passive: true }));
}
async function restoreScroll() {
  const progress = await get("progress", state.book.id);
  const sameChapter = progress?.chapterId === state.chapter.id;
  const original = $('[data-scroll-language="original"]');
  const translation = $('[data-scroll-language="translation"]');
  if (original) original.scrollTop = sameChapter ? (Number(progress.originalScrollTop) || 0) : 0;
  if (translation) translation.scrollTop = sameChapter ? (Number(progress.translationScrollTop) || 0) : 0;
}
let readingClock = null;
let readingClockTimer = null;
function readerIsActive() {
  return Boolean(state.book && state.chapter && !$("#reader-view").hidden && document.visibilityState === "visible" && document.hasFocus());
}
function bindReadingTimeTracking() {
  document.addEventListener("visibilitychange", () => {
    syncReadingClock();
    if (document.visibilityState === "hidden") flushProgressSave();
  });
  window.addEventListener("pagehide", flushProgressSave);
  window.addEventListener("focus", syncReadingClock);
  window.addEventListener("blur", pauseReadingClock);
  window.addEventListener("pagehide", pauseReadingClock);
}
function syncReadingClock() {
  if (!readerIsActive()) { pauseReadingClock(); return; }
  if (!readingClock || readingClock.bookId !== state.book.id) {
    pauseReadingClock();
    readingClock = { bookId: state.book.id, bookTitle: state.book.title, running: false, lastTick: 0, pendingMs: 0 };
  }
  if (!readingClock.running) {
    readingClock.running = true;
    readingClock.lastTick = performance.now();
  }
  if (!readingClockTimer) readingClockTimer = window.setInterval(tickReadingClock, 1000);
  updateReadingTimeDisplay();
}
function tickReadingClock() {
  if (!readingClock) return;
  if (!readerIsActive()) { pauseReadingClock(); return; }
  const now = performance.now();
  if (readingClock.running) readingClock.pendingMs += Math.max(0, now - readingClock.lastTick);
  readingClock.lastTick = now;
  if (readingClock.pendingMs >= 10000) void flushReadingTime();
  updateReadingTimeDisplay();
}
function pauseReadingClock() {
  if (readingClock?.running) {
    readingClock.pendingMs += Math.max(0, performance.now() - readingClock.lastTick);
    readingClock.running = false;
  }
  if (readingClockTimer) { clearInterval(readingClockTimer); readingClockTimer = null; }
  void flushReadingTime();
}
async function flushReadingTime() {
  const session = readingClock;
  if (!session) return;
  const seconds = Math.floor(session.pendingMs / 1000);
  if (seconds < 1) return;
  session.pendingMs -= seconds * 1000;
  const date = localDateKey();
  const key = session.bookId + "::" + date;
  try {
    const existing = await get("readingTime", key);
    const record = { ...(existing || {}), key, bookId: session.bookId, bookTitle: session.bookTitle, date, seconds: (Number(existing?.seconds) || 0) + seconds, updatedAt: new Date().toISOString() };
    await put("readingTime", record);
    const index = state.readingTimeCache.findIndex(item => item.key === key);
    if (index >= 0) state.readingTimeCache[index] = record;
    else state.readingTimeCache.push(record);
    updateReadingTimeDisplay();
    if (!$("#library-view").hidden) renderLibrary();
  } catch (error) {
    session.pendingMs += seconds * 1000;
    console.error("阅读时长保存失败", error);
  }
}
function updateReadingTimeDisplay() {
  if (!state.book) return;
  const records = state.readingTimeCache.filter(item => item.bookId === state.book.id);
  const daily = new Map(records.map(item => [item.date, Number(item.seconds) || 0]));
  const liveSeconds = readingClock?.bookId === state.book.id
    ? Math.floor((readingClock.pendingMs + (readingClock.running ? performance.now() - readingClock.lastTick : 0)) / 1000)
    : 0;
  const todayKey = localDateKey();
  if (liveSeconds) daily.set(todayKey, (daily.get(todayKey) || 0) + liveSeconds);
  const total = [...daily.values()].reduce((sum, seconds) => sum + seconds, 0);
  const today = daily.get(todayKey) || 0;
  const target = $("#reading-time");
  if (target) target.textContent = "本书累计 " + formatDuration(total) + " · 今日 " + formatDuration(today);
  const history = $("#reading-time-history");
  if (history) {
    const recent = [...daily.entries()].filter(([, seconds]) => seconds > 0).sort((a, b) => b[0].localeCompare(a[0])).slice(0, 7);
    history.innerHTML = recent.map(([date, seconds]) => '<span><time>' + esc(date) + '</time> ' + formatDuration(seconds) + '</span>').join("");
    history.hidden = recent.length === 0;
  }
}

async function updateVocabularyCount() {
  const count = (await getAll("vocabulary")).length;
  $("#vocab-count").textContent = count;
  $("#vocab-total").textContent = count + " WORDS";
}
function dateKey(value) {
  if (!value) return "日期未知";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "日期未知";
  return date.getFullYear() + "-" + String(date.getMonth()+1).padStart(2,"0") + "-" + String(date.getDate()).padStart(2,"0");
}
function dateMatches(item, from, to) {
  const day = dateKey(item.createdAt);
  if (day === "日期未知") return !from && !to;
  return (!from || day >= from) && (!to || day <= to);
}
async function renderVocabulary() {
  const query = $("#vocab-search").value.trim().toLocaleLowerCase("es");
  const from = $("#vocab-from").value, to = $("#vocab-to").value;
  const allWords = await getAll("vocabulary");
  state.vocabularyCache = allWords;
  const words = allWords.filter(item => item.word.toLocaleLowerCase("es").includes(query) && dateMatches(item, from, to)).sort((a,b) => dateKey(b.createdAt).localeCompare(dateKey(a.createdAt)) || a.word.localeCompare(b.word,"es"));
  $("#vocab-search-count").textContent = String(words.length);
  $("#vocab-empty").hidden = words.length > 0;
  const groups = new Map();
  for (const item of words) { const day = dateKey(item.createdAt); if (!groups.has(day)) groups.set(day, []); groups.get(day).push(item); }
  $("#vocab-list").innerHTML = [...groups].map(([day, items]) => '<section class="vocab-day"><h2>' + esc(day) + '</h2><div class="vocab-day-words">' + items.map(item => '<div class="vocab-item"><strong>' + esc(item.word) + '</strong><button type="button" data-delete-word="' + esc(item.key) + '" aria-label="删除 ' + esc(item.word) + '">×</button></div>').join("") + '</div></section>').join("");
  $("#vocab-list").querySelectorAll("[data-delete-word]").forEach(button => button.addEventListener("click", async () => { await remove("vocabulary", button.dataset.deleteWord); state.vocabularyCache = await getAll("vocabulary"); await renderVocabulary(); if (state.chapterData) renderReader(); await updateVocabularyCount(); }));
}
function bindVocabulary() {
  ["vocab-search","vocab-from","vocab-to"].forEach(id => $("#"+id).addEventListener(id === "vocab-search" ? "input" : "change", renderVocabulary));
  $("#vocab-date-clear").addEventListener("click", () => { $("#vocab-from").value = ""; $("#vocab-to").value = ""; renderVocabulary(); });
}
function download(filename, content, type="text/plain;charset=utf-8") {
  const blob = new Blob([content], {type}); const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}
function csvCell(value) { return '"' + String(value ?? "").replace(/"/g,'""') + '"'; }
async function exportHighlights(format) {
  const rows = await getAll("highlights");
  const records = [];
  for (const item of rows) {
    const book = state.manifest.books.find(b => b.id === item.bookId);
    const chapter = book?.chapters?.find(c => c.id === item.chapterId);
    for (const anchor of item.anchors || []) records.push({ book:book?.title||item.bookId, chapter:chapter?.title||item.chapterId, text:anchor.text || item.text, color:item.color, paragraphId:anchor.paragraphId, start:anchor.start, end:anchor.end });
  }
  if (format === "csv") download("highlights.csv", ["book,chapter,text,color,paragraphId,start,end",...records.map(r=>[r.book,r.chapter,r.text,r.color,r.paragraphId,r.start,r.end].map(csvCell).join(","))].join("\n"),"text/csv;charset=utf-8");
  else download("highlights.txt", records.map(r=>r.book+" / "+r.chapter+"\n"+r.text+" ["+r.color+"] ("+r.paragraphId+":"+r.start+"-"+r.end+")").join("\n\n"));
}
async function exportNotes(format) {
  const notes = await getAll("annotations");
  const bookNotes = await getAll("chapterNotes");
  const body = notes.map(n => "## "+(n.quote || "独立批注")+"\n\n"+n.text+"\n\n— "+n.bookId+" / "+n.chapterId).join("\n\n");
  const chapters = bookNotes.map(n => "## "+n.bookId+" / "+n.chapterId+"\n\n"+n.text).join("\n\n");
  const content = [body,chapters].filter(Boolean).join("\n\n---\n\n");
  download(format==="md"?"annotations.md":"annotations.txt",content);
}
async function exportArchive() {
  const highlights = await getAll("highlights"), notes = await getAll("annotations"), chapterNotes = await getAll("chapterNotes");
  let output = "# Spanish Reading Desk — Reading Archive\n\n";
  for (const book of state.manifest.books) {
    output += "# "+book.title+"\n\nAuthor: "+(book.author||"") +"\n\n";
    for (const chapter of book.chapters || []) {
      let data;
      try {
        data = await (await fetch(chapter.path)).json();
        if (chapter.originalPath && chapter.translationPath) {
          const [o, t] = await Promise.all([fetch(chapter.originalPath).then(r=>r.json()), fetch(chapter.translationPath).then(r=>r.json())]);
          const om = new Map((o.paragraphs||[]).map(p=>[p.id,p]));
          const tm = new Map((t.paragraphs||[]).map(p=>[p.id,p]));
          data.sections = (data.sections||[]).map(section=>({
            ...section,
            originalParagraphs:(section.originalParagraphs||[]).map(id=>typeof id==="string"?om.get(id):{...om.get(id.id),...id}),
            translationParagraphs:(section.translationParagraphs||[]).map(id=>typeof id==="string"?tm.get(id):{...tm.get(id.id),...id})
          }));
        }
      } catch { continue; }
      output += "## "+chapter.title+"\n\n";
      for (const section of data.sections || []) {
        if (section.title) output += "### "+section.title+"\n\n";
        const originals = section.originalParagraphs || (section.paragraphs||[]).map(p=>({id:p.id,text:p.original||""}));
        const translations = section.translationParagraphs || (section.paragraphs||[]).map(p=>({id:p.id,text:p.translation||""}));
        output += "#### Español\n\n";
        for (const p of originals) {
          output += (p?.text||"")+"\n\n";
          const ph = highlights.filter(h=>h.bookId===book.id&&h.chapterId===chapter.id&&(h.anchors||[]).some(a=>a.paragraphId===p.id));
          for (const h of ph) output += "> [高亮 / "+h.color+"] "+h.text+"\n\n";
          const pn = notes.filter(n=>n.bookId===book.id&&n.chapterId===chapter.id&&(n.anchors||[]).some(a=>a.paragraphId===p.id));
          for (const n of pn) output += "> [批注] "+n.quote+"\n> "+n.text+"\n\n";
        }
        output += "#### 中文译文\n\n";
        for (const p of translations) output += (p?.text||"")+"\n\n";
      }
      const independent = chapterNotes.find(n=>n.bookId===book.id&&n.chapterId===chapter.id);
      if (independent?.text) output += "### 独立章节笔记\n\n"+independent.text+"\n\n";
    }
  }
  download("reading-archive.md",output);
}
function bindExports() {
  document.querySelectorAll("[data-export]").forEach(button => button.addEventListener("click", async () => {
    const action = button.dataset.export;
    if (action === "vocab-txt" || action === "vocab-csv") {
      const from = $("#export-vocab-from").value, to = $("#export-vocab-to").value;
      const words = (await getAll("vocabulary")).filter(item => dateMatches(item, from, to)).sort((a,b)=>dateKey(a.createdAt).localeCompare(dateKey(b.createdAt)) || a.word.localeCompare(b.word,"es"));
      const content = action==="vocab-txt" ? words.map(item => dateKey(item.createdAt) + "\t" + item.word).join("\n") : ["date,word",...words.map(item=>[dateKey(item.createdAt),item.word].map(csvCell).join(","))].join("\n");
      download(action==="vocab-txt"?"vocabulary.txt":"vocabulary.csv",content,action==="vocab-csv"?"text/csv;charset=utf-8":"text/plain;charset=utf-8");
    } else if (action.startsWith("highlights-")) exportHighlights(action.endsWith("csv")?"csv":"txt");
    else if (action.startsWith("notes-")) exportNotes(action.endsWith("md")?"md":"txt");
    else if (action==="archive-md") exportArchive();
  }));
  $("#backup-export").addEventListener("click", async () => download("spanish-reading-desk-backup.json",JSON.stringify(await exportPersonalData(),null,2),"application/json"));
  $("#backup-import").addEventListener("change", async event => {
    const file = event.target.files?.[0]; if (!file) return;
    try { await importPersonalData(JSON.parse(await file.text())); alert("备份已合并恢复。"); await updateVocabularyCount(); }
    catch (error) { alert("恢复失败："+error.message); }
    event.target.value = "";
  });
}
init();
