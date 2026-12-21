import json
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parent
API_REGISTRY_PATH = ROOT / "apis.json"
OUTPUT_PATH = ROOT / "data" / "limited_items.json"
BUNDLE_PATH = ROOT / "data" / "limited_items.js"
ITEM_ROUTES_PATH = ROOT / "item"
REQUEST_TIMEOUT_SECONDS = 30
REQUEST_DELAY_SECONDS = 0.15
MAX_RATE_LIMIT_RETRIES = 3


def get_json(url, payload=None):
    headers = {
        "Accept": "application/json",
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/131.0.0.0 Safari/537.36"
        ),
    }
    data = None
    if payload is not None:
        headers.update(
            {
                "Content-Type": "application/json",
                "Origin": "https://hexium.wtf",
                "Referer": "https://hexium.wtf/",
            }
        )
        data = json.dumps(payload).encode("utf-8")

    request = Request(
        url,
        data=data,
        headers=headers,
    )

    for attempt in range(MAX_RATE_LIMIT_RETRIES + 1):
        try:
            with urlopen(request, timeout=REQUEST_TIMEOUT_SECONDS) as response:
                return json.load(response)
        except HTTPError as error:
            if error.code == 429 and attempt < MAX_RATE_LIMIT_RETRIES:
                retry_after = error.headers.get("Retry-After")
                try:
                    delay = float(retry_after) if retry_after else 2**attempt
                except ValueError:
                    delay = 2**attempt
                time.sleep(min(max(delay, 1), 30))
                continue
            raise RuntimeError(
                f"API request failed with HTTP {error.code}: {url}"
            ) from error
        except URLError as error:
            raise RuntimeError(f"Could not reach API: {url}: {error.reason}") from error

    raise RuntimeError(f"API request failed after retries: {url}")


def fetch_all_pages(name, config):
    endpoint = config["url"]
    params = config.get("params", {})
    items_field = config.get("items_field", "data")
    cursor_field = config.get("next_cursor_field", "nextPageCursor")
    cursor_parameter = config.get("cursor_parameter", "cursor")
    total_field = config.get("total_field", "_total")

    if not isinstance(params, dict):
        raise ValueError(f"{name}: params must be a JSON object")

    items = []
    seen_items = set()
    seen_cursors = set()
    cursor = None
    total = None

    while True:
        page_params = dict(params)
        if cursor is not None:
            page_params[cursor_parameter] = cursor
        response = get_json(f"{endpoint}?{urlencode(page_params)}")

        if not isinstance(response, dict):
            raise ValueError(f"{name}: API response must be a JSON object")
        page_items = response.get(items_field)
        if not isinstance(page_items, list):
            raise ValueError(f"{name}: response field {items_field!r} must be a list")

        if total is None:
            total = response.get(total_field)

        for item in page_items:
            if not isinstance(item, dict) or "itemType" not in item or "id" not in item:
                raise ValueError(f"{name}: invalid item record: {item!r}")
            key = (str(item["itemType"]), str(item["id"]))
            if key not in seen_items:
                seen_items.add(key)
                items.append(item)

        next_cursor = response.get(cursor_field)
        if next_cursor in (None, ""):
            break
        next_cursor = str(next_cursor)
        if next_cursor in seen_cursors or next_cursor == cursor:
            raise RuntimeError(f"{name}: API repeated pagination cursor {next_cursor!r}")
        seen_cursors.add(next_cursor)
        cursor = next_cursor
        time.sleep(REQUEST_DELAY_SECONDS)

    return {
        "source": endpoint,
        "query": params,
        "total_available": total,
        "total_fetched": len(items),
        "items": items,
    }


def fetch_limited_details(name, config, search_results):
    details_url = config["details_url"]
    batch_size = int(config.get("details_batch_size", 30))
    limited_restrictions = set(
        config.get("limited_item_restrictions", ["Limited", "LimitedUnique"])
    )
    if batch_size < 1:
        raise ValueError(f"{name}: details_batch_size must be greater than zero")

    details = []
    search_items = search_results["items"]
    for offset in range(0, len(search_items), batch_size):
        batch = search_items[offset : offset + batch_size]
        response = get_json(details_url, {"items": batch})
        page_details = response.get("data") if isinstance(response, dict) else None
        if not isinstance(page_details, list):
            raise ValueError(f"{name}: details response field 'data' must be a list")

        expected = {
            (str(item["itemType"]), str(item["id"]))
            for item in batch
        }
        received = set()
        for item in page_details:
            if not isinstance(item, dict) or "itemType" not in item or "id" not in item:
                raise ValueError(f"{name}: invalid detail record: {item!r}")
            received.add((str(item["itemType"]), str(item["id"])))
        missing = expected - received
        if missing:
            raise RuntimeError(
                f"{name}: details API omitted {len(missing)} item(s) "
                f"from batch starting at {offset}"
            )
        details.extend(page_details)
        time.sleep(REQUEST_DELAY_SECONDS)

    limited_items = []
    for item in details:
        restrictions = item.get("itemRestrictions", [])
        if not isinstance(restrictions, list):
            raise ValueError(f"{name}: itemRestrictions must be a list")
        if limited_restrictions.intersection(restrictions):
            limited_items.append(item)

    def created_at(item):
        value = item.get("createdAt")
        if not value:
            return datetime.min.replace(tzinfo=timezone.utc)
        try:
            return datetime.fromisoformat(value.replace("Z", "+00:00"))
        except (AttributeError, ValueError) as error:
            raise ValueError(
                f"{name}: invalid createdAt value for item {item['id']}: {value!r}"
            ) from error

    limited_items.sort(key=created_at, reverse=True)
    return {
        "source": search_results["source"],
        "details_source": details_url,
        "query": search_results["query"],
        "search_total": search_results["total_available"],
        "search_items_fetched": len(search_items),
        "total_available": len(limited_items),
        "total_fetched": len(limited_items),
        "sorted_by": "createdAt descending",
        "items": limited_items,
    }


