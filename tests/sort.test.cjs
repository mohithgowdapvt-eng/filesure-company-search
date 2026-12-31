'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parse } = require('../csv.js');
const { create } = require('../search.js');
const { sortResults, formatCapital, defaultSort } = require('../sort.js');

const rows = parse(readFileSync(join(__dirname, '..', 'companies.csv'), 'utf8'));
const directory = create(rows);

test('empty searches default to newest and populated searches to best match', () => {
  for (const query of ['', '  \t']) assert.equal(defaultSort(query), 'newest');
  for (const query of [' Aarohan ', 'U56674RJ1991PTC160417']) assert.equal(defaultSort(query), 'best');
});

test('switching back to best match restores current and former name ranking', () => {
  const { results } = directory.search('Aarohan Foods Pvt Ltd');
  const ranked = structuredClone(results);
  assert.equal(ranked.length, 4);
  assert.equal(ranked.filter(hit => hit.match.startsWith('former')).length, 2);
  for (const order of ['name', 'newest', 'oldest', 'highest', 'lowest']) {
    sortResults(results, order);
    assert.deepEqual(results, ranked);
  }
  assert.deepEqual(sortResults(results, 'best'), ranked);
});

const compareName = (a, b) => a.name.localeCompare(b.name, 'en-IN', { sensitivity: 'base' });
const compareDate = (a, b) => Date.parse(a.incorporated) - Date.parse(b.incorporated);
const compareCapital = (a, b) => Number(a.paid_up_capital_inr) - Number(b.paid_up_capital_inr);

for (const [order, compare, direction] of [
  ['name', compareName, 1], ['newest', compareDate, -1], ['oldest', compareDate, 1],
  ['highest', compareCapital, -1], ['lowest', compareCapital, 1]
]) {
  test(order + ' orders all 600 companies before pagination and keeps ties stable', () => {
    const { results } = directory.search('');
    const original = new Map(results.map(({ record }, i) => [record.company_number, i]));
    const records = sortResults(results, order).map(hit => hit.record);
    assert.equal(records.length, 600);
    assert.deepEqual(new Set(records.map(row => row.company_number)), new Set(original.keys()));
    for (let i = 1; i < records.length; i++) {
      const a = records[i - 1], b = records[i];
      const diff = direction * compare(a, b);
      assert.ok(diff <= 0, 'Order reversed at row ' + (i + 1));
      if (diff === 0) assert.ok(original.get(a.company_number) < original.get(b.company_number));
    }
  });
}

test('capital uses Indian rupee grouping and distinguishes zero from missing values', () => {
  assert.equal(formatCapital('12345678'), '₹1,23,45,678');
  assert.equal(formatCapital('200000'), '₹2,00,000');
  assert.equal(formatCapital('0'), '₹0');
  for (const value of ['', '   ', 'unknown']) assert.equal(formatCapital(value), '—');
});

test('unknown capital sorts last in both directions, including when zero is present', () => {
  const hits = ['', '9', 'unknown', '0', '100'].map(paid_up_capital_inr => ({ record: { paid_up_capital_inr } }));
  const amounts = order => sortResults(hits, order).map(hit => hit.record.paid_up_capital_inr);
  assert.deepEqual(amounts('highest'), ['100', '9', '0', '', 'unknown']);
  assert.deepEqual(amounts('lowest'), ['0', '9', '100', '', 'unknown']);
});
