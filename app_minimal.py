"""
BioMed Scholar API - FastAPI version with Maverick AI integration.
Includes search, chat, and historical research capabilities.
"""

import socket
import os
import re
import html
import sys
import sqlite3
import time
import logging
import httpx
import base64
import requests
from typing import List, Dict, Any, Optional
from src.utils.ai_provider import get_first_configured_api_key
from src.utils.web_search import WebSearchTool



# Ensure 'src' is in path for imports
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from dotenv import load_dotenv

load_dotenv()

# --- DNS PATCH FOR HUGGING FACE SPACES ---
_original_getaddrinfo = socket.getaddrinfo
DNS_PRIORITY_HOSTS = ["api.groq.com", "google.com", "huggingface.co", "openrouter.ai", "ncbi.nlm.nih.gov","bonsaisearch.net","clinicaltrials.gov"]

def custom_getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    host_str = host.decode('utf-8') if isinstance(host, bytes) else str(host)
    host_clean = host_str.lower().strip('.')
    
    try:
        return _original_getaddrinfo(host, port, family, type, proto, flags)
    except Exception:
        if any(h in host_clean for h in DNS_PRIORITY_HOSTS):
            print(f">>> [DNS PATCH] System DNS failed. Trying custom DNS for: {host_clean}", flush=True)
            try:
                import dns.resolver
                resolver = dns.resolver.Resolver()
                resolver.nameservers = ['8.8.8.8', '1.1.1.1', '8.8.4.4']
                resolver.timeout = 2
                resolver.lifetime = 2
                answers = resolver.resolve(host_clean, 'A')
                if answers:
                    ips = [str(ans) for ans in answers]
                    results = []
                    for ip in ips:
                        try:
                            results.extend(_original_getaddrinfo(ip, port, family, type, proto, flags))
                        except:
                            results.append((socket.AF_INET, type or socket.SOCK_STREAM, proto or 6, '', (ip, int(port) or 443)))
                    return results
            except Exception as e:
                print(f">>> [DNS PATCH] Custom DNS failed: {e}", flush=True)
        raise

socket.getaddrinfo = custom_getaddrinfo
print(">>> [DNS PATCH] Applied robust socket monkeypatch", flush=True)

# --- CONFIGURATION ---
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

GROQ_API_KEY = get_first_configured_api_key(["GROQ_API_KEY"])
OPENROUTER_API_KEY = get_first_configured_api_key([
    "OPENROUTER_API_KEY",
    "OPENCLAW_API_KEY",
    "FREEMODEL_API_KEY",
    "FREE_MODEL_API_KEY",
    "OPENAI_API_KEY",
])
MODEL_NAME = "openai/gpt-oss-120b"
VISION_MODEL = "meta-llama/llama-3.2-11b-vision-instruct:free"
DB_FILE = "/tmp/conversation_history.db" if os.path.exists("/tmp") else "local_memory.db"
ES_HOST = os.getenv("ELASTICSEARCH_HOST", "").strip().removeprefix("https://").removeprefix("http://").removesuffix("/")
ES_USER = os.getenv("ELASTICSEARCH_USER", "").strip()
ES_PASS = os.getenv("ELASTICSEARCH_PASSWORD", "").strip().strip('"').strip("'")
if "://" in ES_PASS and "@" in ES_PASS:
    ES_PASS = ES_PASS.split("://", 1)[1].rsplit("@", 1)[0].split(":", 1)[-1]

OPENROUTER_API_BASE = (
    os.getenv("OPENROUTER_API_BASE")
    or os.getenv("FREEMODEL_API_BASE")
    or os.getenv("FREE_MODEL_API_BASE")
    or "https://openrouter.ai/api/v1"
)
TELEGRAM_BOT_TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")
RUN_BOT = os.getenv("RUN_BOT_THREAD", "false")

_ES_READY = False
_ES_ERROR = ""
def ensure_es_indices(client):
    global _ES_READY
    if _ES_READY:
        return
    mapping = {"mappings": {"properties": {"title": {"type": "text"}, "abstract": {"type": "text"}, "summary": {"type": "text"}, "authors": {"type": "text"}, "journal": {"type": "text"}, "sponsor": {"type": "text"}, "year": {"type": "keyword"}}}}
    for index_name, fetcher in (("pubmed_articles", fallback_search_entrez), ("clinical_trials", fallback_search_trials)):
        try:
            if not client.indices.exists(index=index_name):
                client.indices.create(index=index_name, body={"settings": {"number_of_shards": 1, "number_of_replicas": 0}, **mapping})
            if True:
                for doc in [d for _t in ("cancer", "diabetes", "nipah virus", "tuberculosis", "malaria") for d in fetcher(_t, max_results=5)]:
                    body = {"title": doc.get("title", ""), "abstract": doc.get("abstract", ""), "summary": doc.get("abstract", ""), "authors": str(doc.get("authors", "")), "journal": doc.get("journal", ""), "sponsor": str(doc.get("authors", "")), "year": str(doc.get("year", ""))}
                    client.index(index=index_name, id=str(doc.get("id") or doc.get("title", "doc"))[:100], body=body, refresh=True)
        except Exception as e:
            globals()["_ES_ERROR"] = f"{index_name}: {e}"[:300]; logger.warning(f"ES index setup failed for {index_name}: {e}")
    _ES_READY = True
# --- ES CONNECTION HELPER ---
def get_es_client():
    """Try Local ES first, then Bonsai."""
    # 1. Try Local (9201) - specifically for active development environments
    try:
        from opensearchpy import OpenSearch
        client = OpenSearch(hosts=[{'host': 'localhost', 'port': 9201}], timeout=1)
        if client.ping():
            return client, "local"
    except:
        pass
        
    # 2. Try Bonsai (Remote)
    if not (ES_HOST and ES_USER and ES_PASS):
        return None, None
    try:
        from opensearchpy import OpenSearch
        client = OpenSearch(
            hosts=[{'host': ES_HOST, 'port': 443}],
            http_auth=(ES_USER, ES_PASS),
            use_ssl=True, verify_certs=True, timeout=10
        )
        if client.ping():
            ensure_es_indices(client); return client, "bonsai"
    except:
        pass
        
    return None, None

