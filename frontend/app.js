// BioMedScholar AI 1.6.5 PREMIUM (Harden-V1) | Research Intelligence & Multi-Modal Analysis
// Force browser update - unique id: 20260323...

// Use 'var' (which can be redeclared) or check if it exists first
if (typeof isLocal === 'undefined') {
    var isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
}

var isNative = window.location.origin.includes('capacitor://') || window.location.origin.includes('http://localhost') || window.location.hostname === '';

/**
 * Robustly ensures authors data is an array of strings.
 * Handles strings, JSON-stringified arrays, CSV, and weird objects.
 */
function ensureAuthorsArray(authors) {
    if (authors === null || authors === undefined) return [];
    if (Array.isArray(authors)) return authors.map(String);

    if (typeof authors === 'string') {
        let clean = authors.trim();
        if (clean.startsWith('[') && clean.endsWith(']')) {
            try {
                const parsed = JSON.parse(clean.replace(/'/g, '"'));
                return Array.isArray(parsed) ? parsed.map(String) : [String(parsed)];
            } catch (e) {
                clean = clean.substring(1, clean.length - 1);
            }
        }
        if (clean.includes(';')) {
            return clean.split(';').map(a => a.trim()).filter(a => a.length > 0);
        }
        // No comma split: "Smith, John" is ONE author, not two.
        return clean.length > 0 ? [clean] : [];
    }
    return [String(authors)];
}

/**
 * Truncates text to a specified length
 */
function truncate(text, length) {
    if (!text) return '';
    const t = String(text).replace(/\s+/g, ' ').trim();
    if (t.length <= length) return t;
    const cut = t.substring(0, length);
    const sp = cut.lastIndexOf(' ');
    return (sp > length * 0.6 ? cut.substring(0, sp) : cut).replace(/[.,;:]$/, '') + '…';
}


/* --- Remaining-bugs helpers (Discussion/date/authors/persistence) --- */
function safeStoredJson(key, fallback) {
    try {
        const v = JSON.parse(localStorage.getItem(key) || 'null');
        return (v === null || v === undefined) ? fallback : v;
    } catch (e) { return fallback; }
}
function getResultAuthors(r) {
    if (!r) return [];
    const raw = (r.metadata && r.metadata.authors) || r.authors ||
        (r.metadata && r.metadata.sponsor) || r.sponsor || [];
    return ensureAuthorsArray(raw)
        .map(a => String(a).trim())
        .filter(a => a && !['n/a', 'unknown', 'none'].includes(a.toLowerCase()));
}
function getResultJournal(r) {
    if (!r) return '';
    const j = String((r.metadata && r.metadata.journal) || r.journal || '').trim();
    return ['n/a', 'unknown', 'unknown journal', 'none'].includes(j.toLowerCase()) ? '' : j;
}
function normalizeSavedItem(item) {
    if (!item || typeof item !== 'object') return null;
    const m = item.metadata || {};
    const authors = getResultAuthors(item);
    const journal = getResultJournal(item);
    return {
        ...item, id: String(item.id),
        year: item.year || m.publication_year || m.year || '',
        authors: authors.length ? authors : (item.authors || []),
        journal: journal || item.journal || '',
        metadata: { ...m,
            authors: (m.authors && ensureAuthorsArray(m.authors).length) ? m.authors : authors,
            journal: journal || m.journal || '',
            pmid: m.pmid || item.pmid || '', nct_id: m.nct_id || item.nct_id || '' }
    };
}
function loadReadingListFromStorage() {
    const stored = safeStoredJson('readingList', []);
    if (!Array.isArray(stored)) return readingList;
    const loaded = [];
    stored.forEach(item => {
        try {
            const normalized = normalizeSavedItem(item);
            if (normalized && normalized.title &&
                !loaded.some(x => x.id === normalized.id)) {
                loaded.push(normalized);
            }
        } catch (e) { console.warn('Skipping unreadable saved article', e); }
    });
    // Storage is the source of truth after reload. This also repairs
    // the panel if an older cached script left in-memory state empty
    // while the Saved button state survived in localStorage.
    readingList = loaded;
    return readingList;
}
function persistReadingList() {
    try {
        readingList = readingList.map(normalizeSavedItem).filter(Boolean);
        localStorage.setItem('readingList', JSON.stringify(readingList));
        return true;
    } catch (e) {
        // Quota: retry without abstracts (title/metadata/date still persist)
        try {
            const slim = readingList.map(i => ({ ...i, abstract: '' }));
            localStorage.setItem('readingList', JSON.stringify(slim));
            return true;
        } catch (e2) { console.warn('Reading list persist failed', e2); return false; }
    }
}
function extractDiscussionText(result) {
    const text = String((result && (result.abstract || result.full_text)) || '').trim();
    if (!text) return '';
    const labels = 'Discussion|Conclusions?|Interpretation|Implications?|Summary';
    const m = text.match(new RegExp('(?:^|\\n|\\s)(' + labels + ')\\s*[:\\-]\\s*([\\s\\S]+?)(?=\\n\\s*(?:Background|Methods?|Results?|Conclusions?|Discussion|Funding|Trial registration)\\s*[:\\-]|$)', 'i'));
    if (m && m[2].trim().length > 30) return m[1] + ': ' + m[2].trim();
    return '';
}
function renderDiscussionTab(result, externalUrl) {
    const el = document.getElementById('modal-discussion-content');
    if (!el || !result) return;
    const disc = extractDiscussionText(result);
    const abstract = String(result.abstract || '').trim();
    const sentences = abstract.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/)
        .filter(s => s.length > 40);
    const keyPoints = sentences.slice(-3);
    const authors = getResultAuthors(result);
    const journal = getResultJournal(result);
    const date = (typeof getResultDateDisplay === 'function') ? getResultDateDisplay(result, '') : '';
    el.innerHTML = `
        <div class="discussion-block">
            <h3>Discussion</h3>
            ${disc ? formatAbstractHtml(disc)
                   : '<p>No separate discussion section is available in the retrieved record. Use the key points below and open the source for the full discussion.</p>'}
        </div>
        ${keyPoints.length ? `<div class="discussion-block"><h3>Key points from the abstract</h3>
            <ul class="abstract-list">${keyPoints.map(s => `<li>${escapeHtml(s)}</li>`).join('')}</ul></div>` : ''}
        <div class="discussion-block"><h3>Discuss this paper</h3>
            <ul class="abstract-list">
                <li>What is the main finding${journal ? ' reported in ' + escapeHtml(journal) : ''}${date ? ' (' + escapeHtml(date) + ')' : ''}?</li>
                <li>Who was studied, and can the result apply to other patients?</li>
                <li>What are the limitations, and what should be studied next?</li>
            </ul>
            ${authors.length ? `<p><strong>Authors:</strong> ${escapeHtml(authors.join(', '))}</p>` : ''}
            <div class="discussion-actions">
                <button class="modal-btn modal-btn-primary" data-discuss="1">Ask Maverick AI</button>
                ${externalUrl ? `<a class="modal-btn" href="${externalUrl}" target="_blank" rel="noopener">Open source</a>` : ''}
            </div>
        </div>`;
    const btn = el.querySelector('.discussion-actions button');
    if (btn) btn.onclick = () => askMaverickAbout(
        'Discuss this paper in simple words. Title: ' + result.title +
        '. Abstract: ' + abstract.slice(0, 1200));
}

var isNgrok = window.location.hostname.includes('ngrok-free') || window.location.hostname.includes('ngrok.io');
var isFirebase = window.location.hostname.includes('web.app') || window.location.hostname.includes('firebaseapp.com');
var isVercel = window.location.hostname.includes('vercel.app');

// Backend URLs for different environments
// Main biomedical search API
var HF_BACKEND_URL = 'https://sasidhara123-maverick-ai-bot.hf.space/api/v1'; // patched backend (date_from/date_to, alpha, sort); old biomed-scholar-api ignores filters

// Maverick AI Bot (same API space - endpoints served under /api/v1/)
var MAVERICK_API_URL = 'https://sasidhara123-maverick-ai-bot.hf.space/api/v1';

var API_BASE_URL = isLocal ? 'http://localhost:8000/api/v1' : HF_BACKEND_URL;

if (isNative) {
    API_BASE_URL = HF_BACKEND_URL;
}

// Serper.dev API Key (Google Search)
var SERPER_API_KEY = localStorage.getItem('serper_api_key') || "YOUR_SERPER_API_KEY_HERE";

// Ensure API URL is used correctly in health checks
window.isBackendOnline = false;

// Firebase Configuration
// REPLACE THESE VALUES WITH YOUR FIREBASE PROJECT CONFIGURATION
var firebaseConfig = {
    apiKey: "AIzaSyAGDU8IdYYVEufji3vTz6xBGCrI4uDmXjE",
    authDomain: "biomed-scholar.firebaseapp.com",
    projectId: "biomed-scholar",
    storageBucket: "biomed-scholar.firebasestorage.app",
    messagingSenderId: "115477996356",
    appId: "1:115477996356:web:395f8f1ce760de94812d11",
    measurementId: "G-CGJ5B74CEQ"
};

// Initialize Firebase (Auth & Firestore)
var auth, db;
if (typeof firebase !== 'undefined') {
    try {
        firebase.initializeApp(firebaseConfig);
        auth = firebase.auth();
        db = firebase.firestore();
    } catch (e) {
        console.error("Firebase initialization failed:", e);
    }
}

// State
var currentFilters = {
    source: 'all',
    dateRange: 'any',
    dateFrom: null,
    dateTo: null,
    sortBy: 'relevance',
    useReranking: true,
    highlightMatches: true,
    alpha: 50,
    articleTypes: ['research', 'review', 'systematic-review', 'meta-analysis', 'rct', 'case-study']
};

var searchHistory = safeStoredJson('searchHistory', []);
if (!Array.isArray(searchHistory)) searchHistory = [];
var readingList = safeStoredJson('readingList', []);
if (!Array.isArray(readingList)) readingList = [];
readingList = readingList.map(normalizeSavedItem).filter(Boolean)
    .filter((item, i, arr) => arr.findIndex(x => x.id === item.id) === i);
var currentResults = [];
var currentQuery = '';
var currentPage = 1;
var resultsPerPage = 10;
var currentView = 'list';
var currentCitationArticle = null;
var currentCitationFormat = 'apa';
var currentSearchAbortController = null;
var isGeminiEnabled = false;
var geminiSession = null;

// Auth State
var currentUser = safeStoredJson('currentUser', null);

// Notification State (declared in Advanced Notification System)

// Suggestions for autocomplete
var suggestions = [
    'COVID-19 vaccine efficacy',
    'cancer immunotherapy',
    'diabetes treatment',
    'Alzheimers disease',
    'heart disease prevention',
    'mRNA vaccines',
    'CRISPR gene editing',
    'antibiotic resistance',
    'mental health treatment',
    'obesity management',
    'clinical trials phases',
    'drug interactions'
];

// Randomizable Suggested Queries for Welcome State
if (typeof SUGGESTED_QUERIES === 'undefined') {
    var SUGGESTED_QUERIES = [
        { title: 'Vaccine Heart Health', icon: '🫀', tag: 'Cardiology', desc: 'Investigate cardiac safety profiles and long-term studies of mRNA technologies.', query: 'Long-term effects of mRNA vaccines on heart health' },
        { title: 'Sickle Cell CRISPR', icon: '🧬', tag: 'Genetics', desc: 'Explore cutting-edge gene therapy clinical trials and regulatory pathways for blood disorders.', query: 'CRISPR gene editing in sickle cell anemia treatments' },
        { title: 'Gut-Brain Axis', icon: '🧠', tag: 'Neurology', desc: 'Analyze how intestinal microbial diversity influences neuroinflammation and cognitive decline.', query: 'Gut microbiome role in Alzheimers disease progression' },
        { title: 'AI in Oncology', icon: '🤖', tag: 'Oncology', desc: 'Review the efficacy of machine learning models in detecting occult metastases from imaging data.', query: 'Artificial Intelligence applications in metastatic breast cancer screening' },
        { title: 'Precision Oncology', icon: '🎯', tag: 'Oncology', desc: 'Targeting specific genetic mutations in advanced Stage IV lung cancer therapies.', query: 'Precision medicine and genetic targeting in Stage IV lung cancer' },
        { title: 'T-Cell Therapy', icon: '🛡️', tag: 'Immunology', desc: 'Evolution of CAR T-cell therapy in treating resistant B-cell lymphomas and leukemia.', query: 'CAR T-cell therapy efficacy in resistant B-cell lymphoma' },
        { title: 'Microplastic Impact', icon: '🌊', tag: 'Environmental', desc: 'Biological consequences of microplastic accumulation in human vascular tissues.', query: 'Impact of microplastics on human cardiovascular system' },
        { title: 'Sleep & Heart', icon: '💤', tag: 'Cardiology', desc: 'The role of circadian rhythms in regulating blood pressure and stroke risk factors.', query: 'Circadian rhythm disruption and hypertension risk' }
    ];
}

// Related search mappings
if (typeof relatedSearches === 'undefined') {
    var relatedSearches = {
        'covid': ['COVID-19 symptoms', 'COVID-19 treatment', 'COVID-19 long term effects', 'mRNA vaccines'],
        'vaccine': ['vaccine efficacy', 'vaccine side effects', 'mRNA technology', 'herd immunity'],
        'cancer': ['cancer immunotherapy', 'chemotherapy', 'cancer prevention', 'oncology research'],
        'diabetes': ['diabetes type 2', 'insulin resistance', 'diabetes management', 'glucose monitoring'],
        'heart': ['cardiovascular disease', 'heart attack prevention', 'blood pressure', 'cholesterol']
    };
}

// DOM Elements
var headerSearchInput = document.getElementById('header-search-input');
var clearSearchBtn = document.getElementById('clear-search-btn');
var headerSearchBtn = document.getElementById('header-search-btn');
var searchResults = document.getElementById('search-results');
var resultsCount = document.getElementById('results-count');
var statusDot = document.getElementById('status-dot');
var statusText = document.getElementById('status-text');
// Stat elements (using classes for multiple instances)
var pubmedCountVals = document.querySelectorAll('.pubmed-count-val');
var trialsCountVals = document.querySelectorAll('.trials-count-val');
var totalDocsCountVals = document.querySelectorAll('.total-docs-count-val');
var autocompleteDropdown = document.getElementById('autocomplete-dropdown');
var historyItems = document.getElementById('history-items');
var suggestionItems = document.getElementById('suggestion-items');

// QA Elements
var qaInput = document.getElementById('qa-input');
var qaButton = document.getElementById('qa-button');
var qaResults = document.getElementById('qa-results');
var qaIndex = document.getElementById('qa-index');
var maxAnswers = document.getElementById('max-answers');

// Filter Elements
var filterChips = document.querySelectorAll('.filter-chip');
var dateRadios = document.querySelectorAll('input[name="date-range"]');
var customDateRange = document.getElementById('custom-date-range');
var sortBySelect = document.getElementById('sort-by');
var useRerankingCheckbox = document.getElementById('use-reranking');
var highlightMatchesCheckbox = document.getElementById('highlight-matches');
var alphaSlider = document.getElementById('alpha-slider');
var alphaValue = document.getElementById('alpha-value');

// Pagination Elements
var pagination = document.getElementById('pagination');
var prevPageBtn = document.getElementById('prev-page');
var nextPageBtn = document.getElementById('next-page');
var currentPageSpan = document.getElementById('current-page');
var totalPagesSpan = document.getElementById('total-pages');

// ==========================================
// INITIALIZATION
// ==========================================
// ==========================================
// HASH ROUTING HELPER
// ==========================================
/**
 * Parses the URL hash to extract the tab name and optional query params.
 * Handles formats like:
 *   #chat                  → { tab: 'chat', params: URLSearchParams{} }
 *   #chat?prompt=CRISPR    → { tab: 'chat', params: URLSearchParams{prompt: 'CRISPR'} }
 */
function parseHash(hash) {
    const raw = (hash || '').replace(/^#/, '');
    const qIdx = raw.indexOf('?');
    const tab = qIdx === -1 ? raw : raw.slice(0, qIdx);
    const search = qIdx === -1 ? '' : raw.slice(qIdx + 1);
    return { tab: tab.trim().toLowerCase() || 'articles', params: new URLSearchParams(search) };
}

/**
 * After switching to the chat tab, check for a ?prompt= param and
 * auto-fill + auto-submit the chat input.
 */
function applyPromptFromHash(params) {
    const prompt = params.get('prompt');
    if (!prompt || !prompt.trim()) return;

    const input = document.getElementById('chat-input');
    if (!input) return;

    input.value = decodeURIComponent(prompt).trim();
    input.style.height = 'auto';
    input.style.height = input.scrollHeight + 'px';

    // Small delay so the tab has fully rendered before submit
    setTimeout(() => {
        handleChatSubmit();
        // Clean the prompt from the URL after submitting so refreshing doesn't re-submit
        window.history.replaceState(null, null, '#chat');
    }, 300);
}

async function init() {
    console.log('BioMedScholar AI: Initializing Application...');

    try {
        initTheme();
        initResponsiveSidebar();
        initEventListeners();

        // Initialize layout based on hash (supports ?prompt= deep-link)
        const { tab: initialTab, params: initialParams } = parseHash(window.location.hash);
        switchTab(initialTab);
        if (initialTab === 'chat') {
            applyPromptFromHash(initialParams);
        }

        initKeyboardShortcuts();
        initDynamicScroll();
        initScrollReveal();
        loadReadingListFromStorage();
        updateReadingListCount();
        renderReadingList();
        updateLoginUI();
        updateNotificationUI();
        renderSuggestedQueries();

        // Non-blocking health check
        checkHealth().catch(err => console.warn('Early health check failed:', err));
        // Load statistics (uses static counts — no network call)
        loadStatistics();

        // Detect Gemini Nano (Chrome Prompt API)
        initGeminiNano();

        console.log('BioMedScholar AI: Initialization Complete.');
    } catch (error) {
        console.error('BioMedScholar AI: Critical initialization error:', error);
        showToast('Application initialization issue. Some features may be limited.', 'error');
    }
}

function createModal() {
    // Modal is now in static HTML
}

/* ===== Abstract formatting (result detail) =====
   Clean headings/paragraphs/bold labels, preserving every word.
   Handles PubMed structured abstracts (BACKGROUND: ... METHODS: ...)
   and ClinicalTrials.gov descriptions (blank lines, "Study Hypothesis:"). */
const ABSTRACT_LABELS = [
    'Study Hypothesis', 'Primary Outcome Measures', 'Secondary Outcome Measures',
    'Primary Outcome', 'Secondary Outcomes', 'Outcome Measures',
    'Background and Objectives', 'Background', 'Objective', 'Objectives',
    'Purpose', 'Aim', 'Aims', 'Hypothesis', 'Introduction', 'Rationale',
    'Methods', 'Methodology', 'Study Design', 'Design', 'Setting',
    'Participants', 'Patients', 'Population', 'Interventions', 'Intervention',
    'Treatments', 'Treatment', 'Procedures', 'Measurements', 'Outcomes',
    'Results', 'Findings', 'Conclusions', 'Conclusion', 'Discussion',
    'Significance', 'Importance', 'Limitations', 'Keywords', 'Trial Registration',
    'Registration', 'Funding', 'Eligibility', 'Inclusion Criteria',
    'Exclusion Criteria', 'Detailed Description', 'Brief Summary', 'Summary'
];

function formatAbstractHtml(text) {
    let raw = String(text || '').replace(/\r\n?/g, '\n');
    // Source abstracts may carry markup: keep the words, drop the tags.
    raw = raw.replace(/<br\s*\/?>/gi, '\n')
             .replace(/<\/p\s*>/gi, '\n\n')
             .replace(/<[^>]+>/g, '')
             .replace(/&nbsp;/gi, ' ')
             .replace(/&quot;/gi, '"').replace(/&#0?39;|&apos;/gi, "'")
             .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
             .replace(/&amp;/gi, '&');
    raw = raw.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!raw) return '<p>No abstract available.</p>';

    // Structured abstract on one line: break before each known label.
    const labelAlt = ABSTRACT_LABELS
        .slice().sort((a, b) => b.length - a.length)
        .map(l => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    raw = raw.replace(new RegExp('(^|\\n|\\.\\s+)(' + labelAlt + ')\\s*:', 'gi'),
        (m, pre, label) => (pre === '. ' || pre.startsWith('.') ? '.\n\n' : '\n\n') + label + ':');
    raw = raw.replace(/\n{3,}/g, '\n\n').trim();

    const known = new Set(ABSTRACT_LABELS.map(l => l.toLowerCase()));
    const renderParagraph = (para) => {
        const lines = para.split('\n').map(s => s.trim()).filter(Boolean);
        // "Label:" line followed by bullet lines -> heading + list
        if (lines.length > 2 && /^([A-Za-z][A-Za-z0-9 /&()-]{1,45}):$/.test(lines[0]) &&
            lines.slice(1).every(l => /^[-•*]\s+/.test(l))) {
            return '<h4 class="abstract-subheading">' +
                escapeHtml(lines[0].replace(/:$/, '')) + '</h4>' +
                '<ul class="abstract-list">' + lines.slice(1).map(l =>
                    '<li>' + escapeHtml(l.replace(/^[-•*]\s+/, '')) + '</li>').join('') + '</ul>';
        }
        // Bullet lines -> list
        if (lines.length > 1 && lines.every(l => /^[-•*]\s+/.test(l))) {
            return '<ul class="abstract-list">' + lines.map(l =>
                '<li>' + escapeHtml(l.replace(/^[-•*]\s+/, '')) + '</li>').join('') + '</ul>';
        }
        const joined = lines.join(' ');
        // Label-only line -> subheading (e.g. "Study Hypothesis:")
        const labelOnly = joined.match(/^([A-Za-z][A-Za-z0-9 /&()-]{1,45}):?$/);
        if (labelOnly && (known.has(labelOnly[1].trim().toLowerCase()) ||
            labelOnly[1].trim().split(/\s+/).length <= 4)) {
            return '<h4 class="abstract-subheading">' + escapeHtml(labelOnly[1].trim()) + '</h4>';
        }
        // "Label: rest of paragraph" -> bold label, text preserved
        const labelled = joined.match(/^([A-Za-z][A-Za-z0-9 /&()-]{1,45}):\s+([\s\S]+)$/);
        if (labelled && (known.has(labelled[1].trim().toLowerCase()) ||
            labelled[1].trim().split(/\s+/).length <= 4)) {
            return '<p><strong class="abstract-label">' + escapeHtml(labelled[1].trim()) +
                ':</strong> ' + escapeHtml(labelled[2].trim()) + '</p>';
        }
        return '<p>' + escapeHtml(joined) + '</p>';
    };

    return raw.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
        .map(renderParagraph).join('');
}

function openArticleModal(resultId, fallbackTitle = null) {
    // Convert resultId to string for comparison to handle numeric vs string IDs
    const idStr = String(resultId);

    let result = currentResults.find(r => String(r.id) === idStr);

    // Fallback to reading list if not found in current results
    if (!result) {
        result = readingList.find(r => String(r.id) === idStr);
    }

    if (!result) {
        console.warn('Article not found in local memory, attempting external redirect:', resultId);
        let type = 'pubmed';
        if (idStr.toUpperCase().startsWith('NCT')) type = 'clinical_trials';

        const url = getExternalUrl({
            source: type,
            id: resultId,
            pmid: type === 'pubmed' ? resultId : null,
            nct_id: type !== 'pubmed' ? resultId : null
        });

        if (url) {
            window.open(url, '_blank');
        } else if (fallbackTitle && fallbackTitle !== 'undefined') {
            window.open(`https://scholar.google.com/scholar?q=${encodeURIComponent(fallbackTitle)}`, '_blank');
        } else {
            // Last resort if ID contains some digits at least
            const match = idStr.match(/\d+/);
            if (match) {
                window.open(`https://pubmed.ncbi.nlm.nih.gov/${match[0]}/`, '_blank');
            } else {
                showToast('Article details not available locally.', 'info');
            }
        }
        return;
    }

    const modal = document.getElementById('article-detail-modal');
    if (!modal) return;

    // Store current article ID for keyboard shortcuts (S, C)
    window.currentArticleId = result.id;

    // Populate modal content
    document.getElementById('modal-article-title').textContent = result.title;
    const abstractText = result.abstract || 'No abstract available.';
    const abstractEl = document.getElementById('modal-article-abstract');
    abstractEl.innerHTML = formatAbstractHtml(abstractText);
    abstractEl.dataset.rawAbstract = abstractText;

    // Reset Gemini Summary Section
    const geminiSection = document.getElementById('gemini-summary-section');
    if (geminiSection) {
        geminiSection.classList.add('hidden');
        document.getElementById('gemini-summary-text').innerHTML = '';

        if (isGeminiEnabled && abstractText.length > 50) {
            geminiSection.classList.remove('hidden');
            const summaryBtn = document.getElementById('gen-gemini-summary-btn');
            if (summaryBtn) {
                summaryBtn.classList.remove('hidden');
                summaryBtn.innerHTML = '✨ Summarize with Gemini Nano';
                summaryBtn.disabled = false;
            }
        }
    }

    // Authors/journal may be top-level (live PubMed) or in metadata (ES)
    let authors = getResultAuthors(result);
    if (typeof authors === 'string') {
        if (authors.trim().startsWith('[') && authors.trim().endsWith(']')) {
            try {
                const parsed = JSON.parse(authors.replace(/'/g, '"'));
                authors = Array.isArray(parsed) ? parsed : [parsed];
            } catch (e) {
                authors = authors.substring(1, authors.length - 1).split(',').map(a => a.trim());
            }
        } else if (authors.includes(',')) {
            authors = authors.split(',').map(a => a.trim());
        } else {
            authors = [authors];
        }
    }
    authors = authors.filter(a => a && typeof a === 'string');
    const journalName = getResultJournal(result);
    const dateDisplay = getResultDateDisplay(result, '');

    // Metadata...
    const metaHtml = `
        <div class="meta-item">
            <div class="meta-label">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="2" y1="12" x2="22" y2="12" />
                    <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                </svg>
                <span>Source</span>
            </div>
            <span class="meta-value source-pill">${result.source === 'pubmed' ? 'PubMed' : 'Clinical Trial'}</span>
        </div>
        <div class="meta-item">
            <div class="meta-label">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                    <line x1="16" y1="2" x2="16" y2="6" />
                    <line x1="8" y1="2" x2="8" y2="6" />
                    <line x1="3" y1="10" x2="21" y2="10" />
                </svg>
                <span>Date</span>
            </div>
            <span class="meta-value">${dateDisplay}</span>
        </div>
        <div class="meta-item">
            <div class="meta-label">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                <span>Authors</span>
            </div>
            <span class="meta-value">${escapeHtml(authors.length > 0 ? authors.join(', ') : (result.source === 'pubmed' ? 'Multiple Authors' : 'Scientific Group'))}</span>
        </div>
        <div class="meta-item">
            <div class="meta-label">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
                    <path d="M6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
                </svg>
                <span>Journal</span>
            </div>
            <span class="meta-value">${escapeHtml(journalName || (result.source === 'pubmed' ? 'PubMed' : 'ClinicalTrials.gov'))}</span>
        </div>
    `;

    const metaGrid = modal.querySelector('.article-meta-grid');
    if (metaGrid) {
        metaGrid.innerHTML = metaHtml;
        if (!dateDisplay) {
            const items = metaGrid.querySelectorAll('.meta-item');
            if (items[1]) items[1].style.display = 'none'; // Date item
        }
    }

    const externalUrl = getExternalUrl(result);

    // Show modal
    const overlay = document.querySelector('.article-modal-overlay');
    if (overlay) {
        overlay.classList.add('open');
        overlay.scrollTop = 0;
        const modalBox = overlay.querySelector('.article-modal');
        if (modalBox) modalBox.scrollTop = 0;
        document.body.style.overflow = 'hidden';

        // Store current ID for reference
        window.currentArticleId = result.id;

        // Reset tabs to summary
        switchModalTab('summary');

        // Populate Full Text Tab
        const fulltextPreview = document.getElementById('modal-fulltext-content');
        if (fulltextPreview) {
            fulltextPreview.innerHTML = formatAbstractHtml(result.abstract || result.full_text || 'No preview available.');
        }

        renderDiscussionTab(result, externalUrl);
        const fulltextLink = document.getElementById('modal-fulltext-link');
        if (fulltextLink) {
            fulltextLink.href = externalUrl || '#';
            fulltextLink.style.display = externalUrl ? 'flex' : 'none';
        }
    }
}

function closeArticleModal() {
    const modal = document.getElementById('article-detail-modal');
    modal.classList.remove('open');
    document.body.style.overflow = '';
    window.currentArticleId = null;
}



function closeAllModals() {
    closeArticleModal();
    hideAutocomplete();
    // Close other panels
    const readingListPanel = document.getElementById('reading-list-panel');
    if (readingListPanel && readingListPanel.classList.contains('open')) {
        toggleReadingList();
    }
}

function initDynamicScroll() {
    const progressBar = document.getElementById('scroll-progress');
    const backToTopBtn = document.getElementById('back-to-top');

    window.addEventListener('scroll', () => {
        const winScroll = document.body.scrollTop || document.documentElement.scrollTop;

        // Update Progress Bar
        const height = document.documentElement.scrollHeight - document.documentElement.clientHeight;
        const scrolled = (winScroll / height) * 100;
        if (progressBar) progressBar.style.width = scrolled + "%";

        // Show/Hide Back to Top
        if (backToTopBtn) {
            if (winScroll > 300) {
                backToTopBtn.classList.add('show');
            } else {
                backToTopBtn.classList.remove('show');
            }
        }
    });
}

function initScrollReveal() {
    const observerOptions = {
        threshold: 0.1,
        rootMargin: '0px 0px -50px 0px'
    };

    const observer = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
            if (entry.isIntersecting) {
                entry.target.classList.add('revealed');
                observer.unobserve(entry.target);
            }
        });
    }, observerOptions);

    window.revealObserver = observer;
}

function initEventListeners() {
    // Search
    headerSearchBtn?.addEventListener('click', performSearch);
    headerSearchInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            hideAutocomplete();
            performSearch();
        }
    });

    // Autocomplete
    headerSearchInput?.addEventListener('input', () => {
        handleSearchInput();
    });
    headerSearchInput?.addEventListener('focus', showAutocomplete);
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.header-search')) {
            hideAutocomplete();
        }
    });

    // Tab Navigation
    document.querySelectorAll('.nav-tab').forEach(tab => {
        if (tab.dataset.tab) {
            tab.addEventListener('click', () => switchTab(tab.dataset.tab));
        }
    });

    // View Toggle
    document.querySelectorAll('.view-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.view-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentView = btn.dataset.view;
            applyViewMode();
        });
    });

    // Logo Click -> Reset Search
    const logo = document.querySelector('.scholar-logo');
    if (logo) {
        logo.addEventListener('click', (e) => {
            e.preventDefault();
            resetSearch();
        });
    }

    // Filter Chips (Source Type)
    filterChips?.forEach(chip => {
        chip.addEventListener('click', () => {
            const filterValue = chip.dataset.filter;
            toggleQuickFilter('source', filterValue);
        });
    });

    // Date Range
    dateRadios?.forEach(radio => {
        radio.addEventListener('change', () => {
            currentFilters.dateRange = radio.value;
            if (radio.value === 'custom') {
                customDateRange?.classList.remove('hidden');
            } else {
                customDateRange?.classList.add('hidden');
                // Trigger fresh search for date range
                if (currentQuery) {
                    performSearch();
                }
            }
        });
    });

    sortBySelect?.addEventListener('change', () => {
        currentFilters.sortBy = sortBySelect.value;
        if (currentQuery) {
            performSearch();
        }
    });

    // AI Options
    useRerankingCheckbox?.addEventListener('change', () => {
        currentFilters.useReranking = useRerankingCheckbox.checked;
    });

    highlightMatchesCheckbox?.addEventListener('change', () => {
        currentFilters.highlightMatches = highlightMatchesCheckbox.checked;
        if (currentResults.length > 0) {
            displayCurrentResults();
        }
    });

    // Alpha Slider
    alphaSlider?.addEventListener('input', (e) => {
        const value = parseInt(e.target.value);
        currentFilters.alpha = value;
        updateAlphaLabel(value);

        // Update quick alpha slider if it exists
        const quickSlider = document.getElementById('quick-alpha-slider');
        if (quickSlider) quickSlider.value = value;
    });

    alphaSlider?.addEventListener('change', () => {
        if (currentQuery) {
            performSearch();
        }
    });



    // Article Type Checkboxes
    const articleTypeCheckboxes = document.querySelectorAll('#article-type-filters input[type="checkbox"]');
    articleTypeCheckboxes.forEach(checkbox => {
        checkbox.addEventListener('change', () => {
            const checkedTypes = Array.from(articleTypeCheckboxes)
                .filter(cb => cb.checked)
                .map(cb => cb.value);
            currentFilters.articleTypes = checkedTypes;
            if (currentResults.length > 0) {
                displayCurrentResults();
            }
        });
    });

    // Chatbot
    document.getElementById('chat-send-btn')?.addEventListener('click', () => handleChatSubmit(false));
    document.getElementById('chat-input')?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleChatSubmit();
        }
    });

    // Custom date inputs
    document.getElementById('date-from')?.addEventListener('change', (e) => {
        currentFilters.dateFrom = e.target.value ? parseInt(e.target.value) : null;
        if (currentQuery) {
            performSearch();
        }
    });
    document.getElementById('date-to')?.addEventListener('change', (e) => {
        currentFilters.dateTo = e.target.value ? parseInt(e.target.value) : null;
        if (currentQuery) {
            performSearch();
        }
    });

    // Pagination
    prevPageBtn?.addEventListener('click', () => {
        if (currentPage > 1) {
            currentPage--;
            displayCurrentResults();
            scrollToResults();
        }
    });

    nextPageBtn?.addEventListener('click', () => {
        const totalPages = Math.ceil(currentResults.length / resultsPerPage);
        if (currentPage < totalPages) {
            currentPage++;
            displayCurrentResults();
            scrollToResults();
        }
    });

    // Citation tabs
    document.querySelectorAll('.citation-tab').forEach(tab => {
        tab.addEventListener('click', () => {
            document.querySelectorAll('.citation-tab').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentCitationFormat = tab.dataset.format;
            updateCitationText();
        });
    });

    // Online/Offline Status Listeners
    window.addEventListener('online', () => {
        console.log('Network status: ONLINE');
        const sDot = document.getElementById('status-dot');
        const sText = document.getElementById('status-text');
        if (sDot) {
            sDot.classList.remove('offline');
            sDot.classList.add('online');
        }
        if (sText) sText.textContent = 'Online';
        if (window.updateSystemStatus) window.updateSystemStatus(); // Trigger immediate check
    });

    window.addEventListener('offline', () => {
        console.log('Network status: OFFLINE');
        const sDot = document.getElementById('status-dot');
        const sText = document.getElementById('status-text');
        if (sDot) {
            sDot.classList.remove('online');
            sDot.classList.add('offline');
        }
    });

    // Header Menu Toggle
    window.toggleHeaderMenu = function (e) {
        if (e) e.stopPropagation();
        document.getElementById('header-menu')?.classList.toggle('hidden');
    };

    window.toggleHistoryDropdown = function (e) {
        if (e) e.stopPropagation();
        const searchInput = document.getElementById('header-search-input');
        if (searchInput) {
            searchInput.focus();
            showAutocomplete(); // this implicitly shows search history if autocomplete is built
        }
        // Force header menu to close
        document.getElementById('header-menu')?.classList.add('hidden');
    };

    // Results Actions Menu Toggle
    window.toggleResultsMenu = function (e) {
        if (e) e.stopPropagation();
        document.getElementById('results-menu')?.classList.toggle('hidden');
    };

    // Close menu when clicking outside
    window.addEventListener('click', (e) => {
        const headerMenu = document.getElementById('header-menu');
        const resultsMenu = document.getElementById('results-menu');
        const notificationMenu = document.getElementById('notification-dropdown');

        if (headerMenu && !headerMenu.classList.contains('hidden')) {
            if (!headerMenu.contains(e.target) && !e.target.closest('.menu-trigger')) {
                // Close only if clicked outside the menu entirely, not on menu items
                headerMenu.classList.add('hidden');
            }
        }
        if (resultsMenu && !resultsMenu.classList.contains('hidden')) {
            if (!resultsMenu.contains(e.target) && !e.target.closest('.menu-trigger')) {
                resultsMenu.classList.add('hidden');
            }
        }
        if (notificationMenu && !notificationMenu.classList.contains('hidden')) {
            // Close notification dropdown if clicked outside
            // (Exclude clicks on the notification icon itself if it has a specific trigger, though here we open it via header menu)
            if (!notificationMenu.contains(e.target) && !e.target.closest('.menu-item[onclick*="toggleNotifications"]')) {
                notificationMenu.classList.add('hidden');
            }
        }
    });

    // Hash Routing for Tabs — supports ?prompt= deep-link
    window.addEventListener('hashchange', () => {
        const { tab, params } = parseHash(window.location.hash);
        switchTab(tab);
        if (tab === 'chat') {
            applyPromptFromHash(params);
        }
    });
}

