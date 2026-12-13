import * as params from '@params';

const resList = document.getElementById('searchResults');
const sInput = document.getElementById('searchInput');
const searchBox = document.getElementById('searchbox');

let docs;
let currentElement = null;
let firstResult = null;
let lastResult = null;

// `fuseOpts` is kept as the config name for backwards compatibility; only
// `keys`, `limit` and `isCaseSensitive` apply, other Fuse options are ignored.
const opts = params.fuseOpts ?? {};
const keys = opts.keys ?? ['title', 'permalink', 'summary', 'content'];
const caseSensitive = opts.iscasesensitive ?? false;
const limit = opts.limit;
const weights = { title: 4, summary: 2 };

// Strip diacritics so "cafe" matches "café"; lowercase unless case-sensitive.
const norm = (s) => {
    const str = String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '');
    return caseSensitive ? str : str.toLowerCase();
};

// Every query term must occur in some field; title/summary hits rank higher.
const search = (query) => {
    const q = norm(query);
    const terms = q.split(/\s+/).filter(Boolean);
    const titleIdx = keys.indexOf('title');
    const results = [];

    for (const doc of docs) {
        let score = 0;
        const allFound = terms.every((term) => {
            let hit = 0;
            doc.fields.forEach((field, i) => {
                if (field.includes(term)) {
                    hit += weights[keys[i]] ?? 1;
                }
            });
            score += hit;
            return hit > 0;
        });

        if (allFound) {
            if (titleIdx !== -1 && doc.fields[titleIdx].includes(q)) {
                score += 10;
            }
            results.push({ item: doc.item, score });
        }
    }

    results.sort((a, b) => b.score - a.score);
    return limit ? results.slice(0, limit) : results;
};

const debounce = (fn, delay) => {
    let timeout;
    return (...args) => {
        clearTimeout(timeout);
        timeout = window.setTimeout(() => fn(...args), delay);
    };
};

const reset = () => {
    currentElement = null;
    firstResult = null;
    lastResult = null;
    resList.innerHTML = '';
    sInput.value = '';
    sInput.focus();
};

const setActiveResult = (element) => {
    document.querySelectorAll('.focus').forEach((item) => item.classList.remove('focus'));

    if (!element) {
        return;
    }

    element.focus();
    element.parentElement?.classList.add('focus');
    currentElement = element;
};

const renderResults = (results) => {
    if (!Array.isArray(results) || results.length === 0) {
        resList.innerHTML = '';
        firstResult = lastResult = currentElement = null;
        return;
    }

    const fragment = document.createDocumentFragment();

    for (const result of results) {
        const li = document.createElement('li');
        const titleText = document.createTextNode(result.item.title);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', '24');
        svg.setAttribute('height', '24');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.classList.add('feather', 'feather-chevrons-right');

        svg.innerHTML = '<polyline points="13 17 18 12 13 7"></polyline><polyline points="6 17 11 12 6 7"></polyline>';

        const link = document.createElement('a');
        link.className = 'entry-link';
        link.href = result.item.permalink;
        link.setAttribute('aria-label', result.item.title);

        li.appendChild(titleText);
        li.appendChild(svg);
        li.appendChild(link);
        fragment.appendChild(li);
    }

    resList.innerHTML = '';
    resList.appendChild(fragment);
    firstResult = resList.firstElementChild;
    lastResult = resList.lastElementChild;
};

const performSearch = () => {
    if (!docs) {
        return;
    }

    const query = sInput.value.trim();
    if (!query) {
        renderResults([]);
        return;
    }

    renderResults(search(query));
};

const initSearch = async () => {
    if (!sInput || !resList) {
        return;
    }

    sInput.disabled = false;
    sInput.focus();

    try {
        const response = await fetch('../index.json');
        if (!response.ok) {
            throw new Error(`Search index load failed: ${response.status}`);
        }

        const data = await response.json();
        if (Array.isArray(data)) {
            docs = data.map((item) => ({ item, fields: keys.map((k) => norm(item[k])) }));
        }
    } catch (error) {
        console.error(error);
    }
};

// script is deferred, so the DOM is ready; no need to wait for window load
initSearch();

sInput?.addEventListener('input', debounce(performSearch, 150));

sInput?.addEventListener('search', () => {
    if (!sInput.value) {
        reset();
    }
});

document.addEventListener('keydown', (event) => {
    const { key } = event;
    const active = document.activeElement;
    const isInSearchBox = searchBox?.contains(active);

    if (key === 'Escape') {
        reset();
        return;
    }

    if (!firstResult || !isInSearchBox) {
        return;
    }

    if (key === 'ArrowDown') {
        event.preventDefault();

        if (active === sInput) {
            setActiveResult(firstResult.querySelector('.entry-link'));
        } else if (active?.parentElement !== lastResult) {
            setActiveResult(active?.parentElement?.nextElementSibling?.querySelector('.entry-link'));
        }
    } else if (key === 'ArrowUp') {
        event.preventDefault();

        if (active?.parentElement === firstResult) {
            setActiveResult(sInput);
        } else if (active !== sInput) {
            setActiveResult(active?.parentElement?.previousElementSibling?.querySelector('.entry-link'));
        }
    } else if (key === 'ArrowRight') {
        if (active?.matches?.('.entry-link')) {
            active.click();
        }
    }
});
