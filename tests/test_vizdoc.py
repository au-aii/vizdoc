import json
import math
import pathlib
import re
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import vizdoc  # noqa: E402

SAMPLES = sorted((ROOT / "samples").glob("*.json"))


def run_cli(*args):
    return subprocess.run([sys.executable, str(ROOT / "vizdoc.py"), *map(str, args)], capture_output=True, text=True)


# ---- 式
@pytest.mark.parametrize("expr,env,want", [
    ("exp(3/T)", {"T": 1}, math.exp(3)),
    ("-x^2 + 2**3", {"x": 2}, 4),
    ("2^-1", {}, 0.5),
    ("max(1, 2, 3) * PI", {}, 3 * math.pi),
    ("(1+2)*3-4/2", {}, 7),
    ("log(E)", {}, 1),
    ("2^3^2", {}, 512),
    (".5e1", {}, 5),
])
def test_expr_values(expr, env, want):
    names = list(env) or ["x"]
    assert vizdoc.compile_expr(expr, names)(env) == pytest.approx(want)


@pytest.mark.parametrize("expr", ["alert(1)", "x.constructor", "constructor", "__proto__", "x;1", "toString(1)",
                                  "exp", "1+", "(1", "max()", "x y", "'a'", "x[0]", "a=1", "1" * 400, "(" * 50 + "1" + ")" * 50])
def test_expr_rejects(expr):
    with pytest.raises(vizdoc.ExprError):
        vizdoc.compile_expr(expr, ["x"])


def test_expr_domain_errors_are_nan():
    assert math.isnan(vizdoc.compile_expr("log(-1)")({"x": 0}))
    assert math.isnan(vizdoc.compile_expr("sqrt(x)")({"x": -1}))


# ---- サンプルと check
@pytest.mark.parametrize("path", SAMPLES, ids=lambda p: p.name)
def test_samples_have_no_errors(path):
    doc = json.loads(path.read_text(encoding="utf-8"))
    assert vizdoc.errors(vizdoc.check(doc)) == []


def test_all_blocks_sample_covers_every_type():
    doc = json.loads((ROOT / "samples/all-blocks.json").read_text(encoding="utf-8"))
    assert {b["type"] for b in doc["blocks"]} == set(vizdoc.BLOCK_TYPES)
    assert len(vizdoc.BLOCK_TYPES) == 16


def wheres(doc):
    return {(p.level, p.where) for p in vizdoc.check(doc)}


def test_check_reports_location_and_fix():
    doc = {"title": "t", "blocks": [
        {"type": "text", "md": "a"},
        {"type": "image", "url": "https://a.com/x.png", "query": "q"},
        {"type": "cards", "items": [{"title": "x", "link": "javascript:alert(1)"}, {"title": "y", "foo": 1}]},
        {"type": "compare", "columns": ["a", "b", "c"], "rows": [{"label": "r", "values": ["1"]}], "highlight": 1},
        {"type": "explore", "params": [{"name": "T", "min": 1, "max": 0}], "bars": {"items": [{"label": "a", "expr": "exp(3/Q)"}]}},
        {"type": "plot", "fns": [{"fn": "alert(x)"}], "domain": [2, 1]},
        {"type": "nope"},
    ]}
    ps = vizdoc.check(doc)
    got = {p.where for p in vizdoc.errors(ps)}
    for w in ["blocks[1]", "blocks[2].items[0].link", "blocks[2].items[1]", "blocks[3].rows[0].values",
              "blocks[4].params[0]", "blocks[4].bars.items[0].expr", "blocks[5].domain", "blocks[5].fns[0].fn", "blocks[6]"]:
        assert w in got, w
    assert all(p.fix for p in vizdoc.errors(ps))


def test_image_sources_are_exclusive():
    ok = {"title": "t", "blocks": [{"type": "text", "md": "a"}, {"type": "image", "query": "cat"}]}
    assert not vizdoc.errors(vizdoc.check(ok))
    both = {"title": "t", "blocks": [{"type": "text", "md": "a"}, {"type": "image", "query": "cat", "file": "a.png"}]}
    assert ("error", "blocks[1]") in wheres(both)
    gal = {"title": "t", "blocks": [{"type": "text", "md": "a"}, {"type": "gallery", "items": [{"url": "https://a/x.png", "file": "a.png"}]}]}
    assert vizdoc.errors(vizdoc.check(gal))


