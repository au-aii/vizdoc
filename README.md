# VizDoc

モデルは図解の構造（JSON）だけを書き、見た目は共通の `renderer.js` が描く。Claude・Gemini・ChatGPT で同じ見た目になる。

```
vizdoc/
├── vizdoc.md      書き方（ブロック定義・選び方・アイコン）
├── chat.md        Gemini / ChatGPT / Claude の指示に貼る版
├── renderer.js    描画（ライブラリ読み込み込み）
├── renderer.css
├── schema.json    検証用
├── template.html  単体 HTML のひな形
├── run.py         生成 → 検証 → 修正依頼 → HTML（Claude / Gemini API）
└── samples/
```

## 使い方（Canvas / Artifact）
```html
<script id="docs" type="application/json">{"title":"...","blocks":[...]}</script>
<script src="https://cdn.jsdelivr.net/gh/au-aii/vizdoc@main/renderer.js"></script>
```
