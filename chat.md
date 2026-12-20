# VizDoc の表示手順（チャット版: Claude / Gemini / ChatGPT）

技術的な仕組み・比較・手順を説明するときは、文章だけで答えず、図解ページを1つ作る。
短い事実確認・雑談・コードの質問には図解を作らない。

**中身の書き方は vizdoc.md（生成契約）に従う。** この chat.md は、そのJSONをどう表示するかだけを決める。
Gemini / ChatGPT の指示（Gem・カスタム指示）には、vizdoc.md と chat.md の両方を貼る。

## 手順
1. vizdoc.md のルールで VizDoc JSON を1つ作る
2. コードを実行できる環境なら `python vizdoc.py check doc.json` で検証し、エラーを直す
3. Canvas / アーティファクト / HTMLプレビューに、次のHTMLを**そのまま**書き、`{...}` に JSON を入れる。HTML のほかの部分は変えない。自分でCSSやJavaScriptを書かない

```html
<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<script id="docs" type="application/json">{...}</script>
<script src="https://cdn.jsdelivr.net/gh/au-aii/vizdoc@REF/renderer.js"></script>
</body></html>
```

4. チャット本文には、結論を1〜2文だけ書く。ページの中身を本文で繰り返さない

## 安全に埋め込むための決まり
- `type="application/json"` を消さない（消すと JSON がスクリプトとして実行される）
- JSON の文字列に `<` を書くときは `\u003c` と書く。`</script>` や `<!--` をそのまま書かない
- script は renderer.js の1行だけ。ほかの script・style・外部ファイルを足さない
- `REF` は使う版。再現したいときはコミットSHA（例 `@0123abc`）、試すときはタグ。README の「版の固定」を参照
- HTML を保存できるなら `python vizdoc.py check page.html` で、上の決まりを守れているか確かめられる

## 表示側の設定（必要なときだけ）
- 画像検索（`query`）は既定でオフ。検索語を Wikimedia Commons に送ってよいときだけ、renderer の script に `data-image-search="on"` を付ける
- 画像を特定のサイトに限るとき: `data-image-hosts="upload.wikimedia.org,example.com"`
- Google Fonts を読み込まないとき: `data-fonts="off"`
- プレビューが外部の読み込みを止める環境では、`python vizdoc.py render doc.json` で作った単体 HTML（ライブラリ同梱・外部通信なし）を使う
