"""Image/video display for Maverick Telegram bot (webhook replies).

Usage in telegram_commands.py / app_minimal.py webhook handler:
    from telegram_media import handle_media_command
    payload = handle_media_command(text, chat_id)
    if payload: return payload  # sendPhoto / sendVideo webhook response

Commands:
    /image [https-url]   -> sendPhoto
    /video [https-url]   -> sendVideo
Defaults from env BOT_IMAGE_URL / BOT_VIDEO_URL, else safe samples.
"""
import html
import os
from urllib.parse import urlparse

DEFAULT_IMAGE = os.getenv("BOT_IMAGE_URL", "https://picsum.photos/800/450")
DEFAULT_VIDEO = os.getenv(
    "BOT_VIDEO_URL",
    "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
)


def _valid_https(url: str) -> bool:
    p = urlparse(url)
    return p.scheme == "https" and bool(p.netloc)


def handle_media_command(text: str, chat_id) -> dict | None:
    parts = (text or "").strip().split(maxsplit=1)
    if not parts:
        return None
    cmd = parts[0].lower().split("@")[0]
    arg = parts[1].strip() if len(parts) > 1 else ""
    if cmd == "/image":
        url = arg if _valid_https(arg) else DEFAULT_IMAGE
        return {
            "method": "sendPhoto",
            "chat_id": chat_id,
            "photo": url,
            "caption": "<b>BioMedScholar AI</b>\nImage display working ✅",
            "parse_mode": "HTML",
        }
    if cmd == "/video":
        url = arg if _valid_https(arg) else DEFAULT_VIDEO
        return {
            "method": "sendVideo",
            "chat_id": chat_id,
            "video": url,
            "caption": "<b>BioMedScholar AI</b>\nVideo display working ✅",
            "parse_mode": "HTML",
            "supports_streaming": True,
        }
    return None


MEDIA_HELP = "/image - Show image\n/video - Show video"
