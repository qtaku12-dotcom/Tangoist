# Tangoist Clipper (Chrome拡張機能)

OpenStax や The Conversation などの英語Webサイトから、**すでに Tangoist に登録されている単語を自動除外**したうえで TOEFL 重要語（B2–C1）を抽出し、ワンタップで Tangoist の単語帳（Supabase）へ直接登録する拡張機能です。

## 1. 配置場所
現在の `Tangoist` リポジトリ直下に `extension/` フォルダとして配置します（ビルド不要でそのまま動作します）。

```text
tangoist/
├── public/
├── src/
├── supabase/
└── extension/        <-- このフォルダ
    ├── manifest.json
    ├── content.js
    ├── popup.html
    ├── popup.css
    └── popup.js
```

## 2. Chromeへの読み込み手順
1. Chromeのアドレスバーに `chrome://extensions/` と入力して開きます。
2. 右上の **「デベロッパー モード」** をオンにします。
3. 左上の **「パッケージ化されていない拡張機能を読み込む」** をクリックし、この `extension` フォルダを選択します。

## 3. 初回セットアップ（1分）
1. Chromeの別タブで **Tangoist** を開き、Googleログイン＋Gemini APIキーが設定された状態にします。
2. 拡張機能アイコンをクリックし、**「🔄 開いている Tangoist タブから自動取得」** を押します。
   - Supabase URL・ログインセッション・Gemini APIキー（および検出可能な場合は Supabase Anon Key）が自動入力されます。
   - ※もし `Supabase Anon Key` が空欄の場合は、Tangoist の `.env` にある `VITE_SUPABASE_ANON_KEY` を貼り付けてください。
3. **「設定を保存して同期」** を押すと、登録済みの全単語とデッキ一覧が同期されます。

## 4. 使い方
- **ページ丸ごと抽出**: OpenStax や The Conversation の記事を開き、拡張機能アイコン → **「✨ このページから未知のTOEFL語を抽出」** を押します。
- **段落・単語ピンポイント抽出**: ページ上で特定の1段落、または気になる1単語をマウスでドラッグ選択してからボタンを押すと、その選択範囲だけを解析します。
- **ワンタップ / 一括登録**: 「＋ 追加」または「未登録を一括追加」を押すと、`cards` テーブル（FSRS初期状態）と `dictionary_entries`（AI辞書キャッシュ）の両方に同時保存されます。
