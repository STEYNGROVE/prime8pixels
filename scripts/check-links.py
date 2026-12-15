import sys
from html.parser import HTMLParser
from pathlib import Path
from re import findall
from urllib.parse import unquote, urljoin, urlsplit

output = Path(sys.argv[1])
base = "https://prime8pixels.pages.dev/"
expected = {
    "index.html", "i18n.js", "opportunity.js", "opportunity-model.mjs", "studio.html", "style.css", "studio.css", "app.js", "pricing.mjs", "studio.js",
    "prime8pixels-share.jpg", "mascot.webp", "404.html", "_headers", "favicon.ico",
    "modules.html", "demos.html", "demos.mjs", "demos-page.js", "factory.html", "factory.js", "factory-model.mjs", "command.html", "command.js", "website-vault.js", "business-fact-editor.js", "service-admin.js", "website-package.css", "regions.html",
    "launch.css", "pwa.js", "sw.js", "manifest.webmanifest", "app-icon-192.png", "app-icon-512.png",
    "robots.txt", "sitemap.xml", "_routes.json", "owner-browser.js", "owner-login.js", "webauthn.js",
}
assert {path.name for path in output.iterdir()} == expected | {"af", "google5d8c510e9d1c9000.html"}


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids = set()
        self.urls = []
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if "id" in values:
            assert values["id"] not in self.ids, f"Duplicate ID {values['id']}"
            self.ids.add(values["id"])
        for name in ("href", "src"):
            if values.get(name):
                self.urls.append(values[name])
        if values.get("property", "").startswith("og:") and values.get("content", "").startswith(base):
            self.urls.append(values["content"])


pages = {str(path.relative_to(output)): Page(path) for path in output.rglob("*.html")}
for name, page in pages.items():
    origin = base if name == "index.html" else urljoin(base, name)
    for url in page.urls:
        resolved = urlsplit(urljoin(origin, url))
        if resolved.scheme == "mailto":
            assert resolved.path == "prim8pixels777@gmail.com"
            continue
        assert resolved.scheme == "https", f"Unexpected URL {url}"
        if resolved.netloc != urlsplit(base).netloc:
            continue
        path = unquote(resolved.path.lstrip("/")) or "index.html"
        if path.endswith("/"):
            path += "index.html"
        if path.removeprefix("af/") in {"studio", "factory", "regions", "command", "modules", "demos"}:
            path += ".html"
        assert (output / path).is_file(), f"Missing file for {url} in {name}"
        if resolved.fragment:
            assert unquote(resolved.fragment) in pages[path].ids, f"Missing anchor {url} in {name}"
for path in output.glob("*.css"):
    for url in findall(r"""url\(\s*['"]?([^'"\s)]+)""", path.read_text()):
        assert url.startswith("https://") or (output / url).is_file(), f"Missing CSS asset {url}"
print("Pages paths, assets, anchors and artifact contents passed")
