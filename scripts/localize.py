import re
import sys
from html import escape, unescape
from pathlib import Path

output = Path(sys.argv[1])
origin = "https://prime8pixels.pages.dev"
af = output / "af"
af.mkdir(exist_ok=True)

def seo(page, path, language):
    canonical = origin + ("/af" if language == "af" else "") + path
    page = re.sub(r'(<link rel="canonical" href=")[^"]+', r'\g<1>' + canonical, page)
    page = re.sub(r'(property="og:url" content=")[^"]+', r'\g<1>' + canonical, page)
    return page.replace("</head>", f'''<link rel="alternate" hreflang="en-ZA" href="{origin + path}">
<link rel="alternate" hreflang="af-ZA" href="{origin + "/af" + path}">
<link rel="alternate" hreflang="x-default" href="{origin + path}">
</head>''')

index = (output / "index.html").read_text()
studio = (output / "studio.html").read_text()
index_af = (Path("site") / "index.af.html").read_text()
(output / "index.html").write_text(seo(index, "/", "en"))
(af / "index.html").write_text(seo(index_af, "/", "af"))

# Controls marked data-af contain a single text node, with no nested markup.
pattern = r'(<[a-z][a-z0-9-]*\b[^<>]*? data-af="([^"]+)"[^<>]*?)(>)([^<>]+)(</[a-z][a-z0-9-]*>)'
def translate(match):
    tag, translated, bracket, english, end = match.groups()
    return f'{tag} data-en="{escape(unescape(english), quote=True)}"{bracket}{translated}{end}'

studio_af = re.sub(pattern, translate, studio)
studio_af = (studio_af.replace('lang="en-ZA"', 'lang="af-ZA"', 1)
    .replace('lang="af">Afrikaans', 'lang="en">English')
    .replace('aria-label="Studio"', 'aria-label="Ateljee"')
    .replace('alt="prime8pixels neon monkey mascot"', 'alt="prime8pixels se neon-aapgelukbringer"')
    .replace('Infinity X Business Studio', 'Infinity X Besigheidsateljee')
    .replace('Build a website concept, test a brand palette and model business growth in the prime8pixels studio, built in Bethlehem for South African businesses.', 'Bou ’n webwerfkonsep, toets ’n handelspalet en modelleer groei in die prime8pixels-ateljee in Bethlehem.')
    .replace('Explore website concepts, brand design and growth scenarios in the prime8pixels studio.', 'Verken webwerfkonsepte, handelsmerkontwerp en groeiscenario’s in die prime8pixels-ateljee.'))
for asset in ("favicon.ico", "style.css", "studio.css", "studio.js", "i18n.js", "mascot.webp"):
    studio_af = studio_af.replace('"./' + asset + '"', '"/' + asset + '"')
studio_af = studio_af.replace('href="./#quote"', 'href="/af/#quote"').replace('href="./"', 'href="/af/"')
(output / "studio.html").write_text(seo(studio, "/studio", "en"))
(af / "studio.html").write_text(seo(studio_af, "/studio", "af"))

not_found = (output / "404.html").read_text()
(af / "404.html").write_text(not_found.replace('lang="en-ZA"', 'lang="af-ZA"')
    .replace('Page missing', 'Bladsy vermis').replace('PAGE', 'BLADSY').replace('MISSING.', 'VERMIS.')
    .replace('href="/"', 'href="/af/"').replace('BACK TO', 'TERUG NA'))
