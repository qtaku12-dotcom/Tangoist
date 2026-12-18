# Tangoist (単語イスト)

**SLA（第二言語習得論）の知見**をアルゴリズムとUI設計に落とし込んだ、次世代クロスプラットフォーム英単語・英語学習PWAアプリです。

<p align="left">
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" />
  <img src="https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/Vite-8.3-646CFF?logo=vite&logoColor=white" />
  <img src="https://img.shields.io/badge/TailwindCSS-4.3-06B6D4?logo=tailwindcss&logoColor=white" />
  <img src="https://img.shields.io/badge/Supabase-Auth%20%2F%20DB%20%2F%20Edge%20Functions-3ECF8E?logo=supabase&logoColor=white" />
</p>

## 🚀 公開URL / デモ
- **アプリURL**: `https://your-app-url.vercel.app` （※デプロイ先のURLに差し替えてください）

---

## 💡 開発の背景・解決した課題
既存の英語学習アプリは「単語暗記（Anki等）」「多読・リスニング」「英作文」が分断されており、**「覚えた単語を実際の文脈で理解し、自分で使えるようにする（自動化）」**までの導線が欠けていました。

そこで、**SLA（第二言語習得論）の理論をプロダクトの仕様・ロジックとして実装**し、スキマ時間のインプットからアウトプットまでを一気通貫で回せる学習環境を個人開発しました。

---

## 📚 SLA（第二言語習得論）の理論と実装の対応

| SLAの理論・概念 | アプリ内での具体的な実装・数値設計 |
| :--- | :--- |
| **分散学習 / テスト効果**<br>(Spaced Repetition & Retrieval Practice) | **ts-fsrs** を採用し、目標記憶定着率（80〜95%）に基づき忘却曲線上で最適な復習タイミングを自動算出[span_0](start_span)[span_0](end_span)。 |
| **インプット仮説 ($i+1$)**<br>＆ **語彙カバー率（95〜98%）** | 総語数の **4%（約25語に1語）** をターゲット語彙として自動計算して本文に挿入[span_1](start_span)[span_1](end_span)。さらに**直近30日間の読解実績（180語以上・理解率96%以上・基準WPM達成）**からユーザーの確定CEFRレベルを自動判定し、周辺語彙の難易度を `B1–B2` / `B2–C1` / `C1–C2` のグラデーション帯域に動的キャリブレーション[span_2](start_span)[span_2](end_span)。 |
| **偶発的語彙学習 & 文脈手がかり**<br>(Contextual Clues) | AIストーリー生成時に、ターゲット語彙の周囲へ同格・対比・因果関係などの文脈手がかり（Contextual Clues）を配置するようプロンプトを設計[span_3](start_span)[span_3](end_span)。 |
| **気づき仮説 / 意識化**<br>(Noticing Hypothesis) | 英文中の**ターゲット語彙のハイライト表示**、オンデマンドでの**入れ子構造対応SVOC構文解析**、ElevenLabsのタイムスタンプAPIを活用した**単語単位の音声同期ハイライト**により、言語形式への「気づき」を促すUIを実装[span_4](start_span)[span_4](end_span)。 |
| **アウトプット仮説**<br>(Pushed Output) | 読んだストーリー内の必須単語を強制的に使用させる**ライティング演習**を実装[span_5](start_span)[span_5](end_span)。語数制限とAI添削（文法・語法・コロケーション・自然な表現）により、学習者の「言いたいことと実際に書けることのギャップ」を可視化[span_6](start_span)[span_6](end_span)。 |
| **多読 / 流暢さの向上**<br>(Reading Fluency / WPM) | **WPM（1分あたりの読解語数）測定モード**を搭載[span_7](start_span)[span_7](end_span)。ストップウォッチで計測した速度と**理解度確認クイズ（4択）**の結果をDBに保存し、流し読みを防ぎながら読解スピードをトラッキング[span_8](start_span)[span_8](end_span)。 |
| **学習の継続・習慣化**<br>(Motivation & Habit Loop) | GitHub風の**年間学習ヒートマップ**・連続学習日数（ストリーク）・アクティブ利用時間の可視化[span_9](start_span)[span_9](end_span)。さらに **Web Push通知** で通知を増やさず `tag` 上書きで復習枚数だけを静かに更新し、認知負荷を抑えつつ学習トリガーを設計[span_10](start_span)[span_10](end_span)。 |

---

## ✨ 主な機能

### 1. FSRS × 3D反転スワイプカード
- 4段階評価（もう一度 / 難しい / 正解 / 簡単）と次回間隔のリアルタイム表示[span_11](start_span)[span_11](end_span)。
- PC向けキーボードショートカット（`Space`, `1`〜`4`, `R`）および通常モードでのシャッフル・出題方向切替（英→日 / 日→英）[span_12](start_span)[span_12](end_span)。

