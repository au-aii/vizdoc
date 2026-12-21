// node --test tests/  （jsdom は npm ci で入る）
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {JSDOM, VirtualConsole} from "jsdom";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = fs.readFileSync(path.join(ROOT, "renderer.js"), "utf8");
const core = (() => {const c = {URL}; vm.createContext(c); vm.runInContext(SRC, c); return c.VizDocCore})();

test("式: 計算できる", () => {
  assert.equal(core.compileExpr("exp(3/T)", ["T"])({T: 1}), Math.exp(3));
  assert.equal(core.compileExpr("-x^2+2**3")({x: 2}), 4);
  assert.equal(core.compileExpr("2^3^2")({}), 512);
});

test("式: コードは通さない", () => {
  for (const e of ["alert(1)", "x.constructor", "constructor", "__proto__", "x;1", "toString(1)", "hasOwnProperty(x)", "this", "globalThis", "x[0]", "`a`", "a=1", "1".repeat(400)])
    assert.throws(() => core.compileExpr(e, ["x"]), e);
});

test("URL: リンクは https だけ、画像は https と埋め込み画像だけ", () => {
  for (const u of ["javascript:alert(1)", " JAVASCRIPT:alert(1)", "http://a.com", "data:text/html,x", "//a.com", "vbscript:x", "https://"])
    assert.equal(core.linkUrl(u), "", u);
  assert.equal(core.linkUrl("https://a.com/x?y=1"), "https://a.com/x?y=1");
  assert.equal(core.imgUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
  assert.equal(core.imgUrl("data:text/html;base64,AAAA"), "");
  assert.equal(core.imgUrl("data:image/svg+xml,<svg onload=x>"), "");
  assert.equal(core.imgUrl("https://evil.com/a.png", ["wikimedia.org"]), "");
  assert.equal(core.imgUrl("https://upload.wikimedia.org/a.png", ["wikimedia.org"]), "https://upload.wikimedia.org/a.png");
});

test("JSON: 壊れた JSON は位置つきのエラー、JSONL は明示したときだけ", () => {
  const r = core.parseDocs('{"title":"x",\n "blocks":[1,]}');
  assert.equal(r.docs.length, 0);
  assert.equal(r.errors[0].line, 2);
  const jl = '{"title":"t"}\n{"type":"text","md":"a"}';
  assert.equal(core.parseDocs(jl).docs.length, 0);
  assert.equal(core.parseDocs(jl, "jsonl").docs[0].doc.blocks.length, 1);
  assert.match(core.parseDocs("[1]").errors[0].message, /オブジェクト/);
});

function renderPage(htmlFile) {
  const logs = [];
  const vc = new VirtualConsole();
  vc.on("error", (...a) => logs.push(a.join(" ")));
  vc.on("jsdomError", e => logs.push(String(e.message)));
  const dom = new JSDOM(fs.readFileSync(htmlFile, "utf8"), {runScripts: "dangerously", virtualConsole: vc, pretendToBeVisual: true,
    beforeParse(w) {w.matchMedia = () => ({matches: false, addListener() {}, removeListener() {}}); w.alert = () => {w.__pwned = "alert"}}});
  return new Promise(r => setTimeout(() => r({dom, w: dom.window, d: dom.window.document, logs}), 300));
}

function build(json) {
  const out = fs.mkdtempSync(path.join(fs.realpathSync("/tmp"), "vz-"));
  const py = process.env.PYTHON || "python3";
  return execFileSync(py, [path.join(ROOT, "vizdoc.py"), "render", json, "--out", out], {encoding: "utf8"}).trim();
}

test("DOM: 全ブロック見本が壊れずに出て、操作できる", async () => {
  const {w, d, logs} = await renderPage(build(path.join(ROOT, "samples/all-blocks.json")));
  assert.equal(d.querySelectorAll(".blk").length, 16);
  assert.equal(d.querySelectorAll(".broken").length, 0, logs.join("\n"));
  // ステップ: 最後まで進むと「次へ」が無効になり、フォーカスは「戻る」へ移る
  const st = d.querySelector(".stp"), next = st.querySelector('[data-d="1"]');
  next.focus(); next.click(); next.click();
  assert.equal(st.querySelector(".cnt").textContent, "3 / 3");
  assert.equal(d.activeElement, st.querySelector('[data-d="-1"]'));
  assert.deepEqual([...st.querySelectorAll('[role="tab"]')].map(t => t.getAttribute("aria-selected")), ["false", "false", "true"]);
  // 画像ダイアログ: 背景は inert、Esc で閉じて元のボタンへ戻る
  const gi = d.querySelector(".gal .gi"); gi.focus(); gi.click();
  assert.ok(d.querySelector(".vz-view"));
  assert.equal(d.getElementById("root").inert, true);
  w.dispatchEvent(new w.KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
  assert.equal(d.querySelector(".vz-view"), null);
  assert.equal(d.getElementById("root").inert, false);
  assert.equal(d.activeElement, gi);
  // スライダーで値が変わる
  const ex = d.querySelector(".ex"), before = ex.querySelector(".out").textContent, inp = ex.querySelector("input");
  inp.value = "5"; inp.dispatchEvent(new w.Event("input", {bubbles: true}));
  assert.notEqual(ex.querySelector(".out").textContent, before);
  // グラフの数値の代替表示
  assert.ok(d.querySelectorAll("details.alt table").length >= 3);
});

test("DOM: モデルが書いた HTML・スクリプトは動かない", async () => {
  const {w, d} = await renderPage(build(path.join(ROOT, "tests/fixtures/xss.json")));
  assert.equal(w.__pwned, undefined);
  assert.equal(d.querySelectorAll("script").length, 4); // docs + 設定 + ライブラリ + renderer だけ
  assert.equal(d.querySelector(".md img").getAttribute("onerror"), null);
  for (const a of d.querySelectorAll("#root a[href]")) assert.match(a.href, /^https:/);
  assert.equal(d.querySelectorAll("#root style, #root form, #root input, #root iframe, #root svg[onload]").length, 0);
  assert.match(d.title, /<\/script>/);
});

test("DOM: 壊れた JSON はエラー位置を表示する", async () => {
  const html = `<!DOCTYPE html><body><script id="docs" type="application/json">{"title":"x",\n"blocks":[,]}</script><script>${SRC}</script>`;
  const f = path.join(fs.mkdtempSync(path.join(fs.realpathSync("/tmp"), "vz-")), "p.html"); fs.writeFileSync(f, html);
  const {d} = await renderPage(f);
  const msg = d.querySelector(".broken").textContent;
  assert.match(msg, /JSON として読めない/);
  assert.match(msg, /2行/);
});

test("太字の端の全角記号: 描画前に記号を外へ出す", () => {
  const cases = JSON.parse(fs.readFileSync(path.join(ROOT, "tests", "fixtures", "boldfix-cases.json"), "utf8"));
  for (const c of cases) assert.equal(core.fixBold(c.in), c.out, c.name);
});
