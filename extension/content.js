(() => {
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

    return {
      title: document.title || '',
      url: location.href,
      text: selection.slice(0, 14000),
      contextSentence,
      mode: selection.length <= 45 && selection.split(/\s+/).length <= 5 ? 'word' : 'selection',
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
    '.post-content'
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
    'NOSCRIPT', 'BUTTON', 'FORM', 'SVG', 'IFRAME', 'SELECT', 'OPTION'
  ]);

  const chunks = [];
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
    }
  });

  let current;
  while ((current = walker.nextNode())) {
    chunks.push(current.nodeValue.trim());
  }

  const cleanText = chunks.join(' ').replace(/\s+/g, ' ').trim();

  return {
    title: document.title || '',
    url: location.href,
    text: cleanText.slice(0, 14000),
    contextSentence: '',
    mode: 'page',
  };
})();
