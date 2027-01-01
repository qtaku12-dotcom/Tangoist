# Tangoist

**SLA（第二言語習得論）の知見**をアルゴリズム・UI設計・Chrome拡張機能に落とし込んだ、英語学習プラットフォーム（PWA + Chrome Extension）です。

<p align="left">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" />
  <img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/Vite-8.3-646CFF?logo=vite&logoColor=white" />
  <img src="https://img.shields.io/badge/TailwindCSS-4.3-06B6D4?logo=tailwindcss&logoColor=white" />
  <img src="https://img.shields.io/badge/Supabase-Auth%20%2F%20DB%20%2F%20Edge%20Functions-3ECF8E?logo=supabase&logoColor=white" />
  <img src="https://img.shields.io/badge/Chrome_Extension-MV3-4285F4?logo=googlechrome&logoColor=white" />
</p>

## 🚀 公開URL
- **Web / PWA**: [https://tangoist2-pzmt.vercel.app/](https://tangoist2-pzmt.vercel.app/)

---

## 💡 開発の背景・解決した課題
既存の英語学習環境では「多読（Web記事）」「単語暗記（Anki等）」「文脈理解・リスニング」「英作文」が分断されており、**未知語に出会ってから、実際に自分で使えるようになる（自動化）まで**の導線が途切れがちでした。

Tangoist では、**Web上での未知語収集 → FSRSでの分散復習 → AI穴埋め・ストーリー読解 → ライティング添削**までを一気通貫で回せる学習サイクルを個人開発で実装しました。

---

## 📚 SLA（第二言語習得論）の理論と実装の対応

| SLAの理論・概念 | アプリ内での具体的な実装・設計 |
| :--- | :--- |
| **分散学習 / テスト効果**<br>(Spaced Repetition & Retrieval Practice) | `ts-fsrs` v6 を採用し、目標記憶定着率（80〜95%）に基づき忘却曲線上で最適な復習タイミングを算出（**Passive mode**）。さらに当日復習した単語を **Active mode（穴埋め＋英英定義）** で即座に想起トレーニング。 |
| **インプット仮説 (i+1)**<br>＆ **語彙カバー率** | 総語数とCEFRレベル（A1〜C2）を指定し、ターゲット語彙を組み込んだTOEFL風のアカデミック・ノンフィクション記事を生成。非ターゲット語彙や構文の難度をCEFRに合わせて厳密に制御。 |
| **気づき仮説 / 意識化**<br>(Noticing Hypothesis) | ストーリー内のターゲット語彙ハイライト、オンデマンドの多重構造SVOC構文解析、ElevenLabs の `with-timestamps` API を活用した **単語単位の音声同期ハイライト** により、言語形式への「気づき」を促すUIを実装。 |
| **アウトプット仮説**<br>(Pushed Output) | ストーリーで使用された必須単語を使って回答させる **AIライティング演習** を搭載。語数制限（指定なし / 30–50 / 80–120 / 150–200語）とAI添削（文法・語法・自然な表現・構成）により表現のギャップを可視化。 |
| **多読 / 流暢さの向上**<br>(Reading Fluency / WPM) | **WPM測定モード** を搭載。辞書参照時間を除いた読解スピード（WPM）と、英語4択・4問の理解度確認クイズ（3問以上正解で記録）により、流し読みを防ぎながら読解速度をトラッキング。一時停止時は本文を自動でぼかし、カンニングを防止。 |
| **学習の継続・習慣化**<br>(Motivation & Habit Loop) | **Web Push通知**（Service Worker + Supabase Edge Functions）により、復習待ち枚数を同一タグで1つの通知に上書き集約し、App Badging API でアイコンバッジと同期。通知疲れを防ぎつつ日々の復習を促す設計。 |

---

## ✨ 主な機能

### 1. FSRS フラッシュカード（Passive / Active 2モード）
- **Passive mode**: 4段階評価（Again / Hard / Good / Easy）と次回間隔のリアルタイム表示。1日の新規カード上限（復習のみ〜無制限）を柔軟に制御。スワイプ操作およびキーボードショートカットに対応。
- **Active mode**: 当日復習した単語のみを対象に、シャッフル＆ **AI穴埋め例文＋簡単な英英定義（A2–B1）** で想起を強化。表示中カード＋3枚先までバックグラウンドでプリフェッチし、待ち時間を削減。
- 音声再生はカード面ごとに自動・手動を切替可能（Web Speech API）。

### 2. AIストーリー生成・読解・音声同期・WPM計測
- 対象フォルダと単語ステータス（新規 / 学習中 / 復習）で絞り込み、CEFRレベル（A1〜C2）に合わせたアカデミック英文を生成。
- **生成モデル選択**: `Gemini 4 Hydrogen` / `Gemini 3.8 Flash` / `Gemini 3.5 Flash-Lite`（混雑時の自動リトライ＆無料モデルフォールバック対応）
- **発音モデル選択**: 標準（Web Speech API） / `Gemini TTS`（`gemini-3.8-flash-lite-tts`） / `ElevenLabs`（`eleven_flash_v2_5`、単語タイムスタンプ同期対応）
- 生成した音声とタイムスタンプ、オンデマンド生成した日本語訳・SVOC解析結果は Supabase Storage / DB に保存し、再表示・再再生時のAPIコストを削減。
- **WPM測定モード**: 読解中のストップウォッチ計測（一時停止時は本文にブラー表示）と、バックグラウンド生成される4択確認クイズ（4問中3問以上正解でWPM確定）を搭載。

### 3. AIライティング演習 ＆ 添削レポート
- ストーリー内の語彙（または学習済み単語）から1〜2語の必須単語を自動抽出し、英語のOpinion問題を出題。
- 必須単語の使用有無・語法・コロケーションを評価し、スコア（0〜100）・添削後の英文・改善ポイント詳細・模範解答（日英）を生成。
- 問題文や添削結果内の単語も長押しでそのままAI辞書を引くことが可能。

### 4. AI辞書（Supabaseキャッシュ ＆ CEFR判定付き）
- ストーリー・ライティング内の単語を長押しして、文脈に応じた見出し語・品詞・CEFRレベル・意味・一言ニュアンスをボトムシート表示。
- **Supabase DB キャッシュ → 未登録時のみ Gemini API（`gemini-3.5-flash-lite`）で生成** する構成で、高速表示とAPI節約を両立。そのまま任意のデッキへ登録可能。

### 5. PWA ＆ Web Push通知
- Service Worker + Supabase Edge Functions (Deno) により、復習待ち枚数を1つの通知に集約更新（`tag` 上書き＆定時のみ `renotify` 制御）し、App Badging API でアイコンバッジと同期。
- 復習待ちが0枚になった場合は通知とバッジを自動消去。

### 6. Chrome拡張機能：Tangoist Clipper (`extension/`)
- Manifest V3 の **Side Panel** に対応した連携拡張機能（ビルド不要）。
- **未知語の自動抽出**: OpenStax や The Conversation などの英語記事をチャンク分割して解析し、Tangoist 登録済みの単語を自動除外して未知語を抽出（CEFRフィルター・一括登録・途中停止対応）。
- **ページ上での即時辞書検索**: 単語や選択フレーズを **Force Click / `Option(Alt)` + クリック** するとその場でAI辞書ポップアップを表示し、ワンタップで単語帳へ追加可能。
- 開いている Tangoist タブから認証セッションと Gemini APIキーを自動取得して簡単セットアップ。

---

## 🛠 技術スタック

| カテゴリ | 使用技術 |
| :--- | :--- |
| **フロントエンド** | React 19, TypeScript 7, Vite 8, Tailwind CSS v4, Lucide React |
| **学習アルゴリズム** | ts-fsrs v6 |
| **BaaS / 認証 / DB** | Supabase (Auth / PostgreSQL / Storage / Edge Functions / Deno) |
| **AI / TTS API (BYOK)** | Google Gemini API, ElevenLabs API, Web Speech API |
| **PWA / 通知** | Service Worker, Web Push API (`web-push`), App Badging API |
| **Chrome拡張機能** | Manifest V3 (Side Panel, Content Scripts, Service Worker) |
| **ホスティング** | Vercel |

---

## 🧠 設計・実装で工夫したポイント

1. **Supabase を Single Source of Truth とした安全な同期**
   - 単語・デッキ・ノートブック・復習ログ・ストーリーは Supabase を正本として管理し、1,000件超のデータもページネーション（`range`）で全件取得。カラム拡張時の後方互換フォールバックも実装しています。
2. **BYOK（Bring Your Own Key）によるセキュリティとコスト設計**
   - Gemini / ElevenLabs の APIキーはクラウド保存対象から除外し、端末の `localStorage`（`tangoist_byok_keys`）にのみ保持することで漏洩リスクを低減しています。
3. **API障害・レート制限に強いクライアント設計**
   - `geminiClient.ts` に指数バックオフ付きリトライと複数モデル間の自動フォールバックを実装し、無料枠での混雑時にも安定した体験を維持しています。
4. **モバイルPWAでのUX最適化**
   - ボトムシートのスワイプ閉じ＆背景スクロールロック、ハプティクス（振動）フィードバック、通知の重複防止など、毎日スマホで使うことを前提に作り込んでいます。

---

## 📁 ディレクトリ構成

```text
├── extension/                  # Chrome拡張機能 Tangoist Clipper (MV3)
│   ├── manifest.json           # 拡張機能マニフェスト (Side Panel対応)
│   ├── background.js           # バックグラウンド処理 (辞書検索・Supabase登録)
│   ├── click_lookup.js         # Force Click / Alt+Click 即時辞書ポップアップ
│   ├── content.js              # Web記事本文・選択テキスト抽出 (チャンク分割)
│   ├── shared.js               # 共通ユーティリティ・認証・Gemini・Supabaseヘルパー
│   └── popup.html / .css / .js # サイドパネルUI・抽出・同期ロジック
├── public/
│   ├── icon.png                # PWAアイコン
│   ├── manifest.json           # PWAマニフェスト
│   └── sw.js                   # Service Worker (Web Push / 通知消去 / バッジ同期)
├── src/
│   ├── components/             # UIコンポーネント
│   │   ├── icons/              # カスタムアイコン (FlashcardIcon)
│   │   ├── ui/                 # 汎用UIパーツ (Modal)
│   │   ├── AddModal.tsx        # フラッシュカード作成・ストーリー生成UI
│   │   ├── DictionarySheet.tsx # AI辞書ボトムシート
│   │   ├── FlashcardStudy.tsx  # Passive / Active 学習画面
│   │   ├── Icons.tsx           # カスタムSVGアイコン集
│   │   ├── SettingsTab.tsx     # 各種設定・BYOKキー管理・通知設定
│   │   ├── Sidebar.tsx         # ナビゲーション・単語検索・デッキ管理
│   │   ├── StoryTab.tsx        # ストーリー読解・音声同期・WPM計測
│   │   └── WritingSheet.tsx    # ライティング演習・AI添削シート
│   ├── hooks/                  # カスタムフック
│   │   ├── useLockBodyScroll.ts# モーダル表示時の背景スクロール固定
│   │   └── useLongPress.ts     # 長押しジェスチャー判定
│   ├── services/               # ビジネスロジック・API連携
│   │   ├── clozeService.ts     # Active mode 穴埋め・英英定義生成
│   │   ├── dbService.ts        # Supabase全件取得・互換フォールバック付き保存
│   │   ├── dictionaryService.ts# AI辞書 (Supabaseキャッシュ + CEFR判定 + Gemini)
│   │   ├── fsrsService.ts      # FSRS スケジューリング・抽出ロジック
│   │   ├── geminiClient.ts     # リトライ・フォールバック付き Gemini API クライアント
│   │   ├── pushService.ts      # Web Push購読・通知消去・バッジ同期
│   │   ├── storageService.ts   # BYOK保存・設定マージ・DBマッパー
│   │   ├── storyService.ts     # ストーリー生成・翻訳・SVOC解析・確認問題生成
│   │   ├── supabase.ts         # Supabaseクライアント・Google認証
│   │   ├── ttsService.ts       # Web Speech / Gemini TTS / ElevenLabs連携
│   │   └── writingService.ts   # ライティング出題・添削
│   ├── types/                  # TypeScript型定義
│   ├── App.tsx                 # 状態管理・Supabase同期・ルーティング
│   └── main.tsx                # エントリポイント・SW登録
└── supabase/
    └── functions/
        └── send-fsrs-push/     # 定期実行用 Web Push 配信 Edge Function (Deno)
```

---

## ⚙️ ローカル開発セットアップ

### 1. インストール
```bash
npm install
```

### 2. 環境変数（`.env`）
ルートディレクトリに `.env` を作成し、以下を設定してください。

```env
VITE_SUPABASE_URL=your_supabase_project_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key
VITE_VAPID_PUBLIC_KEY=your_web_push_vapid_public_key
```

### 3. 起動・ビルド
```bash
npm run dev      # 開発サーバー起動 (http://localhost:3000)
npm run build    # 型チェック & プロダクションビルド
npm run preview  # ビルド結果のプレビュー
```

※ Gemini APIキーおよび ElevenLabs APIキーは、アプリ起動後の「設定」画面から入力します（端末の `localStorage` にのみ保存されます）。
