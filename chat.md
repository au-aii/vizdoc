# 図解つき解説のルール（VizDoc）

技術的な仕組み・比較・手順を説明するときは、文章だけで答えず、図解ページを1つ作る。
見た目は共通のレンダラーが作るので、あなたは構造（VizDoc JSON）と中身だけを書く。自分でCSSやJavaScriptを書かない。

## 出力の形
Canvas / アーティファクト / HTMLプレビューに、次のHTMLだけを書く。`{...}` の部分にVizDoc JSONを入れる。

```html
<!DOCTYPE html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
<script id="docs" type="application/json">{...}</script>
<script src="https://cdn.jsdelivr.net/gh/au-aii/vizdoc@v2/renderer.js"></script>
</body></html>
```

チャット本文には、結論を1〜2文だけ書く。ページの中身を本文で繰り返さない。
短い事実確認・雑談・コードの質問には図解を作らない。

## VizDoc JSON の書き方

### 出力ルール
- VizDoc JSON は上の HTML の `{...}` にそのまま入れる。HTML のほかの部分は書き換えない
- 形は `{"title": "...", "blocks": [ ... ], "sources": [ ... ]}`。blocks は3〜8個。sources（出典）は blocks に数えず、ページ末尾にまとめて出る
- 最初のブロックは `text` で、結論を1〜2文
- 文章は短く。カードの body は1〜2文、title は名詞句
- 絵文字は使わない。アイコンは下の一覧の名前だけを使う
- URLを作らない。使ってよいのは、ユーザー・資料・検索結果で実在を確認したURLだけ
- 画像は公式画像の `url` か、検索語 `query`（レンダラーが探す）
- 製品・サービス・組織には、アイコンの代わりに `logo`（公式のURL）を使える
- 根拠のある数値・主張には出典を付ける。項目ごとの参照先は `link`、まとめは末尾の `sources`
- 文中の数式は `$...$`、文中で1行に独立させたい式は `$$...$$` で書く（text・body・quote・note・foot・compare の値で使える）。主役の式は `formula` にする
- JSONなのでバックスラッシュは2つ重ねる（例: `"$\\frac{a}{b}$"`）
- グラフの数値を実データのように見せない。例示の値なら `note` に「例示の値」と書く

### ブロックの選び方
| 内容 | 使うブロック |
|---|---|
| 並列の構成要素・観点（3つが基本） | `cards`（columns: 3） |
| 順番がある処理・手順 | `flow`（vertical は説明多め、horizontal は4つ以下の短い工程） |
| 1つから複数に分かれる、複数が合流する | `branch`（from → branches → to） |
| 2〜4案の比較 | `compare` |
| 数式 | `formula`（KaTeX記法） |
| 値を動かして変化を見せたい（温度・学習率・確率など） | `explore`（スライダー。式の中の変数をスライダーで動かす） |
| 関数の形（指数・対数・活性化関数など） | `plot`（座標は書かず式だけ書く。レンダラーが計算して描く） |
| 2〜4個の数値の大小を一目で（改善前後など） | `bars`（横棒＋下に要点の数値と出典） |
| 量の比較・推移（項目が多い・時系列） | `chart`（bar / line） |
| 注意・コツ | `callout`（info / tip / warn） |
| 見た目が理解を助ける実物 | `image` |
| 同じテーマの写真を何枚も見せたい（事例・作例） | `gallery`（本文には3枚、押すと全枚数を拡大表示） |
| 段階を順に見せたい（認識→修正→学習など） | `stepper`（タブと「戻る」「次へ」で切り替え） |
| 1つのモノ・モデル・製品の概要と数値 | `entity`（数値は2〜4個） |
| 区切り | `heading`（章番号を付けるなら num: "01"） |
| 補足の文章 | `text`（Markdown、2〜3文まで） |

同じ種類のブロックを連続させない。文章ブロックだけで済ませない。

### ブロック定義
- heading: `{"type":"heading","num":"01","text":"..."}`（num は省略可）
- text: `{"type":"text","md":"..."}`
- cards: `{"type":"cards","columns":3,"items":[node, ...]}`（2〜6個）
- flow: `{"type":"flow","direction":"vertical","conclude":true,"steps":[node, ...]}`（2〜6個。最後の段が結論のときは conclude: true で、前の段を薄く、最後の段を強調する）
- branch: `{"type":"branch","from":node,"branches":[node, ...],"to":node}`（branches 2〜4個、to は省略可）
- compare: `{"type":"compare","columns":["観点","A","B"],"column_links":["https://...",null],"rows":[{"label":"...","link":"https://...","values":["...","..."]}],"highlight":1}`（column_links・link は省略可）
  - values の数は columns の数 −1。highlight は推したい列の番号（values の0始まり）
