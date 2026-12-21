"""太字（**…**）の端に全角の記号があって太字にならないのを、記号を太字の外に出して直す。

CommonMark では、閉じる ** の直前が記号（）」。 など）で直後が文字だと、** は閉じとして働かない。
開く側も同じで、** の直後が記号で直前が文字だと開かない。日本語は語の間に空白がないので、
**組合せ汎化（OOD）**の のような書き方がそのまま崩れる。

  **組合せ汎化（OOD）**の   → **組合せ汎化**（OOD）の      丸カッコの補足はまるごと外へ
  は**「重要」**です        → は「**重要**」です            全体を囲むカッコは外へ
  **重要。**次               → **重要**。次

使い方
  python3 boldfix.py FILE.md ...   その場で直す（直したファイル名を出す）
  python3 boldfix.py --check FILE  直すべき所があれば終了コード 1
  python3 boldfix.py -             標準入力を直して標準出力へ
  python3 boldfix.py --hook        Claude Code の PostToolUse 用。.md だけを黙って直し、常に終了コード 0

renderer.js の fixBold と同じ処理（テストケース tests/boldfix-cases.json を両方で回す）。
標準ライブラリだけで動く（フックの起動を軽くするため）。
"""
import json
import pathlib
import re
import sys
import unicodedata

# 補足として外に出せる丸カッコ類と、語の一部として扱う引用符類
PAREN = {"（": "）", "(": ")", "［": "］", "[": "]", "〔": "〕", "｛": "｝", "{": "}"}
QUOTE = {"「": "」", "『": "』", "【": "】", "“": "”", "‘": "’", "《": "》", "〈": "〉", "«": "»"}
OPEN = {**PAREN, **QUOTE}
CLOSE = {v: k for k, v in OPEN.items()}
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
STARS = re.compile(r"\*+")
MAX_BYTES = 2_000_000
KEEP = set("`$\\<>~_*|")
LINES = re.compile(r"[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+\Z")  # renderer.js と同じ区切り


def _ws(c):
    return c is None or c in "\t\n\f\r" or unicodedata.category(c) == "Zs"


def _punct(c):
    return c is not None and unicodedata.category(c)[0] in "PS"


def _letter(c):
    return not _ws(c) and not _punct(c)


def _left_flanking(prev, nxt):
    return not _ws(nxt) and (not _punct(nxt) or _ws(prev) or _punct(prev))


def _right_flanking(prev, nxt):
    return not _ws(prev) and (not _punct(prev) or _ws(nxt) or _punct(nxt))


def _match_close(s, i):
    o, c, d = s[i], OPEN[s[i]], 0
    for j in range(i, len(s)):
        if s[j] == o:
            d += 1
        elif s[j] == c:
            d -= 1
            if d == 0:
                return j
    return None


def _match_open(s, i):
    c, o, d = s[i], CLOSE[s[i]], 0
    for j in range(i, -1, -1):
        if s[j] == c:
            d += 1
        elif s[j] == o:
            d -= 1
            if d == 0:
                return j
    return None


def _plain(c):
    return _punct(c) and c not in OPEN and c not in CLOSE


def _strip_tail(inner):
    """末尾の記号を1まとまりだけ外へ出す。外に出た記号が閉じる ** の直後に来れば、** は閉じとして働く。"""
    c = inner[-1]
    if c in CLOSE:
        k = _match_open(inner, len(inner) - 1)
        if k == 0:
            return inner, ""  # 全体を囲むカッコ。外側で両端ごと外す
        cut = k if (k is not None and c in PAREN.values()) else len(inner) - 1
    else:
        cut = len(inner)
        while cut > 0 and _plain(inner[cut - 1]):
            cut -= 1
    while 0 < cut and _ws(inner[cut - 1]):
        cut -= 1
    return inner[:cut], inner[cut:]


def _strip_head(inner):
    c = inner[0]
    if c in OPEN:
        k = _match_close(inner, 0)
        if k == len(inner) - 1:
            return inner, ""
        cut = k + 1 if (k is not None and c in PAREN) else 1
    else:
        cut = 0
        while cut < len(inner) and _plain(inner[cut]):
            cut += 1
    while cut < len(inner) and _ws(inner[cut]):
        cut += 1
    return inner[cut:], inner[:cut]


