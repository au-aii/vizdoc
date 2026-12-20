---
name: vizdoc
description: 技術の仕組み・比較・手順を、カード・フロー・分岐・ステップ切り替え・スライダー・数値カード・関数グラフ・数式つきの図解ページにする。「図解して」「Canvasで作って」「見やすく説明して」で使う。モデルは VizDoc JSON だけを書き、見た目は共通レンダラーが描く。
---

# VizDoc

1. **生成契約**: このフォルダの `vizdoc.md` に従って VizDoc JSON を1つ書く（ブロックの選び方・上限・完全な例がある）
2. **検証**: コードを実行できるなら `python vizdoc.py check doc.json --format json` を通し、出たエラーを直す。エラーには場所と直し方が出る
3. **表示**:
   - ファイルを渡せる環境: `python vizdoc.py render doc.json --out out` で単体 HTML（ライブラリ同梱・外部通信なし）を作る
   - アーティファクト / Canvas: `chat.md` の HTML に JSON を入れる（`<` は `\u003c`、script は renderer の1行だけ）
4. チャット本文には結論を1〜2文だけ書く

短い事実確認・雑談・コードの質問には図解を作らない。
