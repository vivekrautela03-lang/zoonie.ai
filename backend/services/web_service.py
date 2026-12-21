from __future__ import annotations

import html
import io
import re
import time
from typing import Any
from urllib.parse import quote, unquote

import httpx
from PIL import Image

_CONNECTIVITY_CACHE: dict[str, Any] = {"checked_at": 0.0, "online": False}

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)


async def is_internet_available(force: bool = False) -> bool:
    now = time.time()
    if not force and (now - _CONNECTIVITY_CACHE["checked_at"]) < 20.0:
        return bool(_CONNECTIVITY_CACHE["online"])

    online = False
    for probe_url in ("https://1.1.1.1", "https://en.wikipedia.org/api/rest_v1/"):
        try:
            async with httpx.AsyncClient(timeout=2.5, follow_redirects=True) as client:
                r = await client.head(probe_url)
                if r.status_code < 500:
                    online = True
                    break
        except Exception:
            continue

    _CONNECTIVITY_CACHE["checked_at"] = now
    _CONNECTIVITY_CACHE["online"] = online
    return online


def _clean_html(text: str) -> str:
    stripped = re.sub(r"<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(stripped)).strip()


def _extract_keywords(query: str) -> str:
    cleaned = re.sub(
        r"^(?:(?:can\s+you|could\s+you|please)\s+)*(?:(?:show|give|find|get|display)\s+(?:me\s+)?(?:some\s+|a\s+|the\s+)?(?:pictures?|photos?|images?|pics?)\s+(?:of\s+)?|(?:pictures?|photos?|images?|pics?)\s+of\s+|what\s+does\s+|what\s+is\s+|who\s+is\s+|where\s+is\s+|when\s+was\s+|tell\s+me\s+about\s+|explain\s+|define\s+|how\s+does\s+|how\s+to\s+)",
        "",
        query.strip(),
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(
        r"\b(?:look\s+like|in\s+\d+\s+(?:sentences?|words?)|briefly|please|with\s+(?:pictures?|photos?|images?))\b",
        "",
        cleaned,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"[?!.,]+$", "", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip() or query.strip()


_SKIP_IMG_RE = re.compile(
    r"(\.svg(\?|$)|\.ogg|\.ogv|\.webm|\.pdf|location_map|locator_map|flag_of|coat_of_arms|commons-logo|wikipedia-logo|wikimedia-logo|ambox|question_book|edit-clear|symbol_|icon_|map_of|blank_map|red_pog|blue_pog|disambig|padlock)",
    re.IGNORECASE,
)


async def search_web_images_free(query: str, max_images: int = 4) -> list[dict[str, str]]:
    """Fast, free real photo retrieval via Wikipedia Summary + Media-List (ChatGPT inline pictures)."""
    kw = _extract_keywords(query)
    if not kw or len(kw) < 2:
        return []
    ua = {"User-Agent": "ZOONIE-LocalAI/1.0 (https://zoonieai.vercel.app)"}
    collected: list[dict[str, str]] = []
    seen: set[str] = set()

    def _add(thumb: str, full: str, title: str, src_url: str):
        t = f"https:{thumb}" if thumb.startswith("//") else thumb
        u = f"https:{full}" if full.startswith("//") else (full or t)
        if not t or not t.startswith("http") or _SKIP_IMG_RE.search(t) or _SKIP_IMG_RE.search(u):
            return
        key = t.split("?")[0].lower()
        if key in seen:
            return
        seen.add(key)
        clean_title = re.sub(r"^File:", "", title, flags=re.IGNORECASE)
        clean_title = re.sub(r"\.[a-z0-9]{2,5}$", "", clean_title, flags=re.IGNORECASE).replace("_", " ").strip()
        collected.append({
            "thumbUrl": t,
            "url": u,
            "title": (clean_title or kw)[:72],
            "sourceUrl": src_url,
            "sourceLabel": "Wikimedia",
        })

    try:
        async with httpx.AsyncClient(timeout=4.0, headers=ua, follow_redirects=True) as client:
            r = await client.get(
                "https://en.wikipedia.org/w/api.php",
                params={"action": "query", "list": "search", "srsearch": kw, "srlimit": 2, "format": "json"},
            )
            if r.status_code != 200:
                return []
            hits = r.json().get("query", {}).get("search", [])
            if not hits:
                return []
            top_title = hits[0].get("title", "")
            if not top_title:
                return []
            enc = quote(top_title.replace(" ", "_"))
            page_url = f"https://en.wikipedia.org/wiki/{enc}"

            sum_r = await client.get(f"https://en.wikipedia.org/api/rest_v1/page/summary/{enc}")
            if sum_r.status_code == 200:
                sd = sum_r.json()
                thumb = (sd.get("thumbnail") or {}).get("source", "")
                orig = (sd.get("originalimage") or {}).get("source", "")
                if thumb or orig:
                    _add(thumb or orig, orig or thumb, sd.get("title") or top_title, page_url)

            ml_r = await client.get(f"https://en.wikipedia.org/api/rest_v1/page/media-list/{enc}")
            if ml_r.status_code == 200:
                for item in ml_r.json().get("items", []):
                    if len(collected) >= max_images:
                        break
                    if item.get("type") != "image" or not item.get("srcset"):
                        continue
                    srcset = item["srcset"]
                    thumb = srcset[0].get("src", "")
                    hi = srcset[-1].get("src", "") or thumb
                    cap = (item.get("caption") or {}).get("text") or item.get("title") or top_title
                    _add(thumb, hi, cap, page_url)
    except Exception:
        pass

    return collected[:max_images]


async def search_web_free(query: str, max_results: int = 5) -> list[dict[str, str]]:
    """Free, zero-API-key web search using DuckDuckGo HTML + Wikipedia API."""
    q = query.strip()
    if not q:
        return []

    results: list[dict[str, str]] = []
    seen_urls: set[str] = set()

    # 1) DuckDuckGo HTML GET search (attribute-order-independent parser)
    try:
        async with httpx.AsyncClient(
            timeout=8.0,
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"},
        ) as client:
            r = await client.get("https://html.duckduckgo.com/html/", params={"q": q})
            if r.status_code == 200:
                body = r.text
                a_tags = re.findall(r"<a\b([^>]*class=\"[^\"]*result__a[^\"]*\"[^>]*)>([\s\S]*?)</a>", body)
                snippets = re.findall(
                    r"<(?:a|div)\b[^>]*class=\"[^\"]*result__snippet[^\"]*\"[^>]*>([\s\S]*?)</(?:a|div)>",
                    body,
                )
                for idx, (attrs, raw_title) in enumerate(a_tags[:max_results]):
                    href_m = re.search(r'href="([^"]+)"', attrs)
                    if not href_m:
                        continue
                    url = html.unescape(href_m.group(1))
                    if url.startswith("//"):
                        url = "https:" + url
                    uddg = re.search(r"uddg=([^&]+)", url)
                    if uddg:
                        url = unquote(uddg.group(1))
                    if not url.startswith("http") or url in seen_urls:
                        continue
                    title = _clean_html(raw_title)
                    snip = _clean_html(snippets[idx]) if idx < len(snippets) else ""
                    if title:
                        seen_urls.add(url)
                        results.append({"title": title, "url": url, "snippet": snip})
    except Exception:
        pass

    # 2) Wikipedia API supplement / fallback (using cleaned keywords for high recall)
    if len(results) < 3:
        wiki_q = _extract_keywords(q)
        try:
            async with httpx.AsyncClient(
                timeout=6.0,
                headers={"User-Agent": "ZOONIE-LocalAI/1.0 (https://localhost)"},
            ) as client:
                r = await client.get(
                    "https://en.wikipedia.org/w/api.php",
                    params={
                        "action": "query",
                        "list": "search",
                        "srsearch": wiki_q,
                        "format": "json",
                        "srlimit": max_results,
                    },
                )
                if r.status_code == 200:
                    for item in r.json().get("query", {}).get("search", []):
                        title = item.get("title", "")
                        snippet = _clean_html(item.get("snippet", ""))
                        url = f"https://en.wikipedia.org/wiki/{quote(title.replace(' ', '_'))}"
                        if title and url not in seen_urls:
                            seen_urls.add(url)
                            results.append(
                                {
                                    "title": f"{title} — Wikipedia",
                                    "url": url,
                                    "snippet": snippet,
                                }
                            )
        except Exception:
            pass

    return results[:max_results]


async def generate_online_image_free(
    prompt: str,
    width: int = 768,
    height: int = 768,
    seed: int | None = None,
) -> tuple[bytes, str]:
    """Free online image generation via Pollinations open-weight FLUX/Turbo (no API key required).
    Returns (png_bytes, engine_label). Raises RuntimeError if unavailable.
    """
    encoded = quote(prompt.strip(), safe="")
    seed_q = f"&seed={seed}" if seed is not None else ""
    candidates = [
        (
            f"https://image.pollinations.ai/prompt/{encoded}?width={width}&height={height}&nologo=true&model=flux{seed_q}",
            "Web FLUX (Free Online)",
        ),
        (
            f"https://image.pollinations.ai/prompt/{encoded}?width={width}&height={height}&nologo=true&model=turbo{seed_q}",
            "Web Turbo (Free Online)",
        ),
    ]

    last_err = "Online image service unreachable."
    async with httpx.AsyncClient(
        timeout=45.0,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT},
    ) as client:
        for url, label in candidates:
            try:
                r = await client.get(url)
                if r.status_code == 200 and len(r.content) > 2048:
                    # Validate real image bytes and normalize to PNG
                    with Image.open(io.BytesIO(r.content)) as im:
                        buf = io.BytesIO()
                        im.convert("RGB").save(buf, format="PNG")
                        return buf.getvalue(), label
                last_err = f"HTTP {r.status_code}"
            except Exception as exc:
                last_err = str(exc)
                continue

    raise RuntimeError(f"Free online image generation failed ({last_err}).")