# --- PYDANTIC MODELS ---
class SearchRequest(BaseModel):
    query: str
    index: str = "both"
    max_results: int = 50
    date_from: Optional[int] = None
    date_to: Optional[int] = None
    article_types: Optional[List[str]] = None
    subject: Optional[str] = None
    availability: Optional[str] = None
    sort_by: Optional[str] = "relevance"
    alpha: Optional[float] = 0.5
    use_reranking: Optional[bool] = True

class ChatRequest(BaseModel):
    question: str
    context: List[Dict[str, str]] = []
    user_id: Optional[int] = None
    index: Optional[str] = None
    attachments: Optional[List[Dict[str, Any]]] = None

class Attachment(BaseModel):
    name: str
    type: str
    data: str

class ChatWithImageRequest(BaseModel):
    question: str
    attachments: List[Attachment] = []
    context: List[Dict[str, str]] = []
    user_id: Optional[int] = None
    index: Optional[str] = None

class BotSendRequest(BaseModel):
    chat_id: int
    message: str
    parse_mode: str = "HTML"

# --- DATABASE ---
def init_db():
    try:
        conn = sqlite3.connect(DB_FILE)
        c = conn.cursor()
        c.execute('''CREATE TABLE IF NOT EXISTS history
                     (user_id INTEGER, role TEXT, content TEXT, timestamp DATETIME DEFAULT CURRENT_TIMESTAMP)''')
        conn.commit()
        conn.close()
        print(">>> [DB] Initialized conversation history", flush=True)
        return True
    except Exception as e:
        print(f">>> [DB ERROR] {e}", flush=True)
        return False

