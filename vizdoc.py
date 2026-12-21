"""VizDoc の検証と描画（API キーなしで動く部分）。

  python vizdoc.py check doc.json [more.json ...]       # どこが違うかと直し方を表示。エラーがあれば終了コード 1
  python vizdoc.py check page.html                       # チャット版の HTML（<script id="docs">）を検証
  python vizdoc.py check stream.jsonl --jsonl            # JSONL は明示したときだけ
  python vizdoc.py check doc.json --fix                  # 太字の端の全角記号（**…（…）**の）を直して上書き（.json だけ）
  python vizdoc.py render doc.json [b.json] --out out    # 単体 HTML を書き出す（ライブラリ同梱・外部通信なし）

pip install -e . すると `vizdoc check ...` / `vizdoc render ...` でも使える（schema などはこのフォルダから読む）。
"""
import argparse
import base64
import datetime
import hashlib
import html
import json
import math
import pathlib
import re
import sys

from jsonschema import Draft202012Validator

from boldfix import fix_markdown

ROOT = pathlib.Path(__file__).resolve().parent
SCHEMA = json.loads((ROOT / "schema.json").read_text(encoding="utf-8"))
VALIDATOR = Draft202012Validator(SCHEMA)
BLOCK_TYPES = [b["properties"]["type"]["const"] for b in SCHEMA["$defs"]["block"]["oneOf"]]
RECOMMENDED_BLOCKS = (3, 8)

# ---------------------------------------------------------------- 式（renderer.js の compileExpr と同じ文法）
FUNCS = {"exp": math.exp, "log": math.log, "log2": math.log2, "log10": math.log10, "sin": math.sin,
         "cos": math.cos, "tan": math.tan, "tanh": math.tanh, "sqrt": math.sqrt, "abs": abs,
         "pow": math.pow, "min": min, "max": max}
CONSTS = {"PI": math.pi, "E": math.e}
RESERVED = set(FUNCS) | set(CONSTS)
MAX_EXPR, MAX_DEPTH = 300, 40
_TOK = re.compile(r"\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|[-+*/^(),]))")


class ExprError(ValueError):
    pass


def compile_expr(src, variables=("x",)):
    """式を読んで env -> float の関数を返す。文法違反は ExprError（日本語の理由つき）。"""
    src = str(src)
    if len(src) > MAX_EXPR:
        raise ExprError(f"式が長すぎる（{MAX_EXPR}文字まで）")
    allowed = set(variables)
    toks, pos = [], 0
    while pos < len(src):
        m = _TOK.match(src, pos)
        if not m:
            if not src[pos:].strip():
                break
            raise ExprError(f'使えない文字: "{src[pos]}"（{pos + 1}文字目）')
        pos = m.end()
        if m.group(1) is not None:
            toks.append(("n", float(m.group(1))))
        elif m.group(2) is not None:
            toks.append(("id", m.group(2)))
        else:
            toks.append(("op", "^" if m.group(3) == "**" else m.group(3)))
    if not toks:
        raise ExprError("式が空")
    st = {"i": 0, "d": 0}

    def peek():
        return toks[st["i"]] if st["i"] < len(toks) else None

    def take():
        t = peek()
        st["i"] += 1
        return t

    def deeper(f):
        st["d"] += 1
        if st["d"] > MAX_DEPTH:
            raise ExprError("式の入れ子が深すぎる")
        try:
            return f()
        finally:
            st["d"] -= 1

    def bin_(op, a, b):
        return {"+": lambda e: a(e) + b(e), "-": lambda e: a(e) - b(e),
                "*": lambda e: a(e) * b(e), "/": lambda e: _div(a(e), b(e))}[op]

    def sum_():
        def f():
            a = prod()
            while (t := peek()) and t[0] == "op" and t[1] in "+-":
                take()
                a = bin_(t[1], a, prod())
            return a
        return deeper(f)

    def prod():
        a = unary()
        while (t := peek()) and t[0] == "op" and t[1] in "*/":
            take()
            a = bin_(t[1], a, unary())
        return a

    def unary():
        def f():
            t = peek()
            if t and t[0] == "op" and t[1] in "+-":
                take()
                a = unary()
                return (lambda e: -a(e)) if t[1] == "-" else a
            return power()
        return deeper(f)

    def power():
        a = atom()
        t = peek()
        if t and t == ("op", "^"):
            take()
            b = unary()
            return lambda e: _pow(a(e), b(e))
        return a

    def atom():
        t = take()
        if t is None:
            raise ExprError("式が途中で終わっている")
        if t[0] == "n":
            v = t[1]
            return lambda e: v
        if t == ("op", "("):
            a = sum_()
            if take() != ("op", ")"):
                raise ExprError('")" がない')
            return a
        if t[0] == "id":
            name = t[1]
            if peek() == ("op", "("):
                if name not in FUNCS:
                    raise ExprError(f"使えない関数: {name}")
                take()
                if peek() == ("op", ")"):
                    raise ExprError(f"{name}() に引数がない")
                args = []
                while True:
                    args.append(sum_())
                    s = take()
                    if s is None:
                        raise ExprError('")" がない')
                    if s == ("op", ")"):
                        break
                    if s != ("op", ","):
                        raise ExprError(f'"{s[1]}" は使えない位置')
                fn = FUNCS[name]
                return lambda e: _call(fn, [g(e) for g in args])
            if name in CONSTS:
                v = CONSTS[name]
                return lambda e: v
            if name in FUNCS:
                raise ExprError(f"{name} は関数なので {name}(...) と書く")
            if name not in allowed:
                raise ExprError(f"使えない名前: {name}（使えるのは {', '.join(sorted(allowed))} と関数）")
            return lambda e: float(e[name])
        raise ExprError(f'"{t[1]}" は使えない位置')

    f = sum_()
    if st["i"] < len(toks):
        raise ExprError(f'"{toks[st["i"]][1]}" は使えない位置')
    return f


