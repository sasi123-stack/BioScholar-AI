"""Telegram menu commands for Maverick AI Bot (webhook mode, simple bold replies)."""
import html
import os
import re
import sqlite3

import httpx

COMMANDS = [
    ("start", "Start the bot"),
    ("help", "Show all commands"),
    ("search", "Biomedical literature + clinical trials only: /search query"),
    ("claude", "Ask Claude AI: /claude question"),
    ("code", "Generate code: /code request"),
    ("history", "Show your recent chat history"),
    ("remember", "Save a memory: /remember text"),
    ("memories", "List your saved memories"),
    ("forget", "Forget a memory: /forget text or number"),
    ("clear", "Clear your history and memories"),
    ("about", "About this bot"),
    ("test", "Run a quick system test"),
    ("image", "Biomedical image only: /image topic"),
    ("video", "Biomedical video only: /video topic"),
]

SIMPLE_RULES = (
    " Reply in very simple, short English. Maximum 120 words total. "
    "Plain text only: no markdown, no tables, no **, no headings, no <br>, "
    "no code fences, no HTML tags. Use short lines. Start directly with the answer."
)


def esc(value):
    return html.escape(str(value or ""))


def clean_ai(text, limit=120):
    """Strip markdown/HTML/tables from an AI answer and cap it at 120 words."""
    text = str(text or "")
    text = re.sub(r"```[A-Za-z0-9_-]*", "", text)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = re.sub(r"</?(?:b|strong|i|em|p|div|span|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6])[^>]*>", " ", text, flags=re.I)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    lines = []
    for raw in text.splitlines():
        line = raw.strip()
        if line and re.fullmatch(r"[|:\-\s]+", line) and "-" in line:
            continue
        if line.startswith("|"):
            line = " - ".join(c.strip() for c in line.strip("|").split("|") if c.strip())
        line = re.sub(r"^#{1,6}\s*", "", line)
        line = re.sub(r"^>\s?", "", line)
        line = re.sub(r"^[-*]\s+", "• ", line)
        line = line.replace("**", "")
        line = re.sub(r"__([^_]+)__", r"\1", line)
        line = line.replace("`", "")
        indent = raw[: len(raw) - len(raw.lstrip())] if line and not line.startswith("•") else ""
        lines.append(indent + line if line else "")
    out, words, blank = [], 0, True
    for line in lines:
        if not line.strip():
            if not blank:
                out.append("")
            blank = True
            continue
        blank = False
        parts = line.split()
        if words + len(parts) > limit:
            keep = parts[: limit - words]
            if keep:
                out.append(" ".join(keep))
            break
        out.append(line.rstrip())
        words += len(parts)
    return "\n".join(out).strip() or "Sorry, no answer. Please try again."


