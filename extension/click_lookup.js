(() => {
  function extractWordAtPoint(x, y) {
    let range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    } else if (document.caretPositionFromPoint) {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos) {
        range = document.createRange();
        range.setStart(pos.offsetNode, pos.offset);
        range.collapse(true);
      }
    }
    if (!range || range.startContainer.nodeType !== Node.TEXT_NODE) return null;

    const text = range.startContainer.textContent || '';
    let start = range.startOffset;
    let end = range.startOffset;

    while (start > 0 && /[A-Za-z'-]/.test(text[start - 1])) start--;
    while (end < text.length && /[A-Za-z'-]/.test(text[end])) end++;

    const word = text.slice(start, end).replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
    if (!word || word.length < 2) return null;

    const blockText = (range.startContainer.parentElement?.innerText || text)
      .replace(/\s+/g, ' ')
      .trim();

    return {
      word,
      contextSentence: blockText.slice(0, 300),
    };
  }

  function isEditable(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
  }

  function sendWord(word, contextSentence) {
    chrome.runtime.sendMessage({
      type: 'LOOKUP_WORD',
      word,
      contextSentence,
    }).catch(() => {
      // サイドパネルが閉じているときは無視
    });
  }

  // 1. ダブルクリックで単語を送信
  document.addEventListener('dblclick', (e) => {
    if (isEditable(e.target)) return;

    const selected = (window.getSelection()?.toString() || '').trim();
    const cleaned = selected.replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '');

    if (cleaned && /^[A-Za-z][A-Za-z'-]{1,40}$/.test(cleaned)) {
      const selObj = window.getSelection();
      const blockText = (selObj?.anchorNode?.parentElement?.innerText || '')
        .replace(/\s+/g, ' ')
        .trim();
      sendWord(cleaned, blockText.slice(0, 300));
      return;
    }

    const hit = extractWordAtPoint(e.clientX, e.clientY);
    if (hit) sendWord(hit.word, hit.contextSentence);
  });

  // 2. Alt (MacはOption) + クリックでも送信可能（リンク上の単語にも使える）
  document.addEventListener('click', (e) => {
    if (!e.altKey || isEditable(e.target)) return;
    const hit = extractWordAtPoint(e.clientX, e.clientY);
    if (!hit) return;

    e.preventDefault();
    e.stopPropagation();
    sendWord(hit.word, hit.contextSentence);
  }, true);
})();
