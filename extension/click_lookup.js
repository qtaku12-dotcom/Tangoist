(() => {
  let hostEl = null;
  let lastTriggerTime = 0;

  function removePopup() {
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
    }
  }

  function speakWord(text) {
    if (!text || typeof window === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const uttr = new SpeechSynthesisUtterance(text);
    uttr.lang = 'en-US';
    uttr.rate = 1.0;
    const voices = window.speechSynthesis.getVoices();
    const enVoice =
      voices.find((v) => v.name.includes('Samantha')) ||
      voices.find((v) => v.name.includes('Google US English')) ||
      voices.find((v) => v.lang === 'en-US') ||
      voices.find((v) => v.lang.startsWith('en'));
    if (enVoice) uttr.voice = enVoice;
    window.speechSynthesis.speak(uttr);
  }

  /**
   * 選択テキスト（熟語・フレーズ）を優先し、未選択ならクリック位置の1単語を取得
   */
  function getWordAndContextAtPoint(x, y) {
    const selection = window.getSelection();
    const selectedText = selection ? selection.toString().replace(/\s+/g, ' ').trim() : '';

    if (selectedText && /[A-Za-z]/.test(selectedText) && selectedText.length <= 80) {
      const anchorEl =
        selection.anchorNode?.nodeType === Node.TEXT_NODE
          ? selection.anchorNode.parentElement
          : selection.anchorNode;
      const contextSentence = (anchorEl?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 240);

      let rect = null;
      try {
        if (selection.rangeCount > 0) {
          rect = selection.getRangeAt(0).getBoundingClientRect();
        }
      } catch (_) {}

      return { word: selectedText, contextSentence, rect };
    }

    let range = null;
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

    const contextSentence = (range.startContainer.textContent || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 240);

    try {
      range.expand('word');
    } catch (_) {
      return null;
    }

    const word = range.toString().trim().replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '');
    if (!word || !/[A-Za-z]/.test(word)) return null;

    const rect = range.getBoundingClientRect();
    return { word, contextSentence, rect };
  }

  function showLookupPopup(event) {
    const now = Date.now();
    if (now - lastTriggerTime < 250) return;

    const data = getWordAndContextAtPoint(event.clientX, event.clientY);
    if (!data) return;

    lastTriggerTime = now;
    event.preventDefault();
    event.stopPropagation();
    removePopup();

    // Shadow DOM ホストを作成（サイト側のCSS干渉を完全に遮断）
    hostEl = document.createElement('div');
    hostEl.id = 'tangoist-lookup-host';
    hostEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;';
    const shadow = hostEl.attachShadow({ mode: 'open' });

    const POPUP_WIDTH = 310;
    const ESTIMATED_HEIGHT = 230;
    const MARGIN = 12;

    const anchorX = data.rect && data.rect.width > 0 ? data.rect.left + data.rect.width / 2 : event.clientX;
    const anchorTop = data.rect && data.rect.height > 0 ? data.rect.top : event.clientY;
    const anchorBottom = data.rect && data.rect.height > 0 ? data.rect.bottom : event.clientY + 14;

    // 単語の上に表示する余裕があれば上、なければ下に配置
    const placeAbove = anchorTop > ESTIMATED_HEIGHT + MARGIN + 16;
    const left = Math.max(MARGIN, Math.min(anchorX - POPUP_WIDTH / 2, window.innerWidth - POPUP_WIDTH - MARGIN));
    const arrowLeft = Math.max(20, Math.min(anchorX - left, POPUP_WIDTH - 20));

    const posStyle = placeAbove
      ? `left:${left}px; bottom:${window.innerHeight - anchorTop + 10}px;`
      : `left:${left}px; top:${anchorBottom + 10}px;`;

    shadow.innerHTML = `
      <style>
        * { box-sizing: border-box; margin: 0; padding: 0; }
        .popup {
          position: fixed;
          ${posStyle}
          width: ${POPUP_WIDTH}px;
          pointer-events: auto;
          background: rgba(30, 32, 36, 0.84);
          -webkit-backdrop-filter: blur(26px) saturate(180%);
          backdrop-filter: blur(26px) saturate(180%);
          color: #f8fafc;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 14px;
          box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45), 0 0 0 0.5px rgba(0, 0, 0, 0.5);
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Hiragino Sans", "Segoe UI", sans-serif;
          line-height: 1.5;
          animation: popIn 0.16s cubic-bezier(0.2, 0.9, 0.3, 1);
          user-select: text;
        }
        @keyframes popIn {
          from { opacity: 0; transform: translateY(${placeAbove ? '6px' : '-6px'}) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
        .arrow {
          position: absolute;
          left: ${arrowLeft}px;
          ${placeAbove ? 'bottom: -6px; border-right: 1px solid rgba(255,255,255,0.14); border-bottom: 1px solid rgba(255,255,255,0.14);' : 'top: -6px; border-left: 1px solid rgba(255,255,255,0.14); border-top: 1px solid rgba(255,255,255,0.14);'}
          width: 11px;
          height: 11px;
          background: rgba(30, 32, 36, 0.9);
          transform: translateX(-50%) rotate(45deg);
        }
        .body {
          padding: 13px 15px 12px;
        }
        .section-label {
          font-size: 10.5px;
          font-weight: 600;
          color: rgba(255, 255, 255, 0.45);
          letter-spacing: 0.03em;
          margin-bottom: 6px;
        }
        .header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 6px;
        }
        .word-wrap {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 6px;
          min-width: 0;
        }
        .word {
          font-size: 17px;
          font-weight: 700;
          color: #ffffff;
          letter-spacing: -0.01em;
          word-break: break-word;
        }
        .badge {
          font-size: 10px;
          font-weight: 600;
          padding: 1.5px 6px;
          border-radius: 5px;
          display: none;
        }
        .badge-pos {
          background: rgba(255, 255, 255, 0.1);
          color: rgba(255, 255, 255, 0.8);
          border: 1px solid rgba(255, 255, 255, 0.12);
        }
        .badge-cefr {
          background: rgba(96, 165, 250, 0.2);
          color: #93c5fd;
          border: 1px solid rgba(96, 165, 250, 0.3);
        }
        .speak-btn {
          flex-shrink: 0;
          width: 28px;
          height: 28px;
          border-radius: 50%;
          border: 1px solid rgba(255, 255, 255, 0.12);
          background: rgba(255, 255, 255, 0.08);
          color: rgba(255, 255, 255, 0.85);
          display: flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: background 0.15s;
        }
        .speak-btn:hover {
          background: rgba(255, 255, 255, 0.18);
        }
        .meaning {
          font-size: 13.5px;
          font-weight: 600;
          color: rgba(255, 255, 255, 0.94);
          margin-bottom: 5px;
        }
        .nuance {
          font-size: 11.5px;
          color: rgba(255, 255, 255, 0.65);
          line-height: 1.45;
          display: none;
        }
        .loading {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12.5px;
          color: rgba(255, 255, 255, 0.65);
          padding: 4px 0;
        }
        .spinner {
          width: 13px;
          height: 13px;
          border: 2px solid rgba(255, 255, 255, 0.2);
          border-top-color: #93c5fd;
          border-radius: 50%;
          animation: spin 0.7s linear infinite;
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
        .footer {
          border-top: 1px solid rgba(255, 255, 255, 0.1);
          padding: 8px 10px;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          background: rgba(0, 0, 0, 0.14);
          border-radius: 0 0 14px 14px;
        }
        .add-btn {
          width: 100%;
          padding: 7px 12px;
          border: none;
          border-radius: 8px;
          background: rgba(59, 130, 246, 0.9);
          color: #ffffff;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s, transform 0.08s;
        }
        .add-btn:hover:not(:disabled) {
          background: rgba(37, 99, 235, 1);
        }
        .add-btn:active:not(:disabled) {
          transform: scale(0.98);
        }
        .add-btn:disabled {
          background: rgba(255, 255, 255, 0.1);
          color: rgba(255, 255, 255, 0.45);
          cursor: default;
        }
        .add-btn.added {
          background: rgba(16, 185, 129, 0.24);
          color: #6ee7b7;
          border: 1px solid rgba(16, 185, 129, 0.35);
        }
        .error-text {
          color: #fda4af;
          font-size: 12px;
        }
      </style>

      <div class="popup" role="dialog" aria-label="Tangoist AI辞書">
        <div class="arrow"></div>
        <div class="body">
          <div class="section-label">Tangoist AI辞書</div>
          <div class="header">
            <div class="word-wrap">
              <span id="word" class="word"></span>
              <span id="pos" class="badge badge-pos"></span>
              <span id="cefr" class="badge badge-cefr"></span>
            </div>
            <button id="speakBtn" class="speak-btn" type="button" title="発音を再生" aria-label="発音を再生">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
              </svg>
            </button>
          </div>
          <div id="meaning" class="meaning">
            <div class="loading"><span class="spinner"></span><span>文脈から意味を検索中...</span></div>
          </div>
          <div id="nuance" class="nuance"></div>
        </div>
        <div class="footer">
          <button id="addBtn" class="add-btn" type="button" disabled>＋ 単語帳に追加</button>
        </div>
      </div>
    `;

    document.documentElement.appendChild(hostEl);

    const popupEl = shadow.querySelector('.popup');
    const wordEl = shadow.querySelector('#word');
    const posEl = shadow.querySelector('#pos');
    const cefrEl = shadow.querySelector('#cefr');
    const meaningEl = shadow.querySelector('#meaning');
    const nuanceEl = shadow.querySelector('#nuance');
    const speakBtn = shadow.querySelector('#speakBtn');
    const addBtn = shadow.querySelector('#addBtn');

    wordEl.textContent = data.word;

    let currentItem = null;

    popupEl.addEventListener('mousedown', (e) => e.stopPropagation());
    popupEl.addEventListener('click', (e) => e.stopPropagation());

    speakBtn.addEventListener('click', () => {
      speakWord(currentItem?.displayWord || data.word);
    });

    chrome.runtime.sendMessage(
      { action: 'lookupWord', word: data.word, contextSentence: data.contextSentence },
      (response) => {
        if (!hostEl) return;
        if (chrome.runtime.lastError || !response?.ok || !response?.item) {
          meaningEl.innerHTML = `<span class="error-text">${response?.error || '意味を取得できませんでした。'}</span>`;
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
          addBtn.classList.add('added');
          addBtn.disabled = true;
        } else {
          addBtn.disabled = false;
        }
      }
    );

    addBtn.addEventListener('click', () => {
      if (!currentItem || addBtn.disabled) return;
      addBtn.disabled = true;
      addBtn.textContent = '保存中...';

      chrome.runtime.sendMessage({ action: 'addWord', item: currentItem }, (res) => {
        if (!hostEl) return;
        if (chrome.runtime.lastError || !res?.ok) {
          addBtn.disabled = false;
          addBtn.textContent = '＋ 単語帳に追加';
          nuanceEl.textContent = res?.error || '保存に失敗しました。';
          nuanceEl.style.color = '#fda4af';
          nuanceEl.style.display = 'block';
          return;
        }
        addBtn.textContent = '✓ 単語帳に追加しました';
        addBtn.classList.add('added');
      });
    });
  }

  // Option (Alt) + クリックに一本化（mousedown で拾うことで熟語の選択解除を防止）
  document.addEventListener(
    'mousedown',
    (event) => {
      if (hostEl && event.composedPath().includes(hostEl)) return;

      if (event.altKey && event.button === 0) {
        showLookupPopup(event);
      } else if (hostEl) {
        removePopup();
      }
    },
    true
  );

  // Escapeキーで閉じる
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && hostEl) {
      removePopup();
    }
  });
})();
