#!/usr/bin/env python
"""Convert the Siderale Drive Markdown manual to a print-ready HTML file."""
import sys
import markdown

input_md, output_html, lang, version, logo = sys.argv[1:6]
text = open(input_md, encoding="utf-8").read()

html_body = markdown.markdown(
    text,
    extensions=["extra", "tables", "fenced_code", "toc", "sane_lists", "nl2br"],
    extension_configs={"toc": {"permalink": False}},
)

it = lang == "it"
cover = {
    "it": {
        "title": "Manuale dell'utente",
        "subtitle": "Siderale Drive — il tuo spazio privato tra le stelle",
        "tagline": "Guida passo per passo per Windows 10 e Windows 11",
        "disclaimer": "Siderale Drive usa l'API di Telegram ed è un progetto indipendente, "
                      "non affiliato a Telegram. Uso personale e moderato: leggi le avvertenze.",
        "version": "Versione",
        "toc": "Indice",
    },
    "en": {
        "title": "User manual",
        "subtitle": "Siderale Drive — your private space among the stars",
        "tagline": "Step-by-step guide for Windows 10 and Windows 11",
        "disclaimer": "Siderale Drive uses the Telegram API and is an independent project, "
                      "not affiliated with Telegram. Personal, moderate use only: read the warnings.",
        "version": "Version",
        "toc": "Contents",
    },
}[lang]

html = f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<title>{cover['title']} — Siderale Drive</title>
<style>
  @page {{ size: A4; margin: 18mm 16mm 18mm 16mm; }}
  * {{ box-sizing: border-box; }}
  body {{ font-family: "Segoe UI", "Segoe UI Variable Text", Arial, sans-serif; color: #14202f;
         font-size: 11.2pt; line-height: 1.55; margin: 0; }}
  .cover {{ height: 245mm; display: flex; flex-direction: column; justify-content: space-between;
            page-break-after: always; background: linear-gradient(150deg, #070b14 0%, #0e1a2e 55%, #122441 100%);
            color: #f2f7ff; border-radius: 6mm; padding: 18mm 16mm; }}
  .cover img {{ width: 34mm; height: 34mm; }}
  .cover h1 {{ font-size: 34pt; line-height: 1.1; margin: 8mm 0 3mm; letter-spacing: -0.5pt;
              color: #f2f7ff !important; border: 0; }}
  .cover .sub {{ font-size: 15pt; color: #b8ecff; margin: 0 0 6mm; }}
  .cover .tag {{ font-size: 12pt; color: #b6c6dd; }}
  .cover .meta {{ font-size: 10pt; color: #8ea2be; border-top: 1px solid rgba(127,211,255,.25); padding-top: 5mm; }}
  .cover .disc {{ font-size: 8.6pt; color: #8ea2be; margin-top: 4mm; }}
  h1 {{ font-size: 20pt; color: #0b1a2b; border-bottom: 1.5pt solid #7fd3ff; padding-bottom: 2mm;
        margin-top: 9mm; page-break-after: avoid; }}
  h2 {{ font-size: 15pt; color: #0e2c47; margin-top: 8mm; page-break-after: avoid; }}
  h3 {{ font-size: 12.4pt; color: #124066; margin-top: 6mm; page-break-after: avoid; }}
  h4 {{ font-size: 11.4pt; color: #124066; margin-top: 5mm; page-break-after: avoid; }}
  p, li {{ font-size: 11.2pt; }}
  a {{ color: #0a6aa8; text-decoration: none; }}
  code {{ font-family: "Cascadia Mono", Consolas, monospace; font-size: 9.8pt;
          background: #eef4fa; border: 1px solid #d8e4ef; border-radius: 2mm; padding: 0.5mm 1.6mm; }}
  pre {{ background: #0b1220; color: #eaf6ff; padding: 4mm; border-radius: 3mm; overflow: hidden;
         font-size: 9.2pt; line-height: 1.4; page-break-inside: avoid; }}
  pre code {{ background: transparent; border: 0; color: inherit; padding: 0; }}
  table {{ border-collapse: collapse; width: 100%; margin: 4mm 0; font-size: 10pt; page-break-inside: avoid; }}
  th {{ background: #0e1a2e; color: #f2f7ff; text-align: left; padding: 2.6mm 3mm; }}
  td {{ border-bottom: 1px solid #dbe6f0; padding: 2.4mm 3mm; vertical-align: top; }}
  tr:nth-child(even) td {{ background: #f6f9fc; }}
  blockquote {{ margin: 4mm 0; padding: 3mm 4mm; background: #f2f8ff; border-left: 1.4mm solid #4aa8ff;
                color: #24425f; border-radius: 0 2mm 2mm 0; page-break-inside: avoid; }}
  img {{ max-width: 100%; border: 1px solid #cddceb; border-radius: 2.5mm; margin: 3mm 0;
          page-break-inside: avoid; }}
  hr {{ border: 0; border-top: 1px solid #d8e4ef; margin: 7mm 0; }}
  ul, ol {{ padding-left: 6mm; }}
  h1 + p, h2 + p {{ page-break-before: avoid; }}
  .toc {{ background: #f4f8fc; border: 1px solid #d8e4ef; border-radius: 3mm; padding: 4mm 6mm; }}
</style>
</head>
<body>
<a name="top"></a>
<div class="cover">
  <div>
    <img src="file:///{logo}" alt="Siderale Drive">
    <h1>{cover['title']}</h1>
    <p class="sub">{cover['subtitle']}</p>
    <p class="tag">{cover['tagline']}</p>
  </div>
  <div class="meta">
    {cover['version']} {version} — Windows 10/11 64 bit<br>
    {cover['disclaimer']}
  </div>
</div>
{html_body}
</body>
</html>
"""

open(output_html, "w", encoding="utf-8").write(html)
print(f"wrote {output_html}")
