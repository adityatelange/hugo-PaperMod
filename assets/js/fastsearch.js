import * as params from '@params';

const input = document.getElementById('searchInput');
const list = document.getElementById('searchResults');
const box = document.getElementById('searchbox');

// Config lives in params.search; legacy params.fuseOpts `keys`, `limit` and
// `isCaseSensitive` are still honoured, other Fuse options are ignored.
// Keep the `fields` default in sync with layouts/index.json.
const cfg = params.search ?? {};
const legacy = params.fuseOpts ?? {};
const keys = (cfg.fields ?? legacy.keys ?? ['title', 'tags', 'content']).map((k) => String(k).toLowerCase());
const caseSensitive = cfg.casesensitive ?? legacy.iscasesensitive ?? false;
// Max results rendered; nobody scrolls past the first screenful. 0 = all.
const limit = cfg.limit ?? legacy.limit ?? 20;
const fuzzy = cfg.fuzzy ?? true;

// `summary` is no longer in the default index but is still weighted for
// sites that override layouts/index.json or list it in `fuseOpts.keys`.
const WEIGHTS = { title: 4, tags: 3, summary: 2 };
const TITLE_PHRASE_BONUS = 10;
// A content hit near the start of a post counts like a summary hit.
const CONTENT_HEAD = 300;
const CONTENT_HEAD_BONUS = 1;
const weights = keys.map((k) => WEIGHTS[k] ?? 1);
const titleIdx = keys.indexOf('title');
const contentIdx = keys.indexOf('content');
// Fields whose words are candidates for typo-tolerant matching.
const fuzzyIdx = [titleIdx, keys.indexOf('tags')].filter((i) => i !== -1);

let docs = null;

// Strip diacritics so "cafe" matches "café", and straighten typographic quotes
// so "we'll" matches "we\u2019ll"; lowercase unless case-sensitive.
const norm = (s) => {
    const str = String(s ?? '')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"');
    return caseSensitive ? str : str.toLowerCase();
};

const toWords = (s) => s.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);

// Score of an exact (substring) hit for `term` across a doc's fields; 0 = no hit.
const exactHit = (fields, term) => {
    let hit = 0;
    for (let i = 0; i < fields.length; i++) {
        const at = fields[i].indexOf(term);
        if (at === -1) continue;
        hit += weights[i];
        if (i === contentIdx && at < CONTENT_HEAD) hit += CONTENT_HEAD_BONUS;
    }
    return hit;
};

// Typos tolerated in a term: none for short terms, which would match too much.
const maxTypos = (len) => (len < 4 ? 0 : len < 8 ? 1 : 2);

// Edit distance counting insertions, deletions, substitutions and swaps of
// adjacent letters (optimal string alignment); stops early once above `max`.
const typos = (a, b, max) => {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = [];
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let rowMin = i;
        for (let j = 1; j <= b.length; j++) {
            let d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
            cur[j] = d;
            rowMin = Math.min(rowMin, d);
        }
        if (rowMin > max) return max + 1;
        prev2 = prev;
        prev = cur;
    }
    return prev[b.length];
};

// Score of the closest word within the typo budget, per title/tag field and
// weighted like exact hits; 0 = no word close enough.
const fuzzyHit = (words, term) => {
    const max = maxTypos(term.length);
    if (!max) return 0;
    let hit = 0;
    for (const { list, weight } of words) {
        let best = max + 1;
        for (const w of list) {
            best = Math.min(best, typos(term, w, best - 1));
            if (best === 1) break;
        }
        if (best <= max) hit += weight * (max + 1 - best);
    }
    return hit;
};

// Every term must occur in some field; hits in heavier fields rank higher,
// and the whole query appearing in the title ranks highest. Only when that
// finds nothing, retry letting terms match title/tag words with typos.
const search = (query) => {
    const q = norm(query);
    const terms = q.split(/\s+/).filter(Boolean);
    let results = [];

    for (const { item, fields } of docs) {
        let score = 0;
        const matched = terms.every((term) => {
            const hit = exactHit(fields, term);
            score += hit;
            return hit > 0;
        });
        if (!matched) continue;

        if (titleIdx !== -1 && fields[titleIdx].includes(q)) score += TITLE_PHRASE_BONUS;
        results.push({ item, score });
    }

    if (!results.length && fuzzy && terms.some((t) => maxTypos(t.length) > 0)) {
        for (const { item, fields, words } of docs) {
            let score = 0;
            const matched = terms.every((term) => {
                const hit = exactHit(fields, term) || fuzzyHit(words, term);
                score += hit;
                return hit > 0;
            });
            if (matched) results.push({ item, score });
        }
    }

    // Array#sort is stable, so ties keep the site's page order.
    results.sort((a, b) => b.score - a.score);
    return limit ? results.slice(0, limit) : results;
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const chevron = document.createElementNS(SVG_NS, 'svg');
Object.entries({
    width: '24', height: '24', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    class: 'feather feather-chevrons-right'
}).forEach(([k, v]) => chevron.setAttribute(k, v));
for (const points of ['13 17 18 12 13 7', '6 17 11 12 6 7']) {
    const line = document.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('points', points);
    chevron.appendChild(line);
}

const render = (results) => {
    const fragment = document.createDocumentFragment();

    for (const { item } of results) {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.className = 'entry-link';
        link.href = item.permalink;
        link.setAttribute('aria-label', item.title);

        li.append(item.title, chevron.cloneNode(true), link);
        fragment.appendChild(li);
    }

    list.replaceChildren(fragment);
};

const update = () => {
    if (!docs) return;
    const query = input.value.trim();
    render(query ? search(query) : []);
};

const reset = () => {
    input.value = '';
    list.replaceChildren();
    input.focus();
};

const debounce = (fn, delay) => {
    let timer;
    return () => {
        clearTimeout(timer);
        timer = setTimeout(fn, delay);
    };
};

const loadIndex = async () => {
    try {
        const response = await fetch('../index.json');
        if (!response.ok) throw new Error(`Search index load failed: ${response.status}`);

        const data = await response.json();
        if (!Array.isArray(data)) return;

        docs = data.map((item) => {
            const fields = keys.map((k) => norm(item[k]));
            const words = fuzzy ? fuzzyIdx.map((i) => ({ list: [...new Set(toWords(fields[i]))], weight: weights[i] })) : [];
            return { item, fields, words };
        });
        update(); // pick up anything typed while the index was loading
    } catch (error) {
        console.error(error);
    }
};

// Up/Down move between the input and result links; Right opens a result.
const onKeydown = (event) => {
    if (event.key === 'Escape') {
        reset();
        return;
    }

    const active = document.activeElement;
    if (!list.firstElementChild || !box?.contains(active)) return;

    const links = [...list.querySelectorAll('.entry-link')];
    const pos = active === input ? -1 : links.indexOf(active);

    if (event.key === 'ArrowDown') {
        event.preventDefault();
        links[Math.min(pos + 1, links.length - 1)]?.focus();
    } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        (pos > 0 ? links[pos - 1] : input).focus();
    } else if (event.key === 'ArrowRight' && pos >= 0) {
        active.click();
    }
};

if (input && list) {
    input.disabled = false;
    input.focus();

    // A search takes ~20 ms even on a slow phone with 500 posts, so a short
    // debounce is enough to skip intermediate keystrokes of fast typing.
    input.addEventListener('input', debounce(update, 50));
    input.addEventListener('search', () => {
        if (!input.value) reset();
    });
    document.addEventListener('keydown', onKeydown);

    // The script is deferred and index.json is preloaded, so don't wait for
    // window `load` (images, fonts) before making search usable.
    loadIndex();
}