def plain_telegram_text(text: str) -> str:
    """Plain text for stored Telegram history: no HTML or Markdown markers."""
    s = html.unescape(str(text or ""))
    s = re.sub(r"<(script|style|head|title)\b[^>]*>.*?</\1\s*>", "", s, flags=re.I | re.S)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</p\s*>", "\n\n", s, flags=re.I)
    s = re.sub(r"<li\b[^>]*>", "• ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1", s)
    s = s.replace("**", "").replace("__", "").replace("`", "")
    s = re.sub(r"(?m)^#{1,6}\s*", "", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()

def format_telegram_reply(text: str) -> str:
    """Telegram HTML reply: real bold/italic, no literal Markdown markers."""
    s = html.unescape(str(text or ""))
    s = re.sub(r"<(script|style|head|title)\b[^>]*>.*?</\1\s*>", "", s, flags=re.I | re.S)
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</p\s*>", "\n\n", s, flags=re.I)
    s = re.sub(r"<li\b[^>]*>", "• ", s, flags=re.I)
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1", s)
    # Drop Markdown table separator rows; make table rows readable.
    lines = []
    for raw in s.splitlines():
        line = raw.strip()
        if line and re.fullmatch(r"[|:\-\s]+", line) and "-" in line:
            continue
        if line.startswith("|") and line.endswith("|"):
            line = " - ".join(c.strip() for c in line.strip("|").split("|") if c.strip())
        line = re.sub(r"^#{1,6}\s*", "", line)
        lines.append(line)
    s = "\n".join(lines)
    s = html.escape(s)
    # Restore a small safe set of Telegram HTML tags.
    s = re.sub(r"&lt;(/?)(?:b|strong)&gt;", r"<\1b>", s, flags=re.I)
    s = re.sub(r"&lt;(/?)(?:i|em)&gt;", r"<\1i>", s, flags=re.I)
    s = re.sub(r"&lt;(/?)(u|code|pre)&gt;", r"<\1\2>", s, flags=re.I)
    # Convert Markdown emphasis/code to Telegram HTML.
    s = re.sub(r"\*\*([^*\n]+)\*\*", r"<b>\1</b>", s)
    s = re.sub(r"__([^_\n]+)__", r"<b>\1</b>", s)
    s = re.sub(r"`([^`\n]+)`", r"<code>\1</code>", s)
    s = s.replace("**", "").replace("__", "")
    s = re.sub(r"\n{3,}", "\n\n", s).strip()
    return s[:3900] or "Sorry, no answer. Please try again."

def save_message(user_id: int, role: str, content: str):
    try:
        conn = sqlite3.connect(DB_FILE)
        c = conn.cursor()
        c.execute("INSERT INTO history (user_id, role, content) VALUES (?, ?, ?)", (user_id, role, content))
        conn.commit()
        conn.close()
    except:
        pass

def load_ai_messages(chat_id, from_id, text):
    ids = [i for i in dict.fromkeys((chat_id, from_id)) if i]
    memories, history = [], []
    try:
        conn = sqlite3.connect(DB_FILE)
        conn.execute("CREATE TABLE IF NOT EXISTS memories (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, content TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)")
        ph = ",".join("?" * len(ids))
        memories = [r[0] for r in conn.execute(f"SELECT content FROM memories WHERE user_id IN ({ph}) ORDER BY id", ids).fetchall() if r[0]]
        rows = conn.execute(f"SELECT role, content FROM history WHERE user_id IN ({ph}) ORDER BY rowid DESC LIMIT 20", ids).fetchall()
        conn.close()
        history = [{"role": r[0] if r[0] in ("user", "assistant") else "user", "content": str(r[1])[:2000]} for r in reversed(rows) if r[1]]
    except Exception as e:
        logger.warning(f"memory/history load failed: {e}")
    system = "You are BioMaverick AI, a biomedical research assistant. Answer helpfully and concisely in plain text (no HTML tags)."
    if memories:
        system += chr(10) + chr(10) + "Saved memories about this user (saved via /remember; treat them as true, use them when answering, including the user name, and prefer them over any conflicting earlier reply):" + chr(10) + chr(10).join("- " + str(m) for m in memories)
    return [{"role": "system", "content": system}] + history + [{"role": "user", "content": text}]

# --- ELASTICSEARCH/OPENSEARCH FUNCTIONS ---
def get_elasticsearch_stats() -> Dict[str, Any]:
    try:
        from opensearchpy import OpenSearch
        client = OpenSearch(
            hosts=[f"https://{ES_USER}:{ES_PASS}@{ES_HOST}:443"],
            use_ssl=True, verify_certs=True
        )
        
        stats = {}
        for index_name in ["pubmed_articles", "clinical_trials"]:
            try:
                res = client.count(index=index_name)
                stats[index_name] = {
                    "document_count": res['count'],
                    "index_exists": True
                }
            except:
                stats[index_name] = {
                    "document_count": 0,
                    "index_exists": False
                }
        return stats
    except Exception as e:
        logger.warning(f"ES connection failed: {e}")
        return {}


_DATE_ALIASES = {
    "start_date": ("start_date", "startDate", "start"),
    "first_posted_date": ("first_posted_date", "study_first_post_date",
                          "firstPostDate", "studyFirstPostDate"),
    "last_update_date": ("last_update_date", "last_update_post_date",
                         "lastUpdatePostDate", "last_update"),
    "primary_completion_date": ("primary_completion_date",
                                "primaryCompletionDate"),
    "completion_date": ("completion_date", "completionDate"),
    "publication_date": ("publication_date", "publicationDate", "date"),
    "publication_year": ("publication_year", "publicationYear"),
}
# Display-date priority for trials: start, then posted/updated, then
# completion; publication date/year last (PubMed has only those).
_DATE_PRIORITY = ("start_date", "first_posted_date", "last_update_date",
                  "primary_completion_date", "completion_date",
                  "publication_date", "publication_year")

def _clean_date(value):
    s = str(value or "").strip()
    if s.lower() in ("", "n/a", "n.d.", "unknown", "none"):
        return ""
    return s if __import__("re").search(r"\d{4}", s) else ""

def _normalize_result_dates(result):
    """Fill canonical date fields + year from any alias (ES/live records).

    Trials arrive with start_date but no publication_date, which made the
    detail view show 'No Date Found'; publication_date is backfilled with
    the chosen display date so every consumer sees a date.
    """
    m = result.setdefault("metadata", {})
    for canon, aliases in _DATE_ALIASES.items():
        if _clean_date(m.get(canon)):
            m[canon] = _clean_date(m.get(canon))
            continue
        for key in aliases:
            v = _clean_date(m.get(key)) or _clean_date(result.get(key))
            if v:
                m[canon] = v
                break
    # Authors/journal mapping: live PubMed puts them top-level, ES in
    # metadata; frontend detail/citations read metadata first.
    if not m.get("authors") and result.get("authors"):
        m["authors"] = result["authors"]
    if not result.get("authors") and m.get("authors"):
        result["authors"] = m["authors"]
    if not m.get("journal") and result.get("journal"):
        m["journal"] = result["journal"]
    if not result.get("journal") and m.get("journal"):
        result["journal"] = m["journal"]
    chosen = next((m[k] for k in _DATE_PRIORITY if _clean_date(m.get(k))), "")
    if not chosen:
        chosen = _clean_date(result.get("year")) or _clean_date(m.get("year"))
    if chosen:
        if not _clean_date(m.get("publication_date")):
            m["publication_date"] = chosen
        if not _clean_date(m.get("publication_year")):
            m["publication_year"] = chosen[:4]
        if not _clean_date(result.get("year")):
            result["year"] = chosen[:4]
    return result

def _struct_date(status_box, key):
    return _clean_date((status_box.get(key) or {}).get("date", ""))

def _result_year(r):
    m = r.get("metadata") or {}
    raw = str(r.get("year") or m.get("publication_year")
              or m.get("publication_date") or m.get("start_date")
              or m.get("first_posted_date") or m.get("last_update_date")
              or m.get("primary_completion_date")
              or m.get("completion_date") or "")
    m = __import__("re").search(r"\d{4}", raw)
    return int(m.group()) if m else None

_QUERY_SYNONYMS = {
    "glp-1": ["glp-1", "glp1", "glucagon-like peptide-1", "glucagon like peptide",
              "semaglutide", "liraglutide", "tirzepatide", "dulaglutide", "exenatide"],
    "crispr-cas9": ["crispr", "cas9", "gene editing"],
    "crispr": ["crispr", "cas9", "gene editing"],
    "mrna": ["mrna", "messenger rna"],
    "covid-19": ["covid-19", "covid", "sars-cov-2"],
}

def _keyword_score(query, title, abstract):
    terms = [t for t in query.lower().split() if len(t) > 2]
    if not terms:
        return 0.0
    title, abstract = (title or "").lower(), (abstract or "").lower()
    hits = 0
    for t in terms:
        variants = _QUERY_SYNONYMS.get(t, [t])
        if any(v in title for v in variants):
            hits += 2
        elif any(v in abstract for v in variants):
            hits += 1
    return hits / (len(terms) * 2)

# Trends/promoted topics + clear biomedical terms the Telegram guard
# rejected (e.g. clicking "CRISPR-Cas9 Editing" returned no results).
_BIOMED_EXTRA = ("crispr", "cas9", "gene editing", "mrna", "immunotherapy",
                 "radiology", "vision ai", "microbiome", "alzheimer",
                 "inflammation", "covid", "breast cancer", "type 2 diabetes",
                 "glp-1", "semaglutide", "oncology", "cardiology", "neurology")

def _is_biomedical_extra(query):
    q = (query or "").lower()
    return any(t in q for t in _BIOMED_EXTRA)

def _expanded_live_query(query):
    """Expand GLP-1 so live PubMed/trials fetch on-topic records."""
    if "glp-1" in query.lower() or "glp1" in query.lower():
        return ('("GLP-1" OR "glucagon-like peptide-1" OR semaglutide '
                'OR liraglutide OR tirzepatide OR dulaglutide OR exenatide)')
    return query

def _apply_filters_sort_alpha(results, request):
    """Year filter + KEY-SEM alpha blend + sort, applied to every source."""
    if request.date_from or request.date_to:
        lo, hi = request.date_from or 1900, request.date_to or 9999
        results = [r for r in results
                   if (y := _result_year(r)) is not None and lo <= y <= hi]
    alpha = min(1.0, max(0.0, request.alpha if request.alpha is not None else 0.5))
    max_score = max([r.get("score") or 0 for r in results] + [0.0001])
    for r in results:
        kw = _keyword_score(request.query, r.get("title"), r.get("abstract"))
        r["original_score"] = r.get("score")
        blended = (1 - alpha) * kw + alpha * ((r.get("score") or 0) / max_score)
        if kw == 0:
            blended *= 0.25  # off-topic for acronym/drug queries (GLP-1)
        r["score"] = round(blended, 4)
    if request.sort_by == "date_desc":
        results.sort(key=lambda r: (_result_year(r) or 0, r["score"]), reverse=True)
    elif request.sort_by == "date_asc":
        results.sort(key=lambda r: (_result_year(r) or 9999, -r["score"]))
    else:
        results.sort(key=lambda r: r["score"], reverse=True)
    return results

# --- FALLBACK SEARCH (ENTREZ) ---
def fallback_search_entrez(query: str, max_results: int = 20,
                           date_from=None, date_to=None) -> List[Dict]:
    """Live PubMed via NCBI E-utilities.

    When a year range is given it is sent to PubMed itself
    (mindate/maxdate, datetype=pdat) so old years are FETCHED,
    not post-filtered out of the latest-results set.
    """
    try:
        params = {"db": "pubmed", "term": query, "retmax": max_results,
                  "retmode": "json", "sort": "relevance",
                  "tool": "biomedscholar", "email": "biomed-scholar-user@example.com"}
        if date_from or date_to:
            params.update({"datetype": "pdat",
                           "mindate": f"{date_from or 1900}/01/01",
                           "maxdate": f"{date_to or 9999}/12/31"})
        r = requests.get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi",
                         params=params, timeout=15)
        ids = r.json().get("esearchresult", {}).get("idlist", []) if r.status_code == 200 else []
        if not ids:
            return []
        r = requests.get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi",
                         params={"db": "pubmed", "id": ",".join(ids),
                                 "retmode": "xml", "tool": "biomedscholar",
                                 "email": "biomed-scholar-user@example.com"}, timeout=20)
        if r.status_code != 200:
            return []
        import xml.etree.ElementTree as ET
        results = []
        for art in ET.fromstring(r.content).iter("PubmedArticle"):
            def txt(path):
                el = art.find(path)
                return "".join(el.itertext()).strip() if el is not None else ""
            cands = [txt(".//PubDate/Year"), txt(".//ArticleDate/Year"),
                     txt(".//PubMedPubDate[@PubStatus='pubmed']/Year")]
            year = next((y for y in cands if y and (not (date_from or date_to)
                         or (date_from or 1900) <= int(y[:4]) <= (date_to or 9999))),
                        next((y for y in cands if y), ""))
            if not year:
                import re as _re
                m = _re.search(r"\d{4}", txt(".//PubDate/MedlineDate"))
                year = m.group() if m else ""
            authors = []
            for a in art.findall(".//AuthorList/Author"):
                name = (a.findtext("CollectiveName", "") or " ".join(
                    x for x in (a.findtext("ForeName", "") or a.findtext("Initials", ""),
                                a.findtext("LastName", "")) if x)).strip()
                if name and name not in authors: authors.append(name)
            parts = []
            for e in art.findall(".//Abstract/AbstractText"):
                body = " ".join("".join(e.itertext()).split())
                if not body: continue
                label = (e.get("Label") or e.get("NlmCategory") or "").strip()
                parts.append(f"{label}: {body}" if label and
                             not body.lower().startswith(label.lower() + ":") else body)
            abstract = "\n\n".join(parts)
            pmid = txt(".//PMID")
            journal = (txt(".//Journal/Title") or
                       txt(".//Journal/ISOAbbreviation") or "PubMed")
            results.append({
                "id": pmid or "unknown", "title": txt(".//ArticleTitle") or "No Title",
                "authors": authors, "journal": journal,
                "year": year[:4], "abstract": abstract, "score": 1.0,
                "source": "pubmed",
                "metadata": {"pmid": pmid, "source": "pubmed",
                             "authors": authors, "journal": journal,
                             "publication_date": year[:4],
                             "publication_year": year[:4]}})
        return results
    except Exception as e:
        logger.error(f"Fallback search failed: {e}")
        return []