function initKeyboardShortcuts() {
    console.log('BioMedScholar AI: Keyboard shortcuts enabled.');
    document.addEventListener('keydown', (e) => {
        // Ignore if typing in input
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) {
            if (e.key === 'Escape') {
                e.target.blur();
                hideAutocomplete();
            }
            return;
        }

        const isMod = e.ctrlKey || e.metaKey;

        // Ctrl+K - Focus search
        if (isMod && e.key === 'k') {
            e.preventDefault();
            headerSearchInput?.focus();
        }

        // Ctrl+Shift+F - Reserved for future use
        // if (isMod && e.shiftKey && e.key === 'F') {
        //     e.preventDefault();
        // }

        // Ctrl+E - Export results
        if (isMod && e.key === 'e') {
            e.preventDefault();
            if (currentResults.length > 0) {
                exportResults('csv');
            } else {
                showToast('No results to export', 'info');
            }
        }

        // ? - Show keyboard shortcuts
        if (e.key === '?') {
            showKeyboardShortcuts();
        }

        // H - Show help guide
        if (e.key.toLowerCase() === 'h' && !isMod && !e.shiftKey) {
            showHelpModal();
        }

        // 1 - Switch tabs (only Research Desk remains)
        if (e.key === '1' && !isMod) switchTab('articles');

        // B - Toggle reading list
        if ((e.key.toLowerCase() === 'b') && !isMod) {
            toggleReadingList();
        }


        // N - Toggle Notifications
        if ((e.key.toLowerCase() === 'n') && !isMod) {
            toggleNotifications();
        }

        // D - Toggle dark mode
        if ((e.key.toLowerCase() === 'd') && !isMod) {
            toggleTheme();
        }

        // Z - Toggle Zen mode
        if ((e.key.toLowerCase() === 'z') && !isMod) {
            toggleZenMode();
        }

        // S - Share first selected article or current modal article
        if (e.key.toLowerCase() === 's' && !isMod) {
            const articleModal = document.getElementById('article-detail-modal');
            if (articleModal && articleModal.classList.contains('open')) {
                shareArticleFromModal();
            }
        }

        // C - Cite current modal article
        if (e.key.toLowerCase() === 'c' && !isMod) {
            const articleModal = document.getElementById('article-detail-modal');
            if (articleModal && articleModal.classList.contains('open') && window.currentArticleId) {
                let result = currentResults.find(r => String(r.id) === String(window.currentArticleId));
                if (!result) result = readingList.find(r => String(r.id) === String(window.currentArticleId));
                if (result) {
                    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(result))));
                    openCitationModal(b64);
                }
            }
        }

        // Home - Scroll to top
        if (e.key === 'Home' && !isMod) {
            window.scrollTo({ top: 0, behavior: 'smooth' });
        }

        // G - Toggle sidebar/filters
        if (e.key.toLowerCase() === 'g' && !isMod) {
            toggleSidebar();
        }

        // F - Toggle fullscreen
        if (e.key.toLowerCase() === 'f' && !isMod) {
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.();
            } else {
                document.exitFullscreen?.();
            }
        }

        // Arrow keys for pagination
        if (e.key === 'ArrowLeft' && currentPage > 1 && !isMod) {
            currentPage--;
            displayCurrentResults();
        }
        if (e.key === 'ArrowRight' && !isMod) {
            const totalPages = Math.ceil(currentResults.length / resultsPerPage);
            if (currentPage < totalPages) {
                currentPage++;
                displayCurrentResults();
            }
        }

        // Ctrl+A - Smart Select (add/remove all visible results)
        if (isMod && e.key === 'a') {
            e.preventDefault();
            smartSelectResults();
        }

        // T - Quick Type Filter (cycle through article types)
        if (e.key.toLowerCase() === 't' && !isMod && !e.shiftKey) {
            e.preventDefault();
            cycleTypeFilter();
        }

        // Y - Quick Date Filter (cycle through date ranges)
        if (e.key.toLowerCase() === 'y' && !isMod && !e.shiftKey) {
            e.preventDefault();
            cycleDateFilter();
        }

        // V - View Toggle (switch between list and compact)
        if (e.key.toLowerCase() === 'v' && !isMod && !e.shiftKey) {
            e.preventDefault();
            toggleViewMode();
        }

        // J - Focus next result
        if (e.key.toLowerCase() === 'j' && !isMod && !e.shiftKey) {
            e.preventDefault();
            focusNextResult();
        }

        // K - Focus previous result
        if (e.key.toLowerCase() === 'k' && !isMod && !e.shiftKey) {
            e.preventDefault();
            focusPreviousResult();
        }

        // Escape - Close modals and dropdowns
        if (e.key === 'Escape') {
            const modals = document.querySelectorAll('.modal.open, .article-modal-overlay.open');
            if (modals.length > 0) {
                modals.forEach(m => m.classList.remove('open'));
                document.body.style.overflow = '';
            } else {

                document.getElementById('autocomplete-dropdown')?.classList.add('hidden');
                closeArticleModal();
                closeShortcutsModal();
            }
        }
    });
}

// ==========================================
// USER PROFILE & AUTH (MOCK)
// ==========================================
function updateLoginUI() {
    const headerRight = document.querySelector('.header-right');
    const loginBtn = document.querySelector('.login-btn');

    // Remove existing user menu if any
    const existingMenu = document.getElementById('user-menu-btn');
    if (existingMenu) existingMenu.remove();

    if (currentUser) {
        if (loginBtn) loginBtn.style.display = 'none';

        // Add Avatar
        const userMenu = document.createElement('div');
        userMenu.id = 'user-menu-btn';
        userMenu.className = 'header-icon-btn';
        const displayName = currentUser.name || currentUser.displayName || 'U';
        userMenu.innerHTML = `
            <div class="user-avatar" style="width: 32px; height: 32px; background: var(--primary-blue); border-radius: 50%; color: white; display: flex; align-items: center; justify-content: center; font-weight: bold; cursor: pointer;">
                ${displayName.charAt(0)}
            </div>
        `;
        userMenu.onclick = toggleUserProfile;
        headerRight.appendChild(userMenu);
    } else {
        if (loginBtn) loginBtn.style.display = 'flex';
    }
}

// function openLoginModal moved to auth section



/**
 * Handles Google Sign-In using Firebase Auth
 */
/**
 * Handles Google Sign-In using Firebase Auth
 */
function mockLogin() {
    handleGoogleLogin();
}


/**
 * Handles Logout
 */
/**
 * Handles Logout
 */
function mockLogout() {
    handleLogout();
}


function toggleUserProfile() {
    // Create/Show a simple profile dropdown or modal
    // Reuse the demo concept

    const existingProfile = document.getElementById('profile-dropdown');
    if (existingProfile) {
        existingProfile.remove();
        return;
    }

    const profile = document.createElement('div');
    profile.id = 'profile-dropdown';
    profile.style.cssText = `
        position: absolute;
        top: 70px;
        right: 20px;
        background: var(--bg-primary);
        border: 1px solid var(--border-color);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-xl);\n        width: 280px;\n        padding: 20px;\n        z-index: 2000;\n    `;

    const displayName = currentUser.name || currentUser.displayName || 'User';
    const displayRole = currentUser.role || 'Researcher';

    profile.innerHTML = `
        <div style="text-align: center; margin-bottom: 16px;">
            <div style="width: 60px; height: 60px; background: var(--primary-blue); border-radius: 50%; color: white; display: flex; align-items: center; justify-content: center; font-size: 24px; font-weight: bold; margin: 0 auto 10px;">
                ${displayName.charAt(0)}
            </div>
            <h3 style="margin: 0; font-size: 16px;">${displayName}</h3>
            <span style="font-size: 12px; color: var(--text-muted);">${displayRole}</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 16px; text-align: center;">
            <div style="background: var(--bg-tertiary); padding: 8px; border-radius: var(--radius-md);">
                <div style="font-weight: bold; color: var(--primary-blue);">${readingList.length}</div>
                <div style="font-size: 11px; color: var(--text-secondary);">Saved</div>
            </div>
            <div style="background: var(--bg-tertiary); padding: 8px; border-radius: var(--radius-md);">
                <div style="font-weight: bold; color: var(--primary-blue);">${searchHistory.length}</div>
                <div style="font-size: 11px; color: var(--text-secondary);">Searches</div>
            </div>
        </div>
        <button onclick="mockLogout()" style="width: 100%; padding: 8px; background: transparent; border: 1px solid var(--border-color); border-radius: var(--radius-full); cursor: pointer; color: var(--google-red);">Sign Out</button>
    `;

    document.body.appendChild(profile);

    // Close on click outside
    const closeHandler = (e) => {
        if (!profile.contains(e.target) && !e.target.closest('#user-menu-btn')) {
            profile.remove();
            document.removeEventListener('click', closeHandler);
        }
    };
    setTimeout(() => document.addEventListener('click', closeHandler), 10);
}

// ==========================================
// AUTOCOMPLETE
// ==========================================
function handleSearchInput() {
    const query = headerSearchInput.value.trim().toLowerCase();

    // Show/hide clear button
    if (clearSearchBtn) {
        if (query.length > 0) {
            clearSearchBtn.classList.remove('hidden');
        } else {
            clearSearchBtn.classList.add('hidden');
        }
    }

    if (query.length === 0) {
        showAutocomplete();
        return;
    }

    // Filter suggestions
    const filteredSuggestions = suggestions.filter(s =>
        s.toLowerCase().includes(query)
    ).slice(0, 5);

    // Update suggestions
    suggestionItems.innerHTML = filteredSuggestions.map(s => `
        <div class="autocomplete-item" onclick="selectSuggestion('${escapeHtml(s)}')">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
            </svg>
            <span>${highlightMatch(s, query)}</span>
        </div>
    `).join('');

    showAutocomplete();
}

