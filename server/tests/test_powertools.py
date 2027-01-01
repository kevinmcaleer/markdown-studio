from __future__ import annotations

import json
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

from conftest import Client

from studio.powertools import PowerTools, fetch_json, parse_apps


def entry(app_id: str, url: str, **extra) -> dict:
    return {"id": app_id, "name": app_id.title(), "url": url, **extra}


def test_external_sites_are_allowed_and_marked():
    apps = parse_apps(
        {
            "apps": [
                entry("puddle", "https://puddle.kevspowertools.com/"),
                entry("noodleplanner", "https://noodleplanner.com/"),
                entry("filmcolab", "https://filmcolab.net/"),
            ]
        }
    )
    assert [(a.id, a.external) for a in apps] == [
        ("puddle", False),
        ("noodleplanner", True),
        ("filmcolab", True),
    ]


def test_other_hosts_and_plain_http_are_dropped():
    apps = parse_apps(
        {
            "apps": [
                entry("evil", "https://example.com/"),
                entry("lookalike", "https://notnoodleplanner.com/"),
                entry("http", "http://www.filmcolab.net/"),
            ]
        }
    )
    assert apps == []


def test_hidden_ids_are_left_out_of_fetched_and_bundled_lists():
    fetched = {
        "apps": [
            entry("puddle", "https://puddle.kevspowertools.com/"),
            entry("filmcolab", "https://www.filmcolab.net/"),
        ]
    }
    tools = PowerTools("https://x", fetch=lambda _: fetched, hide={"filmcolab"})
    assert [a.id for a in tools.apps()] == ["puddle"]
    bundled = PowerTools("", hide={"noodleplanner", "filmcolab"}).apps()
    assert bundled and not {"noodleplanner", "filmcolab"} & {a.id for a in bundled}


def test_bundled_list_includes_every_app(client):
    apps = {a["id"]: a for a in client.get("/api/powertools").json()["apps"]}
    assert apps["noodleplanner"]["external"] is True
    assert apps["filmcolab"]["external"] is True
    assert apps["mermaid-factory"]["external"] is False
    assert {"redworks", "tables"} <= apps.keys()


def test_powertools_hide_setting(app_factory):
    with Client(app_factory(POWERTOOLS_HIDE="noodleplanner, filmcolab")) as c:
        ids = {a["id"] for a in c.get("/api/powertools").json()["apps"]}
    assert "mermaid-factory" in ids
    assert not {"noodleplanner", "filmcolab"} & ids


def test_fetch_names_itself_since_cloudflare_refuses_urllibs_default():
    seen = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.headers["User-Agent"])
            self.send_response(200)
            self.end_headers()
            self.wfile.write(json.dumps({"apps": []}).encode())

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    Thread(target=server.handle_request, daemon=True).start()
    try:
        assert fetch_json(f"http://127.0.0.1:{server.server_port}/apps.json") == {"apps": []}
    finally:
        server.server_close()
    assert seen and "urllib" not in seen[0].lower()