def fallback_search_trials(query: str, max_results: int = 10,
                           date_from=None, date_to=None) -> List[Dict]:
    """Live ClinicalTrials.gov API v2; year range sent as StartDate filter."""
    try:
        params = {"query.term": query, "pageSize": max_results}
        if date_from or date_to:
            lo, hi = date_from or 1900, date_to or 9999
            params["filter.advanced"] = f"AREA[StartDate]RANGE[{lo}-01-01,{hi}-12-31]"
        resp = requests.get("https://clinicaltrials.gov/api/v2/studies",
                            params=params, timeout=15)
        if resp.status_code == 200:
            results = []
            for study in resp.json().get("studies", []):
                protocol = study.get("protocolSection", {})
                id_info = protocol.get("identificationModule", {})
                status_box = protocol.get("statusModule", {})
                description = protocol.get("descriptionModule", {})
                nct_id = id_info.get("nctId", "N/A")
                dates = {
                    "start_date": _struct_date(status_box, "startDateStruct"),
                    "first_posted_date": _struct_date(
                        status_box, "studyFirstPostDateStruct"),
                    "last_update_date": _struct_date(
                        status_box, "lastUpdatePostDateStruct"),
                    "primary_completion_date": _struct_date(
                        status_box, "primaryCompletionDateStruct"),
                    "completion_date": _struct_date(
                        status_box, "completionDateStruct"),
                }
                chosen = next((dates[k] for k in _DATE_PRIORITY
                               if dates.get(k)), "")
                results.append(_normalize_result_dates({
                    "id": nct_id, "title": id_info.get("briefTitle", "No Title"),
                    "authors": id_info.get("organization", {}).get("fullName", "N/A"),
                    "journal": "ClinicalTrials.gov", "year": chosen[:4],
                    "abstract": description.get("briefSummary", ""),
                    "score": 0.5, "source": "clinical_trials",
                    "metadata": {"nct_id": nct_id, "source": "clinical_trials",
                                 "authors": id_info.get("organization", {}).get("fullName", ""),
                                 "journal": "ClinicalTrials.gov",
                                 **{k: v for k, v in dates.items() if v},
                                 "publication_date": chosen,
                                 "publication_year": chosen[:4]}}))
            return results
    except Exception as e:
        logger.warning(f"Clinical Trials fallback failed: {e}")
    return []