function showAutocomplete() {
    const query = headerSearchInput.value.trim();

    // Update history items with Timeline look
    if (searchHistory.length === 0) {
        historyItems.innerHTML = '';
    } else {
        historyItems.innerHTML = searchHistory.slice(0, 5).map(h => {
            const hQuery = typeof h === 'string' ? h : h.query;
            const timeStr = typeof h === 'object' && h.timestamp ? new Date(h.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';

            return `
                <div class="autocomplete-item timeline-item" onclick="selectSuggestion(this.querySelector('.history-query-text').textContent)">
                    <div class="timeline-marker"></div>
                    <div class="timeline-content">
                        <span class="history-query-text">${escapeHtml(hQuery)}</span>
                        ${timeStr ? `<span class="timeline-time">${timeStr}</span>` : ''}
                    </div>
                </div>
            `;
        }).join('');
    }

    // Show/hide sections
    const historySection = document.getElementById('search-history-section');
    const suggestionsSection = document.getElementById('suggestions-section');

    if (historySection) {
        // Show history if it exists and EITHER there's no query OR there's a match? 
        // Standard UX: show history when focused and empty.
        historySection.style.display = (searchHistory.length > 0 && !query) ? 'block' : 'none';
    }

    if (suggestionsSection) {
        // Show suggestions only if there's a query
        suggestionsSection.style.display = query ? 'block' : 'none';
    }

    // Hide entire dropdown if both sections are empty
    if ((!searchHistory.length || query) && !query) {
        // No history and no query -> hide
        hideAutocomplete();
        return;
    }

    autocompleteDropdown?.classList.remove('hidden');
}

function hideAutocomplete() {
    autocompleteDropdown?.classList.add('hidden');
}

function selectSuggestion(query) {
    headerSearchInput.value = query;
    hideAutocomplete();
    performSearch();
}

function clearSearchHistory(event) {
    if (event) event.stopPropagation();
    searchHistory = [];
    localStorage.setItem('searchHistory', JSON.stringify([]));
    showAutocomplete();
    showToast('Search history cleared', 'info');
}

// Recent searches removed

// function renderRecentChips removed

function highlightMatch(text, query) {
    if (!query) return escapeHtml(text);
    const regex = new RegExp(`(${escapeRegex(query)})`, 'gi');
    return escapeHtml(text).replace(regex, '<mark>$1</mark>');
}

function escapeRegex(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ==========================================
// TAB & VIEW MANAGEMENT
// ==========================================
function switchTab(tabName) {
    // Basic validation — sanitise the hash value
    const validTabs = ['articles', 'chat', 'trends'];
    tabName = (tabName || '').trim().toLowerCase();
    if (!validTabs.includes(tabName)) tabName = 'articles';


    // Update hash for deep linking (replaceState avoids back-button bloat)
    const newHash = '#' + tabName;
    if (window.location.hash !== newHash) {
        window.history.replaceState(null, null, newHash);
    }

    // ── Nav tabs ──────────────────────────────────────────────────────────
    document.querySelectorAll('.nav-tab').forEach(t => t.classList.remove('active'));
    document.querySelector(`.nav-tab[data-tab="${tabName}"]`)?.classList.add('active');

    // ── Tab content: hide ALL, then show the right one ────────────────────
    document.querySelectorAll('.tab-content').forEach(c => {
        c.classList.remove('active');
        c.style.display = 'none';
    });

    const targetContent = document.getElementById(`${tabName}-tab`);
    if (targetContent) {
        targetContent.classList.add('active');
        targetContent.style.display = 'flex';
        targetContent.style.flexDirection = 'column';
    }

    // ── Layout classes ────────────────────────────────────────────────────
    const mainContainer = document.querySelector('.main-container');
    const scholarMain = document.querySelector('.scholar-main');

    // Always reset first
    document.body.classList.remove('chat-mode');
    scholarMain?.classList.remove('no-padding');
    mainContainer?.classList.remove('full-width');

    if (tabName === 'chat') {
        document.body.classList.add('chat-mode');
        mainContainer?.classList.add('full-width');
        scholarMain?.classList.add('no-padding');
        // Auto-load chat welcome / history if empty
        const historyContainer = document.getElementById('chat-history');
        if (historyContainer && historyContainer.children.length <= 1) {
            loadMaverickHistory();
        }
    } else if (tabName === 'trends') {
        renderTrendsChart();
    }
}

// loadMaverickHistory is defined later in the file with Firebase support.

function renderChatWelcome() {
    const history = document.getElementById('chat-history');
    if (!history) return;
    history.innerHTML = `
        <div class="chat-welcome-message" style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100%; padding: 40px 20px; box-sizing: border-box;">
            <div class="welcome-logo" style="background: linear-gradient(135deg, #4285f4, #0d47a1); color: white; border-radius: 16px; width: 56px; height: 56px; display: flex; align-items: center; justify-content: center; margin-bottom: 24px; box-shadow: 0 8px 16px rgba(0, 86, 210, 0.2); animation: float 3s ease-in-out infinite;">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
                    <polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline>
                    <line x1="12" y1="22.08" x2="12" y2="12"></line>
                </svg>
            </div>
            <h2 style="font-size: 28px; font-weight: 800; letter-spacing: -0.02em; background: linear-gradient(135deg, #1a73e8, #0d47a1); -webkit-background-clip: text; -webkit-text-fill-color: transparent; margin: 0 0 12px 0;">Research AI Chat</h2>
            <p style="color: var(--text-secondary); max-width: 440px; margin: 0 auto 4px; font-size: 16px; line-height: 1.6; opacity: 0.9;">Search & synthesise from 24,000+ biomedical articles.</p>
            <p style="color: var(--text-muted); max-width: 440px; margin: 0 auto 32px; font-size: 13px; line-height: 1.5; opacity: 0.8;">Powered by <strong>gpt-oss:120b-cloud (Claude Code) via Groq</strong></p>
            
            <div style="width: 100%; max-width: 480px;">
                <div style="display: flex; flex-direction: column; gap: 12px;">
                    <button class="chat-example-btn" style="display: flex; align-items: center; gap: 12px; width: 100%; background: var(--bg-primary); border: 1px solid var(--border-color); padding: 14px 20px; border-radius: 14px; cursor: pointer; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); text-align: left;" onclick="sendChatMessage('Summarize latest CRISPR breakthroughs')">
                        <span style="font-size: 18px;">🧬</span>
                        <div style="flex: 1;">
                            <div style="font-weight: 600; font-size: 14px; color: var(--text-primary);">Summarize CRISPR breakthroughs</div>
                            <div style="font-size: 12px; color: var(--text-muted);">Get a synthesis of recent gene-editing discoveries</div>
                        </div>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                    </button>
                    
                    <button class="chat-example-btn" style="display: flex; align-items: center; gap: 12px; width: 100%; background: var(--bg-primary); border: 1px solid var(--border-color); padding: 14px 20px; border-radius: 14px; cursor: pointer; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); text-align: left;" onclick="sendChatMessage('Compare mRNA vaccine side effects versus traditional platforms')">
                        <span style="font-size: 18px;">💉</span>
                        <div style="flex: 1;">
                            <div style="font-weight: 600; font-size: 14px; color: var(--text-primary);">mRNA vs Traditional Vaccines</div>
                            <div style="font-size: 12px; color: var(--text-muted);">Compare safety profiles and clinical efficacy</div>
                        </div>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                    </button>

                    <button class="chat-example-btn" style="display: flex; align-items: center; gap: 12px; width: 100%; background: var(--bg-primary); border: 1px solid var(--border-color); padding: 14px 20px; border-radius: 14px; cursor: pointer; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); text-align: left;" onclick="sendChatMessage('Latest immunotherapy and CAR-T cell therapy trials for cancer')">
                        <span style="font-size: 18px;">🔬</span>
                        <div style="flex: 1;">
                            <div style="font-weight: 600; font-size: 14px; color: var(--text-primary);">Cancer Immunotherapy Trials</div>
                            <div style="font-size: 12px; color: var(--text-muted);">CAR-T cells, PD-1/PD-L1 inhibitors, and more</div>
                        </div>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                    </button>

                    <button class="chat-example-btn" style="display: flex; align-items: center; gap: 12px; width: 100%; background: var(--bg-primary); border: 1px solid var(--border-color); padding: 14px 20px; border-radius: 14px; cursor: pointer; transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1); text-align: left;" onclick="sendChatMessage('Neuroinflammation and its role in depression and PTSD')">
                        <span style="font-size: 18px;">🧠</span>
                        <div style="flex: 1;">
                            <div style="font-weight: 600; font-size: 14px; color: var(--text-primary);">Neuroinflammation & Mental Health</div>
                            <div style="font-size: 12px; color: var(--text-muted);">Explore the brain-immune axis in depression and PTSD</div>
                        </div>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
                    </button>
                </div>
            </div>
            
            <style>
                @keyframes float {
                    0% { transform: translateY(0px); }
                    50% { transform: translateY(-10px); }
                    100% { transform: translateY(0px); }
                }
                .chat-example-btn:hover {
                    background: var(--bg-secondary) !important;
                    border-color: var(--primary-blue) !important;
                    transform: translateX(4px);
                    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
                }
            </style>
        </div>
    `;
}

if (typeof trendsChart === 'undefined') {
    var trendsChart = null;
}
if (typeof distributionChart === 'undefined') {
    var distributionChart = null;
}

function updateTrendsDashboard() {
    const ctxTrend = document.getElementById('trendsChart');
    const ctxDist = document.getElementById('distributionChart');
    if (!ctxTrend) return;

    // Reset charts if they exist
    if (trendsChart) trendsChart.destroy();
    if (distributionChart) distributionChart.destroy();

    const results = currentResults || [];
    const isDark = document.body.classList.contains('dark-theme');
    const textColor = isDark ? '#e8eaed' : '#3c4043';
    const gridColor = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.05)';

    // Update Processed Count Card
    const processedCount = document.getElementById('trends-processed-count');
    if (processedCount) processedCount.textContent = results.length;

    if (results.length === 0) {
        // Handle empty state for charts
        const emptyState = '<div class="empty-state">Perform a search to see real-time insights</div>';
        document.getElementById('trends-topics-cloud').innerHTML = emptyState;
        document.getElementById('trends-journals-list').innerHTML = emptyState;
        return;
    }

    // 1. DATA AGGREGATION
    const yearCounts = {};
    const journalCounts = {};
    const typeCounts = { 'Research': 0, 'Review': 0, 'Clinical Trial': 0, 'Other': 0 };
    const keywords = {};

    let totalAge = 0;
    const currentYear = new Date().getFullYear();

    results.forEach(r => {
        // Years
        const dateStr = getResultDate(r);
        const yearMatch = dateStr.match(/\d{4}/);
        if (yearMatch) {
            const year = yearMatch[0];
            yearCounts[year] = (yearCounts[year] || 0) + 1;
            totalAge += (currentYear - parseInt(year));
        }

        // Journals
        const journal = getResultJournal(r) || (r.source === 'pubmed' ? 'PubMed' : 'ClinicalTrials.gov');
        journalCounts[journal] = (journalCounts[journal] || 0) + 1;

        // Types
        const type = (r.metadata?.article_type || '').toLowerCase();
        if (type.includes('review')) typeCounts['Review']++;
        else if (type.includes('clinical') || r.source === 'clinical_trials') typeCounts['Clinical Trial']++;
        else if (type.includes('research') || type.includes('article')) typeCounts['Research']++;
        else typeCounts['Other']++;

        // Keywords from Title (top words > 4 chars)
        const words = (r.title || '').toLowerCase().split(/\W+/);
        words.forEach(w => {
            if (w.length > 5 && !['between', 'results', 'clinical', 'studies', 'study', 'research'].includes(w)) {
                keywords[w] = (keywords[w] || 0) + 1;
            }
        });
    });

    // Update Avg Age metric
    const avgAgeValue = document.querySelector('.metric-card:nth-child(3) .metric-value');
    if (avgAgeValue) {
        const avg = results.length > 0 ? (totalAge / results.length).toFixed(1) : '0.0';
        avgAgeValue.textContent = `${avg} Yrs`;
    }

    // Update Clinical Trials count metric
    const trialsValue = document.querySelector('.metric-card:nth-child(4) .metric-value');
    if (trialsValue) {
        trialsValue.textContent = typeCounts['Clinical Trial'];
    }

    // 2. MAIN TREND CHART (Line)
    const sortedYears = Object.keys(yearCounts).sort();
    const trendLabels = sortedYears.slice(-8); // Last 8 years found
    const trendData = trendLabels.map(y => yearCounts[y]);

    trendsChart = new Chart(ctxTrend, {
        type: 'line',
        data: {
            labels: trendLabels,
            datasets: [{
                label: 'Publications',
                data: trendData,
                borderColor: '#1a73e8',
                backgroundColor: 'rgba(26, 115, 232, 0.1)',
                fill: true,
                tension: 0.4,
                pointRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { mode: 'index', intersect: false }
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: textColor } },
                y: { grid: { color: gridColor }, ticks: { color: textColor, stepSize: 1, beginAtZero: true } }
            }
        }
    });

    // 3. DISTRIBUTION CHART (Doughnut)
    if (ctxDist) {
        distributionChart = new Chart(ctxDist, {
            type: 'doughnut',
            data: {
                labels: Object.keys(typeCounts),
                datasets: [{
                    data: Object.values(typeCounts),
                    backgroundColor: ['#1a73e8', '#34a853', '#fabc05', '#ea4335'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                cutout: '70%',
                plugins: {
                    legend: { position: 'bottom', labels: { color: textColor, padding: 15, font: { size: 11 } } }
                }
            }
        });
    }

    // 4. TOPICS CLOUD
    const topTopics = Object.entries(keywords)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(entry => entry[0]);

    const topicsCloud = document.getElementById('trends-topics-cloud');
    if (topicsCloud) {
        topicsCloud.innerHTML = topTopics.map(t => `<div class="topic-tag">${t}</div>`).join('');
    }

    // 5. JOURNALS LIST
    const topJournals = Object.entries(journalCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

    const journalsList = document.getElementById('trends-journals-list');
    if (journalsList) {
        journalsList.innerHTML = topJournals.map(j => `
            <div class="journal-item">
                <span class="journal-name" title="${j[0]}">${truncate(j[0], 30)}</span>
                <span class="journal-count">${j[1]}</span>
            </div>
        `).join('');
    }
}

function setViewMode(mode) {
    currentView = mode;

    // Update buttons
    const listBtn = document.getElementById('view-list-btn');
    const compactBtn = document.getElementById('view-compact-btn');

    if (mode === 'list') {
        listBtn?.classList.add('active');
        compactBtn?.classList.remove('active');
    } else {
        listBtn?.classList.remove('active');
        compactBtn?.classList.add('active');
    }

    applyViewMode();
}

function applyViewMode() {
    const resultsList = document.querySelector('.results-list');
    if (resultsList) {
        if (currentView === 'compact') {
            resultsList.classList.add('compact');
        } else {
            resultsList.classList.remove('compact');
        }
    }

    // Manage toolbar visibility - only show if there are results
    const toolbar = document.getElementById('results-toolbar');
    if (toolbar) {
        if (currentResults && currentResults.length > 0) {
            toolbar.classList.remove('hidden');
        } else {
            toolbar.classList.add('hidden');
        }
    }
}

/**
 * Filters the currently displayed results on the clientside
 */
function filterResultsList() {
    // Both inputs should be synced if they both exist
    const toolbarInput = document.getElementById('results-filter-input');
    const sidebarInput = document.getElementById('sidebar-filter-input');

    const filterText = (toolbarInput?.value || sidebarInput?.value || '').toLowerCase().trim();

    if (toolbarInput) toolbarInput.value = filterText;
    if (sidebarInput) sidebarInput.value = filterText;

    displayCurrentResults();
}

function filterResultsLocally() {
    filterResultsList();
}

/**
 * Toggles all abstracts open/closed (conceptually: in detailed view)
 */
if (typeof allAbstractsExpanded === 'undefined') {
    var allAbstractsExpanded = false;
}
function toggleAllAbstracts() {
    allAbstractsExpanded = !allAbstractsExpanded;
    const btn = document.getElementById('expand-all-btn');

    // This is more of a "View Mode" helper if we had collapsible cards
    // For now, since abstracts are always there in 'list' mode, let's make it
    // toggle a 'collapsed' class on the cards themselves if they are too long
    document.querySelectorAll('.result-snippet').forEach(snippet => {
        if (allAbstractsExpanded) {
            snippet.style.webkitLineClamp = 'initial';
            snippet.style.maxHeight = 'none';
        } else {
            snippet.style.webkitLineClamp = '3';
            snippet.style.maxHeight = '';
        }
    });

    if (btn) {
        btn.innerHTML = allAbstractsExpanded ? `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="17 11 12 6 7 11"/><polyline points="17 18 12 13 7 18"/>
            </svg>
            Collapse All
        ` : `
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="7 13 12 18 17 13"/><polyline points="7 6 12 11 17 6"/>
            </svg>
            Expand All
        `;
    }
}

/**
 * Copies URLs of all currently selected articles
 */
function copySelectedUrls() {
    if (selectedArticles.size === 0) {
        showToast('No articles selected', 'info');
        return;
    }

    const urls = [];
    selectedArticles.forEach(id => {
        const result = currentResults.find(r => String(r.id) === String(id));
        if (result) {
            const externalUrl = getExternalUrl(result);
            const url = externalUrl || window.location.href;
            urls.push(`${result.title}\n${url}`);
        }
    });

    navigator.clipboard.writeText(urls.join('\n\n')).then(() => {
        showToast(`Copied ${urls.length} URLs to clipboard`, 'success');
    });
}

/**
 * Toggles the history dropdown in the header
 */
function saveSearchHistory(query) {
    if (!query) return;

    // Remove if already exists to move to top
    searchHistory = searchHistory.filter(h => {
        const hQuery = typeof h === 'string' ? h : h.query;
        return hQuery !== query;
    });

    // Add to top with timestamp
    searchHistory.unshift({
        query: query,
        timestamp: Date.now()
    });

    // Keep only last 20
    searchHistory = searchHistory.slice(0, 20);

    localStorage.setItem('searchHistory', JSON.stringify(searchHistory));

    // Update UI components
    renderHistoryDropdown();
}

function toggleHistoryDropdown() {
    const dropdown = document.getElementById('history-header-dropdown');
    if (!dropdown) return;

    const isHidden = dropdown.classList.contains('hidden');

    // Close other dropdowns


    if (isHidden) {
        renderHistoryDropdown();
        dropdown.classList.remove('hidden');

        // Close on click outside
        const closeHistory = (e) => {
            if (!dropdown.contains(e.target) && !e.target.closest('.history-btn')) {
                dropdown.classList.add('hidden');
                document.removeEventListener('click', closeHistory);
            }
        };
        setTimeout(() => document.addEventListener('click', closeHistory), 10);
    } else {
        dropdown.classList.add('hidden');
    }
}

function renderHistoryDropdown() {
    const list = document.getElementById('history-header-list');
    if (!list) return;

    if (searchHistory.length === 0) {
        list.innerHTML = '<div class="empty-state">No search history yet</div>';
        return;
    }

    list.innerHTML = searchHistory.slice(0, 10).map(h => {
        const query = typeof h === 'string' ? h : h.query;
        const timestamp = typeof h === 'object' && h.timestamp ? h.timestamp : null;

        let timeStr = '';
        if (timestamp) {
            const d = new Date(timestamp);
            const datePart = `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
            const timePart = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            timeStr = `${datePart} ${timePart}`;
        }

        return `
            <div class="notification-item" onclick="selectHistoryItem(this.querySelector('.notification-title').textContent)">
                <div class="notification-content">
                    <span class="notification-title">${escapeHtml(query)}</span>
                    <span class="notification-time">${timeStr}</span>
                </div>
            </div>
        `;
    }).join('');
}

function selectHistoryItem(query) {
    headerSearchInput.value = query;
    document.getElementById('history-header-dropdown')?.classList.add('hidden');
    performSearch();
}

function clearHistory() {
    if (confirm('Clear all search history?')) {
        searchHistory = [];
        localStorage.setItem('searchHistory', JSON.stringify([]));
        renderHistoryDropdown();
        showToast('Search history cleared', 'success');
    }
}

function scrollToResults() {
    document.getElementById('results-header')?.scrollIntoView({ behavior: 'smooth' });
}

function updateAlphaLabel(value) {
    let label = '';
    if (value < 25) {
        label = `Keyword-focused (${value}%)`;
    } else if (value < 75) {
        label = `Balanced (${value}%)`;
    } else {
        label = `Semantic-focused (${value}%)`;
    }
    if (alphaValue) alphaValue.textContent = label;
}

// ==========================================
// API HEALTH CHECK
// ==========================================
async function checkHealth() {
    const sDot = document.getElementById('status-dot');
    const sText = document.getElementById('status-text');

    // If browser is explicitly offline, update UI and stop check
    if (!navigator.onLine) {
        console.log('checkHealth: Browser is OFFLINE');
        if (sDot) {
            sDot.classList.remove('online');
            sDot.classList.add('offline');
        }
        if (sText) sText.textContent = 'Offline';
        window.isBackendOnline = false;
        // Schedule retry
        if (window.healthCheckTimer) clearTimeout(window.healthCheckTimer);
        window.healthCheckTimer = setTimeout(checkHealth, 5000);
        return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000); // 10s timeout

    try {
        const response = await fetch(`${API_BASE_URL}/health`, {
            headers: { 'Accept': 'application/json' },
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        // If the space is sleeping (503 etc.), treat as 'Starting...'
        if (!response.ok) {
            if (sDot) { sDot.classList.remove('online'); sDot.classList.add('offline'); }
            if (sText) sText.textContent = response.status === 503 ? 'Starting...' : 'Limited';
            window.isBackendOnline = false;
            return;
        }

        const data = await response.json();

        // Accept: healthy, online, degraded (ES down but API running) — all mean functional
        const isRunning = data.status === 'healthy' || data.status === 'online' ||
            data.status === 'degraded' || response.ok;

        if (isRunning) {
            if (sDot) { sDot.classList.remove('offline'); sDot.classList.add('online'); }
            if (sText) sText.textContent = 'Online';
            window.isBackendOnline = true;
            // Remove demo banner if present
            const banner = document.getElementById('demo-banner');
            if (banner) banner.remove();
        } else {
            if (sDot) { sDot.classList.remove('online'); sDot.classList.add('offline'); }
            if (sText) sText.textContent = 'Limited';
            window.isBackendOnline = false;
        }
    } catch (error) {
        clearTimeout(timeoutId);
        if (sDot) { sDot.classList.remove('online'); sDot.classList.add('offline'); }
        if (sText) sText.textContent = 'Offline';
        window.isBackendOnline = false;
        console.warn('Backend not available:', error.message);
        showDemoBanner();
    } finally {
        if (window.healthCheckTimer) clearTimeout(window.healthCheckTimer);
        window.healthCheckTimer = setTimeout(checkHealth, 30000);
    }
}

function showDemoBanner() {
    if (document.getElementById('demo-banner')) return;

    const banner = document.createElement('div');
    banner.id = 'demo-banner';
    banner.innerHTML = `
        <div class="demo-banner">
            <span>🎨 <strong>Demo Mode</strong> - This is a UI preview. Connect to a backend server for full functionality.</span>
            <button onclick="this.parentElement.remove()">×</button>
        </div>
    `;
    document.body.insertBefore(banner, document.body.firstChild);
}

// ==========================================
// STATISTICS
// ==========================================
async function loadStatistics() {
    try {
        const response = await fetch(`${API_BASE_URL}/statistics`);
        if (!response.ok) throw new Error('Statistics not available');
        const data = await response.json();

        const pubmed = data.pubmed_articles?.document_count || 17464;
        const trials = data.clinical_trials?.document_count || 20493;
        const total = pubmed + trials;

        pubmedCountVals.forEach(el => el.textContent = pubmed.toLocaleString());
        trialsCountVals.forEach(el => el.textContent = trials.toLocaleString());
        totalDocsCountVals.forEach(el => el.textContent = total.toLocaleString());
    } catch (error) {
        console.warn('Backend statistics fetch failed, using known local counts:', error);
        // Fallback to latest known counts
        pubmedCountVals.forEach(el => el.textContent = '17,464');
        trialsCountVals.forEach(el => el.textContent = '20,493');
        totalDocsCountVals.forEach(el => el.textContent = '37,957');
    }
}

// ==========================================
// ==========================================
// ZEN MODE & SCROLL TO TOP
// ==========================================
function toggleZenMode() {
    document.body.classList.toggle('zen-mode');
    const isZen = document.body.classList.contains('zen-mode');
    showToast(isZen ? 'Focus mode enabled' : 'Focus mode disabled', 'info');
}

function scrollToTop() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

// Handle Scroll for Scroll-to-Top button
window.addEventListener('scroll', () => {
    const scrollBtn = document.getElementById('scroll-to-top');
    if (scrollBtn) {
        if (window.scrollY > 500) {
            scrollBtn.classList.remove('hidden');
        } else {
            scrollBtn.classList.add('hidden');
        }
    }
});

async function performSearch() {
    console.log('performSearch() triggered. Query:', headerSearchInput?.value);

    const query = headerSearchInput?.value?.trim();
    if (!query) {
        showToast('Please enter a search query', 'info');
        return;
    }

    currentQuery = query;
    currentPage = 1;
    fetchMaverickInsight(query, true);

    // Save to history
    saveSearchHistory(query);

    // Check for achievements
    if (typeof checkAchievementsStatus === 'function') {
        checkAchievementsStatus();
    }

    if (headerSearchBtn) {
        headerSearchBtn.disabled = true;
        headerSearchBtn.classList.add('loading');
    }

    // Layout is managed by switchTab

    const skeleton = document.getElementById('skeleton-loader');
    const searchLoader = document.getElementById('search-loader');
    const stopBtn = document.getElementById('stop-search-btn');
    const clearBtn = document.getElementById('clear-search-btn');
    const searchResults = document.getElementById('search-results');
    const quickFilters = document.getElementById('quick-filters');

    if (skeleton) skeleton.classList.remove('hidden');
    if (searchLoader) searchLoader.classList.remove('hidden');
    if (stopBtn) stopBtn.classList.remove('hidden');
    if (clearBtn) clearBtn.classList.add('hidden');

    if (searchResults) {
        searchResults.innerHTML = ''; // Clear results while loading
        searchResults.classList.add('hidden');
        searchResults.style.paddingBottom = '0';
    }
    if (quickFilters) quickFilters.classList.add('hidden');

    // Setup AbortController
    if (currentSearchAbortController) currentSearchAbortController.abort();
    currentSearchAbortController = new AbortController();

    try {
        let index = 'both';
        if (currentFilters.source === 'pubmed') index = 'pubmed';
        else if (currentFilters.source === 'clinical_trials') index = 'clinical_trials';
        else if (currentFilters.source === 'google') index = 'google';

        let dateFrom = null;
        let dateTo = null;
        const currentYear = new Date().getFullYear();

        if (currentFilters.dateRange === 'custom') {
            dateFrom = currentFilters.dateFrom;
            dateTo = currentFilters.dateTo;
        } else if (currentFilters.dateRange === '3y') {
            dateFrom = currentYear - 3;
        } else if (currentFilters.dateRange === '5y') {
            dateFrom = currentYear - 5;
        } else if (currentFilters.dateRange === '10y') {
            dateFrom = currentYear - 10;
        } else if (currentFilters.dateRange !== 'any') {
            const yearVal = parseInt(currentFilters.dateRange);
            if (!isNaN(yearVal) && yearVal > 1900) {
                dateFrom = yearVal;
                // If it's a specific year (not a relative range), set dateTo as well for exact match
                if (/^\d{4}$/.test(currentFilters.dateRange)) {
                    dateTo = yearVal;
                }
            }
        }

        const response = await fetch(`${API_BASE_URL}/search`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            signal: currentSearchAbortController.signal,
            body: JSON.stringify({
                query: query,
                index: index,
                max_results: 100,
                alpha: currentFilters.alpha / 100,
                use_reranking: currentFilters.useReranking,
                sort_by: currentFilters.sortBy,
                date_from: dateFrom,
                date_to: dateTo
            })
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`Server returned error: ${response.status} - ${errText}`);
        }

        const data = await response.json();
        currentResults = data.results || [];

        if (data.warning) {
            showToast(data.warning, 'info');
        }

        displayCurrentResults();
        showRelatedSearches(query);

    } catch (error) {
        if (error.name === 'AbortError') {
            console.log('Search aborted by user');
            showToast('Search cancelled', 'info');
            return;
        }
        if (searchResults) {
            searchResults.classList.remove('hidden');
            searchResults.innerHTML = showError(`Search failed: ${error.message}. Please try again.`);
        }
        console.error('Search failed:', error);
    } finally {
        currentSearchAbortController = null;
        if (headerSearchBtn) {
            headerSearchBtn.disabled = false;
            headerSearchBtn.classList.remove('loading');
        }
        // Hide skeleton and loader
        const skeleton = document.getElementById('skeleton-loader');
        const searchLoader = document.getElementById('search-loader');
        const stopBtn = document.getElementById('stop-search-btn');
        const clearBtn = document.getElementById('clear-search-btn');

        if (skeleton) skeleton.classList.add('hidden');
        if (searchLoader) searchLoader.classList.add('hidden');
        if (stopBtn) stopBtn.classList.add('hidden');

        // Show clear button if there's text
        if (clearBtn && headerSearchInput && headerSearchInput.value) {
            clearBtn.classList.remove('hidden');
        }

        if (searchResults) searchResults.classList.remove('hidden');
    }
}

/**
 * Stop searching
 */
function stopSearching() {
    if (currentSearchAbortController) {
        currentSearchAbortController.abort();
        currentSearchAbortController = null;
    }
}

function clearSearchInput() {
    if (headerSearchInput) {
        headerSearchInput.value = '';
        headerSearchInput.focus();
        handleSearchInput();

        // Show welcome state if query is empty
        const welcomeState = document.querySelector('.welcome-state');
        if (welcomeState) {
            welcomeState.style.display = 'flex';
            if (searchResults) searchResults.innerHTML = '';
            searchResults.appendChild(welcomeState);
            renderSuggestedQueries(); // Change cards every time search is cleared
            resultsCount.textContent = 'Ready for research';
            pagination.classList.add('hidden');
            hideFloatingChatButton();
        }
    }
}

function toggleClearButton() {
    // Redundant as handleSearchInput already manages .hidden class
    // but kept as a no-op to prevent ReferenceErrors if called elsewhere
}

/**
 * Fetches synthesized AI insight using Maverick RAG
 */
let _insightToken = 0;
let _insightQuery = '';
let _insightAbort = null;

async function fetchMaverickInsight(query, force = false) {
    const insightBox = document.getElementById('maverick-insight-box');
    const insightContent = document.getElementById('insight-content');
    const insightSources = document.getElementById('insight-sources');

    if (!insightBox || !insightContent || !query) return;
    // Same query already loading/shown: don't refetch on every re-render
    // (filter/sort/page changes call displayCurrentResults repeatedly).
    if (!force && query === _insightQuery) return;
    _insightQuery = query;
    const token = ++_insightToken;
    if (_insightAbort) _insightAbort.abort();
    _insightAbort = new AbortController();
    const isCurrent = () => token === _insightToken && query === currentQuery;

    // Replace any previous query's synthesis immediately with a loading
    // state naming the new query — never leave stale insight on screen.
    insightBox.classList.remove('hidden');
    insightContent.innerHTML = `
        <div class="insight-loading">
            <p>Generating research insight for &ldquo;${escapeHtml(query)}&rdquo;&hellip;</p>
            <div class="insight-loading-line" style="width: 100%"></div>
            <div class="insight-loading-line" style="width: 90%"></div>
            <div class="insight-loading-line" style="width: 70%"></div>
        </div>
    `;
    if (insightSources) insightSources.innerHTML = '';

    try {
        updateSyncStatus('syncing');
        const response = await fetch(`${MAVERICK_API_URL}/maverick/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: _insightAbort.signal,
            body: JSON.stringify({ question:
                'Give a SHORT Research Insight about "' + query + '" in very simple English (maximum 150 words). ' +
                'Use EXACTLY this Markdown format and nothing else:\n' +
                '**Main idea:** one simple sentence.\n\n' +
                '| Point | Simple meaning |\n|---|---|\n' +
                '| **What it is** | short simple words |\n' +
                '| **Why it matters** | short simple words |\n' +
                '| **Key finding** | short simple words |\n\n' +
                '*Takeaway:* one simple sentence.\n' +
                'Rules: **bold** key words, *italic* only for the takeaway label, ' +
                'keep the table separator row |---|---|, no HTML, no extra headings, no long paragraphs.'
            })
        });

        const data = await response.json();
        if (!isCurrent()) return; // slower old query must not overwrite new
        updateSyncStatus('synced');

        if (data.status === 'success') {
            // Process specialized markdown
            const formattedText = formatMaverickResponse(data.answer);

            insightContent.innerHTML = formattedText;

            // Render sources as chips
            if (data.sources && data.sources.length > 0) {
                insightSources.innerHTML = data.sources
                    .filter(a => a.source_type !== 'generated' && a.source_type !== 'error')
                    .map(s => {
                        const sid = s.doc_id || s.source_id || s.id;
                        return `
                        <a href="#" class="insight-source-chip" onclick="openArticleModal('${sid}', '${(s.title || s.source_title || 'Research Source').replace(/'/g, "\\'")}'); return false;">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                                <polyline points="14 2 14 8 20 8"/>
                                <line x1="16" y1="13" x2="8" y2="13"/>
                                <line x1="16" y1="17" x2="8" y2="17"/>
                                <polyline points="10 9 9 9 8 9"/>
                            </svg>
                            ${truncate(s.title || s.source_title || 'Source', 30)}
                        </a>
                    `;
                    }).join('');
            }
        } else if (isCurrent()) {
            _insightQuery = '';
            insightBox.classList.add('hidden');
        }
    } catch (error) {
        if (error.name === 'AbortError' || !isCurrent()) return;
        _insightQuery = '';
        updateSyncStatus('offline');
        console.warn('Maverick Insight failed:', error);
        insightBox.classList.add('hidden');
    }
}

function clearAllQuickFilters() {
    currentFilters = {
        source: 'all',
        dateRange: 'any',
        dateFrom: null,
        dateTo: null,
        sortBy: 'relevance',
        useReranking: true,
        highlightMatches: true,
        alpha: 50,
        language: 'any',
        articleTypes: ['research', 'review', 'systematic-review', 'meta-analysis', 'rct', 'case-study']
    };

    // Reset slider
    const slider = document.getElementById('quick-alpha-slider');
    if (slider) slider.value = 50;
    const alphaSlider = document.getElementById('alpha-slider');
    if (alphaSlider) alphaSlider.value = 50;
    updateAlphaLabel(50);

    // Clear the local keyword filter too — leaving 'wolfram' in the box
    // kept filtering the reset results down to "No matching results".
    ['results-filter-input', 'sidebar-filter-input'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    currentPage = 1;

    updateSidebarUI();

    if (headerSearchInput.value.trim()) {
        performSearch();
    }

    showToast('Filters reset to default', 'info');
}

function toggleQuickFilter(type, value) {
    // Update State
    if (type === 'source') {
        currentFilters.source = (currentFilters.source === value) ? 'all' : value;
    } else if (type === 'dateRange') {
        currentFilters.dateRange = (currentFilters.dateRange === value) ? 'any' : value;
    } else if (type === 'articleTypes') {
        const allTypes = ['research', 'review', 'systematic-review', 'meta-analysis', 'rct', 'case-study'];
        if (currentFilters.articleTypes.length === 1 && currentFilters.articleTypes[0] === value) {
            currentFilters.articleTypes = [...allTypes];
        } else {
            currentFilters.articleTypes = [value];
        }
    } else if (type === 'sortBy') {
        currentFilters.sortBy = value;
    }

    // Update Sidebar UI to match
    updateSidebarUI();

    // Perform Search
    const searchInput = document.getElementById('header-search-input');
    if (searchInput && searchInput.value.trim()) {
        performSearch();
    }
}

function updateSidebarUI() {
    // Update Chips
    document.querySelectorAll('.filter-chip').forEach(c => {
        if (c.dataset.filter === currentFilters.source) c.classList.add('active');
        else c.classList.remove('active');
    });

    // Update Date Radio
    document.querySelectorAll('input[name="date-range"]').forEach(r => {
        r.checked = (r.value === currentFilters.dateRange);
    });

    // Update Quick Filter Chips Logic
    document.querySelectorAll('.quick-filter-chip').forEach(q => {
        const type = q.dataset.type;
        const val = q.dataset.value;
        let isActive = false;

        if (type === 'source') {
            isActive = (currentFilters.source === val);
        } else if (type === 'dateRange') {
            isActive = (currentFilters.dateRange === val);
        } else if (type === 'articleTypes') {
            isActive = (currentFilters.articleTypes.length === 1 && currentFilters.articleTypes[0] === val);
        } else if (type === 'sortBy') {
            isActive = (currentFilters.sortBy === val);
        }

        if (isActive) q.classList.add('active');
        else q.classList.remove('active');
    });

    // Sync left sidebar checkboxes for article types
    const articleTypeCheckboxes = document.querySelectorAll('#article-type-filters input[type="checkbox"]');
    articleTypeCheckboxes.forEach(cb => {
        cb.checked = currentFilters.articleTypes.includes(cb.value);
    });

    // Update Selects
    const sidebarSort = document.getElementById('sort-by');
    if (sidebarSort) sidebarSort.value = currentFilters.sortBy;

    // Update Quick Alpha Slider
    const quickSlider = document.getElementById('quick-alpha-slider');
    if (quickSlider) {
        quickSlider.value = currentFilters.alpha;
    }
}



function displayCurrentResults() {
    const resultsCount = document.getElementById('results-count');
    const searchResults = document.getElementById('search-results');
    const pagination = document.getElementById('pagination');
    const currentPageSpan = document.getElementById('current-page');
    const totalPagesSpan = document.getElementById('total-pages');
    const prevPageBtn = document.getElementById('prev-page');
    const nextPageBtn = document.getElementById('next-page');

    // Trigger AI Insight synthesize if it's page 1
    if (currentPage === 1 && currentQuery) {
        fetchMaverickInsight(currentQuery);
    } else if (!currentQuery) {
        document.getElementById('maverick-insight-box')?.classList.add('hidden');
    }

    if (!currentResults || currentResults.length === 0) {
        if (resultsCount) resultsCount.innerHTML = `No results found for "<strong>${escapeHtml(currentQuery)}</strong>"`;
        if (searchResults) searchResults.innerHTML = showEmptyState('No results found', 'Try different keywords or adjust filters');
        pagination?.classList.add('hidden');
        return;
    }

    // Show filters even if no results match so user can adjust them
    const quickFilters = document.getElementById('quick-filters');
    if (quickFilters) {
        quickFilters.classList.remove('hidden');
        updateSidebarUI();
    }

    // Apply client-side filtering and sorting
    let results = filterAndSortResults(currentResults);

    if (results.length === 0) {
        if (resultsCount) resultsCount.innerHTML = `No results match your filters`;
        if (searchResults) searchResults.innerHTML = showEmptyState('No matching results', 'Try adjusting your filters or search terms');
        pagination?.classList.add('hidden');
        return;
    }

    // Pagination (clamp: a year filter can shrink 100 results to 20 while
    // currentPage is still 10, which would slice an empty page)
    const totalPages = Math.ceil(results.length / resultsPerPage);
    if (currentPage > totalPages) currentPage = totalPages;
    const startIdx = (currentPage - 1) * resultsPerPage;
    const endIdx = startIdx + resultsPerPage;
    const pageResults = results.slice(startIdx, endIdx);

    if (resultsCount) {
        const pubmedResults = results.filter(r => r.source && r.source.toLowerCase().includes('pubmed')).length;
        const googleResults = results.filter(r => r.source === 'google').length;
        const trialsResults = results.length - pubmedResults - googleResults;

        let parts = [];
        if (pubmedResults > 0) parts.push(`${pubmedResults.toLocaleString()} PubMed`);
        if (trialsResults > 0) parts.push(`${trialsResults.toLocaleString()} Trials`);
        if (googleResults > 0) parts.push(`${googleResults.toLocaleString()} Web`);

        const subCountText = parts.length > 0 ? ` (&nbsp;${parts.join(', ')}&nbsp;)` : '';
        resultsCount.innerHTML = `About <strong>${results.length.toLocaleString()}</strong> results${subCountText}`;
    }

    if (searchResults) {
        searchResults.innerHTML = pageResults.map(result => createResultCard(result)).join('');
        applyViewMode();

        // Apply Reveal Observer
        if (window.revealObserver) {
            searchResults.querySelectorAll('.result-card').forEach(card => {
                window.revealObserver.observe(card);
            });
        }

        // Ensure space for floating quick filters
        // No longer needed for sidebar
        // searchResults.style.paddingBottom = '80px';
    }





    // Update pagination
    if (pagination) {
        if (totalPages > 1) {
            pagination.classList.remove('hidden');
            if (currentPageSpan) currentPageSpan.textContent = currentPage;
            if (totalPagesSpan) totalPagesSpan.textContent = totalPages;
            if (prevPageBtn) prevPageBtn.disabled = currentPage === 1;
            if (nextPageBtn) nextPageBtn.disabled = currentPage === totalPages;
        } else {
            pagination.classList.add('hidden');
        }
    }
}


// Trial records have no publication_date: they carry start/posted/completion
// dates (metadata.start_date etc.). Detail views that only read
// publication_date showed "No Date Found" for every clinical trial.
function getResultDate(r) {
    if (!r) return '';
    const m = r.metadata || {};
    const candidates = [
        m.start_date, r.start_date, m.startDate, r.startDate,
        m.first_posted_date, r.first_posted_date,
        m.study_first_post_date, r.study_first_post_date,
        m.last_update_date, r.last_update_date,
        m.last_update_post_date, r.last_update_post_date,
        m.primary_completion_date, r.primary_completion_date,
        m.completion_date, r.completion_date,
        m.publication_date, r.publication_date,
        m.publication_year, r.publication_year,
        r.year, m.year
    ];
    for (const c of candidates) {
        if (c === null || c === undefined) continue;
        const s = String(c).trim();
        if (!s || ['n/a', 'n.d.', 'unknown', 'none'].includes(s.toLowerCase())) continue;
        if (extractYear(s) !== null) return s;
    }
    return '';
}

function getResultDateDisplay(r, fallback = '') {
    return formatDate(getResultDate(r)) || fallback;
}

function getResultYear(r) {
    // Backend returns top-level `year` as a string (e.g. "2020") and has
    // already filtered on it, so it is authoritative. Checking
    // metadata.publication_date first hid 2020 results when that field was
    // stale (e.g. 2026) or "N/A" (extractYear -> null -> filtered out).
    const candidates = [
        r.year, r.metadata?.year,
        r.publication_year, r.metadata?.publication_year,
        r.metadata?.publication_date, r.publication_date,
        r.metadata?.start_date, r.start_date,
        r.metadata?.first_posted_date, r.first_posted_date,
        r.metadata?.last_update_date, r.last_update_date,
        r.metadata?.primary_completion_date, r.primary_completion_date,
        r.metadata?.completion_date, r.completion_date
    ];
    for (const c of candidates) {
        const y = extractYear(c); // handles "2020", 2020, "2020-05-01"
        if (y !== null) return y;
    }
    return null;
}

const QUERY_SYNONYMS = {
    'glp-1': ['glp-1', 'glp1', 'glucagon-like peptide-1', 'glucagon like peptide',
              'semaglutide', 'liraglutide', 'tirzepatide', 'dulaglutide', 'exenatide'],
    'crispr-cas9': ['crispr', 'cas9', 'gene editing'],
    'crispr': ['crispr', 'cas9', 'gene editing'],
    'mrna': ['mrna', 'messenger rna'],
    'covid-19': ['covid-19', 'covid', 'sars-cov-2'],
};

function keywordMatchScore(r, query) {
    const terms = String(query || '').toLowerCase().split(/\s+/).filter(t => t.length > 2);
    if (!terms.length) return 0;
    const title = (r.title || '').toLowerCase();
    const abstract = (r.abstract || '').toLowerCase();
    let hits = 0;
    terms.forEach(t => {
        const variants = QUERY_SYNONYMS[t] || [t];
        if (variants.some(v => title.includes(v))) hits += 2;
        else if (variants.some(v => abstract.includes(v))) hits += 1;
    });
    return hits / (terms.length * 2);
}

// KEY-SEM slider: alpha 0 = pure keyword match, 1 = pure API (semantic) score.
function applyAlphaRanking(results) {
    const alpha = Math.min(1, Math.max(0, (currentFilters.alpha ?? 50) / 100));
    const maxScore = Math.max(...results.map(r => r.score || 0), 0.0001);
    results.forEach(r => {
        const semantic = (r.score || 0) / maxScore;
        const kw = keywordMatchScore(r, currentQuery);
        r._finalScore = (1 - alpha) * kw + alpha * semantic;
        // Saturated semantic scores (all 1.00) let off-topic papers rank
        // beside exact matches for acronym/drug queries like GLP-1.
        // Zero keyword/synonym match -> demote below any real match.
        if (kw === 0) r._finalScore *= 0.25;
    });
    return results;
}

function filterAndSortResults(results) {
    let filtered = [...results];

    // Apply date filter (real publication year only; undated results excluded)
    if (currentFilters.dateRange !== 'any') {
        const currentYear = new Date().getFullYear();
        let minYear = 1900, maxYear = 9999; // ranges: no upper cap (future-dated items kept)
        if (currentFilters.dateRange === 'custom') {
            minYear = currentFilters.dateFrom || 1900;
            maxYear = currentFilters.dateTo || currentYear;
        } else if (currentFilters.dateRange === '3y') minYear = currentYear - 3;
        else if (currentFilters.dateRange === '5y') minYear = currentYear - 5;
        else if (currentFilters.dateRange === '10y') minYear = currentYear - 10;
        else if (/^\d{4}$/.test(currentFilters.dateRange)) {
            minYear = maxYear = parseInt(currentFilters.dateRange);
        }
        filtered = filtered.filter(r => {
            const year = getResultYear(r);
            return year !== null && year >= minYear && year <= maxYear;
        });
    }

    // Apply Article Type Filter
    const allTypes = ['research', 'review', 'systematic-review', 'meta-analysis', 'rct', 'case-study'];
    // Only filter if not all types are selected (optimization)
    if (currentFilters.articleTypes.length < allTypes.length) {
        filtered = filtered.filter(r => {
            // Mock type if missing for demo purposes
            // In a real app, this would come from the API
            let type = (r.metadata?.article_type || r.article_type || '').toLowerCase();

            // If no type, infer from title (simple heuristic for demo)
            if (!type) {
                const titleLower = (r.title || '').toLowerCase();
                const abstractLower = (r.abstract || '').toLowerCase();

                if (titleLower.includes('systematic review') || abstractLower.includes('systematic review')) type = 'systematic-review';
                else if (titleLower.includes('meta-analysis') || abstractLower.includes('meta-analysis')) type = 'meta-analysis';
                else if (titleLower.includes('randomized controlled trial') || titleLower.includes(' rct ')) type = 'rct';
                else if (titleLower.includes('review') || titleLower.includes('overview')) type = 'review';
                else if (titleLower.includes('case study') || titleLower.includes('report')) type = 'case-study';
                else type = 'research';
            } else {
                // Normalize some common types from API
                if (type.includes('systematic review')) type = 'systematic-review';
                else if (type.includes('meta-analysis')) type = 'meta-analysis';
                else if (type.includes('randomized controlled trial') || type === 'rct') type = 'rct';
                else if (type.includes('review')) type = 'review';
                else if (type.includes('case report') || type.includes('case study')) type = 'case-study';
                else if (type.includes('journal article') || type.includes('research')) type = 'research';
                else if (type.includes('interventional') || type.includes('observational')) type = 'research';
            }

            return currentFilters.articleTypes.includes(type);
        });
    }

    // Apply local keyword filter from sidebar or toolbar
    const localFilterInput = document.getElementById('results-filter-input') || document.getElementById('sidebar-filter-input');
    const localFilterText = localFilterInput?.value?.toLowerCase().trim();
    if (localFilterText) {
        filtered = filtered.filter(r => {
            const title = (r.title || '').toLowerCase();
            const abstract = (r.abstract || '').toLowerCase();
            const authors = getResultAuthors(r).join(' ').toLowerCase();
            return title.includes(localFilterText) || abstract.includes(localFilterText) || authors.includes(localFilterText);
        });
    }

    // Apply sorting
    applyAlphaRanking(filtered);
    if (currentFilters.sortBy === 'date_desc') {
        filtered.sort((a, b) => (getResultYear(b) || 0) - (getResultYear(a) || 0)
            || (b._finalScore || 0) - (a._finalScore || 0));
    } else if (currentFilters.sortBy === 'date_asc') {
        filtered.sort((a, b) => (getResultYear(a) || 9999) - (getResultYear(b) || 9999)
            || (b._finalScore || 0) - (a._finalScore || 0));
    } else {
        filtered.sort((a, b) => (b._finalScore || 0) - (a._finalScore || 0));
    }

    return filtered;
}

function extractYear(dateStr) {
    if (!dateStr || dateStr === 'N/A' || dateStr === 'n.d.') return null;
    const str = String(dateStr);
    const match = str.match(/\d{4}/);
    return match ? parseInt(match[0]) : null;
}

function handleQuickAlpha(value) {
    const val = parseInt(value);
    currentFilters.alpha = val;

    // Sync sidebar slider if it exists
    const sidebarSlider = document.getElementById('alpha-slider');
    if (sidebarSlider) {
        sidebarSlider.value = val;
    }

    // Update the visual labels (semantic/keyword mix)
    updateAlphaLabel(val);

    // If we have an active search, re-run it with new alpha weighting
    if (currentQuery) {
        performSearch();
    }
}

function formatDate(dateStr) {
    if (dateStr === null || dateStr === undefined) return '';
    dateStr = String(dateStr).trim();
    if (!dateStr || ['n/a', 'n.d.', 'unknown'].includes(dateStr.toLowerCase())) return '';

    // Handle different date formats
    // Format 1: "YYYY-MM" (e.g., "2024-05")
    // Format 2: "YYYY" (e.g., "2024")  
    // Format 3: "Month YYYY" (e.g., "January 2024")
    // Format 4: "Month Day, YYYY" (e.g., "January 15, 2024")
    // Format 5: ISO date (e.g., "2024-01-15")

    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // Try to parse as YYYY-MM format
    const yyyyMmMatch = dateStr.match(/^(\d{4})-(\d{2})$/);
    if (yyyyMmMatch) {
        const year = yyyyMmMatch[1];
        const monthNum = parseInt(yyyyMmMatch[2]) - 1;
        if (monthNum >= 0 && monthNum < 12) {
            return `${monthNames[monthNum]} ${year}`;
        }
        return year;
    }

    // Try to parse as YYYY only
    const yyyyMatch = dateStr.match(/^(\d{4})$/);
    if (yyyyMatch) {
        return yyyyMatch[1];
    }

    // Try to parse ISO date format (YYYY-MM-DD)
    const isoMatch = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) {
        const year = isoMatch[1];
        const monthNum = parseInt(isoMatch[2]) - 1;
        if (monthNum >= 0 && monthNum < 12) {
            return `${monthNames[monthNum]} ${year}`;
        }
        return year;
    }

    // Return as-is if format not recognized (e.g., "January 2024")
    return dateStr;
}

function showRelatedSearches(query) {
    const relatedContainer = document.getElementById('related-searches');
    const relatedTags = document.getElementById('related-tags');

    if (!relatedContainer || !relatedTags) return;

    // Find related searches
    const queryLower = query.toLowerCase();
    let related = [];

    // Assuming 'related' starts as an empty array: const related = [];

    for (const [key, values] of Object.entries(relatedSearches)) {
        // Basic substring match
        if (queryLower.includes(key)) {
            related.push(...values);
        }
    }

    // Clean up duplicates at the end
    const finalRelatedSearches = [...new Set(related)];
    if (related.length === 0) {
        relatedContainer.classList.add('hidden');
        return;
    }

    // Remove duplicates and limit
    related = [...new Set(related)].filter(r => r.toLowerCase() !== queryLower).slice(0, 5);

    relatedTags.innerHTML = related.map(r =>
        `<button class="related-tag" onclick="setExampleQuery('${escapeHtml(r)}')">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="11" cy="11" r="8"/>
                <path d="M21 21l-4.35-4.35"/>
            </svg>
            ${escapeHtml(r)}
        </button>`
    ).join('');

    relatedContainer.classList.remove('hidden');
}

function createResultCard(result) {
    const isPubMed = result.source && result.source.toLowerCase().includes('pubmed');
    const isGoogle = result.source === 'google';
    const sourceLabel = isGoogle ? 'Web Search' : (isPubMed ? 'PubMed' : 'Clinical Trial');
    const sourceClass = isGoogle ? 'google' : (isPubMed ? 'pubmed' : 'clinical-trial');
    const externalUrl = getExternalUrl(result);
    const isBookmarked = readingList.some(item => String(item.id) === String(result.id));
    const resultDataB64 = btoa(unescape(encodeURIComponent(JSON.stringify(result))));

    // Unified date extraction: authoritative year first (backend string),
    // full date only for display when it agrees with that year.
    const year = getResultYear(result);
    const date = getResultDateDisplay(result, year ? String(year) : '');

    const isRecent = (year || 0) >= 2024;

    // Highlight matches
    let title = escapeHtml(result.title);
    let abstract = result.abstract ? escapeHtml(truncate(result.abstract, 280)) : '';

    if (currentFilters.highlightMatches && currentQuery) {
        const terms = currentQuery.split(/\s+/).filter(t => t.length > 2);
        try {
            terms.forEach(term => {
                const regex = new RegExp(`(${escapeRegex(term)})`, 'gi');
                title = title.replace(regex, '<mark>$1</mark>');
                abstract = abstract.replace(regex, '<mark>$1</mark>');
            });
        } catch (e) {
            console.warn('Highlight regex error', e);
        }
    }

    // Safely grab the raw author data
    const rawAuthors = result.metadata?.authors || result.authors;

    // Force it into an array, guaranteeing .slice() and .join() will always work
    const authorsArray = ensureAuthorsArray(rawAuthors);

    // Build the text safely
    const authorText = (authorsArray.length > 0)
        ? authorsArray.slice(0, 3).join(', ') + (authorsArray.length > 3 ? ' et al.' : '')
        : (isPubMed ? 'Multiple Authors' : 'Scientific Group');

    // Mock type logic (same as in filter)
    let type = result.metadata?.article_type || result.article_type;
    if (!type) {
        const titleLower = (result.title || '').toLowerCase();
        if (titleLower.includes('review') || titleLower.includes('overview')) type = 'Review';
        else if (titleLower.includes('meta-analysis')) type = 'Meta-Analysis';
        else if (titleLower.includes('case study') || titleLower.includes('report')) type = 'Case Study';
        else if (result.source === 'clinical_trials') type = 'Clinical Study';
        else type = 'Research Article';

    }

    return `
        <div class="result-card reveal-item ${selectedArticles.has(String(result.id)) ? 'selected' : ''}" data-id="${result.id}">
            <div class="result-selection">
                <input type="checkbox" ${selectedArticles.has(String(result.id)) ? 'checked' : ''} 
                    onclick="event.stopPropagation(); toggleArticleSelection('${result.id}', this.closest('.result-card'))">
            </div>
            <div class="result-main">
                <a href="#" class="result-title" onclick="openArticleModal('${result.id}'); return false;">
                    ${title}
                </a>
                <div class="result-meta">
                    <span class="meta-source ${sourceClass}">${sourceLabel}</span>
                    <span class="meta-authors">${authorText}</span>
                    ${date ? `<span class="meta-separator">•</span>
                    <span class="meta-date">${date}</span>` : ''}
                    <span class="meta-separator">•</span>
                    <span class="meta-type">${type}</span>
                    ${result.metadata?.nct_id ? `<span class="nct-badge" style="background: rgba(46, 125, 50, 0.1); color: #2e7d32; font-family: monospace; font-weight: 700; padding: 4px 8px; border-radius: 4px; margin-left: 4px; font-size: 11px; border: 1px dashed #2e7d32;">${result.metadata.nct_id}</span>` : ''}
                    ${isRecent ? '<span class="recent-badge">Recent</span>' : ''}

                </div>
                <div class="result-snippet">
                    ${abstract}
                </div>
                <div class="result-actions">
                    <button class="result-action-btn bookmark-btn ${isBookmarked ? 'active' : ''}" onclick="toggleBookmark('${resultDataB64}', this)">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="${isBookmarked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2">
                            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
                        </svg>
                        ${isBookmarked ? 'Saved' : 'Save'}
                    </button>
                    <button class="result-action-btn" onclick="openCitationModal('${resultDataB64}')">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5C7 4 6 9 6 9zM18 9h1.5a2.5 2.5 0 0 0 0-5C17 4 18 9 18 9z" />
                            <path d="M6 22V9M18 22V9" />
                        </svg>
                        Cite
                    </button>
                    <button class="result-action-btn" onclick="shareArticle('${resultDataB64}')">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="18" cy="5" r="3" />
                            <circle cx="6" cy="12" r="3" />
                            <circle cx="18" cy="19" r="3" />
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                            <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                        </svg>
                        Share
                    </button>
                    ${externalUrl ? `<a href="${externalUrl}" target="_blank" rel="noopener" class="result-action-btn primary">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                            <polyline points="15 3 21 3 21 9"/>
                            <line x1="10" y1="14" x2="21" y2="3"/>
                        </svg>
                        Source
                    </a>` : ''}
                    <button class="result-action-btn primary" onclick="askMaverickAbout(currentQuery)" style="background: var(--primary-blue); color: white; border: none; cursor: pointer;">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
                        </svg>
                        Analyze with Maverick
                    </button>
                    <div class="result-score-badge" title="Relevance Score: ${result.score?.toFixed(4) || '0.00'}">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                           <path d="M12 2v20M2 12h20" />
                        </svg>
                        Score: ${result.score?.toFixed(2) || '0.00'}
                    </div>
                </div>
            </div>
        </div>
    `;
}

function getExternalUrl(result) {
    if (!result) return null;

    // Helper to clean PubMed IDs (digits only)
    const cleanPmid = (id) => {
        if (!id) return null;
        const match = String(id).match(/(\d+)/);
        return match ? match[1] : null;
    };

    // Helper to clean Clinical Trial IDs (NCT + 8 digits)
    const cleanNctId = (id) => {
        if (!id) return null;
        let str = String(id).trim().toUpperCase();
        // Extract NCT number if present
        const match = str.match(/NCT(\d{8})/);
        if (match) return match[0];

        // If just 8 digits, prepend NCT
        const digitsMatch = str.match(/^(\d{8})$/);
        if (digitsMatch) return `NCT${digitsMatch[1]}`;

        // Fallback: just return trimmed string if it looks like an ID
        return str.startsWith('NCT') ? str : null;
    };

    // Check if it's a PubMed Article
    if (result.source === 'pubmed') {
        let pmid = result.id || result.pmid || result.metadata?.pmid;
        pmid = cleanPmid(pmid);
        if (pmid) return `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;
    }
    // Check if it's a Clinical Trial
    else if (result.source === 'clinicaltrials' || result.source === 'clinical_trial' || result.source === 'clinical_trials') {
        let nctId = result.id || result.nct_id || result.metadata?.nct_id;
        nctId = cleanNctId(nctId);
        if (nctId) return `https://clinicaltrials.gov/study/${nctId}`;
    }

    // Fallback if URL is already in metadata
    if (result.url) return result.url;
    if (result.link) return result.link;
    if (result.metadata?.url) return result.metadata.url;

    return null;
}

function askMaverickAbout(queryText) {
    // Switch to Chat tab
    switchTab('chat');

    // Set chat input and focus
    setTimeout(() => {
        const input = document.getElementById('chat-input');
        if (input) {
            input.value = queryText;
            input.focus();
            input.style.height = 'auto';
            input.style.height = input.scrollHeight + 'px';

            // Auto-submit the query to Maverick
            handleChatSubmit();
        }
    }, 100);
}

/**
 * Shares an article using Web Share API or clipboard fallback
 */
function shareArticle(b64Data) {
    try {
        const jsonStr = decodeURIComponent(escape(atob(b64Data)));
        const article = JSON.parse(jsonStr);
        const title = article.title;
        const externalUrl = getExternalUrl(article);
        const url = externalUrl || window.location.href;

        const text = `Check out this article: "${title}"`;

        if (navigator.share) {
            navigator.share({
                title: title,
                text: text,
                url: url
            }).catch(err => {
                if (err.name !== 'AbortError') console.error('Share failed:', err);
            });
        } else {
            navigator.clipboard.writeText(`${text} ${url}`).then(() => {
                showToast('Article link copied to clipboard', 'success');
            });
        }
    } catch (error) {
        console.error('Error sharing article:', error);
    }
}

function shareArticleFromModal() {
    if (!window.currentArticleId) return;

    let result = currentResults.find(r => String(r.id) === String(window.currentArticleId));
    if (!result) result = readingList.find(r => String(r.id) === String(window.currentArticleId));

    if (result) {
        const resultDataB64 = btoa(unescape(encodeURIComponent(JSON.stringify(result))));
        shareArticle(resultDataB64);
    }
}

// ==========================================
// READING LIST / BOOKMARKS
// ==========================================
function toggleBookmark(b64Data, button) {
    try {
        const jsonStr = decodeURIComponent(escape(atob(b64Data)));
        const result = JSON.parse(jsonStr);

        const idx = readingList.findIndex(item => String(item.id) === String(result.id));

        if (idx >= 0) {
            readingList.splice(idx, 1);
            button.classList.remove('active');
            button.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
                </svg>
                Save
            `;
            showToast('Removed from reading list', 'info');
        } else {
            readingList.push(normalizeSavedItem({
                ...result,
                savedAt: new Date().toISOString()
            }));
            button.classList.add('active');
            button.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2">
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
                </svg>
                Saved
            `;
            showToast('Added to reading list', 'success');

            // Add notification
            addNotification('success', 'Article Saved', `"${truncate(result.title, 40)}" has been added to your collection.`, {
                category: 'articles',
                priority: 'low'
            });


        }

        persistReadingList();
        updateReadingListCount();
        renderReadingList();
    } catch (error) {
        console.error('Error toggling bookmark:', error);
    }
}

function updateReadingListCount() {
    const countEl = document.getElementById('reading-list-count');
    if (countEl) {
        countEl.textContent = readingList.length;
        countEl.setAttribute('data-count', readingList.length);
    }
    // Check for achievements
    if (typeof checkAchievementsStatus === 'function') {
        checkAchievementsStatus();
    }
}

function toggleReadingList(event) {
    if (event) {
        event.stopPropagation();
    }
    const panel = document.getElementById('reading-list-panel');
    loadReadingListFromStorage();
    panel?.classList.toggle('open');
    renderReadingList();

    // Auto-close Header Menu if open
    const headerMenu = document.getElementById('header-menu');
    if (headerMenu) headerMenu.classList.add('hidden');
}


/**
 * On phones, start with filters collapsed so retrieved documents are
 * immediately visible and clickable. The Show Filters button remains
 * available; an explicit user choice to show filters is respected.
 */
function initResponsiveSidebar() {
    const sidebar = document.getElementById('quick-filters');
    const showBtn = document.getElementById('show-sidebar-btn');
    if (!sidebar || !showBtn) return;

    let savedPreference = null;
    try { savedPreference = localStorage.getItem('sidebarHidden'); } catch (e) {}

    const shouldHide = savedPreference === 'true' ||
        (savedPreference === null && window.matchMedia('(max-width: 760px)').matches);
    sidebar.classList.toggle('hidden', shouldHide);
    showBtn.classList.toggle('hidden', !shouldHide);
}

/**
 * Toggles the visibility of the research filters sidebar.
 */
function toggleSidebar() {
    const sidebar = document.getElementById('quick-filters');
    const showBtn = document.getElementById('show-sidebar-btn');

    if (sidebar) {
        sidebar.classList.toggle('hidden');
        if (showBtn) {
            showBtn.classList.toggle('hidden');
        }

        // Save preference if needed
        const isHidden = sidebar.classList.contains('hidden');
        localStorage.setItem('sidebarHidden', isHidden);
    }
}

function renderReadingList() {
    const container = document.getElementById('reading-list-items');
    if (!container) return;
    loadReadingListFromStorage();

    if (readingList.length === 0) {
        container.innerHTML = `
            <div class="empty-reading-list">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
                </svg>
                <p>No saved articles yet</p>
                <span>Click the bookmark icon on any article to save it</span>
            </div>
        `;
        return;
    }

    container.innerHTML = readingList.map(item => {
        const externalUrl = getExternalUrl(item);
        return `
            <div class="reading-list-item">
                <div class="reading-list-item-content">
                    <a class="reading-list-item-title" href="#" onclick="openArticleModal('${item.id}'); return false;">${escapeHtml(item.title)}</a>
                    <div class="reading-list-item-meta">
                        <span class="meta-date">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"/>
                                <line x1="16" y1="2" x2="16" y2="6"/>
                                <line x1="8" y1="2" x2="8" y2="6"/>
                                <line x1="3" y1="10" x2="21" y2="10"/>
                            </svg>
                            ${getResultDateDisplay(item, '')}
                        </span>
                        ${getResultDateDisplay(item, '') ? '<span class="meta-separator">•</span>' : ''}
                        <span class="meta-source-pill ${item.source === 'pubmed' ? 'source-pubmed' : 'source-clinical'}">
                            ${item.source === 'pubmed' ? 'PubMed' : 'Clinical Trial'}
                        </span>
                    </div>
                </div>
                <div class="reading-list-item-actions">
                    <button class="action-btn details" onclick="openArticleModal('${item.id}')" title="View Details">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                            <circle cx="12" cy="12" r="3"/>
                        </svg>
                        Details
                    </button>
                    <button class="action-btn cite" onclick="openCitationModalById('${item.id}')" title="Cite Article">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
                        </svg>
                        Cite
                    </button>
                    ${externalUrl ? `
                    <a href="${externalUrl}" target="_blank" class="action-btn source" title="Open Source">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                            <polyline points="15 3 21 3 21 9"/>
                            <line x1="10" y1="14" x2="21" y2="3"/>
                        </svg>
                        Source
                    </a>` : ''}
                    <button class="action-btn remove" onclick="removeFromReadingList('${item.id}')" title="Remove from list">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                        </svg>
                        Remove
                    </button>
                </div>
            </div>
        `;
    }).join('');
}

function removeFromReadingList(id) {
    readingList = readingList.filter(item => String(item.id) !== String(id));
    persistReadingList();
    updateReadingListCount();
    renderReadingList();
    showToast('Removed from reading list', 'info');
}

function clearReadingList() {
    if (confirm('Are you sure you want to clear your reading list?')) {
        readingList = [];
        localStorage.setItem('readingList', '[]');
        updateReadingListCount();
        renderReadingList();
        showToast('Reading list cleared', 'success');
    }
}

function exportReadingList(format) {
    if (readingList.length === 0) {
        showToast('Reading list is empty', 'error');
        return;
    }

    if (format === 'csv') {
        const csv = [
            ['Title', 'Source', 'Date', 'Authors', 'Journal', 'URL'].join(','),
            ...readingList.map(item => [
                `"${item.title.replace(/"/g, '""')}"`,
                item.source === 'pubmed' ? 'PubMed' : 'Clinical Trial',
                getResultDateDisplay(item, ''),
                `"${getResultAuthors(item).join('; ').replace(/"/g, '""')}"`,
                `"${getResultJournal(item).replace(/"/g, '""')}"`,
                getExternalUrl(item) || ''
            ].join(','))
        ].join('\n');

        downloadFile(csv, 'biomed_scholar_reading_list.csv', 'text/csv');
    } else if (format === 'bibtex') {
        const bibtex = readingList.map(item => generateBibtex(item)).join('\n\n');
        downloadFile(bibtex, 'biomed_scholar_reading_list.bib', 'text/plain');
    }

    showToast(`Exported ${readingList.length} articles from reading list`, 'success');
}

// ==========================================
// CITATION SYSTEM
// ==========================================
function openCitationModal(b64Data) {
    try {
        const jsonStr = decodeURIComponent(escape(atob(b64Data)));
        currentCitationArticle = JSON.parse(jsonStr);
        updateCitationText();
        document.getElementById('citation-modal')?.classList.add('open');
    } catch (error) {
        console.error('Error opening citation modal:', error);
    }
}

function openCitationModalById(id) {
    const article = readingList.find(item => item.id === id);
    if (article) {
        currentCitationArticle = article;
        updateCitationText();
        document.getElementById('citation-modal')?.classList.add('open');
    }
}

function closeCitationModal() {
    document.getElementById('citation-modal')?.classList.remove('open');
}

function openAdvancedSearch() {
    document.getElementById('advanced-search-modal')?.classList.add('open');
}

function closeAdvancedSearch() {
    document.getElementById('advanced-search-modal')?.classList.remove('open');
}

function executeAdvancedSearch() {
    const allWords = document.getElementById('adv-all-words')?.value.trim();
    const exactPhrase = document.getElementById('adv-exact-phrase')?.value.trim();
    const anyWords = document.getElementById('adv-any-words')?.value.trim();
    const noneWords = document.getElementById('adv-none-words')?.value.trim();
    const author = document.getElementById('adv-author')?.value.trim();
    const journal = document.getElementById('adv-journal')?.value.trim();
    const titleContains = document.getElementById('adv-title')?.value.trim();

    let query = '';

    if (allWords) query += allWords + ' ';
    if (exactPhrase) query += `"${exactPhrase}" `;
    if (anyWords) query += `(${anyWords.split(/\s+/).join(' OR ')}) `;
    if (noneWords) query += noneWords.split(/\s+/).map(w => `-${w}`).join(' ') + ' ';
    if (author) query += `author:${author} `;
    if (titleContains) query += `title:${titleContains} `;

    query = query.trim();

    if (query) {
        headerSearchInput.value = query;
        closeAdvancedSearch();
        performSearch();
    } else {
        alert('Please enter at least one search criterion');
    }
}

function searchTrend(element) {
    const searchTerm = element.getAttribute('data-search-term') || element.dataset.searchTerm || element.textContent;
    if (searchTerm && headerSearchInput) {
        headerSearchInput.value = searchTerm;
        switchTab('articles');
        setTimeout(() => performSearch(), 100);
    }
}

function switchModalTab(tabId) {
    // Update tabs
    document.querySelectorAll('.modal-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll(`.modal-tab[onclick="switchModalTab('${tabId}')"]`).forEach(t => t.classList.add('active'));

    // Update content
    document.querySelectorAll('.modal-tab-content').forEach(c => c.classList.remove('active'));
    document.getElementById(`modal-tab-${tabId}`)?.classList.add('active');
}

function updateCitationText() {
    const citationText = document.getElementById('citation-text');
    if (!citationText || !currentCitationArticle) return;

    const article = currentCitationArticle;
    let authors = getResultAuthors(article);
    if (authors.length === 0) authors = ['Multiple Authors'];
    const year = getResultYear(article) || '';
    const title = article.title;
    const journal = getResultJournal(article) || (article.source === 'pubmed' ? 'PubMed' : 'ClinicalTrials.gov');
    const url = getExternalUrl(article);

    let citation = '';

    switch (currentCitationFormat) {
        case 'apa':
            citation = `${formatAuthorsAPA(authors)}${year ? ` (${year})` : ''}. ${title}. ${journal}. ${url ? `Retrieved from ${url}` : ''}`;
            break;
        case 'mla':
            citation = `${formatAuthorsMLA(authors)}. "${title}." ${journal}${year ? `, ${year}` : ''}. ${url ? `Web. ${url}` : ''}`;
            break;
        case 'chicago':
            citation = `${formatAuthorsChicago(authors)}. "${title}." ${journal}${year ? ` (${year})` : ''}. ${url || ''}`;
            break;
        case 'bibtex':
            citation = generateBibtex(article);
            break;
    }

    citationText.textContent = citation.trim();
}

function formatAuthorsAPA(authors) {
    if (authors.length === 1) return authors[0];
    if (authors.length === 2) return `${authors[0]} & ${authors[1]}`;
    return `${authors[0]} et al.`;
}

function formatAuthorsMLA(authors) {
    if (authors.length === 1) return authors[0];
    if (authors.length === 2) return `${authors[0]}, and ${authors[1]}`;
    return `${authors[0]}, et al.`;
}

function formatAuthorsChicago(authors) {
    if (authors.length <= 3) return authors.join(', ');
    return `${authors[0]} et al.`;
}

function generateBibtex(article) {
    const id = (article.metadata?.pmid || article.metadata?.nct_id || 'article').toString().replace(/\W/g, '');
    const authors = getResultAuthors(article).join(' and ') || 'Unknown';
    const year = getResultYear(article) || '';
    const title = article.title.replace(/[{}]/g, '');
    const journal = article.metadata?.journal || '';

    return `@article{${id},
  author = {${authors}},
  title = {${title}},
  journal = {${journal}},
  year = {${year}},
  note = {${getExternalUrl(article) || ''}}
}`;
}

function copyCitation() {
    const citationText = document.getElementById('citation-text')?.textContent;
    if (citationText) {
        navigator.clipboard.writeText(citationText).then(() => {
            showToast('Citation copied to clipboard', 'success');
        });
    }
}

// ==========================================
// EXPORT
// ==========================================
function exportResults(format) {
    const results = filterAndSortResults(currentResults);
    if (!results || results.length === 0) {
        showToast('No results to export', 'error');
        return;
    }

    if (format === 'csv') {
        const csv = [
            ['Title', 'Source', 'Date', 'Authors', 'Journal', 'URL'].join(','),
            ...results.map(r => [
                `"${r.title.replace(/"/g, '""')}"`,
                r.source === 'pubmed' ? 'PubMed' : 'Clinical Trial',
                getResultDate(r) || 'N/A',
                `"${getResultAuthors(r).join('; ').replace(/"/g, '""')}"`,
                `"${getResultJournal(r).replace(/"/g, '""')}"`,
                getExternalUrl(r) || ''
            ].join(','))
        ].join('\n');

        downloadFile(csv, 'biomed_scholar_results.csv', 'text/csv');
        showToast(`Exported ${results.length} results to Excel (CSV)`, 'success');
    } else if (format === 'bibtex') {
        const bibtex = results.map(r => generateBibtex(r)).join('\n\n');
        downloadFile(bibtex, 'biomed_scholar_results.bib', 'text/plain');
        showToast(`Exported ${results.length} results to BibTeX`, 'success');
    }
}



function downloadFile(content, filename, mimeType) {
    // Add UTF-8 BOM for Excel compatibility
    const BOM = "\uFEFF";
    const blob = new Blob([BOM + content], { type: mimeType + ';charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}

// ==========================================
// ADVANCED SEARCH
// ==========================================
// ==========================================
// CHATBOT FUNCTIONALITY (Maverick Synchronized)
// ==========================================

/**
 * Normalize a raw relevance/similarity score from the API into a 0–100 percentage.
 * The backend can return scores as 0–1 (cosine similarity) or occasionally larger
 * values depending on the scoring model. This function detects the range and clamps
 * the result between 0 and 100.
 * @param {number|undefined} score - Raw score from API response
 * @returns {string} Formatted percentage string (e.g. "87")
 */
function normalizeScore(score) {
    if (score == null || isNaN(score)) return '0';
    let pct;
    // If the score is already in the 0–100 range, use it directly.
    // If it's a 0–1 decimal (cosine / BM25 hybrid), multiply by 100.
    if (score > 1) {
        pct = score;          // e.g. score = 87.3  → "87"
    } else {
        pct = score * 100;    // e.g. score = 0.873 → "87"
    }
    // Clamp to [0, 100] and round to integer
    return Math.min(100, Math.max(0, Math.round(pct))).toString();
}

/**
 * Robust markdown parser for Maverick responses
 * Features Grok AI frontend capabilities: Code Blocks with syntax coloring, Copy Buttons, Headers, Lists, formatting
 */
// Strip a full HTML document the model sometimes returns despite being
// asked for inline formatting: DOCTYPE/html/head/style/script scaffolding
// must never show as visible text in the AI Insight / chat panel.
function stripHtmlDocument(text) {
    let s = String(text || '');
    // Whole document entity-escaped (&lt;!DOCTYPE html&gt;...): decode once.
    if (/&lt;\s*(!doctype|html\b)/i.test(s)) {
        s = s.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
             .replace(/&quot;/gi, '"').replace(/&#0?39;/g, "'")
             .replace(/&amp;/gi, '&');
    }
    s = s.replace(/<!--[\s\S]*?-->/g, '');
    s = s.replace(/<!DOCTYPE[^>]*>/gi, '');
    // Drop head/style/script/etc. WITH their contents (CSS/JS is not prose).
    s = s.replace(/<(script|style|head|title|noscript|iframe|object|form|button|select|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
    s = s.replace(/<(script|style)\b[^>]*>[\s\S]*$/i, ''); // unclosed tail
    s = s.replace(/<(meta|link|base|input|img|source)\b[^>]*\/?>/gi, '');
    // Unwrap document/section containers, keep their inner content.
    s = s.replace(/<\/?(html|body|main|article|section|header|footer|nav|aside)\b[^>]*>/gi, '');
    // Safe http(s) anchors -> markdown links (rendered later, href checked).
    s = s.replace(/<a\b[^>]*href\s*=\s*["'](https?:\/\/[^"'\s]+)["'][^>]*>([\s\S]*?)<\/a\s*>/gi,
        (m, url, label) => `[${label.replace(/<[^>]+>/g, '').trim() || url}](${url})`);
    // Drop any remaining non-whitelisted tags (unwrap), e.g. <mark> kept,
    // <custom>/<embed> removed instead of showing escaped. Math like
    // "HbA1c <7%" is untouched: a tag must start with a letter.
    const keep = new Set(['h1','h2','h3','h4','h5','h6','p','br','hr','ul','ol','li',
        'sup','sub','table','thead','tbody','tr','th','td','b','strong','i','em','u',
        'span','div','mark','small','code','pre','blockquote','figure','figcaption']);
    s = s.replace(/<\/?([a-zA-Z][\w-]*)(\s[^>]*)?\/?>/g,
        (m, tag) => keep.has(tag.toLowerCase()) ? m : '');
    return s.trim();
}

function formatMaverickResponse(text) {
    if (!text) return "";

    let html = text;
    // Remove the 💠 prefix if present
    html = html.replace(/^💠\s*/, '');

    // 1. EXTRACT CODE BLOCKS to protect them from regular formatting routines
    const codeBlocks = [];
    html = html.replace(/```(\w*)\s*([\s\S]*?)```/g, (match, lang, code) => {
        const index = codeBlocks.length;
        const language = lang || 'Code';

        // Safely escape the code content
        const escapedCode = code
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .trim();

        codeBlocks.push(`
            <div class="grok-code-block">
                <div class="grok-code-header">
                    <span class="grok-code-lang">${language}</span>
                    <button class="grok-copy-btn" onclick="copyToClipboard(this.nextElementSibling.innerText, this)">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                        Copy
                    </button>
                    <div class="hidden-code-content" style="display:none;">${escapedCode}</div>
                </div>
                <pre><code class="language-${lang}">${escapedCode}</code></pre>
            </div>
        `);
        return `\uE000CODEBLOCK${index}\uE001`;
    });

    // 2. EXTRACT INLINE CODE
    const inlineCodes = [];
    html = html.replace(/`([^`\n]+)`/g, (match, code) => {
        const index = inlineCodes.length;
        const escapedCode = code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        inlineCodes.push(`<code class="grok-inline-code">${escapedCode}</code>`);
        return `\uE000INLINECODE${index}\uE001`;
    });

    // 2b. Strip HTML-document scaffolding (DOCTYPE/head/style/script...)
    // so it never renders as visible text; code blocks already protected.
    html = stripHtmlDocument(html);
    html = html.replace(/^💠\s*/, '');

    // 3. Escape general HTML (except natively whitelisted tags if backend sent them)
    html = html.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const safeTags = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'ul', 'ol', 'li', 'sup', 'sub', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'b', 'strong', 'i', 'em', 'u', 'span', 'div', 'mark', 'small', 'code', 'pre', 'blockquote', 'figure', 'figcaption'];
    safeTags.forEach(tag => {
        // Restore the tag only — never its attributes (onclick/style/etc.).
        html = html.replace(new RegExp(`&lt;${tag}(?:&gt;|\\s[^]*?&gt;)`, 'gi'), `<${tag}>`);
        html = html.replace(new RegExp(`&lt;\\/${tag}&gt;`, 'gi'), `</${tag}>`);
    });

    // 4. Headers (Markdown #)
    html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');

    // 5. Basic Markdown Formatting
    html = html.replace(/\*\*\*(.*?)\*\*\*/g, "<strong><em>$1</em></strong>");
    html = html.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/__(.*?)__/g, "<strong>$1</strong>");
    html = html.replace(/\*([^\*]+)\*/g, "<em>$1</em>");
    html = html.replace(/(?<![\w])_([^_\n]+)_(?![\w])/g, "<em>$1</em>");

    // 6. Links (Markdown and Auto-detect)
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="maverick-link">$1</a>');

    html = html.replace(/(^|\s)(https?:\/\/[^\s<>"\)]+)/g, (match, space, url) => {
        const cleanUrl = url.replace(/[.,;:!?]*$/, '');
        return `${space}<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer" class="maverick-link">🔗 ${cleanUrl}</a>`;
    });

    // Protect anchors just built so PMID/DOI linkify cannot nest inside hrefs
    const anchors = [];
    html = html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, (m) => `\uE000ANCHOR${anchors.push(m) - 1}\uE001`);

    // Scientific specifics
    html = html.replace(/pmid[:\s\/]+(\d+)/gi, '<a href="https://pubmed.ncbi.nlm.nih.gov/$1/" target="_blank" rel="noopener noreferrer" class="maverick-link">📚 PubMed $1</a>');
    html = html.replace(/(?:doi[:\s\/]+)?(10\.\S+\/\S+)/gi, '<a href="https://doi.org/$1" target="_blank" rel="noopener noreferrer" class="maverick-link">📄 DOI: $1</a>');
    anchors.forEach((a, i) => { html = html.replace(`\uE000ANCHOR${i}\uE001`, a); });
    html = html.replace(/\[(\d+)\]/g, '<span class="maverick-cite">[$1]</span>');
    html = html.replace(/\$+\s*\\boxed\{([\s\S]*?)\}\s*\$+/g, '<span class="maverick-boxed">$1</span>');
    html = html.replace(/\\boxed\{([\s\S]*?)\}/g, '<span class="maverick-boxed">$1</span>');


    // 6b. Markdown tables -> real <table> (before lists/breaks mangle pipes).
    // Inline bold/italic/links above already applied inside cells.
    const mdTables = [];
    const splitRow = (line) => {
        let s = line.trim();
        if (s.startsWith('|')) s = s.slice(1);
        if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
        return s.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
    };
    const isSepRow = (line) => /^\s*\|?[\s:|-]+\|?\s*$/.test(line) &&
        splitRow(line).every(c => /^:?-{3,}:?$/.test(c));
    {
        const lines = html.split('\n');
        const out = [];
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes('|') && i + 1 < lines.length && isSepRow(lines[i + 1])) {
                const head = splitRow(lines[i]);
                const aligns = splitRow(lines[i + 1]).map(c =>
                    c.startsWith(':') && c.endsWith(':') ? 'center' :
                    c.endsWith(':') ? 'right' : 'left');
                const rows = [];
                i += 2;
                while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
                    rows.push(splitRow(lines[i])); i++;
                }
                i--; // outer loop re-increments
                const cell = (tag, c, j) =>
                    `<${tag} style="text-align:${aligns[j] || 'left'}">${c || ''}</${tag}>`;
                const thead = '<thead><tr>' + head.map((c, j) => cell('th', c, j)).join('') + '</tr></thead>';
                const tbody = '<tbody>' + rows.map(r =>
                    '<tr>' + head.map((_, j) => cell('td', r[j], j)).join('') + '</tr>').join('') + '</tbody>';
                mdTables.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
                out.push(`\uE000MDTABLE${mdTables.length - 1}\uE001`);
            } else {
                out.push(lines[i]);
            }
        }
        html = out.join('\n');
    }

    // 7. Lists
    html = html.replace(/^\s*[-*+]\s+(.*)$/gm, "<li>$1</li>");
    if (html.includes("<li>")) {
        html = html.replace(/(?:<li>.*<\/li>\n*)+/g, (match) => `<ul>${match}</ul>`);
    }

    html = html.replace(/^\s*\d+\.\s+(.*)$/gm, "<li class='ordered-item'>$1</li>");
    if (html.includes("<li class='ordered-item'>")) {
        html = html.replace(/(?:<li class='ordered-item'>.*<\/li>\n*)+/g, (match) => `<ol>${match.replace(/ class='ordered-item'/g, '')}</ol>`);
    }

    // 8. Line breaks
    html = html.replace(/\n\n/g, "<br><br>");
    html = html.replace(/\n(?!<br>)(?!<ul>)(?!<ol>)(?!<li>)(?!<h)/g, "<br>");

    // 9. RE-INJECT PROTECTED BLOCKS
    inlineCodes.forEach((code, index) => {
        html = html.replace(`\uE000INLINECODE${index}\uE001`, code);
    });

    codeBlocks.forEach((block, index) => {
        html = html.replace(`\uE000CODEBLOCK${index}\uE001`, block);
    });

    mdTables.forEach((table, index) => {
        html = html.replace(`\uE000MDTABLE${index}\uE001`, table);
    });

    // Cleanup double breaks or empty paragraphs around blocks
    html = html.replace(/<br><br><div class="grok-code-block">/g, '<div class="grok-code-block">');
    html = html.replace(/<\/div><br><br>/g, "</div><br>");
    html = html.replace(/(<br>\s*)+(<div class="md-table-wrap">)/g, "$2");
    html = html.replace(/(<\/table><\/div>)(<br>\s*)+/g, "$1");
    html = html.replace(/(<br>\s*)+(<div class="md-table-wrap">)/g, "$2");
    html = html.replace(/(<\/table><\/div>)(<br>\s*)+/g, "$1");

    return html;
}

let isWebSearchEnabled = false;
let isIncognito = false;
let isGroupChat = false;

let activePlugins = new Set();

function togglePluginMenu(e) {
    if (e) e.stopPropagation();
    const dropdown = document.getElementById('chat-plugin-dropdown');
    const btn = document.getElementById('chat-plugins-btn');

    const isHidden = dropdown.classList.contains('hidden');

    // Close all other dropdowns
    closeAllModals();

    if (isHidden) {
        dropdown.classList.remove('hidden');
        btn.classList.add('active');
    } else {
        dropdown.classList.add('hidden');
        btn.classList.remove('active');
    }
}

function toggleWebSearch() {
    isWebSearchEnabled = !isWebSearchEnabled;
    const item = document.getElementById('plugin-web-search');
    const mainBtn = document.getElementById('chat-plugins-btn');
    const grokBtn = document.getElementById('grok-search-toggle');

    if (isWebSearchEnabled) {
        item?.classList.add('active');
        grokBtn?.classList.add('active');
        mainBtn?.classList.add('active-plugin');
        showToast('Web Search Activated', 'success');
    } else {
        item?.classList.remove('active');
        grokBtn?.classList.remove('active');
        if (!activePlugins.size) mainBtn?.classList.remove('active-plugin');
        showToast('Web Search Deactivated', 'info');
    }
}


function toggleChatPlugin(pluginId) {
    const item = document.getElementById(`plugin-${pluginId}`);
    const mainBtn = document.getElementById('chat-plugins-btn');

    if (activePlugins.has(pluginId)) {
        activePlugins.delete(pluginId);
        item?.classList.remove('active');
        showToast(`${pluginId.toUpperCase()} Plugin Disabled`, 'info');
    } else {
        activePlugins.add(pluginId);
        item?.classList.add('active');
        showToast(`${pluginId.toUpperCase()} Plugin Enabled`, 'success');
    }

    if (activePlugins.size > 0 || isWebSearchEnabled) {
        mainBtn?.classList.add('active-plugin');
    } else {
        mainBtn?.classList.remove('active-plugin');
    }
}

// Close plugin menu on click outside
document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('chat-plugin-dropdown');
    const btn = document.getElementById('chat-plugins-btn');
    if (dropdown && !dropdown.contains(e.target) && !btn.contains(e.target)) {
        dropdown.classList.add('hidden');
        btn.classList.remove('active');
    }
});

function toggleIncognitoChat() {
    isIncognito = !isIncognito;
    const btn = document.getElementById('incognito-toggle-btn');
    const container = document.querySelector('.chat-container');

    if (isIncognito) {
        btn?.classList.add('active');
        container?.classList.add('incognito-mode');
        clearChat(); // Clear screen for privacy
        showToast('Incognito Mode Enabled (Private Session)', 'info');
    } else {
        btn?.classList.remove('active');
        container?.classList.remove('incognito-mode');
        clearChat(); // Clear private messages
        loadMaverickHistory(); // Restore cloud history
        showToast('Incognito Mode Disabled (History Restored)', 'info');
    }
}

function toggleGroupChat() {
    isGroupChat = !isGroupChat;
    const btn = document.getElementById('group-chat-toggle-btn');
    const container = document.querySelector('.chat-container');
    const title = document.querySelector('.chat-title h3');

    if (isGroupChat) {
        btn?.classList.add('active');
        container?.classList.add('group-mode');
        if (title) title.textContent = 'Research Group Session';
        showToast('Group Research Mode Enabled', 'success');
    } else {
        btn?.classList.remove('active');
        container?.classList.remove('group-mode');
        if (title) title.textContent = 'Maverick Research AI';
        showToast('Group Research Mode Disabled', 'info');
    }
}

function getRandomParticipantTag() {
    const participants = [
        { role: 'Medical Analyst', class: 'tag-analyst' },
        { role: 'Clinical Specialist', class: 'tag-specialist' },
        { role: 'Literature Reviewer', class: 'tag-reviewer' }
    ];
    const p = participants[Math.floor(Math.random() * participants.length)];
    return `<span class="group-participant-tag ${p.class}">${p.role}</span>`;
}

let currentChatController = null;

function handleChatSubmit(isVision = false) {
    const input = document.getElementById('chat-input');
    const message = input.value.trim();
    if (!message) return;

    // Abort previous request if any
    if (currentChatController) currentChatController.abort();
    currentChatController = new AbortController();

    // Add user message
    addChatMessage('user', message);

    // Clear input and reset height
    input.value = '';
    input.style.height = 'auto';

    // Show loading state with detailed thinking steps
    showChatLoading(message);

    // Show stop button and hide send button
    document.getElementById('chat-send-btn')?.classList.add('hidden');
    document.getElementById('chat-stop-btn')?.classList.remove('hidden');

    // Hide suggested chips if user typed something
    const suggestedContainer = document.getElementById('suggested-questions-container');
    if (suggestedContainer) suggestedContainer.classList.add('hidden');

    updateSyncStatus('calculating');

    const useVision = isVision === true || (Array.isArray(currentAttachments) && currentAttachments.length > 0);
    const endpoint = useVision ? `${API_BASE_URL}/maverick/chat_with_image` : `${API_BASE_URL}/maverick/chat`;

    const body = {
        question: message,
        context: getHistoryForAPI(),
        attachments: currentAttachments,
        user_id: 123, // Fallback for guest mode; logic handles UID if logged in
        index: activePlugins.has('trials') ? 'clinical_trials' : 'pubmed'
    };

    const postChat = (payload) => fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'ngrok-skip-browser-warning': 'true'
        },
        signal: currentChatController.signal,
        body: JSON.stringify(payload)
    }).then(async res => {
        if (!res.ok) {
            const detail = await res.text().catch(() => '');
            const err = new Error(`Maverick API returned ${res.status}${detail ? ': ' + detail.slice(0, 160) : ''}`);
            err.status = res.status;
            throw err;
        }
        return res.json();
    });

    postChat(body)
        .catch(err => {
            if (err.name === 'AbortError' || (err.status && err.status < 500)) throw err;
            // One retry with minimal payload (drops long context/attachments bloat)
            return postChat({ question: message, context: [], attachments: [], user_id: 123, index: body.index });
        })
        .then(data => {
            updateSyncStatus('synced');

            if (data.status === 'error') {
                throw new Error(data.message || 'Maverick core engine error');
            }

            const aiText = data.answer;
            const reasoning = data.reasoning;
            const sources = data.sources || [];

            // Map sources to standard format for UI
            const mappedSources = sources.map(s => ({
                title: s.source_title || 'Research Source',
                url: getExternalUrl({
                    source: s.source_type,
                    id: s.source_id,
                    pmid: s.source_type === 'pubmed' ? s.source_id : null,
                    nct_id: s.source_type !== 'pubmed' ? s.source_id : null
                }),
                score: s.confidence,
                type: s.source_type,
                snippet: s.context || '',
                id: s.source_id
            }));

            addChatMessage('ai', aiText, mappedSources, reasoning, true, false, data.graph_data);
            showSuggestedQuestions(message);

            // Clear attachments after successful send
            currentAttachments = [];
            const preview = document.getElementById('chat-attachment-preview');
            if (preview) {
                preview.innerHTML = '';
                preview.classList.add('hidden');
            }
        })
        .catch(err => {
            if (err.name === 'AbortError') {
                console.log('Chat stopped by user');
                return;
            }
            updateSyncStatus('synced');
            console.error('Maverick Chat Error:', err);
            addChatMessage('ai',
                `🔍 **Maverick Engine Connectivity Issue**\n\n` +
                `I encountered an error while processing your research request: *${err.message}*\n\n` +
                `**Try these options:**\n` +
                `• 🔄 **Retry** — tap send again in a few seconds\n` +
                `• 📋 Use the **Research Desk** tab to search the static index\n` +
                `• 🤖 Check your local network or API key configuration`);
        })
        .finally(() => {
            currentChatController = null;
            removeChatLoading();
            document.getElementById('chat-stop-btn')?.classList.add('hidden');
            document.getElementById('chat-send-btn')?.classList.remove('hidden');
        });
}