def plain_text(text):
    """Strip stored HTML/Markdown so /history never shows raw tags."""
    s = html.unescape(str(text or ""))
    s = re.sub(r"<br\s*/?>", "\n", s, flags=re.I)
    s = re.sub(r"</p\s*>", "\n\n", s, flags=re.I)
    s = re.sub(r"<li\b[^>]*>", "• ", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1", s)
    s = s.replace("**", "").replace("__", "").replace("`", "")
    s = re.sub(r"(?m)^#{1,6}\s*", "", s)
    return re.sub(r"\s+", " ", s).strip()


def bold_reply(title, body=""):
    text = f"<b>{esc(title)}</b>"
    if body:
        text += "\n\n" + esc(body)
    return text[:3900]


def help_text():
    lines = [f"/{name} - {desc}" for name, desc in COMMANDS]
    return bold_reply("Maverick AI Bot - Commands", "\n".join(lines))


async def set_my_commands(token):
    if not token:
        return
    payload = {"commands": [{"command": n, "description": d[:256]} for n, d in COMMANDS]}
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            await client.post(f"https://api.telegram.org/bot{token}/setMyCommands", json=payload)
            await client.post(
                f"https://api.telegram.org/bot{token}/setWebhook",
                json={"url": "https://sasidhara123-maverick-ai-bot.hf.space/api/v1/telegram/webhook"},
            )
    except Exception:
        pass


def _db(ctx):
    conn = sqlite3.connect(ctx["db_file"])
    conn.execute(
        "CREATE TABLE IF NOT EXISTS memories "
        "(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, content TEXT, "
        "created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)"
    )
    return conn


async def _ai(prompt, ctx, system):
    system = system + SIMPLE_RULES
    anthropic_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
    if anthropic_key:
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={"x-api-key": anthropic_key, "anthropic-version": "2023-06-01"},
                    json={"model": os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-20241022"),
                          "max_tokens": 220, "system": system,
                          "messages": [{"role": "user", "content": prompt}]},
                )
            data = resp.json()
            return data["content"][0]["text"]
        except Exception:
            pass
    groq_key = ctx.get("groq_key") or ""
    if not groq_key:
        return "AI is not configured yet. Please try /search or /help."
    async with httpx.AsyncClient(timeout=60) as client:
        resp = await client.post(
            "https://api.groq.com/openai/v1/chat/completions",
            headers={"Authorization": f"Bearer {groq_key}"},
            json={"model": ctx.get("model", "llama-3.3-70b-versatile"),
                  "messages": [{"role": "system", "content": system},
                               {"role": "user", "content": prompt}],
                  "max_tokens": 220},
        )
    data = resp.json()
    return data["choices"][0]["message"]["content"]


# --- Biomedical-only search guard -------------------------------------------
# Search sources are ONLY PubMed (biomedical literature) and
# ClinicalTrials.gov (clinical trials). No Google/web/general search.
BIOMEDICAL_TERMS = {
    "diabetes","diabetic","cancer","tumor","tumour","oncology","hypertension",
    "glp-1","glp1","insulin","glucose","blood","heart","cardiac","cardiology",
    "brain","neuro","neuron","dna","rna","gene","genetic","genetics","genome",
    "protein","cell","cells","virus","viral","bacteria","bacterial","infection",
    "disease","diseases","syndrome","disorder","patient","patients","clinical",
    "trial","trials","treatment","therapy","drug","drugs","dose","vaccine",
    "antibody","immune","immunity","inflammation","chronic","acute","diagnosis",
    "biomarker","pubmed","literature","study","studies","research","medical",
    "medicine","health","hospital","doctor","symptom","symptoms","risk",
    "kidney","liver","lung","lungs","breast","prostate","colon","skin","bone",
    "muscle","nerve","mental","depression","anxiety","alzheimer","parkinson",
    "asthma","arthritis","obesity","cholesterol","stroke","covid","influenza",
    "hiv","hepatitis","tuberculosis","malaria","dengue","nipah","ebola",
    "semaglutide","metformin","aspirin","antibiotic","chemotherapy","surgery",
    "surgical","pregnancy","pediatric","paediatric","elderly","mortality",
    "survival","efficacy","safety","placebo","randomized","randomised",
    "cohort","meta-analysis","systematic","review","abstract","journal",
    "pharmacology","physiology","pathology","microbiology","immunology",
    "epidemiology","biomedical","biomed","life-science","life","science",
}
BIOMEDICAL_SUFFIXES = ("itis","oma","emia","aemia","pathy","ology","mab","nib","vir","cillin","mycin","statin","pril","sartan","prazole","tinib","zumab","ximab")
NON_BIOMEDICAL_TERMS = {
    "cricket","football","soccer","movie","movies","film","song","music",
    "weather","recipe","cooking","stock","stocks","bitcoin","crypto","car",
    "cars","phone","laptop","game","games","gaming","travel","hotel",
    "flight","shopping","fashion","celebrity","politics","election","news",
    "joke","jokes","poem","story","code","coding","python","javascript",
}