def _div(a, b):
    try:
        return a / b
    except ZeroDivisionError:
        return math.copysign(math.inf, a) if a else math.nan


def _pow(a, b):
    try:
        r = a ** b
        return math.nan if isinstance(r, complex) else r
    except (OverflowError, ZeroDivisionError):
        return math.inf
    except ValueError:
        return math.nan


def _call(fn, args):
    try:
        return fn(*args)
    except (ValueError, OverflowError, TypeError):
        return math.nan


# ---------------------------------------------------------------- 読み込み
class Problem:
    """check の結果1件。level は error（出力しない）か warning（出力はする）。"""

    def __init__(self, level, where, message, fix=""):
        self.level, self.where, self.message, self.fix = level, where, message, fix

    def __str__(self):
        tag = "エラー" if self.level == "error" else "注意"
        return f"[{tag}] {self.where}: {self.message}" + (f" → {self.fix}" if self.fix else "")

    def as_dict(self):
        return {"level": self.level, "where": self.where, "message": self.message, "fix": self.fix}


class LoadError(Exception):
    def __init__(self, problems):
        super().__init__("; ".join(map(str, problems)))
        self.problems = problems


def _json_hint(msg, text, pos):
    before = text[:pos].rstrip()
    if "trailing comma" in msg:
        return "最後の要素の後ろの , を消す"
    if "Expecting property name" in msg and before.endswith(","):
        return "最後の要素の後ろの , を消す"
    if "Expecting value" in msg and before.endswith(","):
        return "最後の要素の後ろの , を消す"
    if "Expecting ',' delimiter" in msg:
        return "前の値の後ろに , を入れる（または \" の閉じ忘れを直す）"
    if "Invalid \\escape" in msg:
        return "バックスラッシュは2つ重ねる（例: \"$\\\\frac{a}{b}$\"）"
    if "Invalid control character" in msg:
        return "文字列の中の改行は \\n と書く"
    if "Extra data" in msg:
        return "JSON は1つだけにする（2つ目以降を消す。JSONL なら --jsonl を付ける）"
    return "JSON の書式を直す"


def _excerpt(text, lineno, colno):
    lines = text.splitlines() or [""]
    line = lines[min(lineno, len(lines)) - 1]
    start = max(0, colno - 40)
    return f"{line[start:start + 80]}\n      {' ' * (colno - 1 - start)}^"


def load_json(text, where="(入力)"):
    try:
        return json.loads(text)
    except json.JSONDecodeError as e:
        p = Problem("error", f"{where} {e.lineno}行{e.colno}列", f"JSON として読めない（{e.msg}）",
                    _json_hint(e.msg, text, e.pos) + "\n      " + _excerpt(text, e.lineno, e.colno))
        raise LoadError([p]) from None