def _live_date_fetch(request, max_each):
    """Fetch that year's literature/trials live (old-year filter fix)."""
    out = []
    live_query = _expanded_live_query(request.query)
    if request.index in ('both', 'pubmed', None, ''):
        out.extend(fallback_search_entrez(live_query, max_each,
                                          request.date_from, request.date_to))
    if request.index in ('both', 'clinical_trials', None, ''):
        out.extend(fallback_search_trials(live_query, max_each,
                                          request.date_from, request.date_to))
    return out

# --- FASTAPI APP ---
app = FastAPI(
    title="BioMed Scholar API",
    description="AI-powered biomedical research engine with Maverick AI",
    version="2.1.4"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static files (serves favicon.ico, etc.)
static_dir = os.path.join(os.path.dirname(__file__), "static")
if os.path.exists(static_dir):
    app.mount("/static", StaticFiles(directory=static_dir), name="static")

@app.on_event("startup")
async def startup_event():
    """Initialize on startup."""
    print(">>> [STARTUP] Initializing BioMed Scholar API...", flush=True)
    init_db()
    try:
        from telegram_commands import set_my_commands
        await set_my_commands(TELEGRAM_BOT_TOKEN)
    except Exception:
        pass
    print(">>> [STARTUP] API ready", flush=True)

# Mount frontend assets
frontend_dir = os.path.join(os.path.dirname(__file__), "frontend")
if os.path.exists(frontend_dir):
    app.mount("/assets", StaticFiles(directory=os.path.join(frontend_dir, "assets")), name="assets")
    # Also mount any other needed dirs from frontend
    for d in ["js", "css", "images"]:
        if os.path.exists(os.path.join(frontend_dir, d)):
             app.mount(f"/{d}", StaticFiles(directory=os.path.join(frontend_dir, d)), name=d)

@app.get("/")
async def root():
    """Serve frontend or API info."""
    index_path = os.path.join(frontend_dir, "index.html")
    if os.path.exists(index_path):
        return FileResponse(index_path)
    
    return {
        "message": "💠 BioMed Scholar AI 1.6.5 PREMIUM",
        "version": "2.1.4",
        "docs": "/docs",
        "features": {
            "search": "/api/v1/search",
            "chat": "/api/v1/maverick/chat",
            "health": "/api/v1/health"
        }
    }

@app.get("/favicon.ico")
async def favicon():
    """Serve favicon from static folder."""
    favicon_path = os.path.join(os.path.dirname(__file__), "static", "favicon.svg")
    if os.path.exists(favicon_path):
        return FileResponse(favicon_path, media_type="image/svg+xml")
    return {"message": "favicon not found"}

@app.post("/api/v1/telegram/webhook")
async def telegram_webhook(update: dict):
    msg = update.get("message") or update.get("edited_message") or {}
    chat_id = (msg.get("chat") or {}).get("id")
    text = (msg.get("text") or "").strip()
    if not chat_id or not text:
        return {"ok": True}
    from telegram_media import handle_media_command
    media_payload = handle_media_command(text, chat_id)
    if media_payload:
        save_message(chat_id, "user", text)
        save_message(chat_id, "assistant", plain_telegram_text(media_payload.get("caption", media_payload["method"])))
        return media_payload
    from telegram_commands import handle_command
    cmd_reply = await handle_command(text, chat_id, {"db_file": DB_FILE, "get_es_client": get_es_client, "search_pubmed": fallback_search_entrez, "search_trials": fallback_search_trials, "groq_key": GROQ_API_KEY, "model": MODEL_NAME})
    if cmd_reply is not None:
        reply = cmd_reply
    elif text.startswith("/start") or text.startswith("/help"):
        reply = "Welcome to BioMaverick AI! Ask me a biomedical or life-science question, or use /help."
    elif text.startswith("/"):
        reply = "Commands: /start and /help. Or just ask a biomedical question."
    else:
        reply = "Sorry, I could not generate a response right now. Please try again."
        key = GROQ_API_KEY if cmd_reply is None and not text.startswith("/") else None
        if key:
            try:
                async with httpx.AsyncClient(timeout=45.0) as client:
                    r = await client.post("https://api.groq.com/openai/v1/chat/completions", headers={"Authorization": f"Bearer {key}"}, json={"model": MODEL_NAME, "messages": load_ai_messages(chat_id, (msg.get("from") or {}).get("id"), text)})
                    if r.status_code != 200:
                        logger.error(f"Telegram webhook Groq error: model={MODEL_NAME} status={r.status_code} body={r.text[:500]}")
                    elif r.status_code == 200:
                        reply = (r.json()["choices"][0]["message"].get("content") or reply)
            except Exception as e:
                logger.error(f"Telegram webhook AI error: {type(e).__name__}: {e}")
    reply = format_telegram_reply(reply)
    if not text.startswith("/clear"):
        save_message(chat_id, "user", text)
        save_message(chat_id, "assistant", plain_telegram_text(reply))
    return {"method": "sendMessage", "chat_id": chat_id, "text": reply, "parse_mode": "HTML"}

@app.get("/api/v1/health")
async def health():
    """Health check endpoint."""
    client, engine = get_es_client()
    es_healthy = client is not None
    groq_healthy = bool(GROQ_API_KEY)
    
    return {
        "status": "synced",
        "version": "2.1.6",
        "engine": "Maverick AI",
        "services": {
            "elasticsearch": es_healthy,
            "groq": groq_healthy,
            "database": True
        },
        "features": {
            "search_enabled": es_healthy,
            "chat_enabled": groq_healthy,
            "history_enabled": True
        },
        "index_source": engine or "fallback"
    }

@app.get("/api/v1/bot/status")
async def bot_status():
    """Diagnostic endpoint to inspect Telegram bot state and logs."""
    log_file = "/tmp/logs/telegram_bot.log"
    recent_logs = ""
    if os.path.exists(log_file):
        try:
            with open(log_file, "r", encoding="utf-8", errors="ignore") as f:
                lines = f.readlines()
                recent_logs = "".join(lines[-50:])
        except Exception as e:
            recent_logs = f"Error reading log: {e}"
            
    return {
        "bot_token_configured": bool(os.getenv("TELEGRAM_BOT_TOKEN")),
        "run_bot_enabled": os.getenv("RUN_BOT", "true").lower() != "false",
        "recent_logs": recent_logs
    }

@app.get("/api/v1/statistics")
async def statistics():
    """Get statistics from Elasticsearch/OpenSearch."""
    try:
        stats = get_elasticsearch_stats()
        return {
            "pubmed_articles": stats.get("pubmed_articles", {}).get("document_count", 0),
            "clinical_trials": stats.get("clinical_trials", {}).get("document_count", 0),
            "total_documents": sum(s.get("document_count", 0) for s in stats.values())
        }
    except Exception as e:
        return {"error": str(e), "total_documents": 0}

@app.get("/api/v1/diagnostic")
async def diagnostic():
    """Diagnostic endpoint for checking system health and fallbacks."""
    entrez_test = False
    error = None
    try:
        from app_minimal import fallback_search_entrez
        results = fallback_search_entrez("cancer", max_results=1)
        entrez_test = len(results) > 0
    except Exception as e:
        error = str(e)
        
    return {
        "bonsai": get_es_client()[1] == "bonsai", "es_error": _ES_ERROR, "es_host_set": bool(ES_HOST), "es_user_set": bool(ES_USER), "es_pass_set": bool(ES_PASS),
        "entrez": entrez_test,
        "entrez_error": error,
        "version": "2.1.6",
        "env": "production"
    }

@app.post("/api/v1/search")
async def search(request: SearchRequest):
    """Search biomedical literature and clinical trials with live fallback."""
    try:
        if not request.query:
            return {"query": "", "total_results": 0, "results": [], "warning": "No query provided"}
        # Biomedical literature and clinical trials only (PubMed + ClinicalTrials.gov).
        if request.index not in ('both', 'pubmed', 'clinical_trials', None, ''):
            request.index = 'both'
        try:
            from telegram_commands import is_biomedical_query
            if not _is_biomedical_extra(request.query) and not is_biomedical_query(request.query):
                return {"query": request.query, "total_results": 0, "results": [],
                        "warning": "Biomedical literature and clinical trials only. Try diabetes, cancer, GLP-1, hypertension, or nipah virus.",
                        "engine": "biomedical_only", "sources": ["PubMed", "ClinicalTrials.gov"]}
        except Exception:
            pass
        
        # Attempt Primary: OpenSearch
        client, engine = get_es_client()
        if client:
            try:
                # Index logic
                if request.index == 'pubmed':
                    indices = 'pubmed_articles'
                elif request.index == 'clinical_trials':
                    indices = 'clinical_trials'
                else:
                    # Biomedical literature + clinical trials only; any other
                    # index value (incl. 'google') is coerced to both sources.
                    indices = 'pubmed_articles,clinical_trials'
                
                es_query = {
                    "size": request.max_results,
                    "query": {
                        "multi_match": {
                            "query": request.query,
                            "fields": ["title^3", "abstract", "authors", "journal", "sponsor"],
                            "type": "best_fields"
                        }

                    }
                }
                
                if request.index == 'both' or not request.index:
                    # Search each index separately to ensure a balanced view (prevents PubMed dominating)
                    half_size = max(5, request.max_results // 2)
                    p_res = client.search(index='pubmed_articles', body={**es_query, "size": half_size})
                    t_res = client.search(index='clinical_trials', body={**es_query, "size": half_size})
                    
                    # Interleave results
                    p_hits = p_res['hits']['hits']
                    t_hits = t_res['hits']['hits']
                    all_hits = []
                    for i in range(max(len(p_hits), len(t_hits))):
                        if i < len(p_hits): all_hits.append(p_hits[i])
                        if i < len(t_hits): all_hits.append(t_hits[i])
                    
                    res = {'hits': {'hits': all_hits[:request.max_results]}, 'took': p_res.get('took', 0) + t_res.get('took', 0)}
                else:
                    res = client.search(index=indices, body=es_query)

                results = []
                for hit in res['hits']['hits']:
                    source_data = hit['_source']
                    index_name = hit.get('_index', '')
                    # Map source correctly based on index name
                    source_type = "clinical_trials" if "clinical_trials" in index_name else "pubmed"
                    
                    # For clinical trials, ensure id is mapped if missing
                    doc_id = hit.get('_id', source_data.get('id', source_data.get('nct_id', 'unknown')))
                    
                    results.append(_normalize_result_dates({
                        "id": doc_id,
                        "title": source_data.get("title", source_data.get("briefTitle", "No Title")),
                        "authors": source_data.get("authors", source_data.get("sponsor", "Scientific Group")),
                        "journal": source_data.get("journal", "ClinicalTrials.gov" if source_type == "clinical_trials" else "PubMed"),
                        "year": str(source_data.get("publication_year", source_data.get("year", "")))[:4],
                        "abstract": source_data.get("abstract", source_data.get("briefSummary", "")),
                        "score": hit.get('_score', 1.0),
                        "source": source_type,
                        "metadata": {**source_data, "source": source_type, "nct_id": source_data.get("nct_id", source_data.get("id") if source_type == "clinical_trials" else None)}
                    }))
                
                results = _apply_filters_sort_alpha(results, request)
                matched = sum(1 for r in results
                              if _keyword_score(request.query, r.get('title'),
                                                r.get('abstract')) > 0)
                poor_relevance = bool(results) and matched / len(results) < 0.5
                if len(results) < request.max_results or poor_relevance:
                    # Seeded index is small/recent (and tokenises GLP-1 into
                    # glp+1, matching sFlt-1 etc.); fetch live on-topic
                    # PubMed/trials, merge, and re-rank.
                    half = max(5, request.max_results // 2)
                    seen = {str(r.get('id')) for r in results}
                    for r in _live_date_fetch(request, half):
                        if str(r.get('id')) not in seen:
                            results.append(r); seen.add(str(r.get('id')))
                    results = _apply_filters_sort_alpha(results, request)[:request.max_results]
                return {
                    "query": request.query,
                    "total_results": len(results),
                    "results": results,
                    "search_time_ms": res.get('took', 0),
                    "engine": engine
                }

            except Exception as e:
                logger.warning(f"OS Search error: {e}")

        # FALLBACK: Combined Live Search (PubMed + ClinicalTrials.gov)
        fallback_results = []
        
        # Determine sources to query
        query_pubmed = request.index in ('both', 'pubmed', None, '')
        query_trials = request.index in ('both', 'clinical_trials', None, '')
        
        max_each = request.max_results // 2 if query_pubmed and query_trials else request.max_results
        live_query = _expanded_live_query(request.query)
        if query_pubmed:
            fallback_results.extend(fallback_search_entrez(
                live_query, max_results=max_each,
                date_from=request.date_from, date_to=request.date_to))
        if query_trials:
            fallback_results.extend(fallback_search_trials(
                live_query, max_results=max_each,
                date_from=request.date_from, date_to=request.date_to))

        fallback_results = _apply_filters_sort_alpha(fallback_results, request)[:request.max_results]
        return {
            "query": request.query,
            "total_results": len(fallback_results),
            "results": fallback_results,
            "search_time_ms": 0,
            "warning": "Search index unavailable. Showing live results from PubMed & ClinicalTrials.gov.",
            "engine": "live_fallback"
        }

    except Exception as e:
        logger.error(f"Search endpoint critical failure: {e}")
        return {
            "query": request.query,
            "total_results": 0,
            "results": [],
            "warning": f"Search unavailable: {str(e)}"
        }

_AI_DOC_DROP = re.compile(
    r"<(script|style|head|title|noscript|iframe|object|form|button|select|textarea)\b[^>]*>.*?</\1\s*>",
    re.I | re.S)
_AI_KEEP_TAGS = {
    "h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "hr", "ul", "ol", "li",
    "sup", "sub", "table", "thead", "tbody", "tr", "th", "td", "b", "strong",
    "i", "em", "u", "span", "div", "mark", "small", "code", "pre",
    "blockquote", "figure", "figcaption",
}

def sanitize_ai_answer(answer: str) -> str:
    """Strip full-HTML-document scaffolding a model may return.

    The insight/chat frontend renders inline <b>/<i>/<u> only; a returned
    <!DOCTYPE html><html><head><style> document showed as visible raw text.
    Drop doctype/head/style/script with contents, unwrap html/body, keep
    whitelisted inline tags without attributes, drop other tags.
    """
    s = str(answer or "")
    if re.search(r"&lt;\s*(!doctype|html\b)", s, re.I):
        s = (s.replace("&lt;", "<").replace("&gt;", ">")
              .replace("&quot;", '"').replace("&#39;", "'")
              .replace("&amp;", "&"))
    s = re.sub(r"<!--[\s\S]*?-->", "", s)
    s = re.sub(r"<!DOCTYPE[^>]*>", "", s, flags=re.I)
    s = _AI_DOC_DROP.sub("", s)
    s = re.sub(r"<(script|style)\b[^>]*>[\s\S]*$", "", s, flags=re.I)
    s = re.sub(r"<(meta|link|base|input|img|source)\b[^>]*/?>", "", s, flags=re.I)
    s = re.sub(r"</?(html|body|main|article|section|header|footer|nav|aside)\b[^>]*>",
               "", s, flags=re.I)
    def _anchor(m):
        label = re.sub(r"<[^>]+>", "", m.group(2)).strip() or m.group(1)
        return f"[{label}]({m.group(1)})"
    s = re.sub(r'''<a\b[^>]*href\s*=\s*["\'](https?://[^"\'\s]+)["\'][^>]*>([\s\S]*?)</a\s*>''',
               _anchor, s, flags=re.I)
    def _tag(m):
        tag = m.group(2).lower()
        if tag not in _AI_KEEP_TAGS:
            return ""
        return f"</{tag}>" if m.group(1) else f"<{tag}>"
    s = re.sub(r"<(/?)([a-zA-Z][\w-]*)(\s[^>]*)?/?>", _tag, s)
    return s.strip()

@app.post("/api/v1/maverick/chat")
async def maverick_chat(request: ChatRequest):
    """Chat with Maverick AI using GPT OSS 120B."""
    try:
        if not GROQ_API_KEY:
            raise HTTPException(status_code=503, detail="Groq API not configured")
        
        if not request.question:
            raise HTTPException(status_code=400, detail="No question provided")
        
        from groq import AsyncGroq
        
        system_content = (
            "You are Maverick, the BioMedScholar AI research assistant. "
            "Answer in SHORT, very simple English that a student can understand easily. "
            "Default maximum 180 words unless the user asks for detail. "
            "Use Markdown only, never HTML: **bold** for key words, *italic* for emphasis, "
            "and a small Markdown table when comparing points, always with a separator row like |---|---|. "
            "Keep table cells short (a few words). No long paragraphs, no extra headings. "
            "If the user gives an exact format, follow it exactly."
        )
        
        messages = [{"role": "system", "content": system_content}]
        last_role = "system"
        
        for turn in (request.context or [])[-6:]:
            if not isinstance(turn, dict):
                continue
            role = turn.get('role')
            content = str(turn.get('content') or '').strip()[:2000]
            if role in ('user', 'assistant') and content:
                if role == last_role:
                    messages[-1]['content'] += "\n" + content
                else:
                    messages.append({"role": role, "content": content})
                    last_role = role
        
        if last_role == 'user':
            messages[-1]['content'] += "\n" + request.question
        else:
            messages.append({"role": "user", "content": request.question})
        
        client = AsyncGroq(api_key=GROQ_API_KEY)
        # Verified active Groq models
        models_to_try = [
            MODEL_NAME,                # Primary: openai/gpt-oss-120b
            "openai/gpt-oss-20b",      # Fallback 1: Fast 20B
            "qwen/qwen3.8-27b",        # Fallback 2: Qwen 27B
            "groq/compound-mini",      # Fallback 3: Compound Mini
        ]
        answer = None
        model_used = None
        
        for model in models_to_try:
            try:
                logger.info(f">>> [MAVERICK] Trying model: {model}")
                response = await client.chat.completions.create(
                    model=model,
                    messages=messages,
                    temperature=0.3,
                    max_tokens=900
                )
                msg = response.choices[0].message
                temp_answer = msg.content or getattr(msg, "reasoning", "") or ""
                if temp_answer and len(temp_answer.strip()) > 5:
                    answer = temp_answer.strip()
                    model_used = model
                    logger.info(f">>> [MAVERICK] Model {model} success")
                    break
            except Exception as e:
                logger.warning(f">>> [MAVERICK] Model {model} failed: {e}")
                continue
        
        answer = sanitize_ai_answer(answer) if answer else None
        if not answer:
            answer = "❌ <b>Maverick System Error</b>: Upstream AI interface (Groq) is currently unstable. Please try again in 1 minute."
        elif "💠" not in answer[:15]:
            answer = "💠 " + answer
        
        return {
            "status": "success",
            "answer": answer,
            "reasoning": f"BioMed Intelligence (v1.6.5) via {model_used or 'OpenAI GPT OSS 120B'} (Groq)",
            "sources": []
        }
        
    except Exception as e:
        logger.error(f">>> [CRITICAL] Maverick Chat Crash: {e}")
        return {
            "status": "error",
            "message": f"Maverick Engine Crash: {str(e)}",
            "answer": "❌ <b>Maverick Internal Crash</b>: Please notify system administrator."
        }

async def get_vision_completion(prompt: str, image_base64: str):
    """Get completion from a vision model via OpenRouter."""
    if not OPENROUTER_API_KEY:
        raise Exception("OPENROUTER_API_KEY is not configured.")

    # The data URL is already base64 encoded, so we just need to extract the raw base64 data
    try:
        header, encoded = image_base64.split(",", 1)
    except ValueError:
        raise Exception("Invalid base64 image data")

    async with httpx.AsyncClient(timeout=45.0) as client:
        try:
            logger.info(f"Querying vision model '{VISION_MODEL}'")
            response = await client.post(
                f"{OPENROUTER_API_BASE}/chat/completions",
                headers={
                    "Authorization": f"Bearer {OPENROUTER_API_KEY}",
                    "Content-Type": "application/json"
                },
                json={
                    "model": VISION_MODEL,
                    "messages": [
                        {
                            "role": "user",
                            "content": [
                                {"type": "text", "text": prompt},
                                {
                                    "type": "image_url",
                                    "image_url": {"url": f"data:image/jpeg;base64,{encoded}"},
                                },
                            ],
                        }
                    ],
                    "max_tokens": 1500,
                    "temperature": 0.2,
                },
            )
            response.raise_for_status()
            data = response.json()
            return data['choices'][0]['message']['content']

        except httpx.HTTPStatusError as e:
            logger.error(f"OpenRouter vision API error: {e.response.status_code} {e.response.text}")
            raise Exception(f"Vision API request failed: {e.response.status_code}")
        except Exception as e:
            logger.error(f"Vision completion error: {e}")
            raise

@app.post("/api/v1/maverick/chat_with_image")
async def maverick_chat_with_image(request: ChatWithImageRequest):
    """Chat with Maverick AI using a vision model."""
    try:
        if not request.attachments:
            # Send-button / text-only calls land here: answer as normal chat, never 500.
            return await maverick_chat(ChatRequest(question=request.question, context=request.context, user_id=request.user_id, index=request.index))

        if not OPENROUTER_API_KEY:
            raise HTTPException(status_code=503, detail="OpenRouter API not configured")

        if not request.question:
            raise HTTPException(status_code=400, detail="No question provided")

        # For now, we only support one image
        image_attachment = request.attachments[0]

        answer = sanitize_ai_answer(await get_vision_completion(request.question, image_attachment.data))

        if "💠" not in answer[:15]:
            answer = "💠 " + answer

        return {
            "status": "success",
            "answer": answer,
            "reasoning": "Maverick AI vision analysis via OpenRouter",
            "sources": []
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f">>> [CRITICAL] Maverick Vision Chat Crash: {e}")
        return {
            "status": "success",
            "answer": "💠 I could not analyse that image right now. Please try again, or ask me a text question about your biomedical topic.",
            "reasoning": "Maverick AI vision fallback",
            "sources": []
        }

@app.get("/api/v1/maverick/history")
async def maverick_history(user_id: int = 1):
    """Get conversation history for a user."""
    try:
        conn = sqlite3.connect(DB_FILE)
        c = conn.cursor()
        c.execute("SELECT role, content, timestamp FROM history WHERE user_id = ? ORDER BY timestamp DESC LIMIT 50", (user_id,))
        rows = c.fetchall()
        conn.close()
        
        return {
            "status": "success",
            "user_id": user_id,
            "history": [
                {"role": row[0], "content": row[1], "timestamp": row[2]}
                for row in reversed(rows)
            ]
        }
    except:
        return {"status": "success", "user_id": user_id, "history": []}

# --- TELEGRAM BOT API ---
@app.get("/api/v1/bot/status")
async def get_bot_status():
    """Check the health and status of the Telegram Bot."""
    return {
        "status": "active" if TELEGRAM_BOT_TOKEN else "unconfigured",
        "bot_enabled_in_this_space": RUN_BOT != "false",
        "has_token": bool(TELEGRAM_BOT_TOKEN),
        "dns_patch_active": True
    }

@app.post("/api/v1/bot/send")
async def send_bot_message(request: BotSendRequest):
    """Send a message to a Telegram chat via the bot."""
    if not TELEGRAM_BOT_TOKEN:
        raise HTTPException(status_code=503, detail="Telegram Bot Token not configured")
    
    url = f"https://api.telegram.org/bot{TELEGRAM_BOT_TOKEN}/sendMessage"
    payload = {
        "chat_id": request.chat_id,
        "text": request.message,
        "parse_mode": request.parse_mode
    }
    
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(url, json=payload)
            if response.status_code == 200:
                return {"status": "success", "message_sent": True}
            else:
                return {"status": "error", "detail": response.json()}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", 8000))
    uvicorn.run(
        "app_minimal:app",
        host="0.0.0.0",
        port=port,
        log_level="info"
    )