function sendChatMessage(message) {
    const input = document.getElementById('chat-input');
    if (input) {
        input.value = message;
        handleChatSubmit();
    }
}

function addChatMessage(role, text, sources = [], reasoning = null, shouldScroll = true, isHistoryLoad = false, graphData = null) {
    const history = document.getElementById('chat-history');
    if (!history) return;

    // Save to Firestore if it's a new message (not loading history)
    if (!isHistoryLoad && currentUser && !isIncognito) {
        saveChatToFirestore(role, text);
    }

    // Hide welcome message if it's the first message
    const welcome = history.querySelector('.chat-welcome-message');
    if (welcome) welcome.style.display = 'none';

    const msgDiv = document.createElement('div');
    msgDiv.className = `chat-message ${role}`;

    let avatar = role === 'user' ?
        `<div class="message-avatar user-avatar-small">U</div>` :
        `<div class="message-avatar ai-avatar-small">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
                <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path>
            </svg>
        </div>`;

    let sourcesHtml = '';
    if (sources && sources.length > 0) {
        sourcesHtml = `
        <div class="chat-sources">
            <div class="chat-sources-title">Supporting Evidence (Source Details)</div>
            ${sources.map(s => `
                <div class="source-item-container insight-source-card" style="cursor: pointer;" onclick="openArticleModal('${s.id || s.source_id}', '${(s.title || '').replace(/'/g, "\\'")}')">
                    <div class="source-card-header">
                        <span class="meta-source ${s.type === 'pubmed' ? 'pubmed' : 'clinical-trial'}">${s.type === 'pubmed' ? 'PubMed' : 'Trial'}</span>
                        <span class="source-card-confidence">Confidence: ${normalizeScore(s.score)}%</span>
                    </div>
                    <div class="source-card-title">${truncate(s.title, 90)}</div>
                    ${s.snippet ? `<div class="source-card-snippet">"${truncate(s.snippet, 180)}"</div>` : ''}
                </div>
            `).join('')}
        </div>`;
    }

    // Process text for formatting (Rich Markdown)
    const formattedText = formatMaverickResponse(text);

    if (role === 'ai' && !isHistoryLoad) {
        // Typing Effect for AI responses to simulate streaming
        msgDiv.innerHTML = `
            ${avatar}
            <div class="message-bubble">
                ${reasoning ? `
                    <div class="thinking-process">
                        <button class="thinking-toggle" onclick="toggleThinking(this)">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                            Thinking Process
                        </button>
                        <div class="thinking-content hidden">${reasoning}</div>
                    </div>
                ` : ''}
                <div class="chat-answer-content">
                    ${isGroupChat ? getRandomParticipantTag() : ''}
                    <div class="typing-text"></div>
                </div>
                ${graphData ? `
                    <button class="view-graph-btn" style="margin-top: 10px;" onclick="openGraphModalById('${(() => {
                    const id = 'graph-' + Date.now() + '-typing';
                    graphDataMap.set(id, graphData);
                    return id;
                })()}')">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                        View Knowledge Map
                    </button>
                ` : ''}
                ${isIncognito ? '<div class="incognito-disclaimer">Private Search: History not logged</div>' : ''}
                <div class="chat-sources hidden">${sourcesHtml}</div>
                <div class="message-actions hidden">
                    <button class="msg-action-btn" onclick="copyMessage(this)" title="Copy message">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    </button>
                    <button class="msg-action-btn speak-btn" onclick="speakMessage(this)" title="Listen to response">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                    </button>
                    <button class="msg-action-btn" onclick="sendFeedback(this, 'up')" title="Helpful">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
                    </button>
                    <button class="msg-action-btn" onclick="sendFeedback(this, 'down')" title="Not helpful">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"/></svg>
                    </button>
                </div>
            </div>
        `;
        history.appendChild(msgDiv);

        const typingSpan = msgDiv.querySelector('.typing-text');
        // We set innerHTML immediately but hide it if we wanted real streaming.
        // For a beautiful "teaser" feel, we'll use a fast typing simulation.
        let i = 0;
        const typeSpeed = formattedText.length > 500 ? 5 : 15;

        // Use a more robust typing that handles HTML tags
        typingSpan.innerHTML = formattedText;
        msgDiv.querySelector('.message-bubble').classList.add('typing-active');

        setTimeout(() => {
            msgDiv.querySelector('.message-bubble').classList.remove('typing-active');
            msgDiv.querySelector('.chat-sources')?.classList.remove('hidden');
            msgDiv.querySelector('.message-actions')?.classList.remove('hidden');
            if (shouldScroll) history.scrollTop = history.scrollHeight;
        }, formattedText.length * 2); // Fast enough to not be annoying

    } else {
        msgDiv.innerHTML = `
            ${avatar}
            <div class="message-bubble">
                ${reasoning ? `
                    <div class="thinking-process">
                        <button class="thinking-toggle" onclick="toggleThinking(this)">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                            Thinking Process
                        </button>
                        <div class="thinking-content hidden">${reasoning}</div>
                    </div>
                ` : ''}
                <div class="chat-answer-content">
                    ${isGroupChat && role === 'ai' ? getRandomParticipantTag() : ''}
                    ${formattedText}
                </div>
                ${graphData ? `
                    <button class="view-graph-btn" style="margin-top: 10px;" onclick="openGraphModalById('${(() => {
                    const id = 'graph-' + Date.now() + '-static';
                    graphDataMap.set(id, graphData);
                    return id;
                })()}')">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>
                        View Knowledge Map
                    </button>
                ` : ''}
                ${isIncognito && role === 'ai' ? '<div class="incognito-disclaimer">Private Search: History not logged</div>' : ''}
                ${sourcesHtml}
                <div class="message-actions">
                    <button class="msg-action-btn" onclick="copyMessage(this)" title="Copy message">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                    </button>
                    ${role === 'user' ? `
                    <button class="msg-action-btn" onclick="editUserMessage(this)" title="Edit message">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                    ` : `
                    <button class="msg-action-btn speak-btn" onclick="speakMessage(this)" title="Listen to response">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                    </button>
                    <button class="msg-action-btn" onclick="sendFeedback(this, 'up')" title="Helpful">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3"/></svg>
                    </button>
                    <button class="msg-action-btn" onclick="sendFeedback(this, 'down')" title="Not helpful">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h3a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-3"/></svg>
                    </button>
                    `}
                </div>
            </div>
        `;
        history.appendChild(msgDiv);
    }

    history.appendChild(msgDiv);


    // Smooth scroll to bottom
    if (shouldScroll) {
        history.scrollTop = history.scrollHeight;
    }
}

