import * as vscode from "vscode";
import * as https from "https";

// 多言語文字列定義
interface LocaleStrings {
  translating: string;
  translationResult: string;
  noSelection: string;
  error: string;
  statusBarText: string;
  copySuccess: string;
  historyTitle: string;
  favoriteTitle: string;
}

const STRINGS: Record<string, LocaleStrings> = {
  en: {
    translating: "Translating...",
    translationResult: "Translation Result",
    noSelection: "No text selected. Please select text in the editor first.",
    error: "Translation failed. Please try again.",
    statusBarText: "Flash (EN)",
    copySuccess: "Copied to clipboard!",
    historyTitle: "History",
    favoriteTitle: "Favorites"
  },
  ja: {
    translating: "翻訳中...",
    translationResult: "翻訳結果",
    noSelection: "テキストが選択されていません。エディタ上でテキストを選択してください。",
    error: "翻訳に失敗しました。再試行してください。",
    statusBarText: "Flash (JA)",
    copySuccess: "クリップボードにコピーしました！",
    historyTitle: "履歴",
    favoriteTitle: "お気に入り"
  },
  ko: {
    translating: "번역 중...",
    translationResult: "번역 결과",
    noSelection: "텍스트가 선택되지 않았습니다. 에디터에서 텍스트를 선택해 주세요.",
    error: "번역에 실패했습니다. 다시 시도해 주세요.",
    statusBarText: "Flash (KO)",
    copySuccess: "클립보드에 복사되었습니다!",
    historyTitle: "기록",
    favoriteTitle: "즐겨찾기"
  }
};

// 履歴アイテムの型定義
interface HistoryItem {
  id: string;
  originalText: string;
  translatedText: string;
  sourceLang: string;
  targetLang: string;
  timestamp: number;
  isFavorite: boolean;
}

export function activate(context: vscode.ExtensionContext) {
  console.log("Flash Translate is now active.");

  let statusBarItem: vscode.StatusBarItem;
  let webviewProvider: FlashTranslateWebviewProvider;

  // 現在の言語設定を取得するヘルパー
  function getLocale(): "en" | "ja" | "ko" {
    const configLang = vscode.workspace.getConfiguration("flashTranslate").get<string>("uiLanguage", "auto");
    if (configLang !== "auto") {
      return (configLang === "ko" || configLang === "kr") ? "ko" : (configLang === "ja" ? "ja" : "en");
    }
    // Autoの場合、VSCodeのロケールを参照
    const vscodeLang = vscode.env.language.toLowerCase();
    if (vscodeLang.startsWith("ja")) {
      return "ja";
    }
    if (vscodeLang.startsWith("ko") || vscodeLang.startsWith("kr")) {
      return "ko";
    }
    return "en";
  }

  // ステータスバーアイテムの作成と更新
  function updateStatusBar() {
    if (!statusBarItem) {
      statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
      statusBarItem.command = "flash-translate.openPanel";
      statusBarItem.color = "#ff9900"; // プレミアムな発光オレンジ
      statusBarItem.show();
      context.subscriptions.push(statusBarItem);
    }
    const strings = STRINGS[getLocale()];
    statusBarItem.text = `$(zap) ${strings.statusBarText}`;
    statusBarItem.tooltip = "Flash Translate: Click to open translation panel";
  }

  // 初回ステータスバー更新
  updateStatusBar();

  // 設定変更時にステータスバーやWebviewを更新
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("flashTranslate.uiLanguage")) {
        updateStatusBar();
        if (webviewProvider) {
          webviewProvider.updateLanguage();
        }
      }
    })
  );

  // Webviewプロバイダのインスタンス化と登録
  webviewProvider = new FlashTranslateWebviewProvider(context, getLocale);
  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      "flash-translate-sidebar",
      webviewProvider
    )
  );

  // コマンド: クイック翻訳 (選択範囲の翻訳)
  const translateCommand = vscode.commands.registerCommand(
    "flash-translate.translate",
    async () => {
      const editor = vscode.window.activeTextEditor;
      const strings = STRINGS[getLocale()];

      if (!editor) {
        vscode.window.showWarningMessage(strings.noSelection);
        return;
      }

      const selection = editor.selection;
      const selectedText = editor.document.getText(selection).trim();

      if (!selectedText) {
        vscode.window.showWarningMessage(strings.noSelection);
        return;
      }

      // 翻訳言語の推測 (デフォルトは、UI言語が日本語/韓国語なら英語から日本語/韓国語へ、UI言語が英語なら日本語へ)
      const uiLang = getLocale();
      let targetLang = "en";
      if (uiLang === "ja") {
        // 日本語UIなら、日本語に翻訳（ただし入力が日本語なら英語に翻訳）
        targetLang = isJapanese(selectedText) ? "en" : "ja";
      } else if (uiLang === "ko") {
        targetLang = isKorean(selectedText) ? "en" : "ko";
      } else {
        targetLang = isEnglish(selectedText) ? "ja" : "en";
      }

      // 進捗表示
      vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: strings.translating,
          cancellable: false
        },
        async () => {
          try {
            const translated = await translateText(selectedText, "auto", targetLang);
            
            // クイック通知表示
            const resultMsg = `${strings.translationResult} (${targetLang.toUpperCase()}): ${translated}`;
            vscode.window.showInformationMessage(resultMsg, "Copy").then((selected) => {
              if (selected === "Copy") {
                vscode.env.clipboard.writeText(translated);
                vscode.window.showInformationMessage(strings.copySuccess);
              }
            });

            // 履歴への自動追加
            if (webviewProvider) {
              await webviewProvider.addHistoryItem({
                id: Date.now().toString(),
                originalText: selectedText,
                translatedText: translated,
                sourceLang: "auto",
                targetLang: targetLang,
                timestamp: Date.now(),
                isFavorite: false
              });
            }
          } catch (err) {
            vscode.window.showErrorMessage(strings.error);
            console.error("Translation error:", err);
          }
        }
      );
    }
  );

  // コマンド: サイドバーを開く
  const openPanelCommand = vscode.commands.registerCommand(
    "flash-translate.openPanel",
    () => {
      vscode.commands.executeCommand("workbench.view.extension.flash-translate-container");
    }
  );

  context.subscriptions.push(translateCommand, openPanelCommand);
}

