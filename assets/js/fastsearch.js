import * as params from '@params';

const input = document.getElementById('searchInput');
const list = document.getElementById('searchResults');
const box = document.getElementById('searchbox');

// `fuseOpts` keeps its name for backwards compatibility: only `keys`, `limit`
// and `isCaseSensitive` apply, the remaining Fuse options are ignored.
const opts = params.fuseOpts ?? {};
const keys = opts.keys ?? ['title', 'permalink', 'summary', 'content'];
const caseSensitive = opts.iscasesensitive ?? false;
const limit = opts.limit;

const WEIGHTS = { title: 4, summary: 2 };
const TITLE_PHRASE_BONUS = 10;
const weights = keys.map((k) => WEIGHTS[k] ?? 1);
const titleIdx = keys.indexOf('title');

let docs = null;

// Strip diacritics so "cafe" matches "café"; lowercase unless case-sensitive.
const norm = (s) => {
    const str = String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '');
    return caseSensitive ? str : str.toLowerCase();
};

// Every term must occur in some field; hits in heavier fields rank higher,
// and the whole query appearing in the title ranks highest.
const search = (query) => {
    const q = norm(query);
    const terms = q.split(/\s+/).filter(Boolean);
    const results = [];

    for (const { item, fields } of docs) {
        let score = 0;
        const matched = terms.every((term) => {
            let hit = 0;
            for (let i = 0; i < fields.length; i++) {
                if (fields[i].includes(term)) hit += weights[i];
            }
            score += hit;
            return hit > 0;
        });
        if (!matched) continue;

        if (titleIdx !== -1 && fields[titleIdx].includes(q)) score += TITLE_PHRASE_BONUS;
        results.push({ item, score });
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

        docs = data.map((item) => ({ item, fields: keys.map((k) => norm(item[k])) }));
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

    input.addEventListener('input', debounce(update, 150));
    input.addEventListener('search', () => {
        if (!input.value) reset();
    });
    document.addEventListener('keydown', onKeydown);

    // The script is deferred and index.json is preloaded, so don't wait for
    // window `load` (images, fonts) before making search usable.
    loadIndex();
}
