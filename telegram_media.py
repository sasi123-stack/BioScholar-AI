"""BioMedScholar AI image/video display for Maverick Telegram bot.

Google integration: /image and /video search Google Images/Videos via
Serper (POST https://google.serper.dev/images|videos, X-API-KEY header)
when SERPER_API_KEY (or GOOGLE_SERPER_API_KEY / SERPER_KEY) is set.
Queries are biomedical and prefer Wikimedia Commons / NIH / DNALC.
Fallback: licensed catalog below (assets/media_catalog.json) when no
key, API error, or no usable result. Env BOT_IMAGE_URL/BOT_VIDEO_URL
force a single default and skip Google.
"""
import html
import itertools
import json
import os
import urllib.request
from urllib.parse import urlparse

# topic -> (title, image_url, line, attribution, google_query)
TOPICS = {
    "diabetes": ("Diabetes",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/3/39/Blood_Glucose_Testing_-_Kolkata_2011-07-25_3981.JPG/1280px-Blood_Glucose_Testing_-_Kolkata_2011-07-25_3981.JPG",
        "Blood glucose testing. Search: /search diabetes",
        "Biswarup Ganguly, CC BY 3.0, Wikimedia Commons",
        "diabetes blood glucose testing biomedical"),
    "cancer": ("Cancer Research",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/9/98/Clear_cell_renal_cell_carcinoma_high_mag_cropped.jpg/1280px-Clear_cell_renal_cell_carcinoma_high_mag_cropped.jpg",
        "Cancer cells under microscope. Search: /search cancer",
        "Nephron, CC BY-SA 3.0, Wikimedia Commons",
        "cancer cells histopathology microscope biomedical"),
    "heart": ("Heart / Cardiology",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/e/e5/Diagram_of_the_human_heart_%28cropped%29.svg/1280px-Diagram_of_the_human_heart_%28cropped%29.svg.png",
        "Human heart diagram. Search: /search hypertension",
        "Wapcaplet, CC BY-SA 3.0, Wikimedia Commons",
        "human heart diagram cardiology biomedical"),
    "brain": ("Brain / Neuroscience",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/0/04/Human_Brain_sketch_with_eyes_and_cerebrellum.svg/1280px-Human_Brain_sketch_with_eyes_and_cerebrellum.svg.png",
        "Human brain. Search: /search brain",
        "Hankem, public domain, Wikimedia Commons",
        "human brain neuroscience biomedical"),
    "dna": ("DNA / Genetics",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/202206_DNA_earthcolor.svg/1280px-202206_DNA_earthcolor.svg.png",
        "DNA double helix. Search: /search dna",
        "DBCLS, CC BY 4.0, Wikimedia Commons",
        "DNA double helix genetics biomedical"),
    "lab": ("Lab Research",
        "https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/Researcher_looks_through_microscope_%281%29.jpg/1280px-Researcher_looks_through_microscope_%281%29.jpg",
        "Biomedical lab research. Search: /search clinical trials",
        "Rhoda Baer, NCI/NIH, public domain",
        "biomedical laboratory researcher microscope NIH"),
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

SEARCH_TERMS = {
    "diabetes": "diabetes",
    "cancer": "cancer",
    "heart": "hypertension",
    "brain": "brain",
    "dna": "dna",
    "lab": "clinical trials",
}

# CSHL DNA Learning Center narrated MP4s, audio verified 30 Dec 2026.
VIDEO_DNA = "https://content.dnalc.org/content/c15/15509/replication_basic.mp4"
VIDEO_LAB = "https://content.dnalc.org/content/c15/15479/29_sanger_sequencing.mp4"

_rotate = itertools.cycle(TOPICS)
_cache = {}


def _valid_https(url):
    p = urlparse(url or "")
    return p.scheme == "https" and bool(p.netloc)


def _topic(arg):
    whole = (arg or "").strip().lower()
    if whole in ALIASES:
        return ALIASES[whole]
    for word in whole.replace("-", " ").split():
        if word in TOPICS:
            return word
        if word in ALIASES:
            return ALIASES[word]
    return None


def _serper(kind, query):
    """Google Images/Videos via Serper; None on no key/error."""
    key = (os.getenv("SERPER_API_KEY") or os.getenv("GOOGLE_SERPER_API_KEY")
           or os.getenv("SERPER_KEY"))
    if not key:
        return None
    cache_key = (kind, query)
    if cache_key in _cache:
        return _cache[cache_key]
    try:
        req = urllib.request.Request(
            f"https://google.serper.dev/{kind}",
            data=json.dumps({"q": query, "num": 10}).encode(),
            headers={"X-API-KEY": key, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=8) as r:
            data = json.load(r)
    except Exception:
        return None
    _cache[cache_key] = data
    return data


def _google_image(query):
    data = _serper("images", query + " site:commons.wikimedia.org OR site:nih.gov")
    for item in (data or {}).get("images", []):
        url = item.get("imageUrl") or item.get("thumbnailUrl")
        if _valid_https(url) and urlparse(url).path.lower().endswith(
                (".jpg", ".jpeg", ".png", ".webp")):
            return url, item.get("title") or "Google Images", item.get("source") or ""
    return None


def _google_video(query):
    data = _serper("videos", query + " biomedical animation narration")
    for item in (data or {}).get("videos", []):
        link = item.get("link") or ""
        if _valid_https(link):
            thumb = item.get("imageUrl") or item.get("thumbnailUrl") or ""
            return link, item.get("title") or "Google Videos", thumb
    return None


_BIOMED_WORDS = {"diabetes","cancer","heart","brain","dna","gene","virus","clinical","trial","pubmed","medical","biomedical","hypertension","glp-1","nipah","cell","protein","vaccine","drug","disease","patient","lab","research","microscope","blood","glucose","insulin","tumor","neuron","genetics"}
def _is_biomedical(arg):
    words=set((arg or "").lower().replace("-"," ").split())
    return bool(words & _BIOMED_WORDS) or "glp-1" in (arg or "").lower()
def _biomedical_only(chat_id, arg=""):
    return {"method":"sendMessage","chat_id":chat_id,
            "text":"<b>Biomedical only</b>\n\nSorry, images and videos are biomedical topics only.\nTry /image diabetes or /video dna.\nSearch: /search diabetes (PubMed + clinical trials only)",
            "parse_mode":"HTML"}


def handle_media_command(text, chat_id):
    parts = (text or "").strip().split(maxsplit=1)
    if not parts:
        return None
    cmd = parts[0].lower().split("@")[0]
    arg = parts[1].strip() if len(parts) > 1 else ""

    if cmd == "/image":
        if _valid_https(arg) or (arg and not _topic(arg) and not _is_biomedical(arg)):
            return _biomedical_only(chat_id, arg)
        elif os.getenv("BOT_IMAGE_URL"):
            key = _topic(arg) or next(_rotate)
            title, _, line, _, _ = TOPICS[key]
            url = os.environ["BOT_IMAGE_URL"]
        else:
            key = _topic(arg) or next(_rotate)
            title, url, line, credit, query = TOPICS[key]
            if arg and not _topic(arg):
                query = arg + " biomedical"
                title = arg.title()
            found = _google_image(query)
            if found:
                url, gtitle, source = found
                line = f"Google Images: {gtitle}" + (f" ({source})" if source else "")
            else:
                line = f"{line}\nCredit: {credit}"
        return {"method": "sendPhoto", "chat_id": chat_id, "photo": url,
                "caption": f"<b>BioMedScholar AI — {html.escape(title)}</b>\n{html.escape(line)}",
                "parse_mode": "HTML"}

    if cmd == "/video":
        if _valid_https(arg) or (arg and not _topic(arg) and not _is_biomedical(arg)):
            return _biomedical_only(chat_id, arg)
        elif os.getenv("BOT_VIDEO_URL"):
            key = _topic(arg) or next(_rotate)
            title, url = TOPICS[key][0], os.environ["BOT_VIDEO_URL"]
            search_term = SEARCH_TERMS[key]
        else:
            key = _topic(arg) or next(_rotate)
            title = TOPICS[key][0]
            search_term = SEARCH_TERMS[key]
            query = TOPICS[key][4] if not (arg and not _topic(arg)) else arg + " biomedical"
            if arg and not _topic(arg):
                title = arg.title()
                search_term = arg
            found = _google_video(query)
            if found:
                link, gtitle, thumb = found
                if urlparse(link).path.lower().endswith(".mp4"):
                    return {"method": "sendVideo", "chat_id": chat_id, "video": link,
                            "caption": f"<b>BioMedScholar AI — {html.escape(title)}</b>\nGoogle Videos: {html.escape(gtitle)} 🔊\nSearch PubMed + clinical trials: /search {html.escape(search_term)}",
                            "parse_mode": "HTML", "supports_streaming": True}
                if _valid_https(thumb):
                    return {"method": "sendPhoto", "chat_id": chat_id, "photo": thumb,
                            "caption": f"<b>BioMedScholar AI — {html.escape(title)}</b>\nGoogle Videos: {html.escape(gtitle)}\nWatch: {html.escape(link)}",
                            "parse_mode": "HTML"}
            url = VIDEO_DNA if key == "dna" else VIDEO_LAB
        return {"method": "sendVideo", "chat_id": chat_id, "video": url,
                "caption": f"<b>BioMedScholar AI — {html.escape(title)}</b>\nBiomedical video with audio 🔊\nSearch PubMed + clinical trials: /search {html.escape(search_term)}",
                "parse_mode": "HTML", "supports_streaming": True}
    return None


MEDIA_HELP = (
    "/image - Biomedical image only (diabetes/cancer/heart/brain/dna/lab)\n"
    "/video - Biomedical video with audio only"
)