def test_explore_plot_is_validated():
    doc = {"title": "t", "blocks": [{"type": "text", "md": "a"}, {"type": "explore", "params": [{"name": "k", "min": 0, "max": 1}],
                                                               "plot": {"fns": [{"fn": "k*x"}], "bogus": 1}}]}
    assert ("error", "blocks[1].plot") in wheres(doc)
    doc["blocks"][1]["plot"] = {"fns": [{"fn": "k*x + z"}]}
    assert ("error", "blocks[1].plot.fns[0].fn") in wheres(doc)
    doc["blocks"][1]["plot"] = {"fns": [{"fn": "k*x"}]}
    assert not vizdoc.errors(vizdoc.check(doc))


def test_links_must_be_https():
    doc = {"title": "t", "blocks": [{"type": "text", "md": "a"}], "sources": [{"title": "s", "url": "http://a.com"}]}
    assert ("error", "sources[0].url") in wheres(doc)


def test_cross_field_counts():
    doc = {"title": "t", "blocks": [{"type": "text", "md": "a"},
                                    {"type": "chart", "kind": "line", "labels": ["a", "b"], "series": [{"name": "s", "data": [1]}]}]}
    assert ("error", "blocks[1].series[0].data") in wheres(doc)


# ---- 読み込み（JSONL は明示したときだけ）
def test_broken_json_is_an_error_with_position():
    with pytest.raises(vizdoc.LoadError) as e:
        vizdoc.load_json('{"title": "x",\n "blocks": [1,]}', "a.json")
    p = e.value.problems[0]
    assert p.level == "error" and "2行" in p.where and ", を消す" in p.fix


def test_jsonl_only_when_explicit(tmp_path):
    f = tmp_path / "doc.json"
    f.write_text('{"title":"t"}\n{"type":"text","md":"a"}\n', encoding="utf-8")
    with pytest.raises(vizdoc.LoadError):
        vizdoc.load_path(f)
    doc, _ = vizdoc.load_path(f, jsonl=True)
    assert doc["blocks"] == [{"type": "text", "md": "a"}]
    g = tmp_path / "doc.jsonl"
    g.write_text('{"title":"t"}\n{"type":"text","md":"a"}\n{"type":"cards",\n', encoding="utf-8")
    with pytest.raises(vizdoc.LoadError):  # 書きかけの行も黙って捨てない
        vizdoc.load_path(g)


def test_check_cli_exit_codes(tmp_path):
    assert run_cli("check", ROOT / "samples/rag.claude.json").returncode == 0
    bad = tmp_path / "bad.json"
    bad.write_text('{"title":"t","blocks":[{"type":"nope"}]}', encoding="utf-8")
    r = run_cli("check", bad, "--format", "json")
    assert r.returncode == 1
    report = json.loads(r.stdout)
    assert report[0]["ok"] is False and report[0]["problems"][0]["where"] == "blocks[0]"


def test_check_html_page(tmp_path):
    doc = json.dumps({"title": "t", "blocks": [{"type": "text", "md": "a"}]})
    good = ('<!DOCTYPE html><html><body><script id="docs" type="application/json">' + doc +
            '</script><script src="https://cdn.jsdelivr.net/gh/au-aii/vizdoc@0123abc/renderer.js"></script></body></html>')
    (tmp_path / "ok.html").write_text(good, encoding="utf-8")
    assert run_cli("check", tmp_path / "ok.html").returncode == 0
    bad = good.replace("</body>", "<script>alert(1)</script></body>")
    (tmp_path / "bad.html").write_text(bad, encoding="utf-8")
    assert run_cli("check", tmp_path / "bad.html").returncode == 1


# ---- HTML 出力
def test_render_escapes_title_and_json(tmp_path):
    doc = json.loads((ROOT / "tests/fixtures/xss.json").read_text(encoding="utf-8"))
    page = vizdoc.build_html([{"label": "", "doc": doc}], doc["title"])
    head = page.split("<body>")[0]
    assert "<script>window.__pwned" not in head and "&lt;/script&gt;" in head
    body = page.split('<script id="docs" type="application/json">', 1)[1].split("</script>", 1)[0]
    assert "<" not in body and "__pwned=1" in body
    assert "Content-Security-Policy" in page and "unsafe-eval" not in page and "'unsafe-inline'" not in page.split("script-src")[1].split(";")[0]
    # 置換は1回だけ（タイトル中の __DOCS__ が JSON に化けない）
    assert page.count("__DOCS__") >= 1 and page.count('<script id="docs"') == 1


def test_render_csp_hashes_match_scripts():
    import base64
    import hashlib
    page = vizdoc.build_html([{"label": "", "doc": {"title": "t", "blocks": []}}], "t")
    csp = re.search(r'Content-Security-Policy" content="([^"]+)"', page).group(1)
    hashes = set(re.findall(r"sha256-([A-Za-z0-9+/=]+)", csp))
    scripts = re.findall(r"<script>(.*?)</script>", page, re.S)
    assert len(scripts) == 3
    for s in scripts:
        assert base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() in hashes