function showChatLoading(query = "") {
    const history = document.getElementById('chat-history');
    if (!history) return;

    const loaderDiv = document.createElement('div');
    loaderDiv.id = 'chat-loading-indicator';
    loaderDiv.className = 'chat-message ai';
    loaderDiv.innerHTML = `
        <div class="message-avatar ai-avatar-small">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M12 2a10 10 0 0 1 10 10c0 5.52-4.48 10-10 10S2 17.52 2 12 6.48 2 12 2z"/>
                <path d="M12 16v-4"/><path d="M12 8h.01"/>
            </svg>
        </div>
        <div class="typing-bubble detailed-thinking">
            <div class="loading-content">
                <div class="thinking-header">
                    <span class="thinking-main-text">Thinking Process</span>
                    <div class="typing-indicator">
                        <div class="typing-dot"></div>
                        <div class="typing-dot"></div>
                        <div class="typing-dot"></div>
                    </div>
                </div>
                <div class="thinking-steps" id="thinking-steps">
                    <div class="thinking-step" data-step="1">Interpreting query: '${truncate(query, 35)}'</div>
                    <div class="thinking-step" data-step="2">Checking indexed PubMed and Clinical Trials metadata...</div>
                    <div class="thinking-step" data-step="3">Contextualizing based on previous interaction history...</div>
                    <div class="thinking-step" data-step="4">High-confidence match found in literature.</div>
                </div>
            </div>
        </div>
    `;
    history.appendChild(loaderDiv);
    history.scrollTop = history.scrollHeight;

    // Animate steps line by line
    let currentStep = 0;
    const stepElements = loaderDiv.querySelectorAll('.thinking-step');

    function showNextStep() {
        if (!document.getElementById('chat-loading-indicator')) return;

        if (currentStep < stepElements.length) {
            stepElements[currentStep].classList.add('active');
            currentStep++;
            history.scrollTop = history.scrollHeight;
            setTimeout(showNextStep, 800);
        }
    }

    // Start animation
    showNextStep();
}

function removeChatLoading() {
    const loader = document.getElementById('chat-loading-indicator');
    if (loader) {
        if (loader.dataset.intervalId) {
            clearInterval(parseInt(loader.dataset.intervalId));
        }
        loader.remove();
    }

    // Hide stop button and show send button
    document.getElementById('chat-stop-btn')?.classList.add('hidden');
    document.getElementById('chat-send-btn')?.classList.remove('hidden');
}

function stopChatGeneration() {
    if (currentChatController) {
        currentChatController.abort();
        removeChatLoading();
        addChatMessage('ai', "Research generation stopped.");
        showToast('Generation stopped', 'info');
    }
}

/**
 * Long Term Memory for API
 */
function getHistoryForAPI() {
    const history = document.getElementById('chat-history');
    if (!history) return [];

    const messages = Array.from(history.querySelectorAll('.chat-message'))
        .filter(m => (!m.id || m.id !== 'chat-loading-indicator') && !m.querySelector('.chat-welcome-message'))
        .map(m => ({
            role: m.classList.contains('user') ? 'user' : 'assistant',
            content: (m.querySelector('.chat-answer-content')?.innerText || "").trim().slice(0, 2000)
        }))
        .filter(m => m.content);

    return messages.slice(-6); // Last 6 non-empty messages for context
}

function toggleThinking(btn) {
    const content = btn.nextElementSibling;
    if (content) {
        content.classList.toggle('hidden');
        btn.classList.toggle('active');
    }
}

function copyMessage(btn) {
    const bubble = btn.closest('.message-bubble');
    const contentEl = bubble?.querySelector('.chat-answer-content');
    const text = contentEl?.innerText || contentEl?.textContent || '';
    if (!text) { showToast('Nothing to copy', 'info'); return; }
    copyToClipboard(text);
}

function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(() => {
        showToast('Message copied to clipboard', 'success');
    }).catch(() => {
        showToast('Failed to copy to clipboard', 'error');
    });
}

function editUserMessage(btn) {
    const bubble = btn.closest('.message-bubble');
    const contentDiv = bubble.querySelector('.chat-answer-content');
    const oldText = contentDiv.innerText;

    const input = document.getElementById('chat-input');
    if (input) {
        input.value = oldText;
        input.focus();
        input.style.height = 'auto';
        input.style.height = input.scrollHeight + 'px';
        showToast('Message loaded into input for editing', 'info');
    }
}