- image: `{"type":"image","url":"https://...","caption":"...","credit":"https://..."}`（url か query のどちらか。省略時は元の縦横比のまま表示。枠を揃えたいときは `"aspect":"16:9"` と `"fit":"cover"`（切り抜いて埋める）か `"contain"`（全体を見せる））
- chart: `{"type":"chart","kind":"bar","title":"...","labels":[...],"series":[{"name":"...","data":[...]}],"unit":"%","note":"..."}`
- callout: `{"type":"callout","tone":"tip","title":"...","md":"..."}`
- stepper: `{"type":"stepper","steps":[{"tab":"認識","icon":"video","label":"認識完了","label_tone":"teal","kicker":"小見出し","quote":"大きく見せる一文","body":"説明","note":"補足"}]}`（2〜6段階、tab 以外は省略可）
- entity: `{"type":"entity","icon":"brain","logo":"https://...","title":"名前","subtitle":"提供元など","label":"状態ラベル","stats":[{"label":"パラメーター数","value":"156M"}],"link":{"label":"公式ページを見る","url":"https://..."}}`（URLはユーザーや資料から分かる実在のものだけ。分からなければ link を省く）
- bars: `{"type":"bars","title":"...","subtitle":"指標名・低いほど良い など","unit":"%","items":[{"label":"...","value":27.7},{"label":"...","value":19.7,"highlight":true}],"stats":[{"label":"...","value":"28.9%","tone":"green"}],"source":"出典"}`（実在の数値は出典を必ず書く。分からない数値は作らない）
- plot: `{"type":"plot","fns":[{"fn":"exp(x)","label":"$y=e^x$","tone":"teal"}],"domain":[-2,2],"points":[-2,-1,0,1,2],"annotations":[{"x":0,"text":"(0, 1)"}],"xlabel":"入力 x","table":true}`（fn はJavaScriptの式。使える名前は x, exp, log, sin, cos, tan, tanh, sqrt, abs, pow, min, max, PI, E。累乗は ^。table は points の値を下に並べる）
- explore: `{"type":"explore","title":"...","params":[{"name":"T","label":"温度 $T$","min":0.1,"max":5,"step":0.1,"value":1}],"bars":{"items":[{"label":"猫","expr":"exp(3/T)"}],"normalize":true},"note":"..."}`（bars の代わりに plot ブロックと同じ形の `plot` も使える。式の中で params の name を変数として使う。normalize は合計で割って%にする。最大の棒は自動で強調される）
- gallery: `{"type":"gallery","title":"...","items":[{"url":"https://...","caption":"...","credit":"https://掲載元"}],"caption":"..."}`（1〜30枚。本文には先頭3枚、右下に全枚数。拡大時は写真ごとの掲載元を出す）
- formula: `{"type":"formula","tex":"...","caption":"..."}`

node は `{"icon":"...","logo":"https://...","link":"https://...","tone":"blue","title":"...","label":"短いラベル","label_tone":"teal","body":"...","foot":"区切り線の下の補足","tag":"..."}`。title 以外は省略可。logo があれば icon より優先。link があればタイトルがリンクになる。label は状態や役割を表す2〜8文字のバッジ。
tone は blue / teal / green / amber / coral / violet / gray。色は意味で揃える（同じ種類のものは同じ色、順番で色を変えない）。

### 使えるアイコン（Tabler）
video, microphone, microphone-off, certificate, trending-up, calendar, search, key, package, database, server, cloud, cpu, code, terminal, api, brain, sparkles, bolt, target, filter, adjustments, math-function, chart-bar, chart-line, arrows-split, arrows-join, git-branch, git-merge, layers-intersect, stack-2, box, cube, puzzle, link, plug, lock, shield-check, user, users, message, file-text, photo, eye, clock, refresh, repeat, check, x, alert-triangle, info-circle, bulb, flag, rocket, settings, tool, world, map, building, home, book, school, scale, list-check, route

### 出典
`"sources":[{"title":"Kondo & Tamura, SIGUL 2024","url":"https://...","note":"表2"}]`（url・note は省略可）
