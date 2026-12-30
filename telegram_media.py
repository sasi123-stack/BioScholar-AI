"""BioMedScholar AI image/video display for Maverick Telegram bot.

Commands:
    /image              -> rotating biomedical topic image
    /image diabetes     -> topic-matched image (diabetes/cancer/heart/
                           brain/dna/lab, synonyms understood)
    /image https://...  -> that image
    /video [topic|url]  -> biomedical video, caption names the topic

Env overrides: BOT_IMAGE_URL / BOT_VIDEO_URL force a single default.
"""
import html
import itertools
import os
from urllib.parse import urlparse

# topic -> (title, image_url, simple line)
TOPICS = {
    "diabetes": (
        "Diabetes",
        "https://g.foolcdn.com/editorial/images/509951/diabetes-glucose-meter.jpg",
        "Blood glucose testing. Search: /search diabetes",
    ),
    "cancer": (
        "Cancer Research",
        "https://www.sciencealert.com/images/2025/10/CancerCellsSEMPurpleYellow-768x432.jpg",
        "Cancer cells under microscope. Search: /search cancer",
    ),
    "heart": (
        "Heart / Cardiology",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Diagram_of_the_human_heart_%28cropped%29.svg/960px-Diagram_of_the_human_heart_%28cropped%29.svg.png",
        "Human heart diagram. Search: /search hypertension",
    ),
    "brain": (
        "Brain / Neuroscience",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/0/04/Human_Brain_sketch_with_eyes_and_cerebrellum.svg/1280px-Human_Brain_sketch_with_eyes_and_cerebrellum.svg.png",
        "Human brain. Search: /search brain",
    ),
    "dna": (
        "DNA / Genetics",
        "https://www.icr.ac.uk/images/default-source/migrated/default-library/dna-strand-945-x-532px.jpg",
        "DNA double helix. Search: /search GLP-1",
    ),
    "lab": (
        "Lab Research",
        "https://leukemiarf.org/wp-content/uploads/2018/05/fmf_DjbgN5o-1024x683.jpg",
        "Biomedical lab research, PubMed + clinical trials.",
    ),
}

ALIASES = {
    "glucose": "diabetes", "insulin": "diabetes", "sugar": "diabetes",
    "tumor": "cancer", "tumour": "cancer", "oncology": "cancer",
    "cardiac": "heart", "cardiology": "heart", "ecg": "heart",
    "hypertension": "heart", "bp": "heart",
    "neuro": "brain", "neuron": "brain", "neurons": "brain",
    "gene": "dna", "genes": "dna", "genetic": "dna", "genetics": "dna",
    "genome": "dna", "glp-1": "diabetes", "glp1": "diabetes",
    "research": "lab", "laboratory": "lab", "clinical": "lab",
    "trial": "lab", "trials": "lab", "pubmed": "lab", "microscope": "lab",
    "virus": "lab", "nipah": "lab",
}

# Verified biomedical mp4s WITH AUDIO NARRATION (ffprobe-checked 30 Dec 2026:
# h264 640x360 + AAC stereo 44.1 kHz, non-silent volumedetect, <20 MB
# Telegram URL limit, Accept-Ranges: bytes for streaming).
# VIDEO_DNA: CSHL DNA Learning Center "DNA replication animation, 3D
# animation with basic narration" (ID 15509), 65 s, 8.2 MB.
# https://dnalc.cshl.edu/view/15509-DNA-replication-animation-3D-animation-with-basic-narration.html
VIDEO_DNA = "https://content.dnalc.org/content/c15/15509/replication_basic.mp4"
# VIDEO_LAB: CSHL DNA Learning Center "Sanger method of DNA sequencing,
# 3D animation with narration" (ID 15479), 51 s, 6.2 MB -- lab technique.
VIDEO_LAB = "https://content.dnalc.org/content/c15/15479/29_sanger_sequencing.mp4"

_rotate = itertools.cycle(TOPICS)


def _valid_https(url: str) -> bool:
    p = urlparse(url)
    return p.scheme == "https" and bool(p.netloc)


def _topic(arg: str) -> str | None:
    whole = arg.strip().lower()
    if whole in ALIASES:
        return ALIASES[whole]
    for word in arg.lower().replace("-", " ").split():
        if word in TOPICS:
            return word
        if word in ALIASES:
            return ALIASES[word]
    return None


def handle_media_command(text: str, chat_id) -> dict | None:
    parts = (text or "").strip().split(maxsplit=1)
    if not parts:
        return None
    cmd = parts[0].lower().split("@")[0]
    arg = parts[1].strip() if len(parts) > 1 else ""

    if cmd == "/image":
        if _valid_https(arg):
            url, title, line = arg, "BioMedScholar AI", "Medical image ✅"
        else:
            key = _topic(arg) or next(_rotate)
            title, url, line = TOPICS[key]
            url = os.getenv("BOT_IMAGE_URL", url)
        return {
            "method": "sendPhoto",
            "chat_id": chat_id,
            "photo": url,
            "caption": f"<b>BioMedScholar AI — {html.escape(title)}</b>\n{html.escape(line)}",
            "parse_mode": "HTML",
        }

    if cmd == "/video":
        if _valid_https(arg):
            url, title = arg, "BioMedScholar AI"
        else:
            key = _topic(arg) or next(_rotate)
            title = TOPICS[key][0]
            url = VIDEO_DNA if key == "dna" else VIDEO_LAB
            url = os.getenv("BOT_VIDEO_URL", url)
        return {
            "method": "sendVideo",
            "chat_id": chat_id,
            "video": url,
            "caption": f"<b>BioMedScholar AI — {html.escape(title)}</b>\nBiomedical video with audio 🔊 Try /search diabetes",
            "parse_mode": "HTML",
            "supports_streaming": True,
        }
    return None


MEDIA_HELP = (
    "/image - Biomedical image (diabetes/cancer/heart/brain/dna/lab)\n"
    "/video - Biomedical video"
)
