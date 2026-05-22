(function () {
  const vscode = acquireVsCodeApi();

  // 内部状態
  let currentLocale = "en";
  let strings = {
    translating: "Translating...",
    translationResult: "Translation Result",
    noSelection: "No text selected.",
    error: "Translation failed.",
    copySuccess: "Copied to clipboard!",
    historyTitle: "History",
    favoriteTitle: "Favorites"
  };

  let historyList = [];
  let activeTab = "all"; // 'all' or 'favorite'
  let translationTimeout = null;
  let isTranslating = false;
  let recognition = null;
  let isListening = false;

  // DOM要素の参照
  let els = {};

  // 初回UI描画
  function initUI() {
    const app = document.getElementById("app");
    app.innerHTML = `
      <div class="header">
        <div class="logo-icon">⚡</div>
        <div class="logo-text">Flash Translate</div>
      </div>

      <!-- Language Selector -->
      <div class="language-selector">
        <div class="select-wrapper">
          <select id="source-lang">
            <option value="auto">Auto Detect</option>
            <option value="en">English</option>
            <option value="ja">Japanese (日本語)</option>
            <option value="ko">Korean (한국어)</option>
            <option value="zh-CN">Chinese (简体中文)</option>
            <option value="es">Spanish (Español)</option>
            <option value="fr">French (Français)</option>
          </select>
        </div>
        <button class="swap-btn" id="swap-langs" title="Swap languages">⇌</button>
        <div class="select-wrapper">
          <select id="target-lang">
            <option value="en">English</option>
            <option value="ja" selected>Japanese (日本語)</option>
            <option value="ko">Korean (한국어)</option>
            <option value="zh-CN">Chinese (简体中文)</option>
            <option value="es">Spanish (Español)</option>
            <option value="fr">French (Français)</option>
          </select>
        </div>
      </div>

      <!-- Input Area -->
      <div class="input-card" id="input-card">
        <textarea id="input-text" placeholder="Type to translate instantly..."></textarea>
        <div class="card-actions">
          <span class="char-counter" id="char-counter">0 / 2000</span>
          <div class="action-buttons">
            <button class="icon-btn primary" id="mic-btn" title="Voice Input">🎤</button>
            <button class="icon-btn" id="clear-btn" title="Clear">✕</button>
          </div>
        </div>
      </div>

      <!-- Output Area -->
      <div class="output-card">
        <div class="output-text output-placeholder" id="output-text">Translation will appear here...</div>
        <div class="card-actions">
          <span class="char-counter" id="detected-lang-badge" style="display:none;"></span>
          <div class="action-buttons">
            <button class="icon-btn" id="tts-btn" title="Speak">🔊</button>
            <button class="icon-btn" id="copy-btn" title="Copy">📋</button>
          </div>
        </div>
      </div>

      <!-- History & Favorites -->
      <div class="history-section">
        <div class="tabs">
          <button class="tab active" id="tab-all">History</button>
          <button class="tab" id="tab-favorite">Favorites</button>
        </div>
        <div class="history-list" id="history-list">
          <!-- Dynamically populated -->
        </div>
      </div>
    `;

    // DOM要素のキャッシュ
    els = {
      sourceLang: document.getElementById("source-lang"),
      targetLang: document.getElementById("target-lang"),
      swapLangs: document.getElementById("swap-langs"),
      inputText: document.getElementById("input-text"),
      inputCard: document.getElementById("input-card"),
      charCounter: document.getElementById("char-counter"),
      micBtn: document.getElementById("mic-btn"),
      clearBtn: document.getElementById("clear-btn"),
      outputText: document.getElementById("output-text"),
      detectedLangBadge: document.getElementById("detected-lang-badge"),
      ttsBtn: document.getElementById("tts-btn"),
      copyBtn: document.getElementById("copy-btn"),
      tabAll: document.getElementById("tab-all"),
      tabFavorite: document.getElementById("tab-favorite"),
      historyList: document.getElementById("history-list")
    };

    // イベントバインド
    bindEvents();
    initSpeechRecognition();
  }

  // イベントリスナー登録
  function bindEvents() {
    // 入力イベント (リアルタイム翻訳 & 文字数カウント)
    els.inputText.addEventListener("input", () => {
      const text = els.inputText.value;
      els.charCounter.textContent = `${text.length} / 2000`;
      
      if (text.length > 2000) {
        els.inputText.value = text.substring(0, 2000);
      }

      triggerTranslation();
    });

    // 言語切り替えセレクターの変更イベント
    els.sourceLang.addEventListener("change", triggerTranslation);
    els.targetLang.addEventListener("change", triggerTranslation);

    // スワップボタン
    els.swapLangs.addEventListener("click", () => {
      const source = els.sourceLang.value;
      const target = els.targetLang.value;
      if (source !== "auto") {
        els.sourceLang.value = target;
        els.targetLang.value = source;
        triggerTranslation();
      }
    });

    // クリアボタン
    els.clearBtn.addEventListener("click", () => {
      els.inputText.value = "";
      els.outputText.value = "";
      els.outputText.textContent = currentPlaceholderText();
      els.outputText.classList.add("output-placeholder");
      els.charCounter.textContent = "0 / 2000";
      els.detectedLangBadge.style.display = "none";
      if (isListening) stopListening();
    });

    // コピーボタン
    els.copyBtn.addEventListener("click", () => {
      const text = els.outputText.textContent;
      if (text && !els.outputText.classList.contains("output-placeholder")) {
        vscode.postMessage({
          type: "copyClipboard",
          text: text
        });
      }
    });

    // 音声読み上げボタン
    els.ttsBtn.addEventListener("click", () => {
      const text = els.outputText.textContent;
      if (text && !els.outputText.classList.contains("output-placeholder")) {
        speakText(text, els.targetLang.value);
      }
    });

    // 音声入力ボタン
    els.micBtn.addEventListener("click", () => {
      if (isListening) {
        stopListening();
      } else {
        startListening();
      }
    });

    // タブ切り替え
    els.tabAll.addEventListener("click", () => {
      activeTab = "all";
      els.tabAll.classList.add("active");
      els.tabFavorite.classList.remove("active");
      renderHistory();
    });

    els.tabFavorite.addEventListener("click", () => {
      activeTab = "favorite";
      els.tabFavorite.classList.add("active");
      els.tabAll.classList.remove("active");
      renderHistory();
    });
  }

  // 翻訳処理のトリガー (ディバウンス付与)
  function triggerTranslation() {
    const text = els.inputText.value.trim();
    if (!text) {
      els.outputText.textContent = currentPlaceholderText();
      els.outputText.classList.add("output-placeholder");
      return;
    }

    if (translationTimeout) {
      clearTimeout(translationTimeout);
    }

    els.inputCard.classList.add("translating");

    translationTimeout = setTimeout(() => {
      vscode.postMessage({
        type: "translate",
        text: text,
        source: els.sourceLang.value,
        target: els.targetLang.value,
        id: "instant"
      });
    }, 400); // 400ms デバウンス
  }

  // 音声認識 (STT) の初期化
  function initSpeechRecognition() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRecognition) {
      recognition = new SpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onstart = () => {
        isListening = true;
        els.micBtn.classList.add("active");
      };

      recognition.onend = () => {
        isListening = false;
        els.micBtn.classList.remove("active");
      };

      recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        els.inputText.value += (els.inputText.value ? " " : "") + transcript;
        els.inputText.dispatchEvent(new Event("input"));
      };

      recognition.onerror = () => {
        stopListening();
      };
    } else {
      els.micBtn.style.display = "none"; // 非サポートブラウザでは非表示
    }
  }

  function startListening() {
    if (recognition) {
      // 認識する言語をソース言語に合わせる (AutoならVSCodeロケール)
      const srcLang = els.sourceLang.value;
      recognition.lang = srcLang === "auto" ? (currentLocale === "ja" ? "ja-JP" : currentLocale === "ko" ? "ko-KR" : "en-US") : srcLang;
      recognition.start();
    }
  }

  function stopListening() {
    if (recognition) {
      recognition.stop();
    }
  }

  // 音声読み上げ (TTS)
  function speakText(text, lang) {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel(); // 前の音声をキャンセル
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang === "zh-CN" ? "zh-CN" : lang === "ja" ? "ja-JP" : lang === "ko" ? "ko-KR" : lang;
      window.speechSynthesis.speak(utterance);
    }
  }

  // デフォルトプレースホルダー取得
  function currentPlaceholderText() {
    if (currentLocale === "ja") return "翻訳結果がここに表示されます...";
    if (currentLocale === "ko") return "번역 결과가 여기에 표시됩니다...";
    return "Translation will appear here...";
  }

  // ロケールに合わせたUIテキストの反映
  function updateLocalization() {
    els.tabAll.textContent = strings.historyTitle;
    els.tabFavorite.textContent = strings.favoriteTitle;

    // プレースホルダーの更新
    if (currentLocale === "ja") {
      els.inputText.placeholder = "ここに入力すると、一瞬で自動翻訳します...";
    } else if (currentLocale === "ko") {
      els.inputText.placeholder = "여기에 입력하면 순식간에 자동 번역됩니다...";
    } else {
      els.inputText.placeholder = "Type to translate instantly...";
    }

    if (els.outputText.classList.contains("output-placeholder")) {
      els.outputText.textContent = currentPlaceholderText();
    }
  }

  // 履歴リストのレンダリング
  function renderHistory() {
    els.historyList.innerHTML = "";
    
    const filtered = activeTab === "all" 
      ? historyList 
      : historyList.filter(item => item.isFavorite);

    if (filtered.length === 0) {
      const emptyMsg = document.createElement("div");
      emptyMsg.style.textAlign = "center";
      emptyMsg.style.color = "var(--text-muted)";
      emptyMsg.style.fontSize = "0.8rem";
      emptyMsg.style.padding = "20px 0";
      emptyMsg.textContent = currentLocale === "ja" ? "データがありません" : currentLocale === "ko" ? "데이터가 없습니다" : "No items";
      els.historyList.appendChild(emptyMsg);
      return;
    }

    filtered.forEach(item => {
      const el = document.createElement("div");
      el.className = `history-item ${item.isFavorite ? 'favorite' : ''}`;
      
      el.innerHTML = `
        <div class="history-meta">
          <span class="history-lang-badge">${item.targetLang.toUpperCase()}</span>
          <span>${new Date(item.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</span>
        </div>
        <div class="history-original">${escapeHtml(item.originalText)}</div>
        <div class="history-translated">
          <span>${escapeHtml(item.translatedText)}</span>
          <div class="history-actions">
            <button class="icon-btn fav-star" data-id="${item.id}" title="Favorite">★</button>
            <button class="icon-btn speak-history-btn" data-text="${escapeHtml(item.translatedText)}" data-lang="${item.targetLang}" title="Speak">🔊</button>
          </div>
        </div>
      `;

      // クリックでメインエリアに復元
      el.addEventListener("click", (e) => {
        // ボタンのクリック時は無視
        if (e.target.closest("button")) return;
        
        els.inputText.value = item.originalText;
        els.targetLang.value = item.targetLang;
        els.inputText.dispatchEvent(new Event("input"));
      });

      // お気に入り登録ボタン
      el.querySelector(".fav-star").addEventListener("click", (e) => {
        e.stopPropagation();
        const id = e.target.getAttribute("data-id");
        toggleFavorite(id);
      });

      // 履歴用読み上げボタン
      el.querySelector(".speak-history-btn").addEventListener("click", (e) => {
        e.stopPropagation();
        const txt = e.target.getAttribute("data-text");
        const lng = e.target.getAttribute("data-lang");
        speakText(txt, lng);
      });

      els.historyList.appendChild(el);
    });
  }

  // お気に入りの切り替え
  function toggleFavorite(id) {
    historyList = historyList.map(item => {
      if (item.id === id) {
        return { ...item, isFavorite: !item.isFavorite };
      }
      return item;
    });

    renderHistory();

    // メインプロセスへ保存リクエスト
    vscode.postMessage({
      type: "saveHistory",
      history: historyList
    });
  }

  // HTMLエスケープヘルパー
  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // VSCodeからのメッセージ受信
  window.addEventListener("message", event => {
    const message = event.data;

    switch (message.type) {
      case "translateResult": {
        els.inputCard.classList.remove("translating");
        els.outputText.textContent = message.text;
        els.outputText.classList.remove("output-placeholder");
        break;
      }
      case "language": {
        currentLocale = message.locale;
        strings = message.strings;
        updateLocalization();
        break;
      }
      case "historyLoaded": {
        historyList = message.history || [];
        renderHistory();
        break;
      }
      case "error": {
        els.inputCard.classList.remove("translating");
        els.outputText.textContent = strings.error;
        els.outputText.classList.add("output-placeholder");
        break;
      }
    }
  });

  // UI起動
  initUI();

  // VSCodeから言語情報を取得
  vscode.postMessage({ type: "getLanguage" });
})();