def test_render_refuses_on_error(tmp_path):
    bad = tmp_path / "bad.json"
    bad.write_text('{"title":"t","blocks":[{"type":"nope"}]}', encoding="utf-8")
    r = run_cli("render", bad, "--out", tmp_path / "out")
    assert r.returncode == 1 and not (tmp_path / "out").exists()


def test_render_all_blocks(tmp_path):
    r = run_cli("render", ROOT / "samples/all-blocks.json", "--out", tmp_path)
    assert r.returncode == 0, r.stderr
    page = pathlib.Path(r.stdout.strip()).read_text(encoding="utf-8")
    assert "data:image/png;base64," in page and "img/scene-1.png" not in page


# ---- ローカル画像
def test_images_stay_inside_folder(tmp_path):
    (tmp_path / "d").mkdir()
    (tmp_path / "secret.png").write_bytes((ROOT / "samples/img/logo.png").read_bytes())
    for rel in ["../secret.png", "/etc/passwd", "C:/x.png"]:
        with pytest.raises(vizdoc.AssetError):
            vizdoc.inline_assets({"blocks": [{"type": "image", "file": rel}]}, tmp_path / "d")


def test_images_type_and_size(tmp_path):
    (tmp_path / "fake.png").write_text("<html>")
    with pytest.raises(vizdoc.AssetError):
        vizdoc.inline_assets({"blocks": [{"type": "image", "file": "fake.png"}]}, tmp_path)
    (tmp_path / "a.txt").write_text("x")
    with pytest.raises(vizdoc.AssetError):
        vizdoc.inline_assets({"blocks": [{"type": "image", "file": "a.txt"}]}, tmp_path)
    big = tmp_path / "big.png"
    big.write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * (vizdoc.MAX_IMAGE + 1))
    with pytest.raises(vizdoc.AssetError):
        vizdoc.inline_assets({"blocks": [{"type": "image", "file": "big.png"}]}, tmp_path)


def test_logo_symlink_outside_is_refused(tmp_path):
    (tmp_path / "d").mkdir()
    (tmp_path / "out.png").write_bytes((ROOT / "samples/img/logo.png").read_bytes())
    (tmp_path / "d" / "link.png").symlink_to(tmp_path / "out.png")
    with pytest.raises(vizdoc.AssetError):
        vizdoc.inline_assets({"blocks": [{"type": "entity", "title": "e", "logo": "link.png"}]}, tmp_path / "d")


# ---- ドキュメントの例がそのまま通る
def test_contract_example_is_valid():
    text = (ROOT / "vizdoc.md").read_text(encoding="utf-8")
    m = re.search(r"<!-- example -->\s*```json\n(.*?)```", text, re.S)
    assert m, "vizdoc.md に完全な例がない"
    doc = json.loads(m.group(1))
    assert vizdoc.errors(vizdoc.check(doc)) == []


def test_contract_block_limits_match_schema():
    text = (ROOT / "vizdoc.md").read_text(encoding="utf-8")
    assert f"{vizdoc.SCHEMA['properties']['blocks']['maxItems']}個まで" in text
    lo, hi = vizdoc.RECOMMENDED_BLOCKS
    assert f"{lo}〜{hi}個" in text


def test_renderer_has_no_eval():
    js = (ROOT / "renderer.js").read_text(encoding="utf-8")
    assert "new Function" not in js and "eval(" not in js


def test_python_and_js_expr_agree():
    import shutil
    if not shutil.which("node"):
        pytest.skip("node がない")
    exprs = ["exp(3/T)", "-x^2+2**3", "max(1,2,3)*PI", "log10(1000)", "pow(2,10)", "tanh(1)-sin(PI/2)", "abs(-3)/sqrt(9)"]
    js = ("const vm=require('vm'),fs=require('fs');const c={URL};vm.createContext(c);vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),c);"
          "const E=JSON.parse(process.argv[2]);console.log(JSON.stringify(E.map(e=>c.VizDocCore.compileExpr(e,['x','T'])({x:2,T:0.5}))))")
    out = subprocess.run(["node", "-e", js, str(ROOT / "renderer.js"), json.dumps(exprs)], capture_output=True, text=True, check=True)
    for e, v in zip(exprs, json.loads(out.stdout)):
        assert vizdoc.compile_expr(e, ["x", "T"])({"x": 2, "T": 0.5}) == pytest.approx(v), e
