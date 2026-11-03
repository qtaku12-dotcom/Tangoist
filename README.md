# Tangoist (単語イスト) 🚀

> **AnkiのFSRSアルゴリズム** × **Quizlet風の洗練された3Dカード反転・スワイプUI** × **BYOK高音質TTS / 無料TTS両対応**の次世代クロスプラットフォーム英単語学習アプリ

MacBook（PC）でもAndroid（スマートフォン）でも、ブラウザまたはPWA（ホーム画面追加）経由でシームレスに動作します。

---

## 🌟 主な特徴

### 1. Anki最新の FSRS (Free Spaced Repetition Scheduler) 搭載
- 従来型SM-2よりも復習回数を約20〜30%削減しながら、目標記憶定着率（初期値90%）を高精度に維持。
- 4段階評価（**もう一度 / 難しい / 正解 / 簡単**）の各ボタン上に、次回復習までの間隔（「1分」「10分」「1日」「4日」など）をリアルタイム計算して表示。
- カードの安定度（Stability）、難易度（Difficulty）、復習回数を自動管理。

### 2. Quizletライクな洗練された立体反転カード & スワイプ操作
- **立体の3D反転カード**（CSS 3D Transform: タップ・クリックまたはSpaceキーで用語と定義が180度滑らかに回転）。
- **物理感覚のスワイプジェスチャー**:
  - 👉 **右スワイプ**: 「正解 (Good)」
  - 👈 **左スワイプ**: 「もう一度 (Again)」
  - ドラッグ角度・距離に応じたリアルタイムのカード傾きとインジケーター表示。
- **MacBook最適化キーボードショートカット**:
  - `Space` / `Enter`: カード反転
  - `1`: もう一度 (Again)
  - `2`: 難しい (Hard)
  - `3`: 正解 (Good)
  - `4`: 簡単 (Easy)
  - `R`: 発音音声を再再生
  - `Cmd + Z` / `Ctrl + Z`: 直前の評価を取り消し (Undo)
  - `Esc`: 学習セッションを終了

### 3. デフォルト無料TTS ＆ 有料BYOK (Bring Your Own Key) TTS両対応
- **デフォルト（無料・完全オフライン）**:
  - ブラウザ標準の Web Speech API (`SpeechSynthesis`) を使用。追加設定不要で、MacBookでもAndroidでも即座に自然な英語発音を再生可能。
- **有料BYOK (APIキー持ち込み)**:
  - 🤖 **OpenAI TTS**: 最先端 `tts-1`（alloy, echo, fable, onyx, nova, shimmerから声質選択可能）
  - 🎙️ **ElevenLabs**: 世界最高水準のAIボイス（Voice ID指定可能）
  - 🌐 **Google Cloud Text-to-Speech**: Journey / Neural2等の高品質英語音声
  - ※ APIキーは端末内（ブラウザのLocalStorage）にのみ安全に保存。
  - ※ 万が一APIキーが誤っていたり通信エラーが発生した場合は、自動的に無料ブラウザ音声へフォールバックするため学習が中断されません。

### 4. 単語カードの構成
- ご要望通り、**「用語 (Term)」「定義 (Definition)」「発音 (Phonetic / Audio)」**のみの無駄のないシンプルな構成（例文なし）。

### 5. ボトムナビゲーション構成
1. 🏠 **ホーム**: FSRSで計算された「今日の復習カード」「新規カード」「学習中カード」、1タップでの学習開始、連続学習日数
2. 📚 **ライブラリ**: 単語カードのフォルダ一覧、フォルダ内カードの検索・編集・削除、フォルダ個別学習
3. ➕ **＋ボタン**: 単語フォルダ作成、単語カード追加（発音試聴テスト付き）、Quizlet/CSV形式の一括テキストインポート
4. ⚙️ **設定**: TTSプロバイダー切替（無料/OpenAI/ElevenLabs/Google）、APIキー管理、再生速度調整、FSRS目標定着率、JSONデータバックアップ・復元

---

## 🚀 起動方法

### 開発サーバーの起動
```bash
npm run dev
```

起動すると以下のように表示されます:
```
  VITE v8.3.5  ready in 150 ms

  ➜  Local:   http://localhost:3000/
  ➜  Network: http://192.168.x.x:3000/
```

- **MacBook (PC) で使う場合**:
  - ブラウザで `http://localhost:3000` を開きます。
- **Android (スマホ) で使う場合**:
  - 同じWi-Fiに接続した状態で、スマホのChromeから `http://<MacBookのローカルIP>:3000` を開きます。
  - Chrome右上のメニュー（︙）から「**ホーム画面に追加**」または「**アプリをインストール**」をタップすると、URLバーのない全画面ネイティブアプリとしてインストールできます。

### プロダクションビルド
```bash
npm run build
npm run preview
```

---

## 📦 初期サンプルデータ
初回起動時に以下のサンプルフォルダ・カードが自動ロードされます（設定画面からいつでもリセット・追加・削除・自作可能）:
- 🎓 **TOEIC 800+ 頻出語彙**: lucrative, unprecedented, meticulous, ambiguous, ubiquitous, pragmatic, discrepancy, consolidate, stringent, complacent など
- 🚀 **エンジニア・テック英語**: latency, idempotent, deprecated, concurrency, scaffolding, seamless, bottleneck, overhead, resilient, leverage など
