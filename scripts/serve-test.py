"""Serve the build with the same extensionless page paths used by Pages."""
import os
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit


class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        local = Path(super().translate_path(path))
        if not local.exists() and not Path(urlsplit(path).path).suffix:
            html = local.with_suffix(".html")
            if html.is_file():
                return str(html)
        return str(local)


os.chdir("cloudflare-dist")
ThreadingHTTPServer(("127.0.0.1", 8080), Handler).serve_forever()
