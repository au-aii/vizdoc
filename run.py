"""VizDoc: 同じプロンプトで Claude / Gemini に構造化JSONを出させ、共通レンダラーで並べて表示する。

使い方
  python run.py "アテンション機構を端的に説明して"                # claude と gemini を並べる
  python run.py "..." --models claude                               # 片方だけ
  python run.py --render samples/attention.claude.json             # 既存JSONを描画だけ
環境変数
  ANTHROPIC_API_KEY, GEMINI_API_KEY
  CLAUDE_MODEL (既定 claude-sonnet-5-5), GEMINI_MODEL (既定 gemini-3.8-flash)
"""
import argparse
import base64
import datetime
import json
import os
import pathlib
import re
import sys
import webbrowser

from jsonschema import Draft202012Validator

ROOT = pathlib.Path(__file__).resolve().parent
SYSTEM = (ROOT / "vizdoc.md").read_text(encoding="utf-8")
VALIDATOR = Draft202012Validator(json.loads((ROOT / "schema.json").read_text(encoding="utf-8")))
TEMPLATE = (ROOT / "template.html").read_text(encoding="utf-8")
CSS = (ROOT / "renderer.css").read_text(encoding="utf-8")
JS = (ROOT / "renderer.js").read_text(encoding="utf-8")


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
    text = re.sub(r"^```(?:jsonl?)?\s*|\s*```$", "", text.strip())
    try:
        start, end = text.find("{"), text.rfind("}")
        return json.loads(text[start:end + 1])
    except json.JSONDecodeError:
        doc = load_doc(text)
        if not doc["blocks"]:
            raise
        return doc


def load_doc(text):
    """1つの JSON か、JSONL（1行目に title / sources、以降1行1ブロック。書きかけの行は飛ばす）を読む。"""
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    doc = {"title": "", "blocks": []}
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            o = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(o, dict) and "type" in o:
            doc["blocks"].append(o)
        elif isinstance(o, dict):
            doc["title"] = o.get("title", doc["title"])
            if "sources" in o:
                doc["sources"] = o["sources"]
    return doc


def check(doc):
    """スキーマ違反と、見た目が崩れやすい使い方を列挙する。"""
    problems = []
    for e in VALIDATOR.iter_errors(doc):
        errs = [e]
        if e.validator == "oneOf" and isinstance(e.instance, dict):
            # 種類（type）が一致する候補の中の理由だけを返す。oneOf 全体の失敗は修正の手がかりにならない
            branch = next((i for i, s in enumerate(e.validator_value)
                           if s.get("properties", {}).get("type", {}).get("const") == e.instance.get("type")), None)
            if branch is None:
                problems.append(f"{'/'.join(map(str, e.path))}: 未知の type {e.instance.get('type')!r}")
                continue
            errs = [c for c in e.context if c.relative_schema_path[0] == branch]
        for c in errs:
            problems.append(f"{'/'.join(map(str, c.absolute_path)) or '(root)'}: {c.validator} — {c.message}")
    blocks = doc.get("blocks", [])
    types_ = [b.get("type") for b in blocks]
    if blocks and types_[0] != "text":
        problems.append("最初のブロックは text にする")
    if all(t in ("text", "heading") for t in types_):
        problems.append("text だけで構成しない")
    for i in range(1, len(types_)):
        if types_[i] == types_[i - 1]:
            problems.append(f"blocks[{i}] が直前と同じ種類 ({types_[i]})")
    for i, b in enumerate(blocks):
        if b.get("type") == "compare":
            n = len(b.get("columns", [])) - 1
            for j, r in enumerate(b.get("rows", [])):
                if len(r.get("values", [])) != n:
                    problems.append(f"blocks[{i}].rows[{j}] の values は {n} 個にする")
        if b.get("type") == "image" and str(b.get("url", "")).startswith("http"):
            problems.append(f"blocks[{i}]: 外部URLの画像は claude.ai のアーティファクトでは表示されない。手元にあれば file にする（注意のみ）")
    return problems


def generate(provider, question, retries=2):
    messages = [{"role": "user", "content": question}]
    last = None
    for attempt in range(retries + 1):
        raw = PROVIDERS[provider](messages)
        try:
            doc = parse(raw)
            problems = check(doc)
        except (json.JSONDecodeError, ValueError) as e:
            doc, problems = None, [f"JSONとして読めない: {e}"]
        last = (doc, problems)
        if not problems:
            break
        print(f"  [{provider}] 修正依頼 {attempt + 1}: {problems[:3]}", file=sys.stderr)
        messages += [{"role": "assistant", "content": raw},
                     {"role": "user", "content": "次の問題を直したJSONだけを返して:\n- " + "\n- ".join(problems)}]
    return last


MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
        ".webp": "image/webp", ".svg": "image/svg+xml", ".ico": "image/x-icon"}


def _data_uri(path):
    p = pathlib.Path(path)
    mime = MIME.get(p.suffix.lower())
    if not mime or not p.is_file():
        raise FileNotFoundError(f"画像ファイルを読めない: {path}")
    return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()


def inline_assets(doc, base):
    """file と、http でない logo を data URI にしてページに埋め込む（外部画像を表示しない環境でも出るように）。"""
    def walk(o):
        if isinstance(o, dict):
            if isinstance(o.get("file"), str):
                o["url"] = _data_uri(base / o.pop("file"))
            if isinstance(o.get("logo"), str) and not o["logo"].startswith(("http", "data:")):
                o["logo"] = _data_uri(base / o["logo"])
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(doc)
    return doc


def build(docs, title, out):
    payload = json.dumps(docs, ensure_ascii=False).replace("</", "<\\/")
    html = TEMPLATE.replace("__CSS__", CSS).replace("__JS__", JS).replace("__TITLE__", title).replace("__DOCS__", payload)
    out.write_text(html, encoding="utf-8")
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("question", nargs="?")
    ap.add_argument("--models", default="claude,gemini")
    ap.add_argument("--render", nargs="+", help="既存のJSONを描画する")
    ap.add_argument("--out", default="out")
    ap.add_argument("--no-open", action="store_true")
    a = ap.parse_args()

    out_dir = ROOT / a.out
    out_dir.mkdir(exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    docs = []

    if a.render:
        for p in a.render:
            doc = load_doc(pathlib.Path(p).read_text(encoding="utf-8"))
            for msg in check(doc):
                print(f"  [{p}] {msg}", file=sys.stderr)
            inline_assets(doc, pathlib.Path(p).resolve().parent)
            docs.append({"label": pathlib.Path(p).stem.split(".")[-1].capitalize(), "doc": doc})
        title = docs[0]["doc"].get("title", "VizDoc")
    else:
        if not a.question:
            ap.error("question か --render を指定してください")
        for m in a.models.split(","):
            print(f"[{m}] 生成中", file=sys.stderr)
            doc, problems = generate(m, a.question)
            if doc is None:
                print(f"[{m}] 失敗: {problems}", file=sys.stderr)
                continue
            if problems:
                print(f"[{m}] 残った問題: {problems}", file=sys.stderr)
            (out_dir / f"{stamp}.{m}.json").write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")
            docs.append({"label": m, "doc": doc})
        title = a.question[:40]

    if not docs:
        sys.exit(1)
    path = build(docs, title, out_dir / f"{stamp}.html")
    print(path)
    if not a.no_open:
        webbrowser.open(path.as_uri())


if __name__ == "__main__":
    main()
