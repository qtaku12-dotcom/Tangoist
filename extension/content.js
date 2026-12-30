(() => {
  const MAX_CHUNK_CHARS = 2800;

  function splitIntoChunks(text, maxChars = MAX_CHUNK_CHARS) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return [];
    if (clean.length <= maxChars) return [clean];

    const sentences = clean.match(/[^.!?]+[.!?]+["']?|\S+$/g) || [clean];
    const chunks = [];
    let current = '';

    for (const s of sentences) {
      const part = s.trim();
      if (!part) continue;

      if (current.length + part.length + 1 > maxChars && current.length > 0) {
        chunks.push(current.trim());
        current = part;
      } else {
        current = current ? `${current} ${part}` : part;
      }
    }
    if (current.trim()) {
      chunks.push(current.trim());
    }
    return chunks;
  }

  const selection = window.getSelection ? window.getSelection().toString().trim() : '';
  if (selection.length > 0) {
    // 選択箇所の周辺文脈（1文程度）も取得しておく
    let contextSentence = '';
    try {
      const selObj = window.getSelection();
      if (selObj && selObj.anchorNode) {
        const blockText = (selObj.anchorNode.parentElement?.innerText || '').replace(/\s+/g, ' ').trim();
        contextSentence = blockText.slice(0, 300);
      }
    } catch (_) {}

    const isWord = selection.length <= 45 && selection.split(/\s+/).length <= 5;
    return {
      title: document.title || '',
      url: location.href,
      text: selection,
      chunks: isWord ? [] : splitIntoChunks(selection),
      contextSentence,
      mode: isWord ? 'word' : 'selection',
    };
  }

  // OpenStax / The Conversation / 一般的な学術記事の本文コンテナを優先探索
  const selectors = [
    '[data-type="page"]',
    'article',
    '[role="main"]',
    'main',
    '.article-body',
    '.content-body',
    '.post-content',
  ];

  let root = null;
  for (const sel of selectors) {
    const el = document.querySelector(sel);
    if (el && (el.textContent || '').trim().length > 200) {
      root = el;
      break;
    }
  }
  if (!root) {
    root = document.body;
  }

  const excludedTags = new Set([
    'NAV', 'HEADER', 'FOOTER', 'ASIDE', 'SCRIPT', 'STYLE',
    'NOSCRIPT', 'BUTTON', 'FORM', 'SVG', 'IFRAME', 'SELECT', 'OPTION',
  ]);

  const parts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const val = node.nodeValue;
      if (!val || !val.trim()) return NodeFilter.FILTER_REJECT;
      let parent = node.parentElement;
      while (parent && parent !== root) {
        if (excludedTags.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
        if (parent.getAttribute('aria-hidden') === 'true') return NodeFilter.FILTER_REJECT;
        if (
          parent.classList.contains('references') ||
          parent.classList.contains('footnotes') ||
          parent.classList.contains('os-eos')
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        parent = parent.parentElement;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current;
  while ((current = walker.nextNode())) {
    parts.push(current.nodeValue.trim());
  }

  const cleanText = parts.join(' ').replace(/\s+/g, ' ').trim();

  return {
    title: document.title || '',
    url: location.href,
    text: cleanText,
    chunks: splitIntoChunks(cleanText),
    contextSentence: '',
    mode: 'page',
  };
})();