def _fix_span(before, inner, after):
    """before**inner**after の1組。直せたら (head, inner, tail)、直さないなら None。"""
    p, f = (before[-1] if before else None), (after[0] if after else None)
    open_bad = inner and _punct(inner[0]) and _letter(p)
    close_bad = inner and _punct(inner[-1]) and _letter(f)
    if not (open_bad or close_bad):
        return None
    head = tail = ""
    new = inner
    if close_bad:
        new, tail = _strip_tail(new)
    if open_bad and new:
        new, head = _strip_head(new)
    if ((close_bad and not tail) or (open_bad and not head)) and new and new[0] in OPEN and _match_close(new, 0) == len(new) - 1:
        head, tail, new = head + new[0], new[-1] + tail, new[1:-1]
    if not new or _ws(new[0]) or _ws(new[-1]):
        return None
    moved = head + tail
    # コード・数式・リンク・HTML・エスケープの記号は動かすと壊れるので触らない
    if any(ch in KEEP for ch in moved) or new.endswith("\\") or (("](" in inner or "][" in inner) and any(ch in "[]()" for ch in moved)):
        return None
    # 英数字だけの文（a**(b)**c など）は数式やコードの可能性があるので触らない
    if all(ord(ch) < 128 for ch in moved + (p or "") + (f or "")):
        return None
    pb = (before + head)[-1] if before + head else None
    na = (tail + after)[0] if tail + after else None
    if not (_left_flanking(pb, new[0]) and _right_flanking(new[-1], na)):
        return None
    return head, new, tail


def _code_mask(line):
    """インラインコードの位置を True にした配列。"""
    mask = [False] * len(line)
    i = 0
    while i < len(line):
        if line[i] != "`":
            i += 1
            continue
        j = i
        while j < len(line) and line[j] == "`":
            j += 1
        n = j - i
        k = j
        while True:
            k = line.find("`" * n, k)
            if k < 0:
                break
            e = k
            while e < len(line) and line[e] == "`":
                e += 1
            if e - k == n:
                break
            k = e
        if k < 0:
            i = j
            continue
        for x in range(i, k + n):
            mask[x] = True
        i = k + n
    return mask


def fix_line(line):
    mask = _code_mask(line)
    runs = []
    for m in STARS.finditer(line):
        if mask[m.start()]:
            continue
        if len(m.group()) != 2 or (m.start() > 0 and line[m.start() - 1] == "\\"):
            return line  # *** や \** がある行は読み違えやすいので触らない
        runs.append(m.start())
    if not runs or len(runs) % 2:
        return line
    for a, b in reversed(list(zip(runs[0::2], runs[1::2]))):
        r = _fix_span(line[:a], line[a + 2:b], line[b + 2:])
        if r:
            head, inner, tail = r
            line = line[:a] + head + "**" + inner + "**" + tail + line[b + 2:]
    return line


def fix_markdown(text):
    """Markdown 全体を直す。フェンス内・インラインコード・先頭の front matter は触らない。"""
    if "**" not in text:
        return text
    lines = LINES.findall(text)
    out, fence, i = [], None, 0
    if lines and lines[0].rstrip("\r\n") == "---":
        for j in range(1, len(lines)):
            if lines[j].rstrip("\r\n") in ("---", "..."):
                out, i = lines[: j + 1], j + 1
                break
    for line in lines[i:]:
        body = line.rstrip("\r\n")
        eol = line[len(body):]
        m = FENCE.match(body)
        if fence:
            if m and m.group(1)[0] == fence[0] and len(m.group(1)) >= len(fence) and not body[m.end():].strip():
                fence = None
            out.append(line)
        elif m and not (m.group(1)[0] == "`" and "`" in body[m.end():]):
            fence = m.group(1)
            out.append(line)
        else:
            out.append(fix_line(body) + eol if "**" in body else line)
    return "".join(out)


def _fix_file(path):
    p = pathlib.Path(path)
    if p.stat().st_size > MAX_BYTES:
        return False
    with open(p, encoding="utf-8", newline="") as fh:
        text = fh.read()
    new = fix_markdown(text)
    if new == text:
        return False
    with open(p, "w", encoding="utf-8", newline="") as fh:
        fh.write(new)
    return True


def hook():
    """PostToolUse（Write / Edit / MultiEdit）。止めない・何も出さない・失敗しても 0。"""
    try:
        data = json.load(sys.stdin)
        ti = data.get("tool_input") or {}
        path = ti.get("file_path") or ""
        if not path.lower().endswith((".md", ".markdown")):
            return
        p = pathlib.Path(path)
        if not p.is_absolute():
            p = pathlib.Path(data.get("cwd") or ".") / p
        if p.is_file():
            _fix_file(p)
    except Exception:
        pass


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if argv[:1] == ["--hook"]:
        hook()
        return 0
    if argv == ["-"]:
        sys.stdout.write(fix_markdown(sys.stdin.read()))
        return 0
    check = argv[:1] == ["--check"]
    files = argv[1:] if check else argv
    if not files:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    bad = 0
    for f in files:
        if check:
            text = pathlib.Path(f).read_text(encoding="utf-8")
            if fix_markdown(text) != text:
                print(f)
                bad = 1
        elif _fix_file(f):
            print(f)
    return bad


if __name__ == "__main__":
    sys.exit(main())