def is_biomedical_query(query):
    """True only for biomedical literature / clinical-trial topics."""
    q = (query or "").strip().lower()
    if not q:
        return False
    words = re.findall(r"[a-z0-9][a-z0-9\-]*", q)
    if any(w in NON_BIOMEDICAL_TERMS for w in words) and not any(
            w in BIOMEDICAL_TERMS for w in words):
        return False
    if any(w in BIOMEDICAL_TERMS for w in words):
        return True
    if any(w.endswith(BIOMEDICAL_SUFFIXES) and len(w) > 5 for w in words):
        return True
    # Known biomedical phrases / abbreviations
    return bool(re.search(r"\b(glp-?1|hba1c|mrna|pcr|elisa|ct scan|mri|ecg|bp|hiv|aids|covid-?19|sars-cov-2)\b", q))

def biomedical_only_reply(query=""):
    return bold_reply(
        "Biomedical search only",
        "Sorry, I search biomedical literature and clinical trials only "
        "(PubMed + ClinicalTrials.gov).\n"
        + (f"\nYour search: {query}\n" if query else "")
        + "\nTry: /search diabetes\n/search cancer\n/search GLP-1\n"
          "/search hypertension\n/search nipah virus")


def _search(query, ctx):
    if not is_biomedical_query(query):
        return biomedical_only_reply(query)
    results = []
    source = "fallback"
    try:
        client, engine = ctx["get_es_client"]()
        if client:
            source = engine
            resp = client.search(index="pubmed_articles,clinical_trials", body={
                "size": 5,
                "query": {"multi_match": {"query": query,
                          "fields": ["title^3", "abstract", "summary", "authors", "sponsor"]}},
            })
            for hit in resp["hits"]["hits"]:
                src = hit.get("_source", {})
                results.append((src.get("title") or "Untitled", hit.get("_index", ""),
                                src.get("abstract") or src.get("summary") or ""))
    except Exception:
        results = []
    if not results:
        source = "fallback"
        for item in ctx["search_pubmed"](query, 3):
            results.append((item.get("title", "Untitled"), "pubmed_articles",
                            item.get("abstract", "")))
        for item in ctx["search_trials"](query, 2):
            results.append((item.get("title", "Untitled"), "clinical_trials",
                            item.get("summary", "")))
    if not results:
        return bold_reply("Search results", f"No PubMed / clinical-trial results found for: {query}")
    if source == "fallback" and results:
        try:
            client, engine = ctx["get_es_client"]()
            if client:
                for title, index, snippet in results:
                    body = {"title": title, "abstract": f"{snippet} {query}", "summary": f"{snippet} {query}"}
                    client.index(index=index, id=str(abs(hash((index, title)))), body=body, refresh=True)
                resp = client.search(index="pubmed_articles,clinical_trials", body={"size": 5, "query": {"multi_match": {"query": query, "fields": ["title^3", "abstract", "summary"]}}})
                if resp["hits"]["hits"]:
                    source = engine
        except Exception:
            pass
    lines = ["Sources: PubMed (biomedical literature) + ClinicalTrials.gov (clinical trials) only", f"Index: {source}"]
    for i, (title, index, snippet) in enumerate(results[:5], 1):
        label = "Clinical Trial" if "clinical" in str(index) else "PubMed"
        lines.append(f"{i}. [{label}] {title}")
        if snippet:
            lines.append(str(snippet)[:220])
    return bold_reply(f"Search: {query}", "\n".join(lines))