### 2. AIストーリー生成・読解・音声同期ハイライト
- 単語帳とステータス（新規 / 学習中 / 復習）で絞り込み、TOEFL形式の英文パッセージを自動生成[span_13](start_span)[span_13](end_span)。
- オンデマンド生成（本文のみ先に生成し、必要に応じて1文対訳・SVOC解析・理解度テストを生成）により待ち時間とAPIコストを最適化[span_14](start_span)[span_14](end_span)。

### 3. AIライティング演習 ＆ 添削レポート
- ターゲット単語の活用・コロケーションを厳密に評価し、スコア・修正箇所・模範解答を提示[span_15](start_span)[span_15](end_span)。

### 4. 長押しAI辞書（2層キャッシュ構造）
- ストーリー・ライティング内の単語を長押しで文脈に応じた意味・品詞・ニュアンスを即座に表示し、そのまま単語帳へ登録可能[span_16](start_span)[span_16](end_span)。
- **LocalStorage → Supabase DB → Gemini API** の2層キャッシュで高速化とAPI節約を両立[span_17](start_span)[span_17](end_span)。

### 5. アクティビティ可視化 ＆ PWA / Web Push通知
- Service Worker + Supabase Edge Functions (Deno) によるバックグラウンドPush通知とアプリアイコンバッジ同期[span_18](start_span)[span_18](end_span)。

---

## 🛠 技術スタック

| カテゴリ | 使用技術 |
| :--- | :--- |
| **フロントエンド** | React 19, TypeScript, Vite, Tailwind CSS v4, Lucide React[span_19](start_span)[span_19](end_span) |
| **学習アルゴリズム** | ts-fsrs[span_20](start_span)[span_20](end_span) |
| **BaaS / 認証 / DB** | Supabase (Auth / PostgreSQL / Storage / Edge Functions / Deno)[span_21](start_span)[span_21](end_span) |
| **AI / TTS API (BYOK)** | Google Gemini API, ElevenLabs API, Web Speech API[span_22](start_span)[span_22](end_span) |
| **PWA / 通知** | Service Worker, Web Push API (`web-push`), App Badging API[span_23](start_span)[span_23](end_span) |
| **ホスティング** | Vercel[span_24](start_span)[span_24](end_span) |

---

## 🧠 設計・実装で工夫したポイント

1. **SLAの指標をコードで定量管理**
   - 「なんとなく難しい/易しい」ではなく、`totalWordCount >= 180`、`comprehensionRate >= 96`、`measuredWpm >= 基準値`、`直近30日以内で2本以上` といった明確なゲート条件を TypeScript（`storyService.ts`）で実装し、CEFR帯域を自動キャリブレーションしています[span_25](start_span)[span_25](end_span)。
2. **オフラインファースト＆安全なクラウド同期（IDマージ戦略）**
   - LocalStorageで即座に読み書きしつつSupabaseと非同期同期。単純な上書きではなく **ID単位でマージ** し、未同期データを自動補完する設計です[span_26](start_span)[span_26](end_span)。1,000件超のデータもページネーション（`range`）で全件取得します[span_27](start_span)[span_27](end_span)。
3. **BYOK（Bring Your Own Key）によるセキュリティとコスト設計**
   - Gemini / ElevenLabs のAPIキーはクラウド保存対象から除外し、端末内（LocalStorage）にのみ保持することで漏洩リスクを低減しています[span_28](start_span)[span_28](end_span)。
4. **モバイルPWAでのUX最適化**
   - `visualViewport` API を用いたソフトキーボード表示時のレイアウト崩れ防止、ボトムシート表示中の背景スクロールロック、通知の重複防止（`tag` 上書き＆`renotify` 制御）など、毎日スマホで使うことを前提に作り込みました[span_29](start_span)[span_29](end_span)。

---

## 📁 ディレクトリ構成

```text
├── public/
│   ├── manifest.json       # PWAマニフェスト
│   └── sw.js               # Service Worker (Web Push / 通知消去 / バッジ制御)
├── src/
│   ├── components/         # UIコンポーネント (FlashcardStudy, StoryTab, WritingSheet, DictionarySheet 等)
│   ├── services/           # ビジネスロジック・API連携 (fsrsService, storyService, writingService, pushService 等)
│   ├── types/              # TypeScript型定義
│   ├── App.tsx             # 状態管理・Supabase同期・ルーティング
│   └── main.tsx            # エントリポイント・SW登録
└── supabase/
    └── functions/
        └── send-fsrs-push/ # 定期実行用 Web Push 配信 Edge Function (Deno)

