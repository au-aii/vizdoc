"""vendor/ と renderer.js のアイコンを、npm パッケージから作り直す。

  mkdir /tmp/npm && cd /tmp/npm && npm pack marked@12.0.2 dompurify@3.1.6 katex@0.16.11 chart.js@4.4.1 @tabler/icons@3.19.0
  for f in *.tgz; do mkdir -p "x-${f%.tgz}" && tar xzf "$f" -C "x-${f%.tgz}"; done
  python tools/build_vendor.py /tmp/npm

版を上げるときは VERSIONS と、上のコマンドの版をそろえる。
"""
import base64
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
VERSIONS = {"marked": "12.0.2", "dompurify": "3.1.6", "katex": "0.16.11", "chart.js": "4.4.1", "tabler-icons": "3.19.0"}
# renderer.js が使うアイコン（vizdoc.md の一覧 + レンダラー内部で使うもの）
ICONS = ("edit video microphone microphone-off external-link certificate trending-up calendar search key package "
         "database server cloud cpu code terminal api brain sparkles bolt target filter adjustments math-function "
         "chart-bar chart-line arrows-split arrows-join git-branch git-merge layers-intersect stack-2 box cube puzzle "
         "link plug lock shield-check user users message file-text photo eye clock refresh repeat check x "
         "alert-triangle info-circle bulb flag rocket settings tool world map building home book school scale "
         "list-check route point photo-off chevron-left chevron-right arrow-right").split()


def pkg(src, name):
    return src / f"x-{name}-{VERSIONS[name if name != 'tabler-icons' else 'tabler-icons']}" / "package"


def main(src):
    src = pathlib.Path(src)
    out = ROOT / "vendor"
    out.mkdir(exist_ok=True)
    files = {
        "marked.min.js": pkg(src, "marked") / "marked.min.js",
        "purify.min.js": pkg(src, "dompurify") / "dist/purify.min.js",
        "katex.min.js": pkg(src, "katex") / "dist/katex.min.js",
        "chart.umd.js": pkg(src, "chart.js") / "dist/chart.umd.js",
    }
    for name, p in files.items():
        (out / name).write_bytes(p.read_bytes())

    # KaTeX の CSS は woff2 だけを data URI で埋め込み、1ファイルで完結させる
    kdir = pkg(src, "katex") / "dist"
    css = (kdir / "katex.min.css").read_text(encoding="utf-8")

    def font(m):
        woff2 = re.search(r"url\((fonts/[^)]+\.woff2)\)", m.group(0))
        data = base64.b64encode((kdir / woff2.group(1)).read_bytes()).decode()
        return f'src:url(data:font/woff2;base64,{data}) format("woff2")'
    css = re.sub(r"src:url\(fonts/[^;}]+", font, css)
    (out / "katex.min.css").write_text(css, encoding="utf-8")

    lic = ["# 同梱ライブラリのライセンス\n"]
    for title, p in [(f"marked {VERSIONS['marked']}", pkg(src, "marked") / "LICENSE.md"),
                     (f"DOMPurify {VERSIONS['dompurify']}", pkg(src, "dompurify") / "LICENSE"),
                     (f"KaTeX {VERSIONS['katex']}（フォントは SIL OFL 1.1）", pkg(src, "katex") / "LICENSE"),
                     (f"Chart.js {VERSIONS['chart.js']}", pkg(src, "chart.js") / "LICENSE.md"),
                     (f"Tabler Icons {VERSIONS['tabler-icons']}（renderer.js に埋め込み）", pkg(src, "tabler-icons") / "LICENSE")]:
        lic.append(f"\n## {title}\n\n```\n{p.read_text(encoding='utf-8').strip()}\n```\n")
    (out / "LICENSES.md").write_text("".join(lic), encoding="utf-8")

    nodes = json.loads((pkg(src, "tabler-icons") / "tabler-nodes-outline.json").read_text(encoding="utf-8"))
    data = {}
    for n in ICONS:
        parts = []
        for tag, attrs in nodes[n]:
            parts.append("<" + tag + "".join(f' {k}="{v}"' for k, v in attrs.items()) + "/>")
        data[n] = "".join(parts)
    js = (ROOT / "renderer.js").read_text(encoding="utf-8")
    block = "/*ICONS*/const ICON_DATA=" + json.dumps(data, separators=(",", ":")) + ";/*END ICONS*/"
    js, n = re.subn(r"/\*ICONS\*/.*?/\*END ICONS\*/", lambda _: block, js, flags=re.S)
    if n != 1:
        sys.exit("renderer.js に /*ICONS*/ ... /*END ICONS*/ がない")
    (ROOT / "renderer.js").write_text(js, encoding="utf-8")
    print("ok:", ", ".join(sorted(p.name for p in out.iterdir())))


if __name__ == "__main__":
    main(sys.argv[1])