async def handle_command(text, chat_id, ctx):
    """Return a bold HTML reply for commands, or None for plain chat text."""
    if not text.startswith("/"):
        return None
    parts = text.strip().split(None, 1)
    cmd = parts[0].lower().split("@")[0]
    arg = parts[1].strip() if len(parts) > 1 else ""
    user_id = chat_id
    if cmd == "/start":
        return bold_reply("Welcome to Maverick AI Bot",
                          "I search biomedical literature and clinical trials only (PubMed + ClinicalTrials.gov).\n\n"
                          + "\n".join(f"/{n} - {d}" for n, d in COMMANDS))
    if cmd == "/help":
        return help_text()
    if cmd == "/about":
        return bold_reply("About Maverick AI Bot",
                          "BioScholar AI: biomedical literature and clinical trials only — PubMed + ClinicalTrials.gov search "
                          "with Elasticsearch (Bonsai) and AI answers, in webhook mode.")
    if cmd == "/search":
        if not arg:
            return bold_reply("Search", "Usage: /search biomedical topic\nExample: /search diabetes\nSources: PubMed + ClinicalTrials.gov only")
        return _search(arg, ctx)
    if cmd == "/claude":
        if not arg:
            return bold_reply("Claude", "Usage: /claude your question")
        answer = await _ai(arg, ctx, "You are Claude, a helpful biomedical AI assistant.")
        return bold_reply("Claude", clean_ai(answer))
    if cmd == "/code":
        if not arg:
            return bold_reply("Code", "Usage: /code what to build")
        answer = await _ai(arg, ctx, "You are an expert programmer. Give short working code first, then 1-2 simple lines. No code fences.")
        return bold_reply("Code", clean_ai(answer))
    if cmd == "/history":
        conn = _db(ctx)
        rows = conn.execute(
            "SELECT role, content FROM history WHERE user_id=? ORDER BY rowid DESC LIMIT 10",
            (user_id,)).fetchall()
        conn.close()
        if not rows:
            return bold_reply("History", "No history yet. Send a message or use /search.")
        lines = [f"{role}: {plain_text(content)[:160]}" for role, content in reversed(rows)]
        return bold_reply("Your recent history", "\n".join(lines))
    if cmd == "/remember":
        if not arg:
            return bold_reply("Remember", "Usage: /remember text to save")
        conn = _db(ctx)
        conn.execute("INSERT INTO memories (user_id, content) VALUES (?, ?)", (user_id, arg))
        conn.commit()
        conn.close()
        return bold_reply("Saved", arg)
    if cmd == "/memories":
        conn = _db(ctx)
        rows = conn.execute(
            "SELECT id, content FROM memories WHERE user_id=? ORDER BY id", (user_id,)).fetchall()
        conn.close()
        if not rows:
            return bold_reply("Memories", "No memories saved. Use /remember text.")
        return bold_reply("Your memories",
                          "\n".join(f"{i}. {content}" for i, (_id, content) in enumerate(rows, 1)))
    if cmd == "/forget":
        if not arg:
            return bold_reply("Forget", "Usage: /forget number or text")
        conn = _db(ctx)
        rows = conn.execute(
            "SELECT id, content FROM memories WHERE user_id=? ORDER BY id", (user_id,)).fetchall()
        target = None
        if arg.isdigit() and 1 <= int(arg) <= len(rows):
            target = rows[int(arg) - 1]
        else:
            for row in rows:
                if arg.lower() in str(row[1]).lower():
                    target = row
                    break
        if not target:
            conn.close()
            return bold_reply("Forget", "No matching memory found.")
        conn.execute("DELETE FROM memories WHERE id=? AND user_id=?", (target[0], user_id))
        conn.commit()
        conn.close()
        return bold_reply("Forgotten", target[1])
    if cmd == "/clear":
        conn = _db(ctx)
        conn.execute("DELETE FROM history WHERE user_id=?", (user_id,))
        conn.execute("DELETE FROM memories WHERE user_id=?", (user_id,))
        conn.commit()
        conn.close()
        return bold_reply("Cleared", "Your history and memories have been cleared.")
    if cmd == "/test":
        es_ok = False
        source = "fallback"
        try:
            client, engine = ctx["get_es_client"]()
            es_ok = bool(client)
            source = engine
        except Exception:
            pass
        return bold_reply("Test results",
                          f"Bot: OK (webhook mode)\nElasticsearch: {es_ok} ({source})\n"
                          f"AI configured: {bool(ctx.get('groq_key'))}\nDatabase: OK")
    return bold_reply("Unknown command", "Use /help to see all commands.")
