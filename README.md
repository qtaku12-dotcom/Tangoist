# Tangoist (単語イスト) 🚀

> **AnkiのFSRSアルゴリズム** × **Quizlet風の立体カード反転・スワイプUI** × **AIストーリー生成＆チャット形式トーク学習** × **高音質TTS（Gemini TTS / ElevenLabs / 端末標準音声）対応**の次世代クロスプラットフォーム英単語学習アプリ

MacBook（PC）でもスマートフォン（iOS / Android）でも、ブラウザまたはPWA（ホーム画面追加）経由でシームレスに動作します[span_1](start_span)[span_1](end_span)。

---

## 🌟 主な特徴

### 1. Anki最新の FSRS (Free Spaced Repetition Scheduler) 搭載
- 従来型SM-2よりも復習回数を約20〜30%削減しながら、目標記憶定着率（初期値90%、80〜95%で調整可能）を高精度に維持[span_2](start_span)[span_2](end_span)。
- 4段階評価（**もう一度 / 難しい / 正解 / 簡単**）のスワイプ操作時に、次回復習までの間隔（「1分」「10分」「1日」「4日」など）をリアルタイム計算して表示[span_3](start_span)[span_3](end_span)。
- カードの安定度（Stability）、難易度（Difficulty）、復習回数を自動管理し、**FSRSモード**と**通常モード**をワンタップで切り替え可能[span_4](start_span)[span_4](end_span)。

### 2. Quizletライクな立体反転カード & スワイプ操作
- **立体の3D反転カード**（CSS 3D Transform：タップ・クリックまたは `Space` キーで表面と裏面が180度滑らかに回転）[span_5](start_span)[span_5](end_span)。
- **物理感覚の4方向スワイプジェスチャー**（FSRSモード時）[span_6](start_span)[span_6](end_span)：
  - 👉 **右スワイプ**: 「正解 (Good)」 / 大きく右スワイプで「簡単 (Easy)」[span_7](start_span)[span_7](end_span)
  - 👈 **左スワイプ**: 「もう一度 (Again)」 / 浅く左スワイプで「難しい (Hard)」[span_8](start_span)[span_8](end_span)
  - ※ 通常モード時は左右スワイプで「分かる / 分からない」の2択仕分けに対応[span_9](start_span)[span_9](end_span)。
- **PC向けキーボードショートカット**[span_10](start_span)[span_10](end_span)：
  - `Space`: カード反転[span_11](start_span)[span_11](end_span)
  - `1`: もう一度 (Again) / 分からない[span_12](start_span)[span_12](end_span)
  - `2`: 難しい (Hard) ※FSRSモード時[span_13](start_span)[span_13](end_span)
  - `3`: 正解 (Good) / 分かる[span_14](start_span)[span_14](end_span)
  - `4`: 簡単 (Easy) ※FSRSモード時[span_15](start_span)[span_15](end_span)
  - `R`: 発音音声を再再生[span_16](start_span)[span_16](end_span)

### 3. AIストーリー生成 ＆ 単語ハイライト付き音声プレイヤー
- 登録した単語帳（または全単語）から、Gemini API を用いて自然な英語ストーリー／コラムを自動生成（長さ3段階：短め・標準・長め）[span_17](start_span)[span_17](end_span)。
- **単語単位のリアルタイム同期ハイライト**：音声再生に合わせて読み上げ中の単語が自動でハイライトされ、任意の単語をタップするとその箇所から即座に再生[span_18](start_span)[span_18](end_span)。
- ワンタップでの**日本語訳（1文ごとの対訳）表示切り替え**や、±10秒シーク操作に対応[span_19](start_span)[span_19](end_span)。

### 4. チャット形式の英会話クイズ「トーク」
- 学習中の単語（新規・学習中・復習・再学習のステータスやフォルダで絞り込み可能）を使ったチャット風4択クイズを出題[span_20](start_span)[span_20](end_span)。
- 相手のメッセージに対して最も自然な英語の返答を選ぶことで、実践的な文脈の中で単語の使い方を定着[span_21](start_span)[span_21](end_span)。

### 5. 端末標準音声（無料）＆ クラウド高音質TTS（BYOK）両対応
- **端末標準音声 (Web Speech API)**：APIキー不要・完全無料・オフラインで即座に英語発音を再生[span_22](start_span)[span_22](end_span)。
- **Gemini TTS (`gemini-3.8-flash-lite-tts`)**：Google AI Studio の Gemini APIキーで自然なAI音声を生成[span_23](start_span)[span_23](end_span)。
- **ElevenLabs (`eleven_flash_v2_5`)**：ElevenLabs APIキーで超高品質ボイスおよび単語単位タイムスタンプ付き音声を生成[span_24](start_span)[span_24](end_span)。
- 生成された音声はクラウドストレージにキャッシュされ、2回目以降はAPI消費なしで高速再生[span_25](start_span)[span_25](end_span)。

### 6. スケジュール管理 ＆ Web Push 復習リマインダー
- **スケジュール（カレンダー）**：過去の学習済み単語数と今後のFSRS復習予定枚数を月間カレンダーで可視化[span_26](start_span)[span_26](end_span)。
- **クラウド同期 ＆ Web Push通知**：Googleアカウントでログインすると、デッキ・カード・学習履歴・ストーリー・トーク履歴を Supabase に自動同期[span_27](start_span)[span_27](end_span)。復習待ち枚数や指定時刻に応じたスマホへのプッシュ通知・アプリアイコンバッジ表示にも対応[span_28](start_span)[span_28](end_span)。

---

## 🧭 アプリ画面構成（サイドバーナビゲーション）
1. 🗂️ **フラッシュカード**：FSRSモード／通常モード切替、対象フォルダ選択、シャッフル再生、スワイプ学習[span_29](start_span)[span_29](end_span)
2. 📖 **ストーリー**：AIが生成した英語長文のリスニング・リーディング・対訳確認[span_30](start_span)[span_30](end_span)
3. 💬 **トーク**：AIチューターとのチャット形式4択英会話クイズ[span_31](start_span)[span_31](end_span)
4. 📚 **ライブラリ**：デッキ（フォルダ）一覧、カードの検索・編集・削除・進捗リセット、生成済みストーリー一覧[span_32](start_span)[span_32](end_span)
5. 📅 **スケジュール**：日別の学習実績と今後の復習予定数のカレンダー表示[span_33](start_span)[span_33](end_span)
6. ➕ **新規作成**：フラッシュカード作成（テキスト一括インポート対応）および AIストーリー生成[span_34](start_span)[span_34](end_span)
7. ⚙️ **設定**：Googleアカウント同期、Gemini / ElevenLabs APIキー設定、1日の新規カード上限、FSRS目標定着率、リマインド通知設定[span_35](start_span)[span_35](end_span)

---

## 🚀 起動方法

### 開発サーバーの起動
```bash
npm install
npm run dev