def load_jsonl(text, where="(入力)"):
    """JSONL: 1行目に title / sources、以降1行1ブロック。読めない行はエラーとして返す（黙って捨てない）。"""
    doc, problems = {"title": "", "blocks": []}, []
    for n, line in enumerate(text.splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            o = json.loads(line)
        except json.JSONDecodeError as e:
            problems.append(Problem("error", f"{where} {n}行目", f"JSON として読めない（{e.msg}）", "1行に1つの JSON を書く"))
            continue
        if isinstance(o, dict) and "type" in o:
            doc["blocks"].append(o)
        elif isinstance(o, dict):
            if "title" in o:
                doc["title"] = o["title"]
            if "sources" in o:
                doc["sources"] = o["sources"]
            doc["blocks"].extend(o.get("blocks", []))
        else:
            problems.append(Problem("error", f"{where} {n}行目", "オブジェクトではない", "{...} の形にする"))
    if problems:
        raise LoadError(problems)
    return doc


DOCS_SCRIPT = re.compile(r'<script\b([^>]*)\bid\s*=\s*["\']docs["\']([^>]*)>(.*?)</script\s*>', re.S | re.I)


def extract_html(text, where):
    """チャット版の HTML から VizDoc JSON を取り出し、安全でない書き方を問題として返す。"""
    problems = []
    m = DOCS_SCRIPT.search(text)
    if not m:
        raise LoadError([Problem("error", where, '<script id="docs" type="application/json"> がない', "chat.md のひな形どおりに書く")])
    attrs, body = m.group(1) + m.group(2), m.group(3)
    if "application/json" not in attrs.lower():
        problems.append(Problem("error", where, 'docs の script に type="application/json" がない', "type を付けないと JSON がスクリプトとして実行される"))
    if re.search(r"<!--|<script", body, re.I):
        problems.append(Problem("error", where, "JSON の中に <!-- か <script がある", "文字列中の < は \\u003c と書く"))
    scripts = re.findall(r"<script\b([^>]*)>", text, re.I)
    for a in scripts:
        if re.search(r'\bid\s*=\s*["\']docs["\']', a, re.I):
            continue
        src = re.search(r'\bsrc\s*=\s*["\']([^"\']+)', a)
        if not src or not re.match(r"https://cdn\.jsdelivr\.net/gh/au-aii/vizdoc@[\w.\-]+/renderer\.js$", src.group(1)):
            problems.append(Problem("error", where, f"VizDoc の renderer 以外の script がある: <script{a}>", "renderer.js の1行だけにする"))
    return body, "jsonl" in attrs.lower(), problems


def load_path(path, jsonl=None):
    """ファイルを読む。拡張子 .jsonl か jsonl=True のときだけ JSONL として読む。"""
    p = pathlib.Path(path)
    text = p.read_text(encoding="utf-8")
    pre = []
    if p.suffix.lower() in (".html", ".htm"):
        text, is_jsonl, pre = extract_html(text, p.name)
        jsonl = jsonl or is_jsonl
    if jsonl is None:
        jsonl = p.suffix.lower() == ".jsonl"
    doc = load_jsonl(text, p.name) if jsonl else load_json(text, p.name)
    return doc, pre


# ---------------------------------------------------------------- 検証
def _path(parts):
    s = ""
    for x in parts:
        s += f"[{x}]" if isinstance(x, int) else (f".{x}" if s else str(x))
    return s or "(ルート)"


def _schema_problem(e):
    where = _path(e.absolute_path)
    v, val = e.validator, e.validator_value
    if v == "required":
        missing = [k for k in val if not (isinstance(e.instance, dict) and k in e.instance)]
        return Problem("error", where, f"{', '.join(missing)} がない", f"{', '.join(missing)} を追加する")
    if v == "additionalProperties":
        extra = [k for k in e.instance if k not in e.schema.get("properties", {})] if isinstance(e.instance, dict) else []
        allowed = ", ".join(e.schema.get("properties", {}))
        return Problem("error", where, f"{', '.join(extra)} は使えない", f"消すか、使える項目にする（{allowed}）")
    if v == "maxLength":
        return Problem("error", where, f"{len(e.instance)}文字で長すぎる", f"{val}文字以内に縮める")
    if v == "minLength":
        return Problem("error", where, "空", "中身を書く")
    if v == "maxItems":
        return Problem("error", where, f"{len(e.instance)}個で多すぎる", f"{val}個以内にする")
    if v == "minItems":
        return Problem("error", where, f"{len(e.instance)}個で少なすぎる", f"{val}個以上にする")
    if v in ("enum", "const"):
        opts = val if v == "enum" else [val]
        return Problem("error", where, f"{json.dumps(e.instance, ensure_ascii=False)} は使えない", f"次のどれかにする: {', '.join(map(str, opts))}")
    if v == "pattern":
        if val.startswith("^https://"):
            return Problem("error", where, f"https の URL ではない: {e.instance}", "https:// で始まる実在の URL にする（分からなければ項目ごと消す）")
        if "\\.\\." in val:
            return Problem("error", where, f"使えないパス: {e.instance}", "JSON と同じフォルダ内の相対パスにする（.. や / から始まるパスは不可）")
        return Problem("error", where, f"形式が違う: {e.instance}", f"{val} に合わせる")
    if v == "type":
        return Problem("error", where, f"型が違う（{type(e.instance).__name__}）", f"{val} にする")
    if v in ("minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum"):
        return Problem("error", where, f"{e.instance} は範囲外", f"{v} {val} を満たす値にする")
    if v == "oneOf" and all(set(x) == {"required"} for x in val):
        opts = [x["required"][0] for x in val]
        keys = [k for k in opts if isinstance(e.instance, dict) and k in e.instance]
        return Problem("error", where, f"画像の指定が{len(keys)}個（{', '.join(keys) or 'なし'}）", f"{' / '.join(opts)} のどれか1つだけにする")
    if v == "anyOf" and isinstance(e.instance, dict) and e.instance.get("type") == "explore":
        return Problem("error", where, "bars も plot もない", "bars か plot を書く")
    return Problem("error", where, e.message, "")


def _block_errors(e):
    """block の oneOf 失敗は、type が一致する候補の理由だけを返す（全候補の失敗は手がかりにならない）。"""
    inst = e.instance
    if not isinstance(inst, dict) or "type" not in inst:
        return [Problem("error", _path(e.absolute_path), "type がない", f"type を次のどれかにする: {', '.join(BLOCK_TYPES)}")]
    if inst["type"] not in BLOCK_TYPES:
        return [Problem("error", _path(e.absolute_path), f"未知の type {inst['type']!r}", f"次のどれかにする: {', '.join(BLOCK_TYPES)}")]
    branch = BLOCK_TYPES.index(inst["type"])
    sub = [c for c in e.context if c.relative_schema_path and c.relative_schema_path[0] == branch]
    out = []
    for c in sub:
        out.extend(_expand(c))
    return out or [Problem("error", _path(e.absolute_path), e.message)]


def _expand(e):
    if e.validator == "oneOf" and e.schema is SCHEMA["$defs"]["block"]:
        return _block_errors(e)
    if e.validator in ("oneOf", "anyOf") and e.context:
        # $ref 先（node など）の中のエラーなら、深いほうを返す
        deep = [c for c in e.context if c.validator != "required"]
        if deep:
            out = []
            for c in deep:
                out.extend(_expand(c))
            return out
    return [_schema_problem(e)]


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _check_plot(spec, where, variables, out):
    names = list(variables)
    dom = spec.get("domain", [-2, 2])
    if len(dom) == 2 and _num(dom[0]) and _num(dom[1]) and not dom[0] < dom[1]:
        out.append(Problem("error", f"{where}.domain", f"{dom} は左が右以上", "[小さい値, 大きい値] にする"))
        dom = [-2, 2]
    yr = spec.get("yrange")
    if yr and len(yr) == 2 and not yr[0] < yr[1]:
        out.append(Problem("error", f"{where}.yrange", f"{yr} は下限が上限以上", "[下限, 上限] にする"))
    x0, x1 = (dom if len(dom) == 2 else (-2, 2))
    fns = []
    for k, f in enumerate(spec.get("fns", [])):
        try:
            fns.append(compile_expr(f.get("fn", ""), names))
        except ExprError as e:
            out.append(Problem("error", f"{where}.fns[{k}].fn", f"式を読めない: {e}", "使える名前は " + ", ".join(names + sorted(FUNCS) + sorted(CONSTS)) + "。累乗は ^"))
    for key in ("points", "xticks"):
        for k, x in enumerate(spec.get(key, [])):
            if _num(x) and not x0 <= x <= x1:
                out.append(Problem("warning", f"{where}.{key}[{k}]", f"{x} は domain {dom} の外", "domain の中の値にする"))
    for k, a in enumerate(spec.get("annotations", [])):
        if _num(a.get("x")) and not x0 <= a["x"] <= x1:
            out.append(Problem("warning", f"{where}.annotations[{k}].x", f"{a['x']} は domain の外", "domain の中の値にする"))
    if spec.get("table") and not spec.get("points"):
        out.append(Problem("warning", f"{where}.table", "points がないので表は出ない", "points を書くか table を消す"))
    return fns


def semantic_problems(doc):
    """スキーマでは書けない相互条件（件数の一致・範囲・式）と、見た目が崩れやすい使い方。"""
    out = []
    blocks = doc.get("blocks", []) if isinstance(doc, dict) else []
    types_ = [b.get("type") if isinstance(b, dict) else None for b in blocks]
    lo, hi = RECOMMENDED_BLOCKS
    if blocks and not lo <= len(blocks) <= hi:
        out.append(Problem("warning", "blocks", f"{len(blocks)}個", f"{lo}〜{hi}個を目安にする"))
    if blocks and types_[0] != "text":
        out.append(Problem("warning", "blocks[0]", "最初のブロックが text ではない", "結論を1〜2文の text で先に書く"))
    if blocks and all(t in ("text", "heading") for t in types_):
        out.append(Problem("warning", "blocks", "text と heading だけ", "図になるブロックを入れる"))
    for i in range(1, len(types_)):
        if types_[i] == types_[i - 1]:
            out.append(Problem("warning", f"blocks[{i}]", f"直前と同じ種類（{types_[i]}）", "別の種類を挟むか、1つにまとめる"))
    for i, b in enumerate(blocks):
        if not isinstance(b, dict):
            continue
        w, t = f"blocks[{i}]", b.get("type")
        if t == "compare":
            n = len(b.get("columns", [])) - 1
            for j, r in enumerate(b.get("rows", [])):
                if isinstance(r, dict) and len(r.get("values", [])) != n:
                    out.append(Problem("error", f"{w}.rows[{j}].values", f"{len(r.get('values', []))}個", f"columns の数 −1 = {n}個にする"))
            if "column_links" in b and len(b["column_links"]) != n:
                out.append(Problem("error", f"{w}.column_links", f"{len(b['column_links'])}個", f"{n}個にする（リンクがない列は null）"))
            if isinstance(b.get("highlight"), int) and not 0 <= b["highlight"] < n:
                out.append(Problem("error", f"{w}.highlight", f"{b['highlight']} は列の範囲外", f"0〜{n - 1} にする（values の0始まり）"))
        elif t == "chart":
            n = len(b.get("labels", []))
            for j, s in enumerate(b.get("series", [])):
                if isinstance(s, dict) and len(s.get("data", [])) != n:
                    out.append(Problem("error", f"{w}.series[{j}].data", f"{len(s.get('data', []))}個", f"labels と同じ {n}個にする"))
            if b.get("kind") == "bar" and n <= 4 and len(b.get("series", [])) == 1:
                out.append(Problem("warning", w, "項目4つ以下・1系列の棒グラフ", "bars ブロックのほうが読みやすい"))
        elif t == "bars":
            vals = [x.get("value") for x in b.get("items", []) if isinstance(x, dict)]
            if any(_num(v) and v < 0 for v in vals):
                out.append(Problem("error", f"{w}.items", "負の値がある", "bars は0以上の大小比較に使う。負の値は chart にする"))
            if _num(b.get("max")) and any(_num(v) and v > b["max"] for v in vals):
                out.append(Problem("warning", f"{w}.max", "max より大きい値がある", "max を上げるか消す"))
            if len(vals) > 4:
                out.append(Problem("warning", f"{w}.items", f"{len(vals)}個", "5個以上は chart のほうが読みやすい"))
        elif t == "plot":
            _check_plot(b, w, ["x"], out)
        elif t == "explore":
            names = []
            for j, p in enumerate(b.get("params", [])):
                if not isinstance(p, dict):
                    continue
                pw = f"{w}.params[{j}]"
                name = p.get("name", "")
                if name in RESERVED or name == "x":
                    out.append(Problem("error", f"{pw}.name", f"{name} は予約語", "別の名前にする（x・関数名・PI・E は不可）"))
                if name in names:
                    out.append(Problem("error", f"{pw}.name", f"{name} が重複", "別の名前にする"))
                names.append(name)
                mn, mx = p.get("min"), p.get("max")
                if _num(mn) and _num(mx):
                    if not mn < mx:
                        out.append(Problem("error", pw, f"min {mn} が max {mx} 以上", "min < max にする"))
                    elif _num(p.get("value")) and not mn <= p["value"] <= mx:
                        out.append(Problem("error", f"{pw}.value", f"{p['value']} は min〜max の外", f"{mn}〜{mx} の値にする"))
                    if _num(p.get("step")) and p["step"] > mx - mn:
                        out.append(Problem("error", f"{pw}.step", f"{p['step']} は幅 {mx - mn} より大きい", "幅より小さくする"))
            env_names = [n for n in names if n not in RESERVED and n != "x"]
            if isinstance(b.get("bars"), dict):
                for j, it in enumerate(b["bars"].get("items", [])):
                    try:
                        compile_expr(it.get("expr", ""), env_names)
                    except ExprError as e:
                        out.append(Problem("error", f"{w}.bars.items[{j}].expr", f"式を読めない: {e}", f"変数は params の name（{', '.join(env_names)}）"))
            if isinstance(b.get("plot"), dict):
                _check_plot(b["plot"], f"{w}.plot", ["x"] + env_names, out)
        elif t == "image":
            if "url" in b:
                out.append(Problem("warning", f"{w}.url", "外部 URL の画像は claude.ai のアーティファクトなどで表示されないことがある", "手元にあれば file にする"))
            if "query" in b:
                out.append(Problem("warning", f"{w}.query", "画像検索は既定でオフ（ページ側で data-image-search=\"on\" のときだけ外部に問い合わせる）", "file か url にする"))
    return out


def _strings(o, parts=()):
    if isinstance(o, str):
        yield parts, o
    elif isinstance(o, dict):
        for k, v in o.items():
            yield from _strings(v, parts + (k,))
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from _strings(v, parts + (i,))


def bold_problems(doc):
    """**組合せ汎化（OOD）**の のように太字の端が全角記号で、CommonMark では太字にならない所。
    renderer.js は描画前に同じ処理（boldfix）で直すが、JSON を他で使うときのために知らせる。"""
    out = []
    for parts, s in _strings(doc):
        fixed = fix_markdown(s)
        if fixed != s:
            line = next(b for a, b in zip(s.splitlines(), fixed.splitlines()) if a != b)
            out.append(Problem("warning", _path(parts), "太字の端に記号があり、太字にならない",
                               f"記号を ** の外に出す: {line[:80]}（--fix で直す）"))
    return out


def fix_doc(doc):
    """文字列すべてに boldfix をかけたものを返す。"""
    if isinstance(doc, str):
        return fix_markdown(doc)
    if isinstance(doc, dict):
        return {k: fix_doc(v) for k, v in doc.items()}
    if isinstance(doc, list):
        return [fix_doc(v) for v in doc]
    return doc


def check(doc):
    """全問題を返す（error と warning）。生成・検証・描画のどの経路でも同じこれを使う。"""
    problems = []
    for e in sorted(VALIDATOR.iter_errors(doc), key=lambda e: list(map(str, e.absolute_path))):
        problems.extend(_block_errors(e) if e.schema is SCHEMA["$defs"]["block"] else _expand(e))
    seen, uniq = set(), []
    for p in problems:
        k = (p.where, p.message)
        if k not in seen:
            seen.add(k)
            uniq.append(p)
    if isinstance(doc, dict):
        uniq += semantic_problems(doc)
    return uniq + bold_problems(doc)


def errors(problems):
    return [p for p in problems if p.level == "error"]


# ---------------------------------------------------------------- 画像の埋め込み（ローカルファイルは JSON のフォルダ内・許可した形式・サイズだけ）
MIME = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml"}
MAGIC = {"image/png": [b"\x89PNG\r\n\x1a\n"], "image/jpeg": [b"\xff\xd8\xff"], "image/gif": [b"GIF87a", b"GIF89a"], "image/webp": [b"RIFF"]}
MAX_IMAGE = 5 * 1024 * 1024
MAX_TOTAL = 25 * 1024 * 1024


class AssetError(Exception):
    pass


def _data_uri(rel, base, budget):
    if not isinstance(rel, str) or not rel or rel.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", rel):
        raise AssetError(f"{rel}: JSON と同じフォルダ内の相対パスにする")
    base = base.resolve()
    p = (base / rel).resolve()
    if not p.is_relative_to(base):
        raise AssetError(f"{rel}: JSON のフォルダの外は読めない")
    mime = MIME.get(p.suffix.lower())
    if not mime:
        raise AssetError(f"{rel}: 使える形式は {', '.join(MIME)}")
    if not p.is_file():
        raise AssetError(f"{rel}: ファイルがない")
    size = p.stat().st_size
    if size > MAX_IMAGE:
        raise AssetError(f"{rel}: {size // 1024}KB で大きすぎる（{MAX_IMAGE // 1024 // 1024}MB まで）")
    budget[0] += size
    if budget[0] > MAX_TOTAL:
        raise AssetError(f"画像の合計が {MAX_TOTAL // 1024 // 1024}MB を超えた")
    data = p.read_bytes()
    if mime == "image/svg+xml":
        if not re.match(rb"\s*(<\?xml[^>]*>\s*)?(<!--.*?-->\s*)*<svg\b", data, re.S):
            raise AssetError(f"{rel}: SVG として読めない")
    elif not any(data.startswith(m) for m in MAGIC[mime]) or (mime == "image/webp" and data[8:12] != b"WEBP"):
        raise AssetError(f"{rel}: 中身が {mime} ではない")
    return f"data:{mime};base64," + base64.b64encode(data).decode()


def inline_assets(doc, base):
    """file と、https でない logo を data URI にする（外部画像を表示しない環境でも出るように）。"""
    budget = [0]

    def walk(o):
        if isinstance(o, dict):
            if isinstance(o.get("file"), str):
                o["url"] = _data_uri(o.pop("file"), base, budget)
            if isinstance(o.get("logo"), str) and not o["logo"].startswith("https://"):
                o["logo"] = _data_uri(o["logo"], base, budget)
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(doc)
    return doc


# ---------------------------------------------------------------- HTML
VENDOR_JS = ["marked.min.js", "purify.min.js", "katex.min.js", "chart.umd.js"]


def script_safe(js):
    """<script> の中に入れても途中で閉じないようにする（文字列・正規表現の中だけに現れる前提）。"""
    return re.sub(r"</(script)", r"<\\/\1", js, flags=re.I).replace("<!--", "\\x3C!--")


def json_for_html(obj):
    """JSON を <script type="application/json"> に安全に入れる。< > & を \\u 形式にするので </script> で閉じない。"""
    s = json.dumps(obj, ensure_ascii=False)
    return s.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def _sha(s):
    return "'sha256-" + base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode() + "'"


def build_html(docs, title, image_search=False):
    """1つの HTML に CSS・ライブラリ・renderer を埋め込む。CSP でこのページ自身のスクリプト以外は動かない。"""
    tpl = (ROOT / "template.html").read_text(encoding="utf-8")
    css = (ROOT / "vendor/katex.min.css").read_text(encoding="utf-8") + "\n" + (ROOT / "renderer.css").read_text(encoding="utf-8")
    config = "window.__VIZ_INLINE_CSS=1;window.VIZDOC_CONFIG=" + json.dumps({"imageSearch": bool(image_search), "fonts": False}) + ";"
    libs = "\n".join(script_safe((ROOT / "vendor" / f).read_text(encoding="utf-8")) for f in VENDOR_JS)
    js = script_safe((ROOT / "renderer.js").read_text(encoding="utf-8"))
    scripts = [config, libs, js]
    connect = "https://commons.wikimedia.org" if image_search else "'none'"
    csp = (f"default-src 'none'; script-src {' '.join(_sha(s) for s in scripts)}; style-src 'unsafe-inline'; "
           f"img-src data: https:; font-src data:; connect-src {connect}; base-uri 'none'; form-action 'none'")
    values = {"CSP": html.escape(csp), "TITLE": html.escape(str(title)), "CSS": css.replace("</", "<\\/"),
              "DOCS": json_for_html(docs), "CONFIG": config, "LIBS": libs, "JS": js}
    # 1回の置換で埋める（値の中の __XXX__ がさらに置換されないように）
    return re.sub(r"__(CSP|TITLE|CSS|DOCS|CONFIG|LIBS|JS)__", lambda m: values[m.group(1)], tpl)


def label_for(path):
    return pathlib.Path(path).stem.split(".")[-1].capitalize()


# ---------------------------------------------------------------- CLI
def cmd_check(a):
    total_err = 0
    report = []
    for p in a.files:
        try:
            doc, pre = load_path(p, a.jsonl or None)
            if a.fix and fix_doc(doc) != doc:
                if pathlib.Path(p).suffix.lower() == ".json":
                    doc = fix_doc(doc)
                    pathlib.Path(p).write_text(json.dumps(doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                    print(f"{p}: 太字の端の記号を直して上書きした", file=sys.stderr)
                else:
                    print(f"{p}: --fix は .json だけ（JSONL・HTML は直さない）", file=sys.stderr)
            problems = pre + check(doc)
        except LoadError as e:
            problems = e.problems
        except OSError as e:
            problems = [Problem("error", p, f"読めない: {e}")]
        if a.strict:
            for x in problems:
                x.level = "error"
        n = len(errors(problems))
        total_err += n
        if a.format == "json":
            report.append({"file": p, "ok": n == 0, "problems": [x.as_dict() for x in problems]})
        else:
            print(f"{p}: {'OK' if n == 0 else f'エラー {n}件'}" + (f"（注意 {len(problems) - n}件）" if len(problems) > n else ""))
            for x in problems:
                print("  " + str(x))
    if a.format == "json":
        print(json.dumps(report, ensure_ascii=False, indent=2))
    return 1 if total_err else 0


def cmd_render(a):
    docs, failed = [], False
    for p in a.files:
        try:
            doc, pre = load_path(p, a.jsonl or None)
            problems = pre + check(doc)
        except LoadError as e:
            problems = e.problems
            doc = None
        for x in problems:
            print(f"  [{p}] {x}", file=sys.stderr)
        if doc is None or errors(problems):
            failed = True
            continue
        try:
            inline_assets(doc, pathlib.Path(p).resolve().parent)
        except AssetError as e:
            print(f"  [{p}] [エラー] 画像: {e}", file=sys.stderr)
            failed = True
            continue
        docs.append({"label": label_for(p), "doc": doc})
    if failed:
        print("エラーがあるので HTML は書き出していません（vizdoc check で確認できます）", file=sys.stderr)
        return 1
    out_dir = pathlib.Path(a.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    out = out_dir / f"{stamp}.html"
    out.write_text(build_html(docs, a.title or docs[0]["doc"].get("title") or "VizDoc", a.image_search), encoding="utf-8")
    print(out)
    if a.open:
        import webbrowser
        webbrowser.open(out.resolve().as_uri())
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(prog="vizdoc", description="VizDoc JSON の検証と描画")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check", help="JSON / JSONL / チャット版 HTML を検証する")
    c.add_argument("files", nargs="+")
    c.add_argument("--jsonl", action="store_true", help="JSONL として読む（.jsonl は自動）")
    c.add_argument("--strict", action="store_true", help="注意もエラー扱いにする")
    c.add_argument("--format", choices=["text", "json"], default="text", help="json はモデルの修正ループ用")
    c.add_argument("--fix", action="store_true", help="太字の端の全角記号を直して上書きする（.json だけ。整形し直す）")
    r = sub.add_parser("render", help="単体 HTML を書き出す（エラーがあれば書き出さない）")
    r.add_argument("files", nargs="+")
    r.add_argument("--jsonl", action="store_true")
    r.add_argument("--out", default="out")
    r.add_argument("--title")
    r.add_argument("--image-search", action="store_true", help="query の画像を Wikimedia Commons で探す（検索語が外部に送られる）")
    r.add_argument("--open", action="store_true", help="書き出した HTML をブラウザで開く")
    a = ap.parse_args(argv)
    return {"check": cmd_check, "render": cmd_render}[a.cmd](a)


def main_cli():
    sys.exit(main())


if __name__ == "__main__":
    main_cli()
