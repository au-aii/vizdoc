"""VizDoc: 同じプロンプトで Claude / Gemini に VizDoc JSON を出させ、検証し、共通レンダラーで並べて表示する。

使い方
  python run.py "アテンション機構を端的に説明して"                # claude と gemini を並べる
  python run.py "..." --models claude                               # 片方だけ
  python run.py --render samples/attention.claude.json             # 既存JSONを描画だけ（= vizdoc.py render）
環境変数
  ANTHROPIC_API_KEY, GEMINI_API_KEY
  CLAUDE_MODEL (既定 claude-sonnet-5-5), GEMINI_MODEL (既定 gemini-3.8-flash)

モデルには JSON だけを返させ、HTML はこのスクリプトが作る（モデルの出力を HTML に直接貼らない）。
検証エラーが残ったモデルの結果は HTML に入れない。
"""
import argparse
import datetime
import json
import os
import pathlib
import re
import sys

import vizdoc

ROOT = pathlib.Path(__file__).resolve().parent
SYSTEM = (ROOT / "vizdoc.md").read_text(encoding="utf-8")


def call_claude(messages):
    from anthropic import Anthropic
    r = Anthropic().messages.create(
        model=os.getenv("CLAUDE_MODEL", "claude-sonnet-5-5"),
        max_tokens=8000,
        system=SYSTEM,
        messages=messages,
    )
    return "".join(b.text for b in r.content if b.type == "text")


def call_gemini(messages):
    from google import genai
    from google.genai import types
    contents = [types.Content(role="model" if m["role"] == "assistant" else "user",
                              parts=[types.Part(text=m["content"])]) for m in messages]
    r = genai.Client().models.generate_content(
        model=os.getenv("GEMINI_MODEL", "gemini-3.8-flash"),
        contents=contents,
        config=types.GenerateContentConfig(system_instruction=SYSTEM,
                                           response_mime_type="application/json"),
    )
    return r.text


PROVIDERS = {"claude": call_claude, "gemini": call_gemini}


def parse(text):
    """モデルの返答から JSON を1つ読む。コードフェンスだけは外す。読めなければ LoadError（位置つき）。"""
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
    return vizdoc.load_json(text, "返答")


def generate(provider, question, retries=2):
    """生成 → vizdoc.check → エラーと直し方を返して修正依頼、を繰り返す。返り値は (doc, problems)。"""
    messages = [{"role": "user", "content": question}]
    doc, problems = None, []
    for attempt in range(retries + 1):
        raw = PROVIDERS[provider](messages)
        try:
            doc = parse(raw)
            problems = vizdoc.check(doc)
        except vizdoc.LoadError as e:
            doc, problems = None, e.problems
        errs = vizdoc.errors(problems)
        if doc is not None and not errs:
            break
        print(f"  [{provider}] 修正依頼 {attempt + 1}: {[str(p) for p in errs[:3]]}", file=sys.stderr)
        messages += [{"role": "assistant", "content": raw},
                     {"role": "user", "content": "次の問題を直した JSON だけを返して:\n- " + "\n- ".join(str(p) for p in errs)}]
    return doc, problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("question", nargs="?")
    ap.add_argument("--models", default="claude,gemini")
    ap.add_argument("--render", nargs="+", help="既存のJSONを描画する（vizdoc.py render と同じ）")
    ap.add_argument("--jsonl", action="store_true", help="--render の入力を JSONL として読む")
    ap.add_argument("--out", default="out")
    ap.add_argument("--image-search", action="store_true", help="query の画像を Wikimedia Commons で探す（検索語が外部に送られる）")
    ap.add_argument("--no-open", action="store_true")
    a = ap.parse_args()

    if a.render:
        args = ["render", *a.render, "--out", str(ROOT / a.out)]
        args += ["--jsonl"] * a.jsonl + ["--image-search"] * a.image_search + ([] if a.no_open else ["--open"])
        sys.exit(vizdoc.main(args))
    if not a.question:
        ap.error("question か --render を指定してください")

    out_dir = ROOT / a.out
    out_dir.mkdir(exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    docs = []
    for m in a.models.split(","):
        print(f"[{m}] 生成中", file=sys.stderr)
        doc, problems = generate(m, a.question)
        for p in problems:
            print(f"  [{m}] {p}", file=sys.stderr)
        if doc is None or vizdoc.errors(problems):
            print(f"[{m}] エラーが残ったので表示しません", file=sys.stderr)
            continue
        (out_dir / f"{stamp}.{m}.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")
        try:
            vizdoc.inline_assets(doc, out_dir)
        except vizdoc.AssetError as e:
            print(f"[{m}] 画像: {e}", file=sys.stderr)
            continue
        docs.append({"label": m, "doc": doc})
    if not docs:
        sys.exit(1)
    path = out_dir / f"{stamp}.html"
    path.write_text(vizdoc.build_html(docs, a.question[:40], a.image_search), encoding="utf-8")
    print(path)
    if not a.no_open:
        import webbrowser
        webbrowser.open(path.as_uri())


if __name__ == "__main__":
    main()
