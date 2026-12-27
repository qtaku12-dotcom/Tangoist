let forcePopup = null;

function removePopup() {
  if (forcePopup) {
    forcePopup.remove();
    forcePopup = null;
  }
}

function getWordAndContextAtPoint(x, y) {
  // 1. テキストがドラッグ選択されている場合は、その熟語・フレーズを優先して取得する
  const selection = window.getSelection();
  const selectedText = selection ? selection.toString().trim() : '';
  if (selectedText && /[A-Za-z]/.test(selectedText) && selectedText.length <= 80) {
    const contextNode = selection.anchorNode;
    const contextSentence = (contextNode?.textContent || '').trim().slice(0, 200);
    return { word: selectedText, contextSentence };
  }

  // 2. 選択されていない場合は、クリック位置の1単語を取得する（従来どおり）
  let range;
  if (document.caretRangeFromPoint) {
    range = document.caretRangeFromPoint(x, y);
  } else if (document.caretPositionFromPoint) {
    const pos = document.caretPositionFromPoint(x, y);
    if (!pos) return null;
    range = document.createRange();
    range.setStart(pos.offsetNode, pos.offset);
  }
  if (!range || !range.startContainer || range.startContainer.nodeType !== Node.TEXT_NODE) {
    return null;
  }

  const contextSentence = (range.startContainer.textContent || '').trim().slice(0, 200);
  range.expand('word');
  const word = range.toString().trim().replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '');
  if (!word || !/[A-Za-z]/.test(word)) return null;

  return { word, contextSentence };
}

function showLookupPopup(event) {
  const data = getWordAndContextAtPoint(event.clientX, event.clientY);
  if (!data) return;

  event.preventDefault();
  event.stopPropagation();
  removePopup();

  forcePopup = document.createElement('div');
  const left = Math.min(event.clientX + 10, window.innerWidth - 280);
  const top = Math.min(event.clientY + 12, window.innerHeight - 190);

  forcePopup.style.cssText = `
    position: fixed;
    left: ${Math.max(8, left)}px;
    top: ${Math.max(8, top)}px;
    z-index: 2147483647;
    background: #ffffff;
    color: #1f2937;
    border: 1px solid #d1d5db;
    border-radius: 10px;
    padding: 12px 14px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.18);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    width: 260px;
    line-height: 1.45;
  `;

  forcePopup.innerHTML = `
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
      <span id="ext-dict-word" style="font-weight:700;font-size:16px;color:#111827;">${data.word}</span>
      <span id="ext-dict-pos" style="font-size:11px;padding:1px 6px;border-radius:4px;background:#f3f4f6;color:#4b5563;display:none;"></span>
      <span id="ext-dict-cefr" style="font-size:11px;padding:1px 6px;border-radius:4px;background:#dbeafe;color:#1d4ed8;font-weight:600;display:none;"></span>
    </div>
    <div id="ext-dict-meaning" style="font-size:13px;color:#374151;margin-bottom:4px;">辞書を検索中...</div>
    <div id="ext-dict-nuance" style="font-size:11px;color:#6b7280;margin-bottom:10px;display:none;"></div>
    <button id="ext-add-word-btn" disabled style="
      width: 100%;
      padding: 7px 12px;
      background: #9ca3af;
      color: #ffffff;
      border: none;
      border-radius: 6px;
      cursor: not-allowed;
      font-size: 13px;
      font-weight: 600;
    ">＋ 単語帳に追加</button>
  `;

  document.body.appendChild(forcePopup);

  const wordEl = forcePopup.querySelector('#ext-dict-word');
  const posEl = forcePopup.querySelector('#ext-dict-pos');
  const cefrEl = forcePopup.querySelector('#ext-dict-cefr');
  const meaningEl = forcePopup.querySelector('#ext-dict-meaning');
  const nuanceEl = forcePopup.querySelector('#ext-dict-nuance');
  const addBtn = forcePopup.querySelector('#ext-add-word-btn');

  let currentItem = null;

  chrome.runtime.sendMessage(
    { action: 'lookupWord', word: data.word, contextSentence: data.contextSentence },
    (response) => {
      if (!forcePopup) return;
      if (chrome.runtime.lastError || !response?.ok || !response?.item) {
        meaningEl.textContent = response?.error || '意味を取得できませんでした。';
        return;
      }

      currentItem = response.item;
      wordEl.textContent = currentItem.displayWord;
      meaningEl.textContent = currentItem.meaningJa || '（意味なし）';

      if (currentItem.partOfSpeech) {
        posEl.textContent = currentItem.partOfSpeech;
        posEl.style.display = 'inline-block';
      }
      if (currentItem.cefr) {
        cefrEl.textContent = currentItem.cefr;
        cefrEl.style.display = 'inline-block';
      }
      if (currentItem.nuanceJa) {
        nuanceEl.textContent = currentItem.nuanceJa;
        nuanceEl.style.display = 'block';
      }

      if (currentItem.alreadyKnown) {
        addBtn.textContent = '✓ 登録済み';
        addBtn.style.background = '#16a34a';
        addBtn.disabled = true;
        addBtn.style.cursor = 'default';
      } else {
        addBtn.disabled = false;
        addBtn.style.background = '#2563eb';
        addBtn.style.cursor = 'pointer';
      }
    }
  );

  addBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!currentItem || addBtn.disabled) return;

    addBtn.disabled = true;
    addBtn.textContent = '保存中...';

    chrome.runtime.sendMessage({ action: 'addWord', item: currentItem }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        addBtn.disabled = false;
        addBtn.textContent = '＋ 単語帳に追加';
        nuanceEl.textContent = res?.error || '保存に失敗しました。';
        nuanceEl.style.color = '#dc2626';
        nuanceEl.style.display = 'block';
        return;
      }
      addBtn.textContent = '✓ 追加しました！';
      addBtn.style.background = '#16a34a';
      addBtn.style.cursor = 'default';
    });
  });
}

// 1. 強めのクリック（Force Click）
document.addEventListener('webkitmouseforcedown', showLookupPopup);

// 2. Option (Alt) + クリックでも同じポップアップを表示（Chrome向けフォールバック）
document.addEventListener('click', (event) => {
  if (forcePopup && !forcePopup.contains(event.target)) {
    removePopup();
  }
  if (event.altKey) {
    showLookupPopup(event);
  }
});
