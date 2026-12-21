"""boldfix.py と renderer.js の fixBold を同じケースで確かめる（ケースのマスターは agents-config）。"""
import json
import pathlib
import random
import shutil
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import boldfix  # noqa: E402
import vizdoc  # noqa: E402

CASES = json.loads((ROOT / "tests" / "fixtures" / "boldfix-cases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("c", CASES, ids=[c["name"] for c in CASES])
def test_cases(c):
    got = boldfix.fix_markdown(c["in"])
    assert got == c["out"]
    assert boldfix.fix_markdown(got) == got


def test_hook_fixes_md_only(tmp_path):
    md, txt = tmp_path / "a.md", tmp_path / "a.txt"
    for p in (md, txt):
        p.write_text("**組合せ汎化（OOD）**の評価\n", encoding="utf-8")
    for p in (md, txt, tmp_path / "none.md"):
        r = subprocess.run([sys.executable, str(ROOT / "boldfix.py"), "--hook"], input=json.dumps({"tool_input": {"file_path": str(p)}}),
                           capture_output=True, text=True)
        assert (r.returncode, r.stdout, r.stderr) == (0, "", "")
    assert md.read_text(encoding="utf-8") == "**組合せ汎化**（OOD）の評価\n"
    assert txt.read_text(encoding="utf-8") == "**組合せ汎化（OOD）**の評価\n"


def test_check_warns_and_fixes(tmp_path):
    doc = {"title": "t", "blocks": [{"type": "text", "md": "**組合せ汎化（OOD）**の評価"}]}
    ps = [p for p in vizdoc.check(doc) if "太字" in p.message]
    assert len(ps) == 1 and ps[0].level == "warning" and ps[0].where == "blocks[0].md"
    f = tmp_path / "d.json"
    f.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
    subprocess.run([sys.executable, str(ROOT / "vizdoc.py"), "check", str(f), "--fix"], capture_output=True, check=True)
    assert json.loads(f.read_text(encoding="utf-8"))["blocks"][0]["md"] == "**組合せ汎化**（OOD）の評価"


def test_python_and_js_agree_and_marked_renders_bold():
    if not shutil.which("node"):
        pytest.skip("node がない")
    rnd = random.Random(7)
    parts = ["**", "**", "**", "（", "）", "「", "」", "(", ")", "。", "、", "！", "※", "の", "重要", "OOD", "a", " ", "`", "*", "\\", "\n", "\r\n", "```\n"]
    fuzz = ["".join(rnd.choice(parts) for _ in range(rnd.randint(2, 14))) for _ in range(3000)]
    inputs = [c["in"] for c in CASES] + [c["out"] for c in CASES] + fuzz
    js = ("const vm=require('vm'),fs=require('fs');const load=f=>{const c={URL};vm.createContext(c);vm.runInContext(fs.readFileSync(f,'utf8'),c);return c};"
          "const core=load(process.argv[1]).VizDocCore,mk=load(process.argv[2]).marked;const ins=JSON.parse(fs.readFileSync(0,'utf8'));"
          "console.log(JSON.stringify({fixed:ins.map(core.fixBold),html:ins.map(s=>mk.parse(s))}))")
    r = subprocess.run(["node", "-e", js, str(ROOT / "renderer.js"), str(ROOT / "vendor" / "marked.min.js")],
                       input=json.dumps(inputs), capture_output=True, text=True, check=True)
    res = json.loads(r.stdout)
    for s, got in zip(inputs, res["fixed"]):
        assert got == boldfix.fix_markdown(s), s
    n = len(CASES)
    for i, c in enumerate(CASES):
        if c["in"] != c["out"] and "\n" not in c["in"]:
            assert res["html"][n + i].count("<strong>") > res["html"][i].count("<strong>"), c["name"]
            assert "**" not in res["html"][n + i], c["name"]