export function deactivate() {}

// 日本語判定
function isJapanese(text: string): boolean {
  return /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/.test(text);
}

// 韓国語判定
function isKorean(text: string): boolean {
  return /[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(text);
}

// 英語判定
function isEnglish(text: string): boolean {
  return /^[A-Za-z0-9\s.,!?'"-]+$/.test(text);
}

// Google翻訳API (無料のエンドポイント) を使った通信処理
function translateText(text: string, source: string, target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${source}&tl=${target}&dt=t&q=${encodeURIComponent(text)}`;

    https.get(url, (res) => {
      let data = "";

      res.on("data", (chunk) => {
        data += chunk;
      });

      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          let result = "";
          if (parsed && parsed[0]) {
            parsed[0].forEach((item: any) => {
              if (item[0]) {
                result += item[0];
              }
            });
            resolve(result);
          } else {
            reject(new Error("Invalid response format"));
          }
        } catch (e) {
          reject(e);
        }
      });
    }).on("error", (e) => {
      reject(e);
    });
  });
}

// WebviewViewProviderの実装
class FlashTranslateWebviewProvider implements vscode.WebviewViewProvider {
  private _view?: vscode.WebviewView;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly getLocale: () => "en" | "ja" | "ko"
  ) {}

  public resolveWebviewView(
    webviewView: vscode.WebviewView,
    _context: vscode.WebviewViewResolveContext,
    _token: vscode.CancellationToken
  ) {
    this._view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [this.context.extensionUri]
    };

    webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

    // メッセージハンドラの設定
    webviewView.webview.onDidReceiveMessage(async (data) => {
      switch (data.type) {
        case "translate": {
          try {
            const result = await translateText(data.text, data.source, data.target);
            webviewView.webview.postMessage({
              type: "translateResult",
              text: result,
              originalId: data.id
            });
          } catch (err) {
            webviewView.webview.postMessage({
              type: "error",
              message: "Translation failed"
            });
          }
          break;
        }
        case "getLanguage": {
          this.updateLanguage();
          break;
        }
        case "loadHistory": {
          const history = this.getHistory();
          webviewView.webview.postMessage({
            type: "historyLoaded",
            history: history
          });
          break;
        }
        case "saveHistory": {
          this.saveHistory(data.history);
          break;
        }
        case "copyClipboard": {
          vscode.env.clipboard.writeText(data.text);
          const strings = STRINGS[this.getLocale()];
          vscode.window.showInformationMessage(strings.copySuccess);
          break;
        }
      }
    });

    // 起動時にデータを流し込む
    this.updateLanguage();
    setTimeout(() => {
      this._view?.webview.postMessage({
        type: "historyLoaded",
        history: this.getHistory()
      });
    }, 500);
  }

  // Webviewの言語更新通知
  public updateLanguage() {
    if (this._view) {
      const locale = this.getLocale();
      this._view.webview.postMessage({
        type: "language",
        locale: locale,
        strings: STRINGS[locale]
      });
    }
  }

  // 外部からの履歴追加
  public async addHistoryItem(item: HistoryItem) {
    const history = this.getHistory();
    // 重複チェック (同じ原文の場合は最新化して前に持ってくる)
    const existingIndex = history.findIndex((h) => h.originalText === item.originalText && h.targetLang === item.targetLang);
    if (existingIndex !== -1) {
      history.splice(existingIndex, 1);
    }
    history.unshift(item);
    // 最大50件保持
    if (history.length > 50) {
      history.pop();
    }
    this.saveHistory(history);

    if (this._view) {
      this._view.webview.postMessage({
        type: "historyLoaded",
        history: history
      });
    }
  }

  // 履歴保存 (VSCode globalState)
  private saveHistory(history: HistoryItem[]) {
    this.context.globalState.update("flashTranslate.history", history);
  }

  // 履歴取得
  private getHistory(): HistoryItem[] {
    return this.context.globalState.get<HistoryItem[]>("flashTranslate.history", []);
  }

  // HTMLの組み立て
  private _getHtmlForWebview(webview: vscode.Webview): string {
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "sidebar.js")
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview", "sidebar.css")
    );

    // セキュリティ用 Content Security Policy
    return `<!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource}; connect-src https://translate.googleapis.com;">
        <link href="${styleUri}" rel="stylesheet">
      </head>
      <body>
        <div id="app"></div>
        <script src="${scriptUri}"></script>
      </body>
      </html>`;
  }
}
