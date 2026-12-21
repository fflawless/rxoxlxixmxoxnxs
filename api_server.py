import json
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlencode, urlparse
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent


def get_json(url, payload=None):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0",
    }
    if payload is not None:
        headers["Content-Type"] = "application/json"
        headers["Origin"] = "https://hexium.wtf"
        headers["Referer"] = "https://hexium.wtf/"
    request = Request(url, data=data, headers=headers)
    with urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


class ServerHandler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = unquote(urlparse(self.path).path)
        item_match = path.startswith("/api/item/") and path.endswith("/")
        if item_match:
            item_id = path[len("/api/item/"):-1]
            if not item_id.isdecimal():
                self.send_json(400, {"error": "Invalid item ID"})
                return
            try:
                details = get_json(
                    "https://hexium.wtf/apisite/catalog/v1/catalog/items/details",
                    {"items": [{"itemType": "Asset", "id": int(item_id)}]},
                )
                item = next(
                    (
                        record
                        for record in details.get("data", [])
                        if str(record.get("id")) == item_id
                    ),
                    None,
                )
                thumbnail_params = urlencode({
                    "assetIds": item_id,
                    "size": "420x420",
                    "format": "Png",
                    "isCircular": "false",
                })
                thumbnails = get_json(
                    "https://hexium.wtf/apisite/thumbnails/v1/assets?" +
                    thumbnail_params
                )
                thumbnail = next(
                    (
                        record
                        for record in thumbnails.get("data", [])
                        if str(record.get("targetId")) == item_id
                        and record.get("state") == "Completed"
                    ),
                    None,
                )
                if item and thumbnail:
                    item["thumbnailUrl"] = thumbnail.get("imageUrl")
                self.send_json(200, {"item": item})
            except Exception as error:
                self.send_json(502, {"error": str(error)})
            return

        relative = path.lstrip("/")
        if path == "/":
            relative = "index.html"
        file_path = (ROOT / relative).resolve()
        if ROOT not in file_path.parents and file_path != ROOT:
            self.send_json(403, {"error": "Forbidden"})
            return
        if file_path.is_dir():
            file_path = file_path / "index.html"
        if not file_path.is_file():
            self.send_response(404)
            self.end_headers()
            return
        content_type = mimetypes.guess_type(file_path.name)[0] or "application/octet-stream"
        content = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(content)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 3000), ServerHandler)
    print("Serving http://127.0.0.1:3000")
    server.serve_forever()