function sendFeedback(btn, type) {
    const parent = btn.parentElement;
    parent.querySelectorAll('.msg-action-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    // In a real app, you would POST this to an analytics endpoint
    showToast(`Feedback submitted: ${type === 'up' ? 'Helpful' : 'Not helpful'}`, 'success');
}

/**
 * ELITE RESEARCH TOOLS: VOICE, EXPORT & SUGGESTIONS
 */

let currentUtterance = null;

function speakMessage(btn) {
    if (!window.speechSynthesis) {
        showToast('Speech synthesis not supported in this browser', 'error');
        return;
    }

    // If already speaking, cancel and reset
    if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        document.querySelectorAll('.msg-action-btn.speaking').forEach(b => b.classList.remove('speaking'));
        currentUtterance = null;
        // If same button toggled off, stop here
        if (btn.classList.contains('speaking-ref')) {
            btn.classList.remove('speaking-ref');
            return;
        }
    }

    // Mark this button as the active one
    document.querySelectorAll('.msg-action-btn.speaking-ref').forEach(b => b.classList.remove('speaking-ref'));
    btn.classList.add('speaking-ref');

    // Read text from the nearest .chat-answer-content element (avoids inline string escaping issues)
    const bubble = btn.closest('.message-bubble');
    const contentEl = bubble?.querySelector('.chat-answer-content');
    if (!contentEl) {
        showToast('Could not find message text', 'error');
        return;
    }

    // Clean text: strip markdown symbols, citation refs, extra whitespace
    const rawText = contentEl.innerText || contentEl.textContent || '';
    const cleanText = rawText
        .replace(/\[\d+\]/g, '')          // citation refs [1], [2]
        .replace(/[\*\_\#\`]+/g, '')       // markdown symbols
        .replace(/\s+/g, ' ')              // collapse whitespace
        .trim();

    if (!cleanText) {
        showToast('Nothing to read', 'info');
        return;
    }

    // Split into sentence-level chunks to fix Chrome 15s pause bug
    const sentences = cleanText.match(/[^.!?]+[.!?]+/g) || [cleanText];
    let chunkIndex = 0;

    btn.classList.add('speaking');

    function speakChunk() {
        if (chunkIndex >= sentences.length) {
            btn.classList.remove('speaking');
            btn.classList.remove('speaking-ref');
            currentUtterance = null;
            return;
        }

        const utterance = new SpeechSynthesisUtterance(sentences[chunkIndex]);
        utterance.rate = 1.0;
        utterance.pitch = 1.0;
        utterance.volume = 1.0;

        utterance.onend = () => {
            chunkIndex++;
            speakChunk();
        };

        utterance.onerror = () => {
            btn.classList.remove('speaking');
            btn.classList.remove('speaking-ref');
            currentUtterance = null;
        };

        currentUtterance = { utterance, btn };
        window.speechSynthesis.speak(utterance);
    }

    speakChunk();
}

function exportChat() {
    const history = document.getElementById('chat-history');
    if (!history) return;

    const messages = Array.from(history.querySelectorAll('.chat-message'))
        .filter(m => !m.id || m.id !== 'chat-loading-indicator');

    if (messages.length === 0) {
        showToast('No conversation to export', 'info');
        return;
    }

    let markdown = `# Maverick Research Analysis - ${new Date().toLocaleDateString()}\n\n`;

    messages.forEach(m => {
        const role = m.classList.contains('user') ? 'USER' : 'MAVERICK';
        const content = m.querySelector('.chat-answer-content')?.innerText || "";
        markdown += `### ${role}\n${content}\n\n`;
    });

    const blob = new Blob([markdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Maverick_Analysis_${new Date().getTime()}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('Research conversation exported successfully!', 'success');
}

/**
 * Shares the current Maverick chat conversation.
 * Generates a deep-link URL with the first user question as ?prompt=
 * so recipients land directly in the chat with the question.
 */
async function shareChat() {
    const history = document.getElementById('chat-history');
    if (!history) return;

    const messages = Array.from(history.querySelectorAll('.chat-message'))
        .filter(m => !m.id || m.id !== 'chat-loading-indicator');

    if (messages.length === 0 || history.querySelector('.chat-welcome-message')) {
        showToast('No conversation to share yet', 'info');
        return;
    }

    // Find first user message to use as the deep-link prompt
    const firstUser = messages.find(m => m.classList.contains('user'));
    const firstPrompt = firstUser?.querySelector('.chat-answer-content')?.innerText?.trim() || '';

    // Build the shareable deep-link URL (always points to production app)
    const PROD_URL = 'https://biomed-scholar.web.app/#chat';
    const shareUrl = firstPrompt
        ? `${PROD_URL}?prompt=${encodeURIComponent(firstPrompt)}`
        : PROD_URL;

    const shareTitle = 'BioMedScholar AI – Maverick Research Chat';
    let shareText = `💊 Biomedical Research via Maverick AI\n\n`;

    // Include last 3 message excerpts for context
    messages.slice(-3).forEach(m => {
        const role = m.classList.contains('user') ? 'You' : 'Maverick AI';
        const content = m.querySelector('.chat-answer-content')?.innerText || '';
        shareText += `${role}: ${truncate(content, 160)}\n\n`;
    });

    shareText += `🔗 Continue the research:\n${shareUrl}`;

    if (navigator.share) {
        try {
            await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
            showToast('Chat shared successfully!', 'success');
        } catch (err) {
            if (err.name !== 'AbortError') copyChatToClipboard(shareUrl, shareText);
        }
    } else {
        copyChatToClipboard(shareUrl, shareText);
    }
}

/**
 * Helper to copy the share URL (and optional full text) to clipboard
 */
function copyChatToClipboard(url, fullText) {
    // Copy the direct link first; include full text if URL is short
    const toCopy = fullText ? `${fullText}` : url;
    navigator.clipboard.writeText(toCopy).then(() => {
        showToast('Share link copied to clipboard! 🔗', 'success');
    }).catch(() => {
        showToast('Failed to copy link', 'error');
    });
}

function showSuggestedQuestions(lastQuery) {
    const container = document.getElementById('suggested-questions-container');
    if (!container) return;

    const q = (lastQuery || '').toLowerCase();

    // Keyword-aware follow-up map covering major biomedical domains
    const suggestionMap = [
        {
            keys: ['crispr', 'cas9', 'gene edit', 'base edit', 'prime edit'],
            chips: ['Compare Cas9 vs Cas12 off-target effects', 'Active clinical trials for CRISPR therapies', 'Ethical risks of germline editing']
        },
        {
            keys: ['mrna', 'vaccine', 'immunization', 'covid', 'covid-19', 'sars'],
            chips: ['How do mRNA vaccines compare to protein subunit vaccines?', 'Long-COVID neurological manifestations', 'Vaccine-induced myocarditis evidence']
        },
        {
            keys: ['cancer', 'tumor', 'oncology', 'chemotherapy', 'immunotherapy', 'car-t', 'pdl1', 'pd-l1'],
            chips: ['Latest CAR-T cell therapy clinical trials', 'PD-1 vs PD-L1 inhibitor comparison', 'Chemotherapy resistance mechanisms in NSCLC']
        },
        {
            keys: ['alzheimer', 'dementia', 'neurodegeneration', 'tau', 'amyloid', 'parkinson'],
            chips: ['Amyloid cascade hypothesis explained', 'Disease-modifying therapies for Alzheimer\'s', 'Early biomarkers for Parkinson\'s detection']
        },
        {
            keys: ['diabetes', 'insulin', 'glp-1', 'semaglutide', 'metformin', 'glucose', 'obesity'],
            chips: ['Semaglutide vs tirzepatide comparison', 'Cardiovascular benefits of GLP-1 agonists', 'Long-term Type 2 diabetes complications']
        },
        {
            keys: ['heart', 'cardiac', 'cardiovascular', 'hypertension', 'stroke', 'atrial', 'arrhythmia'],
            chips: ['Atrial fibrillation risk factors', 'Latest statin therapy guidelines', 'Role of inflammation in atherosclerosis']
        },
        {
            keys: ['antibiotic', 'resistance', 'antimicrobial', 'sepsis', 'infection', 'bacteria', 'mrsa'],
            chips: ['Carbapenem resistance mechanisms', 'MRSA treatment alternatives', 'Novel antibiotic classes in development pipeline']
        },
        {
            keys: ['depression', 'anxiety', 'mental health', 'ssri', 'ptsd', 'schizophrenia', 'bipolar'],
            chips: ['SSRIs vs SNRIs: key differences', 'Ketamine for treatment-resistant depression evidence', 'Neuroinflammation in major depressive disorder']
        },
        {
            keys: ['microbiome', 'gut', 'probiotic', 'dysbiosis', 'microbiota', 'fecal'],
            chips: ['Gut-brain axis and mental health research', 'Probiotic strains with strongest clinical evidence', 'Fecal microbiota transplant outcomes']
        },
        {
            keys: ['clinical trial', 'phase', 'randomized', 'rct', 'double-blind', 'placebo'],
            chips: ['What makes a Phase 3 trial the gold standard?', 'Show me active trials for this condition', 'Adaptive trial design vs traditional RCT']
        },
        {
            keys: ['molecule', 'drug', 'pharmacology', 'inhibitor', 'receptor', 'ligand', 'kinase'],
            chips: ['Mechanism of action of kinase inhibitors', 'Structure-activity relationships overview', 'Drug repurposing strategies for rare diseases']
        },
        {
            keys: ['lung', 'respiratory', 'copd', 'asthma', 'pneumonia', 'pulmonary'],
            chips: ['Biological therapy options for severe asthma', 'COPD exacerbation prevention strategies', 'Long-term pulmonary fibrosis outcomes']
        },
    ];

    let chips = [];
    for (const { keys, chips: c } of suggestionMap) {
        if (keys.some(k => q.includes(k))) { chips = c; break; }
    }

    // Generic fallback
    if (chips.length === 0) {
        chips = [
            'What are the clinical implications of these findings?',
            'Summarize the key takeaways from this literature',
            'Are there ongoing clinical trials in this area?',
            'What conflicting findings exist in the literature?'
        ];
    }

    container.innerHTML = chips.map(qText =>
        `<button class="question-chip" onclick="sendSuggestedQuestion('${qText.replace(/'/g, "\\'")}')">💬 ${qText}</button>`
    ).join('');

    container.classList.remove('hidden');
}


function sendSuggestedQuestion(question) {
    const input = document.getElementById('chat-input');
    const container = document.getElementById('suggested-questions-container');
    if (input) {
        input.value = question;
        container.classList.add('hidden');
        handleChatSubmit();
    }
}

/**
 * Handle File Uploads (Multi-modality)
 */
let currentAttachments = [];

function handleChatFileUpload(input) {
    const files = Array.from(input.files);
    const preview = document.getElementById('chat-attachment-preview');
    if (!preview) return;

    files.forEach(file => {
        if (currentAttachments.some(a => a.name === file.name)) return;

        const reader = new FileReader();
        reader.onload = (e) => {
            const base64Data = e.target.result;
            currentAttachments.push({
                name: file.name,
                type: file.type,
                data: base64Data
            });

            const chip = document.createElement('div');
            chip.className = 'attachment-chip';
            chip.innerHTML = `
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M13 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/>
                    <polyline points="13 2 13 9 20 9"/>
                </svg>
                ${truncate(file.name, 15)}
                <span class="attachment-remove" onclick="removeAttachment('${file.name}', this)">×</span>
            `;
            preview.appendChild(chip);
            preview.classList.remove('hidden');
        };
        reader.readAsDataURL(file);
    });

    input.value = ""; // Reset input
}

function removeAttachment(fileName, el) {
    currentAttachments = currentAttachments.filter(a => a.name !== fileName);
    el.closest('.attachment-chip').remove();

    const preview = document.getElementById('chat-attachment-preview');
    if (currentAttachments.length === 0) {
        preview.classList.add('hidden');
    }
}

function sendChatMessage(text) {
    const input = document.getElementById('chat-input');
    if (input) {
        input.value = text;
        input.style.height = 'auto';
        input.style.height = (input.scrollHeight) + 'px';
        handleChatSubmit();
    }
}



function removeChatLoading() {
    const loader = document.getElementById('chat-loading-indicator');
    if (loader) loader.remove();
}

function clearChat() {
    renderChatWelcome();
    showToast('Conversation cleared', 'info');
}

async function deleteChatHistory() {
    if (!currentUser || !db) {
        showToast("Please login to clear cloud history", "info");
        return;
    }

    if (confirm("Permanently wipe your Maverick cloud memory? This cannot be undone.")) {
        try {
            const snapshot = await db.collection("users").doc(currentUser.uid).collection("chat_history").get();
            const batch = db.batch();
            snapshot.forEach(doc => batch.delete(doc.ref));
            await batch.commit();

            showToast("Cloud history wiped successfully", "success");
            clearChat();
        } catch (err) {
            console.error("Firestore delete error:", err);
            showToast("Error clearing cloud history", "error");
        }
    }
}

let isFirestoreDisabled = false;

async function saveChatToFirestore(role, text) {
    if (!currentUser || typeof db === 'undefined' || !db || isFirestoreDisabled) return;
    try {
        await db.collection("users").doc(currentUser.uid).collection("chat_history").add({
            role: role,
            content: text,
            timestamp: firebase.firestore.FieldValue.serverTimestamp()
        });
    } catch (e) {
        console.error("Error saving chat:", e);
        if (e.code === 'not-found' || e.message?.includes('database (default) does not exist')) {
            isFirestoreDisabled = true;
        }
    }
}

async function loadMaverickHistory() {
    if (!currentUser || typeof db === 'undefined' || !db || isFirestoreDisabled) {
        renderChatWelcome();
        return;
    }
    try {
        const snapshot = await db.collection("users").doc(currentUser.uid).collection("chat_history").orderBy("timestamp", "asc").get();
        if (snapshot.empty) {
            renderChatWelcome();
            return;
        }

        const history = document.getElementById('chat-history');
        if (history) {
            const welcome = history.querySelector('.chat-welcome-message');
            if (welcome) welcome.style.display = 'none';
        }

        snapshot.forEach(doc => {
            const data = doc.data();
            addChatMessage(data.role, data.content, [], null, true, true);
        });
    } catch (e) {
        console.error("Error loading chat history:", e);
        if (e.code === 'not-found' || e.message?.includes('database (default) does not exist')) {
            isFirestoreDisabled = true;
            renderChatWelcome();
        }
    }
}

function autoResizeTextarea(element) {
    element.style.height = 'auto';
    element.style.height = (element.scrollHeight) + 'px';
}

async function fetchAnswer(question) {
    const response = await fetch(`${API_BASE_URL}/question`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'ngrok-skip-browser-warning': 'true'
        },
        body: JSON.stringify({
            question: question,
            index: 'both',
            max_answers: 3,
            min_confidence: 0.01
        })
    });
    return await response.json();
}

// ==========================================
// MODAL SYSTEM
// ==========================================
function createModal() {
    const modalHtml = `
        <div id="document-modal" class="modal">
            <div class="modal-content modal-large">
                <div class="modal-header">
                    <h2 id="modal-title">Document Details</h2>
                    <button class="modal-close" onclick="closeDocumentModal()">&times;</button>
                </div>
                <div class="modal-body" id="modal-body"></div>
                <div class="modal-footer" id="modal-footer"></div>
            </div>
        </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHtml);
}

function openDocumentModalFromB64(b64Data) {
    try {
        const jsonStr = decodeURIComponent(escape(atob(b64Data)));
        const result = JSON.parse(jsonStr);
        openDocumentModal(result);
    } catch (error) {
        console.error('Error decoding result data:', error);
        showToast('Error opening document details', 'error');
    }
}

function openDocumentModal(result) {
    const modal = document.getElementById('document-modal');
    const modalTitle = document.getElementById('modal-title');
    const modalBody = document.getElementById('modal-body');
    const modalFooter = document.getElementById('modal-footer');

    if (!modal || !modalTitle || !modalBody || !modalFooter) return;

    const isPubMed = result.source && result.source.toLowerCase().includes('pubmed');
    const externalUrl = getExternalUrl(result);

    modalTitle.textContent = result.title;

    modalBody.innerHTML = `
        <div style="margin-bottom: 16px;">
            <span class="result-source-badge ${isPubMed ? 'pubmed' : 'clinical-trial'}" style="display: inline-block; padding: 6px 12px; font-size: 13px;">
                ${isPubMed ? '📄 PubMed Article' : '🔬 Clinical Trial'}
            </span>
        </div>
        
        <div class="modal-section">
            <h3>📝 Abstract</h3>
            <div class="abstract-text">${formatAbstractHtml(result.abstract || 'No abstract available.')}</div>
        </div>
        
        ${ensureAuthorsArray(result.metadata?.authors).length > 0 ? `
            <div class="modal-section">
                <h3>👥 Authors</h3>
                <p>${ensureAuthorsArray(result.metadata.authors).join(', ')}</p>
            </div>
        ` : ''}
        
        <div class="modal-section">
            <h3>📊 Metadata</h3>
            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px;">
                ${result.metadata?.pmid ? `
                    <div style="padding: 12px; background: var(--bg-tertiary); border-radius: 8px;">
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">PMID</div>
                        <div style="font-weight: 500; color: var(--primary-blue); cursor: pointer;" onclick="window.open('https://pubmed.ncbi.nlm.nih.gov/${result.metadata.pmid}/', '_blank')">${result.metadata.pmid}</div>
                    </div>
                ` : ''}
                ${result.metadata?.nct_id ? `
                    <div style="padding: 12px; background: var(--bg-tertiary); border-radius: 8px;">
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">NCT ID</div>
                        <div style="font-weight: 500; color: var(--primary-blue); cursor: pointer;" onclick="window.open('https://clinicaltrials.gov/study/${result.metadata.nct_id}', '_blank')">${result.metadata.nct_id}</div>
                    </div>
                ` : ''}
                <div style="padding: 12px; background: var(--bg-tertiary); border-radius: 8px;">
                    <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Date</div>
                    <div style="font-weight: 500;">${getResultDateDisplay(result)}</div>
                </div>
                ${(result.metadata?.journal && result.metadata.journal !== 'N/A') ? `
                    <div style="padding: 12px; background: var(--bg-tertiary); border-radius: 8px;">
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Journal</div>
                        <div style="font-weight: 500;">${result.metadata.journal}</div>
                    </div>
                ` : `
                    <div style="padding: 12px; background: var(--bg-tertiary); border-radius: 8px;">
                        <div style="font-size: 11px; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px;">Journal</div>
                        <div style="font-weight: 500;">Biomedical Source</div>
                    </div>
                `}
            </div>
        </div>
        
        <div class="modal-section">
            <h3>🎯 Search Score</h3>
            <div style="background: var(--bg-tertiary); border-radius: 8px; padding: 12px;">
                <div style="height: 8px; background: var(--border-color); border-radius: 4px; overflow: hidden; margin-bottom: 8px;">
                    <div style="height: 100%; width: ${Math.min((result.score || 0) * 100, 100)}%; background: var(--primary-blue); border-radius: 4px;"></div>
                </div>
                <div style="font-size: 13px; color: var(--text-secondary);">${result.score?.toFixed(4) || '0.0000'} relevance score</div>
            </div>
        </div>
    `;

    modalFooter.innerHTML = `
        ${externalUrl ? `
            <a href="${externalUrl}" target="_blank" rel="noopener" class="modal-btn primary">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>
                    <polyline points="15 3 21 3 21 9"/>
                    <line x1="10" y1="14" x2="21" y2="3"/>
                </svg>
                View on ${isPubMed ? 'PubMed' : 'ClinicalTrials.gov'}
            </a>
        ` : ''}
        <button class="modal-btn secondary" onclick="closeDocumentModal()">Close</button>
    `;

    modal.classList.add('show');
    document.body.style.overflow = 'hidden';
}

function closeDocumentModal() {
    const modal = document.getElementById('document-modal');
    if (modal) {
        modal.classList.remove('show');
        document.body.style.overflow = '';
    }
}

function closeAllModals() {
    document.querySelectorAll('.modal').forEach(modal => {
        modal.classList.remove('open');
    });
    document.body.style.overflow = '';
}

// ==========================================
// NEW KEYBOARD SHORTCUT HELPERS
// ==========================================

/**
 * Smart Select - Add/remove all visible results to reading list
 */
function smartSelectResults() {
    if (currentResults.length === 0) {
        showToast('No results to select', 'info');
        return;
    }

    const resultElements = document.querySelectorAll('.result-card');
    const allSelected = Array.from(resultElements).every(el => {
        const checkbox = el.querySelector('input[type="checkbox"]');
        return checkbox && checkbox.checked;
    });

    resultElements.forEach(el => {
        const checkbox = el.querySelector('input[type="checkbox"]');
        if (checkbox) {
            checkbox.checked = !allSelected;
            checkbox.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });

    const action = !allSelected ? 'Selected' : 'Deselected';
    showToast(`${action} ${resultElements.length} result(s)`, 'success');
}

/**
 * Cycle Type Filter - T key: cycle through article types
 */
function cycleTypeFilter() {
    const types = ['research', 'review', 'systematic-review', 'meta-analysis', 'rct', 'case-study'];
    const current = currentFilters.articleTypes;

    let nextType;
    if (current.length === types.length) {
        // All types selected, switch to first type only
        nextType = types[0];
    } else if (current.length === 1) {
        // One type selected, switch to next type
        const currentIndex = types.indexOf(current[0]);
        nextType = types[(currentIndex + 1) % types.length];
    } else {
        // Multiple types selected, show all
        toggleQuickFilter('articleTypes', types[0]);
        showToast('Showing all article types', 'info');
        return;
    }

    toggleQuickFilter('articleTypes', nextType);
    const typeLabel = nextType.replace('-', ' ').toUpperCase();
    showToast(`Filtering by: ${typeLabel}`, 'info');
}

/**
 * Cycle Date Filter - Y key: cycle through date ranges
 */
function cycleDateFilter() {
    const ranges = ['any', '1y', '5y', '10y'];
    const current = currentFilters.dateRange;
    const currentIndex = ranges.indexOf(current);
    const nextRange = ranges[(currentIndex + 1) % ranges.length];

    toggleQuickFilter('dateRange', nextRange);
    const rangeLabel = nextRange === 'any' ? 'All Time' : `Last ${nextRange}`;
    showToast(`Date filter: ${rangeLabel}`, 'info');
}

/**
 * Toggle View Mode - V key: switch between list and compact view
 */
function toggleViewMode() {
    const newView = currentView === 'compact' ? 'list' : 'compact';
    currentView = newView;
    applyViewMode();

    const viewLabel = newView === 'compact' ? 'Compact' : 'List';
    showToast(`View: ${viewLabel} mode`, 'info');

    // Update active view button
    document.querySelectorAll('.view-btn').forEach(btn => {
        btn.classList.remove('active');
        if (btn.dataset.view === newView) {
            btn.classList.add('active');
        }
    });
}

/**
 * Focus Next Result - J key: navigate to next result
 */
function focusNextResult() {
    const resultElements = Array.from(document.querySelectorAll('.result-card'));
    if (resultElements.length === 0) {
        showToast('No results to navigate', 'info');
        return;
    }

    const focused = document.querySelector('.result-card:focus');
    let nextIndex = 0;

    if (focused) {
        const currentIndex = resultElements.indexOf(focused);
        nextIndex = (currentIndex + 1) % resultElements.length;
    }

    resultElements[nextIndex].focus();
    resultElements[nextIndex].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/**
 * Focus Previous Result - K key: navigate to previous result
 */
function focusPreviousResult() {
    const resultElements = Array.from(document.querySelectorAll('.result-card'));
    if (resultElements.length === 0) {
        showToast('No results to navigate', 'info');
        return;
    }

    const focused = document.querySelector('.result-card:focus');
    let prevIndex = resultElements.length - 1;

    if (focused) {
        const currentIndex = resultElements.indexOf(focused);
        prevIndex = (currentIndex - 1 + resultElements.length) % resultElements.length;
    }

    resultElements[prevIndex].focus();
    resultElements[prevIndex].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// ==========================================
// THEME SYSTEM
// ==========================================
function initTheme() {
    const savedTheme = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeIcon(savedTheme);
}

function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme');
    const newTheme = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newTheme);
    localStorage.setItem('theme', newTheme);
    updateThemeIcon(newTheme);
}

function updateThemeIcon(theme) {
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');

    if (theme === 'dark') {
        sunIcon?.classList.add('hidden');
        moonIcon?.classList.remove('hidden');
    } else {
        sunIcon?.classList.remove('hidden');
        moonIcon?.classList.add('hidden');
    }
}

// ==========================================
// UTILITY FUNCTIONS
// ==========================================
function showLoading() {
    return `
        <div class="loading">
            <div class="spinner"></div>
            <p>Searching...</p>
        </div>
    `;
}

function showEmptyState(title, message) {
    return `
        <div class="empty-state">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                <circle cx="11" cy="11" r="8"/>
                <path d="M21 21l-4.35-4.35"/>
            </svg>
            <h3>${title}</h3>
            <p>${message}</p>
        </div>
    `;
}

function showError(message) {
    return `<div class="error-message">⚠️ ${message}</div>`;
}

// function ensureAuthorsArray is already defined at the top of the file


function truncate(text, length) {
    if (!text) return '';
    const t = String(text).replace(/\s+/g, ' ').trim();
    if (t.length <= length) return t;
    const cut = t.substring(0, length);
    const sp = cut.lastIndexOf(' ');
    return (sp > length * 0.6 ? cut.substring(0, sp) : cut).replace(/[.,;:]$/, '') + '…';
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showToast(message, type = 'info') {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
        toast.remove();
        if (container.children.length === 0) {
            container.remove();
        }
    }, 4000);
}

// Example query helpers
function setExampleQuery(query) {
    if (headerSearchInput) headerSearchInput.value = query;
    switchTab('articles');
    performSearch();
}

function resetSearch() {
    if (headerSearchInput) headerSearchInput.value = '';
    ['results-filter-input', 'sidebar-filter-input'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });
    _insightToken++; _insightQuery = '';
    if (_insightAbort) _insightAbort.abort();
    document.getElementById('maverick-insight-box')?.classList.add('hidden');

    // Clear results
    currentResults = [];
    currentQuery = '';

    // Reset UI to welcome state
    const mainContainer = document.querySelector('.main-container');
    if (mainContainer) mainContainer.classList.add('full-width');

    const searchResults = document.getElementById('search-results');
    if (searchResults) {
        // Restore welcome state HTML
        searchResults.innerHTML = `
            <div class="welcome-state">
                <div class="welcome-icon">
                    <svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
                        <circle cx="11" cy="11" r="8" />
                        <path d="M21 21l-4.35-4.35" />
                    </svg>
                </div>
                <h2>Search Biomedical Literature</h2>
                <p>Search millions of PubMed articles and clinical trials with AI-powered semantic search</p>
                <div class="keyboard-hint">
                    <span>Pro tip: Press <kbd>Ctrl</kbd> + <kbd>K</kbd> to focus search</span>
                </div>
            </div>
        `;
        searchResults.classList.remove('hidden');
    }

    // Switch to articles tab
    switchTab('articles');
}

function setExampleQuestion(question) {
    sendChatMessage(question);
}

// ==========================================
// Initial UI setup and logic removed (consolidated in init)


// Initialized on load section functions removed or moved

// Authentication Functions
if (typeof isRegisterMode === 'undefined') {
    var isRegisterMode = false;
}

function openLoginModal() {
    const modal = document.getElementById('login-modal');
    if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('open');
    }
    // Reset to login mode
    isRegisterMode = false;
    updateAuthModalUI();
}

function closeLoginModal() {
    const modal = document.getElementById('login-modal');
    if (modal) {
        modal.classList.remove('open');
        modal.classList.add('hidden');
    }
}

function toggleAuthMode() {
    isRegisterMode = !isRegisterMode;
    updateAuthModalUI();
}

function updateAuthModalUI() {
    const title = document.querySelector('#login-modal h2');
    const submitBtn = document.querySelector('#login-form button[type="submit"]');
    const switchText = document.getElementById('auth-switch-text');
    const nameGroup = document.getElementById('login-name-group');
    const nameInput = document.getElementById('login-name');

    if (isRegisterMode) {
        if (title) title.textContent = '📝 Create Account';
        if (submitBtn) submitBtn.textContent = 'Sign Up';
        if (nameGroup) nameGroup.classList.remove('hidden');
        if (nameInput) nameInput.required = true;
        if (switchText) {
            switchText.innerHTML = 'Already have an account? <a href="#" onclick="toggleAuthMode(); return false;" id="auth-switch-link">Sign in</a>';
        }
    } else {
        if (title) title.textContent = '🔐 Login to BioMed Scholar';
        if (submitBtn) submitBtn.textContent = 'Sign In';
        if (nameGroup) nameGroup.classList.add('hidden');
        if (nameInput) nameInput.required = false;
        if (switchText) {
            switchText.innerHTML = 'Don\'t have an account? <a href="#" onclick="toggleAuthMode(); return false;" id="auth-switch-link">Sign up</a>';
        }
    }
}

async function handleLogin(e) {
    if (e) e.preventDefault();
    const email = document.getElementById('login-email')?.value;
    const password = document.getElementById('login-password')?.value;
    const name = document.getElementById('login-name')?.value;

    if (!email || !password) {
        showToast('Please enter both email and password', 'error');
        return;
    }

    if (!auth) {
        showToast('Firebase not initialized. Please check configuration.', 'error');
        return;
    }

    const submitBtn = document.querySelector('#login-form button[type="submit"]');
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processing...';
    }

    try {
        if (isRegisterMode) {
            const userCredential = await auth.createUserWithEmailAndPassword(email, password);
            if (name && userCredential.user) {
                await userCredential.user.updateProfile({
                    displayName: name
                });
            }
            showToast('Account created successfully!', 'success');
        } else {
            await auth.signInWithEmailAndPassword(email, password);
            showToast('Logged in successfully!', 'success');
        }
        closeLoginModal();
    } catch (error) {
        console.error("Auth error:", error);
        let msg = error.message;
        if (error.code === 'auth/wrong-password') msg = 'Invalid password.';
        if (error.code === 'auth/user-not-found') msg = 'User not found.';
        if (error.code === 'auth/email-already-in-use') msg = 'Email already in use.';
        if (error.code === 'auth/weak-password') msg = 'Password should be at least 6 characters.';
        showToast(msg, 'error');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = isRegisterMode ? 'Sign Up' : 'Sign In';
        }
    }
}

async function handleGoogleLogin() {
    if (!auth) {
        showToast('Firebase not initialized', 'error');
        return;
    }

    const provider = new firebase.auth.GoogleAuthProvider();
    try {
        await auth.signInWithPopup(provider);
        showToast('Logged in with Google successfully!', 'success');
        closeLoginModal();
    } catch (error) {
        console.error("Google Auth error:", error);
        showToast(error.message, 'error');
    }
}

// function updateLoginUI is defined in the profile section

async function handleLogout() {
    if (confirm('Are you sure you want to logout?')) {
        try {
            if (auth) await auth.signOut();
            currentUser = null;
            localStorage.removeItem('currentUser');
            updateLoginUI();
            showToast('Logged out successfully', 'info');
        } catch (error) {
            console.error("Logout error:", error);
            showToast('Error logging out', 'error');
        }
    }
}

// Auth State Listener
if (typeof firebase !== 'undefined' && auth) {
    auth.onAuthStateChanged(user => {
        if (user) {
            currentUser = {
                uid: user.uid,
                email: user.email,
                displayName: user.displayName,
                photoURL: user.photoURL
            };
            localStorage.setItem('currentUser', JSON.stringify(currentUser));
            loadChatHistoryFromLocalStorage();
        } else {
            currentUser = null;
            localStorage.removeItem('currentUser');
            // Optionally clear chat on logout
            // clearChat(); 
        }
        updateLoginUI();
    });
}

/**
 * localStorage-based Chat History (replaces Firestore — free, no backend needed)
 */
function saveChatToFirestore(role, text) {
    if (!currentUser) return;
    const key = 'chatHistory_' + currentUser.uid;
    const history = JSON.parse(localStorage.getItem(key) || '[]');
    history.push({ role, text, timestamp: Date.now() });
    // Keep only the last 100 messages to avoid localStorage bloat
    if (history.length > 100) history.splice(0, history.length - 100);
    localStorage.setItem(key, JSON.stringify(history));
}

function loadChatHistoryFromLocalStorage() {
    if (!currentUser) return;
    const key = 'chatHistory_' + currentUser.uid;
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    if (saved.length === 0) return;

    const historyEl = document.getElementById('chat-history');
    if (!historyEl) return;

    // Hide welcome message if there's existing history
    const welcome = historyEl.querySelector('.chat-welcome-message');
    if (welcome) welcome.style.display = 'none';

    saved.forEach(msg => {
        addChatMessage(msg.role, msg.text, [], null, false, true);
    });
    historyEl.scrollTop = historyEl.scrollHeight;
}

// Keep backward-compat alias
function loadChatHistoryFromFirestore() {
    loadChatHistoryFromLocalStorage();
}


// Selection & Local Filtering
if (typeof selectedArticles === 'undefined') {
    var selectedArticles = new Set();
}

function toggleArticleSelection(id, element) {
    if (selectedArticles.has(id)) {
        selectedArticles.delete(id);
        element.classList.remove('selected');
    } else {
        selectedArticles.add(id);
        element.classList.add('selected');
    }
    updateSelectionToolbar();
}

function updateSelectionToolbar() {
    const toolbar = document.getElementById('selection-toolbar');
    const count = document.querySelector('.selection-count');
    if (!toolbar || !count) return;

    if (selectedArticles.size > 0) {
        toolbar.classList.remove('hidden');
        count.textContent = `${selectedArticles.size} selected`;
    } else {
        toolbar.classList.add('hidden');
    }
}

function toggleSelectAll(checkbox) {
    const isChecked = checkbox.checked;
    document.querySelectorAll('.result-card').forEach(card => {
        const id = card.dataset.id;
        const cardCheckbox = card.querySelector('.result-selection input');
        if (cardCheckbox) {
            cardCheckbox.checked = isChecked;
            if (isChecked) {
                selectedArticles.add(id);
                card.classList.add('selected');
            } else {
                selectedArticles.delete(id);
                card.classList.remove('selected');
            }
        }
    });
    updateSelectionToolbar();
}

function cancelSelection() {
    selectedArticles.clear();
    const selectAll = document.getElementById('select-all-docs');
    if (selectAll) selectAll.checked = false;
    document.querySelectorAll('.result-card.selected').forEach(c => c.classList.remove('selected'));
    document.querySelectorAll('.result-selection input').forEach(i => i.checked = false);
    updateSelectionToolbar();
}

function bulkSave() {
    let count = 0;
    selectedArticles.forEach(id => {
        const result = currentResults.find(r => String(r.id) === id);
        if (result && !readingList.some(item => String(item.id) === id)) {
            readingList.push({
                id: result.id,
                title: result.title,
                source: result.source,
                metadata: result.metadata,
                abstract: result.abstract,
                savedAt: new Date().toISOString()
            });
            count++;
        }
    });

    if (count > 0) {
        persistReadingList();
        updateReadingListCount();
        renderReadingList();
        // Update result card buttons if they are visible
        displayCurrentResults();
        showToast(`Saved ${count} articles to reading list`, 'success');
    }
    cancelSelection();
}



function saveAllResults() {
    const results = filterAndSortResults(currentResults);
    if (!results || results.length === 0) {
        showToast('No results to save', 'info');
        return;
    }

    let count = 0;
    results.forEach(result => {
        const id = String(result.id);
        if (!readingList.some(item => String(item.id) === id)) {
            readingList.push({
                id: result.id,
                title: result.title,
                source: result.source,
                metadata: result.metadata,
                abstract: result.abstract,
                savedAt: new Date().toISOString()
            });
            count++;
        }
    });

    if (count > 0) {
        persistReadingList();
        updateReadingListCount();
        renderReadingList();
        displayCurrentResults();
        showToast(`Saved ${count} results to reading list`, 'success');
    } else {
        showToast('All visible results are already in your reading list', 'info');
    }
}





function bulkExport(format = 'csv') {
    if (selectedArticles.size === 0) {
        showToast('No articles selected for export', 'error');
        return;
    }

    const selectedList = currentResults.filter(r => selectedArticles.has(String(r.id)));

    if (format === 'csv') {
        const csvData = [
            ['Title', 'Source', 'Date', 'Authors', 'Journal', 'URL'].join(','),
            ...selectedList.map(item => [
                `"${item.title.replace(/"/g, '""')}"`,
                item.source === 'pubmed' ? 'PubMed' : 'Clinical Trial',
                getResultDate(item) || 'N/A',
                `"${getResultAuthors(item).join('; ').replace(/"/g, '""')}"`,
                `"${getResultJournal(item).replace(/"/g, '""')}"`,
                getExternalUrl(item) || ''
            ].join(','))
        ].join('\n');

        downloadFile(csvData, 'biomed_scholar_selection.csv', 'text/csv');
        showToast(`Exported ${selectedList.length} articles to Excel (CSV)`, 'success');
    } else if (format === 'bibtex') {
        const bibtex = selectedList.map(item => generateBibtex(item)).join('\n\n');
        downloadFile(bibtex, 'biomed_scholar_selection.bib', 'text/plain');
        showToast(`Exported ${selectedList.length} articles to BibTeX`, 'success');
    }
}

// function filterResultsLocally refactored above
/**
 * Makes the Quick Filters bottom bar draggable across the screen.
 */
