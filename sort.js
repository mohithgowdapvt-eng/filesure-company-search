// Order the complete set of matches before choosing a page.
(function () {
  'use strict';
  const names = new Intl.Collator('en-IN', { sensitivity: 'base' });
  const rupees = new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2
  });

  function defaultSort(query) {
    return query.trim() ? 'best' : 'newest';
  }

  function capital(value) {
    if (value == null || String(value).trim() === '') return null;
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : null;
  }

  function formatCapital(value) {
    const amount = capital(value);
    return amount === null ? '—' : rupees.format(amount);
  }

  function byCapital(a, b, direction) {
    const left = capital(a.paid_up_capital_inr);
    const right = capital(b.paid_up_capital_inr);
    // Missing values belong at the bottom in both directions. Zero is valid.
    if (left === null || right === null) return (left === null) - (right === null);
    return direction * (left - right);
  }

  // The CSV uses ISO dates, so chronological and string order agree.
  const orders = {
    name: (a, b) => names.compare(a.name, b.name),
    newest: (a, b) => b.incorporated.localeCompare(a.incorporated),
    oldest: (a, b) => a.incorporated.localeCompare(b.incorporated),
    highest: (a, b) => byCapital(a, b, -1),
    lowest: (a, b) => byCapital(a, b, 1)
  };

  function sortResults(results, order) {
    const compare = orders[order];
    // Best match uses the original ranking. Stable sorting keeps that ranking for ties.
    if (!compare) return results;
    return results.slice().sort((a, b) => compare(a.record, b.record));
  }

  const api = { defaultSort, formatCapital, sortResults };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.CompanySort = api;
})();
