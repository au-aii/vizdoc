"""Chromium で単体 HTML を開き、壊れたブロック・コンソールエラー・CSP 違反がないことを確かめる。
CI（VIZDOC_BROWSER=1）で回す。手元では playwright とブラウザがなければ飛ばす。"""
import os
import pathlib
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
pw = pytest.importorskip("playwright.sync_api")
if not os.environ.get("VIZDOC_BROWSER"):
    pytest.skip("VIZDOC_BROWSER=1 のときだけ回す", allow_module_level=True)


def render(path, out):
    r = subprocess.run([sys.executable, str(ROOT / "vizdoc.py"), "render", str(path), "--out", str(out)], capture_output=True, text=True, check=True)
    return pathlib.Path(r.stdout.strip())


@pytest.mark.parametrize("scheme", ["light", "dark"])
@pytest.mark.parametrize("width", [390, 1200])
def test_all_blocks(tmp_path, width, scheme):
    page_path = render(ROOT / "samples/all-blocks.json", tmp_path)
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": width, "height": 900}, color_scheme=scheme)
        msgs = []
        page.on("console", lambda m: msgs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: msgs.append(f"pageerror: {e}"))
        page.goto(page_path.as_uri())
        page.wait_for_timeout(800)
        assert page.locator(".blk").count() == 16
        assert page.locator(".broken").count() == 0
        assert page.locator("canvas").count() == 1 and page.locator(".katex").count() > 3
        # スマホ幅ではカードもペインも1列、横にはみ出さない
        if width < 640:
            cols = page.evaluate("getComputedStyle(document.querySelector('.cards')).gridTemplateColumns.split(' ').length")
            assert cols == 1
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")
        # キーボード: タブを矢印で切り替え、選択状態とフォーカスが付いてくる
        tab = page.locator('.stp [role="tab"]').first
        tab.focus()
        page.keyboard.press("ArrowRight")
        assert page.evaluate("document.activeElement.getAttribute('aria-selected')") == "true"
        assert page.evaluate("document.activeElement.textContent") == "修正"
        page.screenshot(path=str(tmp_path / f"all-{width}-{scheme}.png"), full_page=True)
        b.close()
    assert not [m for m in msgs if "Content Security Policy" in m or "pageerror" in m or m.startswith("error")], msgs


def test_xss_fixture_does_not_run(tmp_path):
    page_path = render(ROOT / "tests/fixtures/xss.json", tmp_path)
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page()
        dialogs = []
        page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
        page.goto(page_path.as_uri())
        page.wait_for_timeout(500)
        assert page.evaluate("window.__pwned") is None
        assert not dialogs
        b.close()


def test_two_panes_stack_on_mobile(tmp_path):
    out = tmp_path
    r = subprocess.run([sys.executable, str(ROOT / "vizdoc.py"), "render", str(ROOT / "samples/rag.claude.json"), str(ROOT / "samples/rag.gemini.json"), "--out", str(out)],
                       capture_output=True, text=True, check=True)
    with pw.sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page(viewport={"width": 390, "height": 900})
        page.goto(pathlib.Path(r.stdout.strip()).as_uri())
        page.wait_for_timeout(300)
        assert page.evaluate("getComputedStyle(document.getElementById('root')).gridTemplateColumns.split(' ').length") == 1
        page.set_viewport_size({"width": 1400, "height": 900})
        assert page.evaluate("getComputedStyle(document.getElementById('root')).gridTemplateColumns.split(' ').length") == 2
        b.close()