function initDraggableFilters() {
    const dragElement = document.querySelector('.quick-filters');
    if (!dragElement) return;

    let pos1 = 0, pos2 = 0, pos3 = 0, pos4 = 0;

    dragElement.onmousedown = dragMouseDown;

    function dragMouseDown(e) {
        e = e || window.event;

        // Prevent dragging if clicking on interactive elements
        const isInteractive = ['INPUT', 'BUTTON', 'A', 'SELECT', 'TEXTAREA'].includes(e.target.tagName) ||
            e.target.closest('.quick-filter-chip') ||
            e.target.closest('.quick-alpha-container');

        if (isInteractive) return;

        e.preventDefault();

        // Get the mouse cursor position at startup
        pos3 = e.clientX;
        pos4 = e.clientY;

        document.onmouseup = closeDragElement;
        // Call a function whenever the cursor moves
        document.onmousemove = elementDrag;

        dragElement.classList.add('grabbing');
        dragElement.style.transition = 'none';

        // Remove 'fixed' positioning and center transform once we start dragging
        // To keep it consistent, we use fixed but update left/bottom
        dragElement.style.transform = 'none';
        dragElement.style.left = dragElement.offsetLeft + 'px';
        dragElement.style.top = dragElement.offsetTop + 'px';
        dragElement.style.bottom = 'auto';
    }

    function elementDrag(e) {
        e = e || window.event;
        e.preventDefault();

        // Calculate the new cursor position
        pos1 = pos3 - e.clientX;
        pos2 = pos4 - e.clientY;
        pos3 = e.clientX;
        pos4 = e.clientY;

        // Set the element's new position
        dragElement.style.top = (dragElement.offsetTop - pos2) + "px";
        dragElement.style.left = (dragElement.offsetLeft - pos1) + "px";
    }

    function closeDragElement() {
        // Stop moving when mouse button is released
        document.onmouseup = null;
        document.onmousemove = null;
        dragElement.classList.remove('grabbing');
    }
}

// Initial call
// Draggable initialization disabled for sidebar mode
// initDraggableFilters();

function setSearchQuery(query) {
    if (headerSearchInput) {
        headerSearchInput.value = query;
        headerSearchInput.focus();
        performSearch();
        toggleClearButton();
    }
}

function toggleClearButton() {
    const clearBtn = document.getElementById('clear-search-btn');
    if (clearBtn) {
        if (headerSearchInput.value.length > 0) {
            clearBtn.classList.remove('hidden');
        } else {
            clearBtn.classList.add('hidden');
        }
    }
}

function renderSuggestedQueries() {
    const container = document.querySelector('.suggested-queries');
    if (!container) return;

    // Shuffle and pick 4
    const shuffled = [...SUGGESTED_QUERIES].sort(() => 0.5 - Math.random());
    const selected = shuffled.slice(0, 4);

    container.innerHTML = selected.map(q => `
        <div class="query-card reveal-item" onclick="setSearchQuery('${q.query.replace(/'/g, "\\'")}')">
            <div class="query-card-icon">${q.icon}</div>
            <div class="query-card-tag">${q.tag}</div>
            <div class="query-card-title">${q.title}</div>
            <div class="query-card-desc">${q.desc}</div>
        </div>
    `).join('');

    // Trigger scroll reveal for new cards
    if (window.revealObserver) {
        document.querySelectorAll('.suggested-queries .reveal-item').forEach(el => {
            window.revealObserver.observe(el);
        });
    }
}

// ==========================================
// CITATION FUNCTIONS
// ==========================================

/**
 * Open citation modal for an article
 */
function openCitationModal(articleData) {
    // articleData can be a base64 encoded JSON or an article object
    let article;

    if (typeof articleData === 'string') {
        try {
            article = JSON.parse(decodeURIComponent(escape(atob(articleData))));
        } catch (e) {
            console.error('Failed to parse article data:', e);
            showToast('Failed to load article data', 'error');
            return;
        }
    } else {
        article = articleData;
    }

    currentCitationArticle = article;
    currentCitationFormat = 'apa';

    const modal = document.getElementById('citation-modal');
    if (modal) {
        modal.classList.add('open');
        document.body.style.overflow = 'hidden';
        updateCitationText();
    }
}

/**
 * Close citation modal
 */
function closeCitationModal() {
    const modal = document.getElementById('citation-modal');
    if (modal) {
        modal.classList.remove('open');
        document.body.style.overflow = '';
    }
}

/**
 * Switch citation format
 */
function switchCitationFormat(format) {
    currentCitationFormat = format;

    // Update active tab
    document.querySelectorAll('.citation-tab').forEach(tab => {
        tab.classList.remove('active');
        if (tab.dataset.format === format) {
            tab.classList.add('active');
        }
    });

    updateCitationText();
}

/**
 * Update citation text based on current format
 */
function updateCitationText() {
    if (!currentCitationArticle) return;

    const citationTextEl = document.getElementById('citation-text');
    if (!citationTextEl) return;

    let citation = '';

    switch (currentCitationFormat) {
        case 'apa':
            citation = generateAPACitation(currentCitationArticle);
            break;
        case 'mla':
            citation = generateMLACitation(currentCitationArticle);
            break;
        case 'chicago':
            citation = generateChicagoCitation(currentCitationArticle);
            break;
        case 'bibtex':
            citation = generateBibTeXCitation(currentCitationArticle);
            break;
    }

    citationTextEl.textContent = citation;
}

/**
 * Generate APA format citation
 */
function generateAPACitation(article) {
    const authors = getResultAuthors(article);
    const year = getResultYear(article);
    const title = article.title || 'Untitled';
    const journal = getResultJournal(article) || (article.source === 'pubmed' ? 'PubMed' : 'ClinicalTrials.gov');

    let authorStr = 'Multiple Authors';
    if (authors.length > 0) {
        if (authors.length === 1) {
            authorStr = authors[0];
        } else if (authors.length === 2) {
            authorStr = `${authors[0]} & ${authors[1]}`;
        } else {
            authorStr = `${authors[0]} et al.`;
        }
    }

    return `${authorStr}. (${year}). ${title}. ${journal}.`;
}

/**
 * Generate MLA format citation
 */
function generateMLACitation(article) {
    const authors = getResultAuthors(article);
    const year = getResultYear(article);
    const title = article.title || 'Untitled';
    const journal = getResultJournal(article) || (article.source === 'pubmed' ? 'PubMed' : 'ClinicalTrials.gov');

    let authorStr = 'Multiple Authors';
    if (authors.length > 0) {
        if (authors.length === 1) {
            authorStr = authors[0];
        } else if (authors.length === 2) {
            authorStr = `${authors[0]}, and ${authors[1]}`;
        } else {
            authorStr = `${authors[0]}, et al.`;
        }
    }

    return `${authorStr}. "${title}." ${journal}, ${year}.`;
}

/**
 * Generate Chicago format citation
 */
function generateChicagoCitation(article) {
    const authors = getResultAuthors(article);
    const year = getResultYear(article);
    const title = article.title || 'Untitled';
    const journal = getResultJournal(article) || (article.source === 'pubmed' ? 'PubMed' : 'ClinicalTrials.gov');

    let authorStr = 'Multiple Authors';
    if (authors.length > 0) {
        if (authors.length === 1) {
            authorStr = authors[0];
        } else if (authors.length === 2) {
            authorStr = `${authors[0]} and ${authors[1]}`;
        } else {
            authorStr = `${authors[0]} et al.`;
        }
    }

    return `${authorStr}. "${title}." ${journal} (${year}).`;
}

/**
 * Generate BibTeX format citation
 */
function generateBibTeXCitation(article) {
    const authors = getResultAuthors(article);
    const year = getResultYear(article);
    const title = article.title || 'Untitled';
    const journal = getResultJournal(article) || (article.source === 'pubmed' ? 'PubMed' : 'ClinicalTrials.gov');
    const pmid = article.metadata?.pmid || article.id || 'unknown';

    const authorStr = authors.length > 0 ? authors.join(' and ') : 'Unknown';
    const citeKey = `${authors[0]?.split(' ').pop() || 'article'}${year}`;

    return `@article{${citeKey},
  author = {${authorStr}},
  title = {${title}},
  journal = {${journal}},
  year = {${year}},
  pmid = {${pmid}}
}`;
}

/**
 * Extract year from publication date
 */
// function extractYear removed (using the one at line 2028)

/**
 * Copy citation to clipboard
 */
function copyCitation() {
    const citationText = document.getElementById('citation-text');
    if (!citationText) return;

    const text = citationText.textContent;

    navigator.clipboard.writeText(text).then(() => {
        showToast('Citation copied to clipboard!', 'success');
    }).catch(err => {
        console.error('Failed to copy:', err);
        showToast('Failed to copy citation', 'error');
    });
}

// ==========================================
// HELP, SHORTCUTS & SCHEDULER MODAL FUNCTIONS
// ==========================================

/**
 * Show help modal
 */
window.showHelpModal = function (event) {
    console.log('BioMedScholar: showHelpModal triggered');
    if (event) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }
    const modal = document.getElementById('help-modal');
    if (modal) {
        // Force state reset first to ensure visibility
        modal.classList.remove('hidden');
        modal.classList.add('open', 'active');
        document.body.style.overflow = 'hidden';

        // Auto-close overlaying menus
        const options = document.querySelector('.fab-options');
        if (options && !options.classList.contains('hidden')) options.classList.add('hidden');

        const headerMenu = document.getElementById('header-menu');
        if (headerMenu) headerMenu.classList.add('hidden');

        showToast('Opening Help Guide...', 'info');
    } else {
        console.error('Help modal element not found!');
        showToast('Error: Help Modal not found', 'error');
    }
}

/**
 * Close help modal
 */
window.closeHelpModal = function () {
    const modal = document.getElementById('help-modal');
    if (modal) {
        modal.classList.remove('open', 'active');
        document.body.style.overflow = '';
    }
}

/**
 * Show keyboard shortcuts modal
 */
window.showKeyboardShortcuts = function (event) {
    console.log('BioMedScholar: showKeyboardShortcuts triggered');
    if (event) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }
    const modal = document.getElementById('shortcuts-modal');
    if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('open', 'active');
        document.body.style.overflow = 'hidden';

        // Auto-close overlaying menus
        const options = document.querySelector('.fab-options');
        if (options && !options.classList.contains('hidden')) options.classList.add('hidden');

        const headerMenu = document.getElementById('header-menu');
        if (headerMenu) headerMenu.classList.add('hidden');

        showToast('Keyboard Shortcuts', 'info');
    } else {
        console.error('Shortcuts modal element not found!');
        showToast('Error: Shortcuts Modal not found', 'error');
    }
}

/**
 * Close keyboard shortcuts modal
 */
window.closeShortcutsModal = function () {
    const modal = document.getElementById('shortcuts-modal');
    if (modal) {
        modal.classList.remove('open', 'active');
        document.body.style.overflow = '';
    }
}

/**
 * Show scheduled actions modal
 */
window.openScheduledActionsModal = function (event) {
    console.log('BioMedScholar: openScheduledActionsModal triggered');
    if (event) {
        if (typeof event.preventDefault === 'function') event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
    }
    const modal = document.getElementById('scheduler-modal');
    if (modal) {
        modal.classList.remove('hidden');
        modal.classList.add('open', 'active');
        document.body.style.overflow = 'hidden';

        // Auto-close overlaying menus
        const options = document.querySelector('.fab-options');
        if (options && !options.classList.contains('hidden')) options.classList.add('hidden');

        const headerMenu = document.getElementById('header-menu');
        if (headerMenu) headerMenu.classList.add('hidden');

        // Refresh scheduled actions list
        if (typeof renderScheduledActions === 'function') {
            renderScheduledActions();
        }

        showToast('Scheduled Actions', 'info');
    } else {
        console.error('Scheduler modal element not found!');
        showToast('Error: Scheduler Modal not found', 'error');
    }
}

/**
 * Close scheduled actions modal
 */
window.closeScheduledActionsModal = function () {
    const modal = document.getElementById('scheduler-modal');
    if (modal) {
        modal.classList.remove('open', 'active');
        document.body.style.overflow = '';
    }
}

// ==========================================
// KEYBOARD SHORTCUTS HANDLER
// ==========================================

document.addEventListener('keydown', function (e) {
    // Don't trigger shortcuts when typing in input fields
    const isInputFocused = document.activeElement.tagName === 'INPUT' ||
        document.activeElement.tagName === 'TEXTAREA' ||
        document.activeElement.isContentEditable;

    // Ctrl+K: Focus search bar (works even in input fields)
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        const searchInput = document.getElementById('header-search-input');
        if (searchInput) {
            searchInput.focus();
            searchInput.select();
        }
        return;
    }

    // Escape: Close modals or clear search
    if (e.key === 'Escape') {
        // Close any open modals
        const openModals = document.querySelectorAll('.modal.open');
        if (openModals.length > 0) {
            openModals.forEach(modal => {
                modal.classList.remove('open');
            });
            document.body.style.overflow = '';
            return;
        }

        // Clear search if focused
        if (isInputFocused && document.activeElement.id === 'header-search-input') {
            clearSearchInput();
        }
        return;
    }

    // Don't trigger other shortcuts when typing
    if (isInputFocused) return;

    // Number keys: Switch tabs
    if (e.key === '1') {
        e.preventDefault();
        switchTab('articles');
    } else if (e.key === '2') {
        e.preventDefault();
        switchTab('chat');
    } else if (e.key === '3') {
        e.preventDefault();
        switchTab('trends');
    }

    // Arrow keys: Navigate pages
    else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const prevBtn = document.getElementById('prev-page');
        if (prevBtn && !prevBtn.disabled) {
            prevBtn.click();
        }
    } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const nextBtn = document.getElementById('next-page');
        if (nextBtn && !nextBtn.disabled) {
            nextBtn.click();
        }
    }

    // B: Toggle reading list
    else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        toggleReadingList();
    }

    // D: Toggle dark mode
    else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        toggleTheme();
    }

    // Z: Toggle Zen mode
    else if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        toggleZenMode();
    }

    // E: Export results
    else if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        if (currentResults.length > 0) {
            exportResults('csv');
        } else {
            showToast('No results to export', 'info');
        }
    }

    // ?: Show keyboard shortcuts
    else if (e.key === '?') {
        e.preventDefault();
        showKeyboardShortcuts();
    }

    // H: Show help
    else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        showHelpModal();
    }
});

/**
 * Switch to a specific tab
 */
// function switchTab removed - consolidated at line 1094

let trendsChartInstance = null;
/**
 * Modernized Trends Tab Interaction Logic (v1.6.5 PREMIUM)
 */
function searchTrend(element) {
    const term = element.getAttribute('data-search-term');
    if (!term) return;

    if (headerSearchInput) {
        headerSearchInput.value = term;
        switchTab('articles');
        performSearch();
        showToast(`Focusing on trend: ${term}`, 'success');
    }
}

function refreshTrendsData() {
    const btn = document.querySelector('.refresh-trends-btn');
    const liveStatus = document.querySelector('.live-status');
    const feedContainer = document.querySelector('.discoveries-scroll');
    
    if (btn) btn.classList.add('spinning');
    if (liveStatus) liveStatus.style.background = 'rgba(16, 185, 129, 0.2)';

    showToast('Engaging Maverick AI for real-time analysis...', 'info');

    // Simulate analysis delay
    setTimeout(() => {
        if (btn) btn.classList.remove('spinning');
        if (liveStatus) liveStatus.style.background = '';
        
        // Jitter the last 3 data points slightly for 'Live' effect
        const baseData = [105000, 115000, 132000, 150000, 165000, 185000, 245000, 265000, 285000, 310000, 335000, 358400];
        const jittered = baseData.map((v, i) => {
            if (i > baseData.length - 4) {
               return v + (Math.floor(Math.random() * 5000) - 2500);
            }
            return v;
        });

        // Add a new discovery if feed exists
        if (feedContainer) {
            const newDiscovery = document.createElement('div');
            newDiscovery.className = 'discovery-item';
            newDiscovery.style.opacity = '0';
            newDiscovery.style.transform = 'translateY(-20px)';
            
            const randomSource = ['Cell', 'Bio-Intelligence', 'JAMA', 'BMJ'][Math.floor(Math.random() * 4)];
            const randomTitle = [
                'New <strong>Stem Cell Pathway</strong> identified for retinal repair.',
                'Large-scale study confirms <strong>AI-Driven Diagnostics</strong> parity with senior radiologists.',
                'Breakthrough in <strong>Nano-Particle Drug Delivery</strong> for solid tumors.',
                'Research suggests <strong>Epigenetic Markers</strong> can predict therapy resistance early.'
            ][Math.floor(Math.random() * 4)];

            newDiscovery.innerHTML = `
                <div class="discovery-meta">
                    <span class="discovery-time">JUST NOW</span>
                    <span class="discovery-source">${randomSource}</span>
                </div>
                <p>${randomTitle}</p>
            `;

            feedContainer.prepend(newDiscovery);
            
            // Animation for new item
            setTimeout(() => {
                newDiscovery.style.transition = 'all 0.5s ease-out';
                newDiscovery.style.opacity = '1';
                newDiscovery.style.transform = 'translateY(0)';
            }, 50);

            // Keep list clean (max 5 items)
            if (feedContainer.children.length > 5) {
                feedContainer.lastElementChild.remove();
            }
        }

        renderTrendsChart(true, jittered); // Force rerender with new jittered data
        showToast('Macro analysis complete. Global velocity updated.', 'success');
    }, 1800);
}

function renderTrendsChart(force = false, customData = null) {
    const canvas = document.getElementById('publication-trend-chart');
    if (!canvas) return;

    if (trendsChartInstance && !force) {
        return; 
    }

    if (trendsChartInstance) {
        trendsChartInstance.destroy();
    }

    if (typeof Chart === 'undefined') return;

    const ctx = canvas.getContext('2d');
    const chartGradient = ctx.createLinearGradient(0, 0, 0, 400);
    chartGradient.addColorStop(0, 'rgba(59, 130, 246, 0.45)');
    chartGradient.addColorStop(0.6, 'rgba(59, 130, 246, 0.1)');
    chartGradient.addColorStop(1, 'rgba(59, 130, 246, 0)');

    const currentYear = new Date().getFullYear();
    const years = Array.from({ length: 12 }, (_, i) => currentYear - 11 + i);

    // Default or custom data
    const dataVolumes = customData || [105000, 115000, 132000, 150000, 165000, 185000, 245000, 265000, 285000, 310000, 335000, 358400];

    const isDarkMode = document.body.dataset.theme === 'dark' || document.body.classList.contains('dark-theme');
    const textColor = isDarkMode ? '#94a3b8' : '#475569';
    const gridColor = isDarkMode ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)';

    trendsChartInstance = new Chart(canvas, {
        type: 'line',
        data: {
            labels: years,
            datasets: [{
                label: 'Global Research Velocity',
                data: dataVolumes,
                borderColor: '#2563eb',
                backgroundColor: chartGradient,
                borderWidth: 4,
                tension: 0.4,
                fill: true,
                pointBackgroundColor: '#fff',
                pointBorderColor: '#2563eb',
                pointBorderWidth: 3,
                pointRadius: 4,
                pointHitRadius: 10,
                pointHoverRadius: 7,
                pointHoverBackgroundColor: '#2563eb',
                pointHoverBorderColor: '#fff',
                pointHoverBorderWidth: 3
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            layout: { padding: { top: 10, bottom: 0 } },
            interaction: {
                intersect: false,
                mode: 'index'
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: isDarkMode ? '#0f172a' : '#ffffff',
                    titleColor: isDarkMode ? '#f8fafc' : '#0f172a',
                    titleFont: { size: 14, weight: 'bold' },
                    bodyColor: isDarkMode ? '#94a3b8' : '#475569',
                    bodyFont: { size: 13 },
                    padding: 16,
                    cornerRadius: 12,
                    borderColor: '#2563eb',
                    borderWidth: 1.5,
                    displayColors: false,
                    callbacks: {
                        label: function (context) {
                            return `📈 Volume: ${context.parsed.y.toLocaleString()} papers`;
                        }
                    }
                }
            },
            scales: {
                y: {
                    beginAtZero: false,
                    suggestedMin: 80000,
                    grid: { color: gridColor, drawBorder: false },
                    ticks: {
                        color: textColor,
                        font: { size: 10, weight: '500' },
                        maxTicksLimit: 6,
                        callback: function (value) { return value / 1000 + 'k'; }
                    }
                },
                x: {
                    grid: { display: false },
                    ticks: {
                        color: textColor,
                        font: { size: 10, weight: '500' }
                    }
                }
            }
        }
    });

    // Trigger growth bars animation
    animateTrendsBars();
}

/**
 * Visual feedback for trends growth bars
 */
function animateTrendsBars() {
    const bars = document.querySelectorAll('.growth-bar');
    bars.forEach(bar => {
        const targetWidth = bar.style.width;
        bar.style.width = '0';
        setTimeout(() => {
            bar.style.width = targetWidth;
        }, 300);
    });
}


console.log('✅ Keyboard shortcuts enabled');
console.log('Press ? to view all shortcuts');

// ==========================================
// ADVANCED NOTIFICATION SYSTEM
// ==========================================

// Notification state
if (typeof notifications === 'undefined') {
    var notifications = JSON.parse(localStorage.getItem('notifications') || '[]');
}
if (typeof unreadCount === 'undefined') {
    var unreadCount = 0;
}
if (typeof currentNotifFilter === 'undefined') {
    var currentNotifFilter = 'all';
}

// Default notification preferences
if (typeof notificationPreferences === 'undefined') {
    var notificationPreferences = JSON.parse(localStorage.getItem('notificationPreferences') || JSON.stringify({
        enabled: true,
        sound: true,
        browserNotifications: false,
        categories: {
            articles: true,
            searches: true,
            updates: true,
            achievements: true,
            exports: true,
            errors: true
        },
        priority: {
            low: true,
            medium: true,
            high: true,
            urgent: true
        }
    }));
}

/**
 * Simple wrapper for updating all notification UI components
 */
function updateNotificationUI() {
    updateNotificationBadge();
    updateNotificationList();
    syncSettingsUI();
}

/**
 * Save notifications and preferences to local storage
 */
function saveNotifications() {
    localStorage.setItem('notifications', JSON.stringify(notifications));
}

function saveNotificationPreferences() {
    localStorage.setItem('notificationPreferences', JSON.stringify(notificationPreferences));
}

/**
 * Initialize notification system
 */
function initNotifications() {
    updateNotificationBadge();
    updateNotificationList();
    syncSettingsUI();

    // Check for browser notification permission
    if ('Notification' in window) {
        if (Notification.permission === 'granted') {
            notificationPreferences.browserNotifications = true;
        } else {
            notificationPreferences.browserNotifications = false;
        }
    }

    // Check for scheduled notifications
    checkScheduledNotifications();

    // Schedule birthday reminder if not already scheduled
    scheduleBirthdayReminder();

    // Check for achievements
    checkAchievementsStatus();
}

/**
 * Add a new notification with advanced options
 */
function addNotification(type, title, message, options = {}) {
    const {
        data = {},
        priority = 'medium', // 'low', 'medium', 'high', 'urgent'
        category = 'info', // 'articles', 'searches', 'exports', 'errors', 'updates', 'achievements'
        actions = [], // Array of {label, callback}
        autoClose = false,
        autoCloseDelay = 5000,
        sound = true,
        persistent = false
    } = options;

    // Check if this category is enabled
    if (!notificationPreferences.enabled || !notificationPreferences.categories[category]) {
        return null;
    }

    // Check if this priority level is enabled
    if (!notificationPreferences.priority[priority]) {
        return null;
    }

    const notification = {
        id: Date.now() + Math.random().toString(36).substr(2, 9),
        type: type,
        title: title,
        message: message,
        data: data,
        priority: priority,
        category: category,
        actions: actions,
        timestamp: new Date().toISOString(),
        read: false,
        persistent: persistent,
        autoClose: autoClose,
        autoCloseDelay: autoCloseDelay
    };

    notifications.unshift(notification);

    // Keep only last 100 notifications
    if (notifications.length > 100) {
        notifications = notifications.slice(0, 100);
    }

    saveNotifications();
    updateNotificationBadge();
    updateNotificationList();

    // Show specialized toast if enabled
    if (notificationPreferences.enabled) {
        showAdvancedToast(notification);
    }

    // Play sound if enabled
    if (sound && notificationPreferences.sound) {
        playNotificationSound(priority);
    }

    // Show browser notification if permitted
    if (notificationPreferences.browserNotifications) {
        showBrowserNotification(title, message, type, actions);
    }

    // Auto-close if specified
    if (autoClose) {
        setTimeout(() => {
            dismissNotification(notification.id);
        }, autoCloseDelay);
    }

    return notification.id;
}

/**
 * Advanced Toast that supports titles and icons
 */
