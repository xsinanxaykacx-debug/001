# -*- coding: utf-8 -*-
"""FIRO yerel web sunucusu + Maçkolik CORS proxy.
Çalıştır: python proxy.py (veya derlendikten sonra firo-proxy.exe)
Adres: http://localhost:8000/oran.html
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from urllib.error import HTTPError, URLError
from pathlib import Path
import json
import os
import sys
import threading
import urllib.request
import webbrowser

HOST = "127.0.0.1"
PORT = 8000
ALLOWED_HOSTS = {
    "arsiv.mackolik.com",
    "www.mackolik.com",
    "mackolik.com",
    "vd.mackolik.com",
    "sportsbookv2.iddaa.com",
    "statisticsv2.iddaa.com"
}

SCRIPT_DIR = Path(__file__).resolve().parent
if Path(sys.executable).name.lower() == "firo-proxy.exe":
    BASE_DIR = Path(sys.executable).resolve().parent
elif (SCRIPT_DIR / "dist" / "oran.html").exists():
    BASE_DIR = SCRIPT_DIR / "dist"
else:
    BASE_DIR = SCRIPT_DIR


class FiroHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(BASE_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/proxy":
            self.handle_proxy(parsed.query)
            return
        if parsed.path == "/iddaa-api":
            self.handle_iddaa_proxy(parsed.query)
            return
        if parsed.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def handle_iddaa_proxy(self, query):
        params = parse_qs(query)
        path = params.get("path", [""])[0].strip()
        if not path.startswith(("/sportsbook/", "/statistics/", "/live-results")):
            self.send_json_error(403, "İzin verilmeyen İddaa API yolu.")
            return
        target = "https://sportsbookv2.iddaa.com" + path if path.startswith("/sportsbook/") else "https://statisticsv2.iddaa.com" + path
        request = urllib.request.Request(target, headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36",
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
            "Referer": "https://www.iddaa.com/",
            "Platform": "web",
        })
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                body = response.read()
                content_type = response.headers.get("Content-Type", "application/json; charset=utf-8")
                self.send_response(response.status)
                self.send_header("Content-Type", content_type)
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except HTTPError as exc:
            self.send_json_error(exc.code, f"İddaa API HTTP {exc.code}: {exc.reason}")
        except (URLError, TimeoutError, OSError) as exc:
            self.send_json_error(502, f"İddaa bağlantı hatası: {exc}")
        except Exception as exc:
            self.send_json_error(500, f"İddaa proxy hatası: {exc}")
    def handle_proxy(self, query):
        params = parse_qs(query)
        target = params.get("url", [""])[0].strip()
        if not target:
            self.send_json_error(400, "URL parametresi eksik.")
            return

        parsed = urlparse(target)
        if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
            self.send_json_error(403, "Yalnızca Maçkolik HTTPS adreslerine izin verilir.")
            return

        request = urllib.request.Request(target, headers={
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/131.0.0.0 Safari/537.36"
            ),
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
            "Referer": "https://www.mackolik.com/",
        })
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                body = response.read()
                content_type = response.headers.get("Content-Type", "text/html; charset=utf-8")
                self.send_response(response.status)
                self.send_header("Content-Type", content_type)
                self.send_header("Cache-Control", "no-store")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        except HTTPError as exc:
            message = f"Maçkolik HTTP {exc.code}: {exc.reason}"
            self.send_json_error(exc.code, message)
        except (URLError, TimeoutError, OSError) as exc:
            self.send_json_error(502, f"Maçkolik bağlantı hatası: {exc}")
        except Exception as exc:
            self.send_json_error(500, f"Proxy hatası: {exc}")

    def send_json_error(self, status, message):
        body = json.dumps({"error": message}, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        print("[%s] %s" % (self.log_date_time_string(), fmt % args))


def tarayiciyi_ac(url, gecikme=0.8):
    def _ac():
        try:
            webbrowser.open(url)
        except Exception as exc:
            print(f"Tarayıcı otomatik açılamadı: {exc}")

    zamanlayici = threading.Timer(gecikme, _ac)
    zamanlayici.daemon = True
    zamanlayici.start()


if __name__ == "__main__":
    os.chdir(BASE_DIR)
    server = ThreadingHTTPServer((HOST, PORT), FiroHandler)
    adres = f"http://localhost:{PORT}/oran.html"
    print(f"Çalışma dizini: {BASE_DIR}")
    print(f"FIRO hazır: {adres}")
    print("İddaa API proxy: /iddaa-api?path=...")
    print("Maçkolik proxy (eski arşiv bağlantısı): /proxy?url=...")
    print("Durdurmak için Ctrl+C")
    tarayiciyi_ac(adres)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nFIRO kapatıldı.")
    finally:
        server.server_close()