def add_thumbnails(name, config, result):
    endpoint = config["thumbnails_url"]
    batch_size = int(config.get("thumbnails_batch_size", 30))
    params = config.get("thumbnail_params", {})
    if batch_size < 1:
        raise ValueError(f"{name}: thumbnails_batch_size must be greater than zero")
    if not isinstance(params, dict):
        raise ValueError(f"{name}: thumbnail_params must be a JSON object")

    image_urls = {}
    items = result["items"]
    for offset in range(0, len(items), batch_size):
        batch = items[offset : offset + batch_size]
        query = dict(params)
        query["assetIds"] = ",".join(str(item["id"]) for item in batch)
        response = get_json(f"{endpoint}?{urlencode(query)}")
        thumbnails = response.get("data") if isinstance(response, dict) else None
        if not isinstance(thumbnails, list):
            raise ValueError(f"{name}: thumbnail response field 'data' must be a list")
        for thumbnail in thumbnails:
            if not isinstance(thumbnail, dict) or "targetId" not in thumbnail:
                raise ValueError(f"{name}: invalid thumbnail record: {thumbnail!r}")
            if thumbnail.get("state") == "Completed" and thumbnail.get("imageUrl"):
                image_urls[str(thumbnail["targetId"])] = thumbnail["imageUrl"]
        time.sleep(REQUEST_DELAY_SECONDS)

    missing_count = 0
    for item in items:
        item["thumbnailUrl"] = image_urls.get(str(item["id"]))
        if item["thumbnailUrl"] is None:
            missing_count += 1
    result["thumbnails_missing"] = missing_count


def write_item_routes(results):
    route_page = """<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Loading limited item | Rolimon's</title>
</head>
<body>
    <p>Loading limited item...</p>
    <script src="/js/item_route_loader.js" defer></script>
</body>
</html>
"""
    item_ids = set()
    for result in results.values():
        for item in result.get("items", []):
            item_id = str(item.get("id", ""))
            if not item_id.isascii() or not item_id.isdecimal():
                raise ValueError(f"Invalid item ID for route generation: {item_id!r}")
            item_ids.add(item_id)

    for item_id in item_ids:
        item_directory = ITEM_ROUTES_PATH / item_id
        item_directory.mkdir(parents=True, exist_ok=True)
        (item_directory / "index.html").write_text(route_page, encoding="utf-8")
    return len(item_ids)


def main():
    registry = json.loads(API_REGISTRY_PATH.read_text(encoding="utf-8"))
    apis = registry.get("apis")
    if not isinstance(apis, dict) or not apis:
        raise ValueError(f"{API_REGISTRY_PATH} must contain a non-empty 'apis' object")

    results = {}
    for name, config in apis.items():
        search_results = fetch_all_pages(name, config)
        result = fetch_limited_details(name, config, search_results)
        add_thumbnails(name, config, result)
        results[name] = result
    output = {
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "apis": results,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    temporary_path = OUTPUT_PATH.with_suffix(".json.tmp")
    temporary_path.write_text(
        json.dumps(output, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    temporary_path.replace(OUTPUT_PATH)

    bundle_temporary_path = BUNDLE_PATH.with_suffix(".js.tmp")
    bundle_temporary_path.write_text(
        "window.HEXIUM_LIMITED_ITEM_SNAPSHOT = "
        + json.dumps(output, separators=(",", ":"), ensure_ascii=False)
        + ";\n",
        encoding="utf-8",
    )
    bundle_temporary_path.replace(BUNDLE_PATH)

    item_routes_written = write_item_routes(results)
    for name, result in results.items():
        print(
            f"{name}: fetched {result['total_fetched']} items "
            f"(search results: {result['search_total']}, "
            f"missing thumbnails: {result['thumbnails_missing']})"
        )
    print(f"Saved results to {OUTPUT_PATH} and {BUNDLE_PATH}")
    print(f"Generated {item_routes_written} item routes under {ITEM_ROUTES_PATH}")


if __name__ == "__main__":
    main()