function showAdvancedToast(notification) {
    let container = document.querySelector('.toast-container');
    if (!container) {
        container = document.createElement('div');
        container.className = 'toast-container';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast ${notification.type}`;

    const icon = getNotificationIcon(notification.type);

    toast.innerHTML = `
        <div class="toast-icon">${icon}</div>
        <div class="toast-content">
            <div class="toast-title" style="font-weight: 700; font-size: 13px;">${escapeHtml(notification.title)}</div>
            <div class="toast-message" style="font-size: 12px; opacity: 0.9;">${escapeHtml(notification.message)}</div>
        </div>
    `;

    container.appendChild(toast);

    setTimeout(() => {
        toast.style.animation = 'fadeOut 0.3s ease forwards';
        setTimeout(() => {
            toast.remove();
            if (container.children.length === 0) container.remove();
        }, 300);
    }, 5000);
}

/**
 * Add scheduled notification
 */
function scheduleNotification(type, title, message, scheduledTime, options = {}) {
    const scheduledNotifications = JSON.parse(localStorage.getItem('scheduledNotifications') || '[]');

    const scheduled = {
        id: Date.now() + Math.random().toString(36).substr(2, 9),
        type: type,
        title: title,
        message: message,
        scheduledTime: scheduledTime,
        options: options,
        delivered: false
    };

    scheduledNotifications.push(scheduled);
    localStorage.setItem('scheduledNotifications', JSON.stringify(scheduledNotifications));

    showToast(`Notification scheduled for ${new Date(scheduledTime).toLocaleString()}`, 'info');
}

/**
 * Check and deliver scheduled notifications
 */
function checkScheduledNotifications() {
    const scheduledNotifications = JSON.parse(localStorage.getItem('scheduledNotifications') || '[]');
    const now = Date.now();

    scheduledNotifications.forEach(scheduled => {
        if (!scheduled.delivered && new Date(scheduled.scheduledTime).getTime() <= now) {
            addNotification(scheduled.type, scheduled.title, scheduled.message, scheduled.options);
            scheduled.delivered = true;
        }
    });

    // Remove delivered notifications older than 24 hours
    const filtered = scheduledNotifications.filter(s =>
        !s.delivered || (now - new Date(s.scheduledTime).getTime() < 86400000)
    );

    localStorage.setItem('scheduledNotifications', JSON.stringify(filtered));

    // Check again in 1 minute
    setTimeout(checkScheduledNotifications, 60000);
}

/**
 * Play notification sound based on priority
 */
function playNotificationSound(priority) {
    // Only play sound if user interacted with page
    try {
        const audioContext = new (window.AudioContext || window.webkitAudioContext)();
        if (audioContext.state === 'suspended') return;

        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();

        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);

        // Different frequencies for different priorities
        const frequencies = {
            low: 400,
            medium: 600,
            high: 800,
            urgent: 1000
        };

        oscillator.frequency.value = frequencies[priority] || 600;
        oscillator.type = 'sine';

        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);

        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.3);
    } catch (e) {
        console.warn('Could not play notification sound:', e);
    }
}

/**
 * Test function: Schedule birthday reminder for tomorrow at 9 AM IST
 * For testing purposes - verifies the full scheduling system
 */
window.testBirthdayReminder = function () {
    // Calculate tomorrow at 9 AM IST
    const now = new Date();

    // Get current time in IST
    const istFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });

    const istTime = new Date(istFormatter.format(now));
    const offset = istTime.getTime() - now.getTime();

    // Create tomorrow at 9 AM IST
    const tomorrow9AMIST = new Date(now.getTime() + offset);
    tomorrow9AMIST.setDate(tomorrow9AMIST.getDate() + 1);
    tomorrow9AMIST.setHours(9, 0, 0, 0);

    // Convert back to UTC timestamp
    const scheduledTimeIST = tomorrow9AMIST.getTime() - offset;
    const scheduledTime = new Date(scheduledTimeIST);

    console.log('🧪 Testing Birthday Reminder');
    console.log('📅 Scheduled for tomorrow (March 9, 2026) at 9 AM IST');
    console.log('⏰ Local time: ' + scheduledTime.toLocaleString());

    scheduleNotification(
        'success',
        'Happy Birthday! 🎂🎉',
        'Wishing you a wonderful day filled with joy, good health, and success. Here\'s to another year of discoveries and breakthroughs in biomedical research! 🌟 Celebrate YOU today!',
        scheduledTime.toISOString(),
        {
            category: 'birthday',
            priority: 'high',
            icon: '🎂',
            sound: true,
            persistent: true
        }
    );

    console.log('✅ Birthday reminder successfully scheduled for March 9, 2026 at 9 AM IST');
    console.log('📢 Check localStorage to verify: localStorage.getItem("scheduledNotifications")');
};


/**
 * Schedule a birthday reminder for tomorrow at 9 AM IST
 * Uses the existing scheduled notifications system
 */
function scheduleBirthdayReminder() {
    // Check if already scheduled today
    const existing = JSON.parse(localStorage.getItem('scheduledNotifications') || '[]');
    const alreadyScheduled = existing.some(n =>
        n.type === 'success' &&
        n.title.includes('Happy Birthday') &&
        new Date(n.scheduledTime).toDateString() === new Date().toDateString()
    );

    if (alreadyScheduled) {
        console.log('🎂 Birthday reminder already scheduled for today');
        return;
    }

    // Calculate tomorrow at 9 AM IST
    // IST is UTC+5:30, so we create a local date then adjust
    const now = new Date();

    // Get current time in IST
    const istFormatter = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });

    const istTime = new Date(istFormatter.format(now));
    const offset = istTime.getTime() - now.getTime();

    // Create tomorrow at 9 AM IST
    const tomorrow9AMIST = new Date(now.getTime() + offset);
    tomorrow9AMIST.setDate(tomorrow9AMIST.getDate() + 1);
    tomorrow9AMIST.setHours(9, 0, 0, 0);

    // Convert back to UTC timestamp
    const scheduledTimeIST = tomorrow9AMIST.getTime() - offset;
    const scheduledTime = new Date(scheduledTimeIST);

    // Schedule the birthday notification
    scheduleNotification(
        'success',
        'Happy Birthday! 🎂🎉',
        'Wishing you a wonderful day filled with joy, good health, and success. Here\'s to another year of discoveries and breakthroughs in biomedical research! 🌟 Celebrate YOU today!',
        scheduledTime.toISOString(),
        {
            category: 'birthday',
            priority: 'high',
            icon: '🎂',
            sound: true,
            persistent: true
        }
    );

    console.log('✨ Birthday reminder scheduled for tomorrow (9 AM IST):', scheduledTime.toLocaleString());
}

/**
 * Show browser notification with actions
 */
function showBrowserNotification(title, message, type, actions = []) {
    if ('Notification' in window && Notification.permission === 'granted') {
        const icon = getNotificationIcon(type);
        const notif = new Notification(title, {
            body: message,
            icon: icon,
            badge: '/icons/icon-192x192.png',
            tag: 'biomedscholar-notification',
            requireInteraction: actions.length > 0,
            actions: actions.slice(0, 2).map(a => ({
                action: a.label.toLowerCase().replace(/\s+/g, '-'),
                title: a.label
            }))
        });

        notif.onclick = () => {
            window.focus();
            notif.close();
        };
    }
}

/**
 * Get icon for notification type
 */
function getNotificationIcon(type) {
    const icons = {
        'success': '✅',
        'error': '❌',
        'warning': '⚠️',
        'info': 'ℹ️',
        'article': '📄',
        'update': '🔔',
        'achievement': '🏆',
        'search': '🔍',
        'export': '📊'
    };
    return icons[type] || 'ℹ️';
}

/**
 * Get priority badge
 */
function getPriorityBadge(priority) {
    const badges = {
        low: '<span class="priority-badge priority-low">Low</span>',
        medium: '<span class="priority-badge priority-medium">Medium</span>',
        high: '<span class="priority-badge priority-high">High</span>',
        urgent: '<span class="priority-badge priority-urgent">Urgent</span>'
    };
    return badges[priority] || '';
}

/**
 * Request browser notification permission
 */
async function requestNotificationPermission() {
    if ('Notification' in window && Notification.permission === 'default') {
        const permission = await Notification.requestPermission();
        if (permission === 'granted') {
            notificationPreferences.browserNotifications = true;
            saveNotificationPreferences();
            showToast('Browser notifications enabled!', 'success');
            addNotification('success', 'Notifications Enabled', 'You will now receive browser notifications for important updates.', {
                category: 'updates',
                priority: 'medium'
            });
        }
    }
}

/**
 * Toggle notification dropdown
 */
function toggleNotifications() {
    const dropdown = document.getElementById('notification-dropdown');
    if (!dropdown) return;

    const isHidden = dropdown.classList.contains('hidden');

    // Close other dropdowns
    document.getElementById('autocomplete-dropdown')?.classList.add('hidden');
    document.getElementById('history-header-dropdown')?.classList.add('hidden');

    if (isHidden) {
        dropdown.classList.remove('hidden');
        updateNotificationList();
    } else {
        dropdown.classList.add('hidden');
    }
}

/**
 * Update notification badge count
 */
function updateNotificationBadge() {
    unreadCount = notifications.filter(n => !n.read).length;
    const badge = document.getElementById('notification-count');

    if (badge) {
        badge.textContent = unreadCount;
        if (unreadCount > 0) {
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }
    }
}

/**
 * Update notification list in dropdown with filtering
 */
function updateNotificationList() {
    const list = document.getElementById('notification-list');
    if (!list) return;

    // Apply filter
    let filteredList = notifications;
    if (currentNotifFilter !== 'all') {
        filteredList = notifications.filter(n => n.category === currentNotifFilter);
    }

    if (filteredList.length === 0) {
        list.innerHTML = `
            <div class="empty-state">
                <p>No ${currentNotifFilter === 'all' ? '' : currentNotifFilter} notifications</p>
            </div>
        `;
        return;
    }

    // Group filtered notifications by date
    const grouped = groupNotificationsByDate(filteredList);

    list.innerHTML = Object.keys(grouped).map(dateGroup => `
        <div class="notification-date-group">
            <div class="notification-date-header">${dateGroup}</div>
            ${grouped[dateGroup].map(notif => `
                <div class="notification-item ${notif.read ? '' : 'unread'} priority-${notif.priority}" 
                     onclick="handleNotificationClick('${notif.id}')">
                    <div class="notification-icon">${getNotificationIcon(notif.type)}</div>
                    <div class="notification-content">
                        <div class="notification-title-row">
                            <span class="notification-title">${escapeHtml(notif.title)}</span>
                            ${notif.priority !== 'medium' ? getPriorityBadge(notif.priority) : ''}
                        </div>
                        <span class="notification-body">${escapeHtml(notif.message)}</span>
                        <div style="display:flex; justify-content: space-between; align-items: center; margin-top:4px;">
                            <span class="notification-time">${formatNotificationTime(notif.timestamp)}</span>
                            <span style="font-size:9px; color: var(--text-muted); text-transform:uppercase;">${notif.category}</span>
                        </div>
                        ${notif.actions && notif.actions.length > 0 ? `
                            <div class="notification-actions">
                                ${notif.actions.map(action => `
                                    <button class="notification-action-btn" onclick="event.stopPropagation(); handleNotificationAction('${notif.id}', '${action.label}')">
                                        ${action.label}
                                    </button>
                                `).join('')}
                            </div>
                        ` : ''}
                    </div>
                    <button class="notification-dismiss" onclick="event.stopPropagation(); dismissNotification('${notif.id}')" title="Dismiss">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <line x1="18" y1="6" x2="6" y2="18"/>
                            <line x1="6" y1="6" x2="18" y2="18"/>
                        </svg>
                    </button>
                </div>
            `).join('')}
        </div>
    `).join('');
}

/**
 * Filter notifications by category
 */
function filterNotifications(category, btn) {
    currentNotifFilter = category;

    // Update tabs
    document.querySelectorAll('.notif-filter-tab').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');

    updateNotificationList();
}

function groupNotificationsByDate(notificationsList) {
    const grouped = {};
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 86400000).toDateString();

    notificationsList.forEach(notif => {
        const notifDate = new Date(notif.timestamp).toDateString();
        let groupName = notifDate;

        if (notifDate === today) groupName = 'Today';
        else if (notifDate === yesterday) groupName = 'Yesterday';

        if (!grouped[groupName]) {
            grouped[groupName] = [];
        }
        grouped[groupName].push(notif);
    });
    return grouped;
}

function formatNotificationTime(timestamp) {
    if (!timestamp) return '';
    const date = new Date(timestamp);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function handleNotificationClick(id) {
    const notif = notifications.find(n => n.id === id);
    if (notif && !notif.read) {
        notif.read = true;
        saveNotifications();
        updateNotificationBadge();
        updateNotificationList();
    }
}

function handleNotificationAction(id, actionLabel) {
    // Basic placeholder for custom actions on notifications
    console.log(`Action ${actionLabel} on notification ${id}`);
    showToast(`Action: ${actionLabel}`, 'info');
}

function dismissNotification(id) {
    notifications = notifications.filter(n => n.id !== id);
    saveNotifications();
    updateNotificationBadge();
    updateNotificationList();
}

function markAllNotificationsRead() {
    notifications.forEach(n => n.read = true);
    saveNotifications();
    updateNotificationBadge();
    updateNotificationList();
    showToast('All notifications marked as read', 'success');
}

/**
 * Notification Settings Modal
 */
function openNotificationSettings() {
    console.log('Opening notification settings...');
    const modal = document.getElementById('notification-settings-modal');
    if (modal) {
        modal.classList.add('open');
        syncSettingsUI();
    } else {
        console.error('Notification settings modal not found');
    }
}

function closeNotificationSettings() {
    document.getElementById('notification-settings-modal')?.classList.remove('open');
}

function syncSettingsUI() {
    if (!notificationPreferences) {
        console.warn('notificationPreferences not initialized, resetting to defaults');
        notificationPreferences = {
            enabled: true,
            sound: true,
            browserNotifications: false,
            categories: { articles: true, searches: true, updates: true, achievements: true }
        };
        saveNotificationPreferences();
    }

    const mainToggle = document.getElementById('notif-enabled-main');
    const soundToggle = document.getElementById('notif-sound');
    const browserToggle = document.getElementById('notif-browser');

    if (mainToggle) mainToggle.checked = !!notificationPreferences.enabled;
    if (soundToggle) soundToggle.checked = !!notificationPreferences.sound;
    if (browserToggle) browserToggle.checked = !!notificationPreferences.browserNotifications;

    // sync categories
    if (notificationPreferences.categories) {
        Object.keys(notificationPreferences.categories).forEach(cat => {
            const el = document.getElementById(`cat-${cat}`);
            if (el) el.checked = !!notificationPreferences.categories[cat];
        });
    }
}

function updatePref(key, value) {
    notificationPreferences[key] = value;
    saveNotificationPreferences();
}

function updatePrefCat(cat, value) {
    notificationPreferences.categories[cat] = value;
    saveNotificationPreferences();
}

async function toggleBrowserNotifs(enabled) {
    if (enabled) {
        await requestNotificationPermission();
    } else {
        notificationPreferences.browserNotifications = false;
        saveNotificationPreferences();
    }
}

/**
 * ACHIEVEMENT SYSTEM
 */
function checkAchievementsStatus() {
    const stats = {
        readingList: JSON.parse(localStorage.getItem('readingList') || '[]').length,
        searches: JSON.parse(localStorage.getItem('searchHistory') || '[]').length
    };

    const unlocked = JSON.parse(localStorage.getItem('unlockedAchievements') || '[]');

    // Achievement: First Search
    if (stats.searches >= 1 && !unlocked.includes('first_search')) {
        unlockAchievement('first_search', 'Scientific Explorer', 'You performed your first biomedical search!');
    }

    // Achievement: 10 Saves
    if (stats.readingList >= 10 && !unlocked.includes('collector_10')) {
        unlockAchievement('collector_10', 'Knowledge Collector', 'You saved 10 articles to your reading list!');
    }
}

function unlockAchievement(id, title, message) {
    const unlocked = JSON.parse(localStorage.getItem('unlockedAchievements') || '[]');
    unlocked.push(id);
    localStorage.setItem('unlockedAchievements', JSON.stringify(unlocked));

    addNotification('achievement', `New Achievement: ${title}`, message, {
        category: 'achievements',
        priority: 'medium',
        sound: true
    });
}


// Initialize everything on page load
document.addEventListener('DOMContentLoaded', function () {
    // Core App initialization
    if (typeof init === 'function') {
        init().catch(err => console.error('Init failed:', err));
    }

    // Notification initialization
    initNotifications();

    // Initialize Chat Resizer
    initChatResizer();

    // Close notification dropdown when clicking outside
    document.addEventListener('click', function (e) {
        const notificationContainer = document.querySelector('.notification-container');
        const dropdown = document.getElementById('notification-dropdown');

        if (dropdown && !dropdown.classList.contains('hidden')) {
            if (!notificationContainer?.contains(e.target)) {
                dropdown.classList.add('hidden');
            }
        }
    });

    function updateSystemStatus() {
        const dot = document.getElementById('status-dot');
        const txt = document.getElementById('status-text');

        if (dot && txt) {
            fetch(API_BASE_URL + '/health')
                .then(r => {
                    if (r.ok) {
                        dot.className = 'status-dot connected';
                        txt.textContent = 'System Online';
                    } else {
                        dot.className = 'status-dot warning';
                        txt.textContent = 'Starting...';
                    }
                })
                .catch(() => {
                    dot.className = 'status-dot error';
                    txt.textContent = 'Offline';
                });
        }
    }

    // Globally expose for initial check
    window.updateSystemStatus = updateSystemStatus;
});



/**
 * Handle floating chat resizing
 */
function initChatResizer() {
    const chat = document.getElementById('maverick-floating-chat');
    const resizer = document.getElementById('chat-resizer');

    if (!resizer || !chat) return;

    let startX, startY, startWidth, startHeight;

    resizer.addEventListener('mousedown', initDrag, false);

    function initDrag(e) {
        startX = e.clientX;
        startY = e.clientY;
        startWidth = parseInt(document.defaultView.getComputedStyle(chat).width, 10);
        startHeight = parseInt(document.defaultView.getComputedStyle(chat).height, 10);
        document.documentElement.addEventListener('mousemove', doDrag, false);
        document.documentElement.addEventListener('mouseup', stopDrag, false);
        chat.classList.add('resizing');
    }

    function doDrag(e) {
        const newWidth = startWidth - (e.clientX - startX);
        const newHeight = startHeight - (e.clientY - startY);

        if (newWidth > 320 && newWidth < 800) {
            chat.style.width = newWidth + 'px';
        }
        if (newHeight > 400 && newHeight < window.innerHeight - 100) {
            chat.style.height = newHeight + 'px';
        }
    }

    function stopDrag(e) {
        document.documentElement.removeEventListener('mousemove', doDrag, false);
        document.documentElement.removeEventListener('mouseup', stopDrag, false);
        chat.classList.remove('resizing');
    }
}



// Initialize floating button on page load
document.addEventListener('DOMContentLoaded', function () {
    initVoiceSearch(); // Voice Input System
    updateSystemStatus(); // Initial status check (main API only)
    setInterval(updateSystemStatus, 60000); // Check main API health every 60s
});

/**
 * Global Maverick Sync Indicator Management
 * Updates the UI based on connection state
 */
function updateSyncStatus(status) {
    const wrapper = document.getElementById('maverick-sync-indicator');
    const dot = wrapper?.querySelector('.sync-dot');

    // The indicator is officially removed in 1.6.5 PREMIUM
    if (!wrapper || !dot) return;

    dot.classList.remove('synced', 'syncing', 'offline');

    switch (status) {
        case 'synced':
            dot.classList.add('synced');
            break;
        case 'syncing':
            dot.classList.add('syncing');
            break;
        case 'offline':
        default:
            dot.classList.add('offline');
            break;
    }
}

// Integrated Desk Assistant functionality removed in favor of Telegram redirection

function jsonStringify(obj) {
    return JSON.stringify(obj);
}

/**
 * Voice Input Management for Maverick Chat
 */
let recognition = null;
let isRecording = false;

function initVoiceSearch() {
    const voiceBtn = document.getElementById('chat-voice-btn');
    const chatInput = document.getElementById('chat-input');

    if (!voiceBtn || !chatInput) return;

    // Check for browser support
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        voiceBtn.classList.add('hidden');
        console.warn('Speech Recognition: Browser does not support Web Speech API');
        return;
    }

    recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
        isRecording = true;
        voiceBtn.classList.add('recording');
        chatInput.placeholder = "Listening...";
    };

    recognition.onresult = (event) => {
        const transcript = event.results[0][0].transcript;
        chatInput.value = transcript;
        chatInput.style.height = 'auto';
        chatInput.style.height = chatInput.scrollHeight + 'px';
        chatInput.focus();
        showToast(`🎤 "${transcript.slice(0, 55)}${transcript.length > 55 ? '...' : ''}" — press Send to confirm`, 'info');
    };

    recognition.onerror = (event) => {
        console.error('Speech recognition error:', event.error);
        stopRecording();
        if (event.error !== 'no-speech') {
            showToast('Microphone error: ' + event.error, 'error');
        }
    };

    recognition.onend = () => {
        stopRecording();
    };

    voiceBtn.addEventListener('click', () => {
        if (isRecording) {
            recognition.stop();
        } else {
            try {
                recognition.start();
            } catch (e) {
                console.warn('Recognition already started');
            }
        }
    });

    function stopRecording() {
        isRecording = false;
        voiceBtn.classList.remove('recording');
        chatInput.placeholder = "Ask Research AI about biomedical research...";
    }
}

/**
 * Scheduled Actions Module (1.6.5 PREMIUM)
 */
let scheduledActions = JSON.parse(localStorage.getItem('maverick_scheduled_actions') || '[]');

// Pre-load March 9th if not exists (Teaser requirement)
const bdayEntry = { id: Date.now(), desc: "Wish me Happy Birthday (March 9th)", date: "03-09", type: "wish", completed: false };
if (!scheduledActions.some(a => a.date === "03-09" && a.type === "wish")) {
    scheduledActions.push(bdayEntry);
    localStorage.setItem('maverick_scheduled_actions', JSON.stringify(scheduledActions));
}

function initScheduledActions() {
    console.log('BioMedScholar AI: Scheduled Actions Initialized.');
    renderScheduledActions();

    // Check every minute
    setInterval(checkScheduledActions, 60000);
    // Final check on load
    setTimeout(checkScheduledActions, 2000);
}


function closeScheduledActionsModal() {
    const modal = document.getElementById('scheduler-modal');
    if (modal) {
        modal.classList.remove('open');
        modal.classList.remove('active');
        document.body.style.overflow = '';
    }
}

function addScheduledAction() {
    const desc = document.getElementById('sched-desc').value.trim();
    const date = document.getElementById('sched-date').value.trim();
    const type = document.getElementById('sched-type').value;

    if (!desc || !date) {
        showToast('Please fill in all fields', 'error');
        return;
    }

    // Simple date validation (MM-DD)
    if (!/^\d{2}-\d{2}$/.test(date)) {
        showToast('Date must be in MM-DD format (e.g., 03-09)', 'error');
        return;
    }

    const newAction = {
        id: Date.now(),
        desc,
        date,
        type,
        completed: false
    };

    scheduledActions.push(newAction);
    localStorage.setItem('maverick_scheduled_actions', JSON.stringify(scheduledActions));
    renderScheduledActions();

    document.getElementById('sched-desc').value = '';
    document.getElementById('sched-date').value = '';
    showToast('Action scheduled successfully', 'success');
}

function renderScheduledActions() {
    const list = document.getElementById('scheduler-list');
    if (!list) return;

    if (scheduledActions.length === 0) {
        list.innerHTML = '<div class="empty-state">No active scheduled actions.</div>';
        return;
    }

    list.innerHTML = scheduledActions.map(action => `
        <div class="scheduler-item" style="display: flex; justify-content: space-between; align-items: center; padding: 10px; border-bottom: 1px solid var(--border-light); background: ${action.completed ? 'rgba(0,0,0,0.05)' : 'transparent'}">
            <div>
                <div style="font-weight: 600; font-size: 14px; text-decoration: ${action.completed ? 'line-through' : 'none'}">${action.desc}</div>
                <div style="font-size: 11px; color: var(--text-muted)">Type: ${action.type.toUpperCase()} | Due: ${action.date}</div>
            </div>
            <button onclick="removeScheduledAction(${action.id})" style="background: none; border: none; color: #ff6b6b; cursor: pointer;">✕</button>
        </div>
    `).join('');
}

function removeScheduledAction(id) {
    scheduledActions = scheduledActions.filter(a => a.id !== id);
    localStorage.setItem('maverick_scheduled_actions', JSON.stringify(scheduledActions));
    renderScheduledActions();
}

function checkScheduledActions() {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const todayStr = `${month}-${day}`;

    let handled = false;
    scheduledActions.forEach(action => {
        if (action.date === todayStr && !action.completed) {
            triggerAction(action);
            action.completed = true;
            handled = true;
        }
    });

    if (handled) {
        localStorage.setItem('maverick_scheduled_actions', JSON.stringify(scheduledActions));
        renderScheduledActions();
    }
}

function triggerAction(action) {
    console.log('Triggering Scheduled Action:', action.desc);

    if (action.type === 'wish') {
        const message = `🌟 **BioMedScholar AI Celebration** 🌟\n\nMaverick here! Sending you the warmest wishes on your special day. Happy Birthday! 🎂🎉\n\n"May your curiosity continue to illuminate the frontiers of biomedical science."`;
        addMaverickMessage(message);
        showToast('🎂 Special Greeting Received!', 'success');

        // Open chat tab to show message
        if (typeof switchTab === 'function') switchTab('chat');
    } else {
        showToast(`⏰ Reminder: ${action.desc}`, 'info');
    }
}

/**
 * RESEARCH KNOWLEDGE GRAPH (D3.js Implementation)
 * Visualizing connections between papers and topics
 */

let activeGraphData = null;
let graphSimulation = null;
const graphDataMap = new Map();

function openGraphModalById(graphId) {
    const data = graphDataMap.get(graphId);
    if (data) openGraphModal(data);
}

function openGraphModal(data) {
    if (!data || !data.nodes || data.nodes.length === 0) {
        showToast('No graph data available for this research', 'info');
        return;
    }

    activeGraphData = data;
    const modal = document.getElementById('graph-modal');
    if (modal) modal.classList.add('open');

    // Allow animation/layout to settle before rendering
    setTimeout(() => renderResearchGraph(data), 100);
}

function closeGraphModal() {
    const modal = document.getElementById('graph-modal');
    if (modal) modal.classList.remove('open');
    if (graphSimulation) graphSimulation.stop();
}

function resetGraph() {
    if (activeGraphData) renderResearchGraph(activeGraphData);
}

function renderResearchGraph(data) {
    const container = document.getElementById('knowledge-graph-container');
    if (!container) return;

    // Clear previous
    container.innerHTML = '';

    const width = container.clientWidth;
    const height = container.clientHeight;

    const svg = d3.select("#knowledge-graph-container")
        .append("svg")
        .attr("width", "100%")
        .attr("height", "100%")
        .attr("viewBox", [0, 0, width, height]);

    const g = svg.append("g");

    // Zoom behavior
    svg.call(d3.zoom()
        .extent([[0, 0], [width, height]])
        .scaleExtent([0.2, 5])
        .on("zoom", (event) => g.attr("transform", event.transform)));

    const simulation = d3.forceSimulation(data.nodes)
        .force("link", d3.forceLink(data.links).id(d => d.id).distance(100))
        .force("charge", d3.forceManyBody().strength(-300))
        .force("center", d3.forceCenter(width / 2, height / 2))
        .force("collision", d3.forceCollide().radius(40));

    graphSimulation = simulation;

    // Links
    const link = g.append("g")
        .attr("class", "links")
        .selectAll("line")
        .data(data.links)
        .join("line")
        .attr("class", "link")
        .attr("stroke-width", d => Math.sqrt(d.value) * 2);

    // Nodes
    const node = g.append("g")
        .attr("class", "nodes")
        .selectAll(".node")
        .data(data.nodes)
        .join("g")
        .attr("class", "node")
        .call(drag(simulation))
        .on("click", (event, d) => showNodeDetails(d));

    node.append("circle")
        .attr("r", d => d.val || 10)
        .attr("fill", d => d.group === "paper" ? "#1a73e8" : "#34a853");

    node.append("text")
        .attr("dy", d => (d.val || 10) + 12)
        .attr("text-anchor", "middle")
        .text(d => truncate(d.label, 20));

    simulation.on("tick", () => {
        link
            .attr("x1", d => d.source.x)
            .attr("y1", d => d.source.y)
            .attr("x2", d => d.target.x)
            .attr("y2", d => d.target.y);

        node
            .attr("transform", d => `translate(${d.x},${d.y})`);
    });

    function drag(simulation) {
        function dragstarted(event) {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            event.subject.fx = event.subject.x;
            event.subject.fy = event.subject.y;
        }

        function dragged(event) {
            event.subject.fx = event.x;
            event.subject.fy = event.y;
        }

        function dragended(event) {
            if (!event.active) simulation.alphaTarget(0);
            event.subject.fx = null;
            event.subject.fy = null;
        }

        return d3.drag()
            .on("start", dragstarted)
            .on("drag", dragged)
            .on("end", dragended);
    }
}

function showNodeDetails(node) {
    const details = document.getElementById('graph-details');
    if (!details) return;

    const isPaper = node.group === "paper";
    const title = isPaper ? "Research Paper" : "Scientific Topic";
    const icon = isPaper ? "📄" : "🧬";

    details.innerHTML = `
        <div class="node-details">
            <span class="meta">${icon} ${title}</span>
            <h3>${node.label}</h3>
            <p>${isPaper ? "Selected for high relevance and citation impact." : "Extracted as a core thematic cluster matching your research query."}</p>
            ${isPaper ? `
                <a href="#" class="graph-action-link" onclick="openArticleModal('${node.id.replace('paper_', '')}')">
                    View Full Article →
                </a>
            ` : ""}
        </div>
    `;

    // Highlight node circles in SVG
    d3.selectAll(".node circle")
        .transition().duration(200)
        .attr("stroke", "#fff")
        .attr("stroke-width", 2);

    d3.selectAll(".node")
        .filter(d => d.id === node.id)
        .select("circle")
        .transition().duration(200)
        .attr("stroke", "#000")
        .attr("stroke-width", 3);
}

// ==========================================
// BETA FEATURES LOGIC (v1.6.5)
// ==========================================

/**
 * Toggles the Floating Action Menu (FAB) options
 */
function toggleFabMenu() {
    const fabMenu = document.getElementById('fab-menu');
    if (!fabMenu) return;

    const options = fabMenu.querySelector('.fab-options');
    const mainBtn = fabMenu.querySelector('.fab-main-btn');
    const isOpen = !options.classList.contains('hidden');

    if (isOpen) {
        // Close
        options.classList.add('hidden');
        mainBtn.style.transform = '';
        mainBtn.style.background = '';
        document.removeEventListener('click', _fabOutsideClick);
    } else {
        // Open
        options.classList.remove('hidden');
        mainBtn.style.transform = 'scale(1.05) rotate(45deg)';
        mainBtn.style.background = '#1d4ed8';
        // Close on outside click
        setTimeout(() => {
            document.addEventListener('click', _fabOutsideClick);
        }, 10);
    }
}

function _fabOutsideClick(e) {
    const fabMenu = document.getElementById('fab-menu');
    if (fabMenu && !fabMenu.contains(e.target)) {
        const options = fabMenu.querySelector('.fab-options');
        const mainBtn = fabMenu.querySelector('.fab-main-btn');
        if (options) options.classList.add('hidden');
        if (mainBtn) { mainBtn.style.transform = ''; mainBtn.style.background = ''; }
        document.removeEventListener('click', _fabOutsideClick);
    }
}

/**
 * Triggers the Knowledge Graph Visualization
 */
function toggleKnowledgeGraph() {
    showToast('Knowledge Graph Visualization building correlations... (BETA)', 'info');

    // In a real implementation, this would trigger a D3.js overlay
    // For now, we'll pulse the insight box if visible
    const insightBox = document.getElementById('maverick-insight-box');
    if (insightBox && !insightBox.classList.contains('hidden')) {
        insightBox.style.boxShadow = '0 0 30px var(--primary-blue)';
        setTimeout(() => insightBox.style.boxShadow = '', 1000);
    }
}

/**
 * Starts Voice Research (reusing existing system)
 */
function startVoiceResearch() {
    const voiceBtn = document.getElementById('chat-voice-btn');
    if (voiceBtn) {
        switchTab('chat');
        setTimeout(() => voiceBtn.click(), 500);
    } else {
        showToast('Voice hardware not detected.', 'error');
    }
}

/**
 * Shows the Beta Welcome Modal
 */
function showWelcomeModal() {
    const modal = document.getElementById('welcome-modal');
    if (modal) {
        modal.classList.add('open');
        document.body.style.overflow = 'hidden';
    }
}

/**
 * Closes the Welcome Modal
 */
function closeWelcomeModal() {
    const modal = document.getElementById('welcome-modal');
    if (modal) {
        modal.classList.remove('open');
        modal.classList.remove('active');
        document.body.style.overflow = '';
        localStorage.setItem('hasSeenLive16', 'true');
    }
}

// Show Beta Modal once; closeWelcomeModal persists hasSeenLive16.
window.addEventListener('load', () => {
    let seen = false;
    try { seen = localStorage.getItem('hasSeenLive16') === 'true'; } catch (e) {}
    if (!seen) setTimeout(showWelcomeModal, 1500);
});

/**
 * Search Trend Helper (Used by Ticker/Trends)
 */
function searchTrend(element) {
    const term = element.dataset.searchTerm || element.getAttribute('data-search-term') || element.textContent;
    if (headerSearchInput) {
        headerSearchInput.value = term;
        switchTab('articles');
        setTimeout(() => performSearch(), 100);
        if (element.closest('.fab-menu')) toggleFabMenu();
    }
}

/**
 * Achievement Tracking State
 */
let sessionUsedSources = new Set();
const ACHIEVEMENTS = {
    PIONEER: 'achievement-pioneer',
    THINKER: 'achievement-thinker'
};

/**
 * Checks and unlocks research achievements based on usage patterns
 */
function checkAchievementsStatus() {
    // 1. Evidence Pioneer (All sources used)
    const currentSource = document.querySelector('.quick-filter-chip[data-type="source"].active')?.dataset.value || 'all';
    if (currentSource !== 'all') sessionUsedSources.add(currentSource);

    if (sessionUsedSources.size >= 2) {
        unlockAchievement(ACHIEVEMENTS.PIONEER);
        const progress = document.getElementById('progress-pioneer');
        if (progress) progress.style.width = '100%';
    } else {
        const progress = document.getElementById('progress-pioneer');
        if (progress) progress.style.width = sessionUsedSources.size === 1 ? '50%' : '0%';
    }

    // 2. Deep Semantic Thinker (100% semantic weight)
    const alpha = parseInt(document.getElementById('quick-alpha-slider')?.value || 50);
    if (alpha === 100) {
        unlockAchievement(ACHIEVEMENTS.THINKER);
    }
}

/**
 * Helper to unlock achievement with visual effect
 */
function unlockAchievement(id) {
    const el = document.getElementById(id);
    if (el && el.classList.contains('locked')) {
        el.classList.remove('locked');
        el.classList.add('unlocked');
        showToast(`Achievement Unlocked: ${el.querySelector('strong').textContent}!`, 'success');
    }
}

// Initialize 1.6.5 PREMIUM Features
window.addEventListener('load', () => {
    console.log('BioMedScholar 1.6.5 PREMIUM Ready.');
    checkAchievementsStatus();
});

/**
 * Gemini Nano (Chrome Prompt API) Integration
 * Allows local, on-device AI summarization of research papers.
 */
/**
 * Open Research Trends Tab
 */
function openTrendsTab() {
    if (typeof switchTab === 'function') {
        switchTab('trends');
        showToast('Macro Trends Analysis Initialized', 'info');
    }
}

// Ensure global access
window.openTrendsTab = openTrendsTab;
window.searchTrend = searchTrend;

async function initGeminiNano() {
    try {
        if (typeof window.ai !== 'undefined' && window.ai.languageModel) {
            const capabilities = await window.ai.languageModel.capabilities();
            if (capabilities.available !== 'no') {
                isGeminiEnabled = true;
                console.log('✨ Gemini Nano detected and available.');
                // Pre-warm the model if possible
                if (capabilities.available === 'readily') {
                    geminiSession = await window.ai.languageModel.create({
                        systemPrompt: "You are a professional medical research assistant. Provide concise, accurate summaries of clinical abstracts."
                    });
                }
            }
        }
    } catch (e) {
        console.warn('Gemini Nano initialization failed:', e);
    }
}

async function generateGeminiSummary() {
    const abstractEl = document.getElementById('modal-article-abstract');
    const abstractText = abstractEl.dataset.rawAbstract || abstractEl.textContent;
    const summaryTextTarget = document.getElementById('gemini-summary-text');
    const summaryBtn = document.getElementById('gen-gemini-summary-btn');

    if (!abstractText || abstractText === 'No abstract available.') return;

    try {
        summaryBtn.innerHTML = '<span class="loading-spinner"></span> Generating...';
        summaryBtn.disabled = true;
        summaryTextTarget.innerHTML = '<div class="ai-writing-indicator">Gemini is analyzing the evidence...</div>';

        if (!geminiSession) {
            geminiSession = await window.ai.languageModel.create({
                systemPrompt: "You are a professional medical research assistant. Provide concise, bulleted summaries of clinical abstracts. Use bold for key findings."
            });
        }

        const prompt = `Please summarize this biomedical research abstract in 3-4 concise bullet points focusing on the primary outcome and clinical significance: \n\n ${abstractText}`;
        const response = await geminiSession.prompt(prompt);

        // Minimal markdown to HTML conversion for bullets
        const htmlResponse = response.replace(/\*(.*?)\*/g, '<b>$1</b>')
            .replace(/\n\n/g, '<br><br>')
            .replace(/^- /gm, '• ')
            .replace(/\n/g, '<br>');

        summaryTextTarget.innerHTML = `<div class="gemini-ai-badge">LOCAL AI SUMMARY</div>${htmlResponse}`;
        summaryBtn.classList.add('hidden');
    } catch (e) {
        console.error('Gemini Summary Error:', e);
        summaryTextTarget.innerHTML = `<div class="error-text">Failed to generate local summary: ${e.message}</div>`;
        summaryBtn.disabled = false;
        summaryBtn.innerHTML = 'Retry Summary';
    }
}
