# VizDoc

モデルは図解の構造（JSON）だけを書き、見た目は共通の `renderer.js` が描く。Claude・Gemini・ChatGPT で同じ見た目を狙う。

```
vizdoc/
├── vizdoc.md      生成契約（JSON の書き方・ブロックの選び方・上限・完全な例）
├── chat.md        表示手順（チャットの Canvas / Artifact に載せる HTML と安全な埋め込み方）
├── SKILL.md       Claude のスキルとして使うときの入口
├── schema.json    検証用（vizdoc.py と CI が使う）
├── vizdoc.py      vizdoc check（検証）/ vizdoc render（単体 HTML）
├── boldfix.py     太字の端の全角記号（**…（…）**の）を直す。renderer.js の fixBold と同じ処理
├── run.py         生成 → 検証 → 修正依頼 → HTML（Claude / Gemini API）
├── renderer.js    描画
├── renderer.css
├── template.html  単体 HTML のひな形
├── vendor/        同梱ライブラリ（marked, DOMPurify, KaTeX, Chart.js）と LICENSES.md
├── samples/       作例と全16ブロックの見本（all-blocks.json）
├── tests/         pytest と node --test
└── tools/         vendor/ とアイコンの作り直し
```

## 使い方

### チャット（Canvas / Artifact）
chat.md の HTML に JSON を入れる。renderer は同じ版の `vendor/` と `renderer.css` を読む。
```html
<script id="docs" type="application/json">{"title":"...","blocks":[...]}</script>
<script src="https://cdn.jsdelivr.net/gh/au-aii/vizdoc@REF/renderer.js"></script>
```

### 検証
```
pip install jsonschema        # または pip install -e .（vizdoc コマンドが入る）
python vizdoc.py check doc.json              # どこが違うかと直し方。エラーがあれば終了コード 1
python vizdoc.py check doc.json --format json  # モデルの修正ループ用
python vizdoc.py check page.html             # チャット版 HTML の埋め込み方も検証
python vizdoc.py check stream.jsonl          # JSONL は .jsonl か --jsonl のときだけ
python vizdoc.py check doc.json --fix        # 太字の端の全角記号を直して上書き（.json だけ）
```
エラー（スキーマ違反・件数の食い違い・読めない式など）があれば `render` は HTML を書き出さない。注意（ブロック数の目安など）は表示するだけ。

### 単体 HTML（外部通信なし）
```
python vizdoc.py render doc.json [other.json] --out out
```
CSS・ライブラリ・renderer・画像（`file`）を1つの HTML に埋め込み、CSP でこのページ自身のスクリプト以外を止める。外部ライブラリを読めない環境でも同じ図を共有できる。
ローカル画像は JSON のフォルダ内・png / jpg / gif / webp / svg・1枚5MB（合計25MB）まで。

## 版の固定
| 使い方 | 書き方 | 向いている場面 |
|---|---|---|
| タグ | `@v1` / `@v2` | 導入・試すとき |
| コミットSHA | `@<コミットSHA>` | 再現・公開。中身が変わらない |

renderer.js は自分と同じ版の `renderer.css`・`vendor/` を読むので、schema・JS・CSS・ライブラリは常に同じ版でそろう。
再現が必要な図（記事・資料に貼るもの）は SHA で固定する。ブランチ名（`@main`）は使わない。

## 安全のための設計
- モデルには JSON だけを書かせ、HTML 化は信頼できる処理（vizdoc.py / renderer.js）が行う
- リンクは https だけ。画像は https と埋め込み画像（data:image）だけ。Markdown も同じ方針で DOMPurify に通す
- 関数グラフ・スライダーの式は、四則・累乗・決まった関数だけを読む専用パーサーで計算する（コードとして実行しない）
- 画像検索（`query`）は既定でオフ。`data-image-search="on"` を付けたときだけ検索語を Wikimedia Commons に送る
- フォントは Google Fonts を読むが、なくても表示は崩れない（`data-fonts="off"` で止める。単体 HTML では読まない）

## テスト
```
pip install jsonschema pytest && python -m pytest -q
npm ci && npm test
```
CI（GitHub Actions）は上の2つと、全サンプルの `vizdoc check`、Chromium での表示確認（スマホ幅・ダーク・CSP 違反なし）を回す。

## 未確認のこと
ChatGPT・Gemini・Claude の各プレビューでの実描画は、このリポジトリのテストでは確かめていない。同じ `samples/all-blocks.json` を各サービスで表示して比べ、各モデルが正しい JSON を書けるかは `vizdoc check` で別に測る。
