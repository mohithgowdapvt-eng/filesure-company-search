// No DOM or network access. Both the browser and the tests use this implementation.
(function () {
  'use strict';

  const numberPattern = /^[A-Z]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}$/;
  const cinLength = 21;
  const minFragment = 6;
  const warnings = {
    'partial-number': 'Partial CIN match. Check the full 21-character CIN before using a result.',
    'approx-number': 'Approximate CIN match. No exact match was found. Verify the full CIN before using a result.',
    'formatted-number': 'CIN matched after ignoring spaces or hyphens. Verify all 21 characters.'
  };
  const literal = text => text.trim().toLowerCase().replace(/\s+/g, ' ');
  const generic = new Set(['private', 'limited', 'india', 'pvt', 'ltd']);

  function nameKey(text) {
    const raw = literal(text);
    // Preserve the spelling to break ties within the same type of name.
    const spelling = raw
      .replace(/\bp\.v\.t\b/g, 'pvt')
      .replace(/\bl\.t\.d\b/g, 'ltd')
      .replace(/\(\s*p\s*\)\.?\s*(?=ltd\b|limited\b)/g, 'pvt ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .replace(/\bp (ltd|limited)$/, 'pvt $1')
      .replace(/ *(private|pvt) *(limited|ltd)$/, ' $1 $2')
      .replace(/([a-z])ltd$/, '$1 ltd')
      .trim();
    const normal = spelling.replace(/\bpvt\b/g, 'private').replace(/\bltd\b/g, 'limited');
    const words = normal.split(' ');
    const suffix = normal.match(/(?:^| )((?:private )?limited|private)$/)?.[1] || '';
    const core = suffix ? words.slice(0, -suffix.split(' ').length) : words;
    return { raw, compact: spelling.replaceAll(' ', ''), normal, words, joined: words.join(''),
      suffix, core, keys: [...core].sort().join(' ') };
  }

  // Accept just one insertion, deletion, substitution or adjacent transposition.
  function oneEdit(a, b) {
    if (a === b || Math.abs(a.length - b.length) > 1) return false;
    if (a.length > b.length) return oneEdit(b, a);
    let i = 0;
    while (a[i] === b[i]) i++;
    if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
    return a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  }

  // Match complete numbers before considering fragments or a single transcription error.
  // No numeric branch returns an autocorrection or silently substitutes another ID.
  function findNumber(input, byNumber, response) {
    const raw = input.toUpperCase();
    const id = raw.replace(/[\s-]/g, '');
    const hit = byNumber.get(id);
    if (hit) {
      const kind = raw === id ? 'number' : 'formatted-number';
      return response(kind, [{ record: hit, match: kind }]);
    }
    if (!/^[A-Z0-9]+$/.test(id) || id.length < minFragment || id.length > cinLength + 1) {
      return response('invalid-number');
    }
    const partial = [], near = [];
    for (const [stored, record] of byNumber) {
      if (id.length < cinLength && stored.includes(id)) {
        partial.push({ record, match: 'partial-number' });
      } else if (id.length >= cinLength - 1 && oneEdit(id, stored)) {
        near.push({ record, match: 'approx-number' });
      }
    }
    if (partial.length) return response('partial-number', partial);
    if (near.length) return response('approx-number', near);
    return response('unknown-number');
  }

  // Equivalent full names sort by current/former first, then by spelling.
  // Partial matches retain their own relevance order and only fill an empty search.
  const fullLabels = ['current', 'current-variant', 'current-variant',
    'former', 'former-variant', 'former-variant'];
  const labels = [...fullLabels, 'current-partial', 'former-partial',
    'current-partial', 'former-partial', 'current-partial', 'former-partial',
    'current-partial', 'former-partial'];

  function rank(name, query, isFormer = false) {
    const base = isFormer ? 3 : 0;
    if (name.raw === query.raw) return base;
    if (name.compact === query.compact) return base + 1;
    if (name.joined === query.joined) return base + 2;
    return partialRank(name, query) + (isFormer ? 1 : 0);
  }

  function partialRank(name, query) {
    // Start on a word boundary. The final word may still be incomplete.
    if (name.normal.startsWith(query.normal)) return 6;
    if (name.normal.includes(' ' + query.normal)) return 8;
    // Handle omitted spaces and prefixes such as "Indra Chem". Require adjacent
    // words in the original order, so additional words like India stay meaningful.
    if (query.joined.length >= 5 && name.joined.startsWith(query.joined)) return 10;
    if (query.words.length > 1 && query.words.every(word => word.length >= 3) &&
        query.words.every((word, i) => name.words[i]?.startsWith(word))) return 10;
    // Reversed whole words can also form an unsuffixed prefix. "Chemicals
    // Indrayani" should find the same companies as "Indrayani Chemicals".
    if (query.core.length >= 2) {
      if (query.suffix && query.suffix !== name.suffix) return Infinity;
      if (query.keys === name.keys) return 12;
      if (!query.suffix && query.core.length < name.core.length &&
          query.keys === name.core.slice(0, query.core.length).sort().join(' ')) return 12;
    }
    // An exact brand plus a legal suffix is a partial query, not a fuzzy name.
    if (query.core.length === 1 && query.suffix && query.suffix === name.suffix &&
        query.core[0] === name.core[0] && !generic.has(query.core[0])) return 12;
    return Infinity;
  }

  function create(records) {
    const byNumber = new Map();
    const vocabulary = new Set(['pvt', 'ltd']);
    const phrases = new Map();
    const entries = records.map(record => {
      const id = record.company_number;
      if (!numberPattern.test(id)) throw new Error('Invalid company number: ' + id);
      if (byNumber.has(id)) throw new Error('Duplicate company number: ' + id);
      if (!record.name?.trim()) throw new Error('Missing company name for ' + id);
      byNumber.set(id, record);
      const current = nameKey(record.name);
      const former = record.old_name?.trim() ? nameKey(record.old_name) : null;
      for (const name of [current, former]) {
        if (!name) continue;
        for (const word of name.words) {
          if (word.length >= 4) vocabulary.add(word);
        }
        // Keep both spellings together so "PvtLtd" and "PrivateLimited" do
        // not create two competing suggestions for one company name.
        for (let end = 2; end <= name.words.length; end++) {
          const phrase = name.words.slice(0, end).join(' ');
          const short = phrase.replace(/\bprivate limited$/, 'pvt ltd').replace(/\blimited$/, 'ltd');
          phrases.set(phrase.replaceAll(' ', ''), {
            phrase, short, shortKey: short === phrase ? '' : short.replaceAll(' ', '')
          });
        }
      }
      return { record, current, former };
    });

    // A single entry per ID prevents double counting when both names match.
    // Browse in source order. Search ties are alphabetical, then by company number.
    const all = entries.map(({ record }) => ({ record, match: 'all' }));
    entries.sort((a, b) => a.current.raw.localeCompare(b.current.raw, 'en') ||
      a.record.company_number.localeCompare(b.record.company_number));

    function lookup(query, { fullOnly = false } = {}) {
      const buckets = labels.map(() => []);
      for (const { record, current, former } of entries) {
        const best = Math.min(rank(current, query), former ? rank(former, query, true) : Infinity);
        if (Number.isFinite(best)) buckets[best].push({ record, match: labels[best] });
      }
      // Retain all full names, including variants. Broader matches are a fallback only.
      const full = buckets.slice(0, fullLabels.length).flat();
      return fullOnly || full.length ? full : buckets.slice(fullLabels.length).flat();
    }

    function possibleName(text, hits) {
      return {
        suggestion: text.replace(/\b[a-z]/g, c => c.toUpperCase()),
        hits: hits.map(({ record, match }) => ({
          record, match: match.startsWith('former') ? 'former-typo' : 'current-typo'
        }))
      };
    }

    function correction(query) {
      let candidate;
      const anchored = query.words.some(w => vocabulary.has(w) && !generic.has(w));
      // Correct one word only, then rerun the same direct search on the entire phrase.
      // Never guess between different viable corrections or suggest generic terms alone.
      for (const token of query.raw.matchAll(/[a-z0-9]{2,}/g)) {
        const word = token[0];
        if (vocabulary.has(word)) continue;
        // Short words need a separate recognised word in the company name.
        if (word.length < 5 && !anchored) continue;
        for (const replacement of vocabulary) {
          if (replacement.length < 5 && !anchored) continue;
          if (!oneEdit(word, replacement) &&
              !(anchored && word.includes('00') && word.replace('00', 'oo') === replacement)) continue;
          const raw = query.raw.slice(0, token.index) + replacement +
            query.raw.slice(token.index + word.length);
          const fixed = nameKey(raw);
          if (!fixed.words.some(w => !generic.has(w))) continue;
          // A swapped abbreviation retains all its letters. Other edits to
          // Pvt or Ltd need a complete name, never a broad suffix match.
          const abbreviation = replacement === 'pvt' || replacement === 'ltd';
          const swapped = abbreviation && [...word].sort().join('') === [...replacement].sort().join('');
          const hits = lookup(fixed, { fullOnly: abbreviation && !swapped });
          if (!hits.length) continue;
          if (candidate) return null;
          candidate = possibleName(raw, hits);
        }
      }
      return candidate || correctPhrase(query);
    }

    function correctPhrase(query) {
      if (query.joined.length < 8) return null;
      let candidate;
      // One edit across the complete joined phrase, never one per word. Avoid
      // offering an arbitrary suggestion if different phrases are equally close.
      for (const [joined, { phrase, short, shortKey }] of phrases) {
        const abbreviated = shortKey && oneEdit(query.compact, shortKey);
        if (!abbreviated && !oneEdit(query.joined, joined)) continue;
        if (candidate) return null;
        const readable = abbreviated || /\bpvt\b|pvt\.?\s*ltd/.test(query.raw) ? short : phrase;
        candidate = possibleName(readable, lookup(nameKey(readable)));
      }
      return candidate;
    }

    function search(input = '', { state = '', status = '' } = {}) {
      // Apply filters last. A filtered-out direct match must never trigger a guess.
      function response(kind, hits = [], suggestion = '') {
        const results = hits.filter(({ record }) =>
          (!state || record.state === state) && (!status || record.status === status));
        return { kind, results, total: hits.length, suggestion, warning: warnings[kind] || '' };
      }

      const text = input.trim();
      if (!text) return response('all', all);

      const query = nameKey(text);
      const digitCount = text.replace(/\D/g, '').length;
      if (digitCount) {
        // A joined name has no separate anchor word. A lone digit may be
        // a typo only if the whole string is one edit from a known phrase.
        if (digitCount === 1 && /^[a-z0-9]+$/.test(query.raw)) {
          const joined = correctPhrase(query);
          if (joined) return response('typo', joined.hits, joined.suggestion);
        }
        const anchored = digitCount <= 2 && /[a-z]\d|\d[a-z]/.test(query.raw) &&
          query.words.some(w => vocabulary.has(w) && !generic.has(w));
        if (!anchored) return findNumber(text, byNumber, response);
      }
      if (!query.normal) return response('none');
      const hits = lookup(query);
      if (hits.length) return response('name', hits);
      const possible = correction(query);
      return possible ? response('typo', possible.hits, possible.suggestion) : response('none');
    }

    return { search };
  }

  const api = { create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.CompanySearch = api;
})();
