'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parse } = require('../csv.js');
const { create } = require('../search.js');

const rows = parse(readFileSync(join(__dirname, '..', 'companies.csv'), 'utf8'));
const directory = create(rows);
const cin = 'U56674RJ1991PTC160417';
const ids = result => result.results.map(hit => hit.record.company_number).sort();

function check(result, kind, expected, total = expected.length) {
  assert.equal(result.kind, kind);
  assert.equal(result.total, total);
  assert.deepEqual(ids(result), [...expected].sort());
  assert.ok(result.results.every(hit => hit.match === kind));
  assert.equal(result.suggestion, '');
  if (kind === 'number') assert.ok(!result.warning);
  else assert.match(result.warning, /CIN/i);
}

test('every exact CIN wins and a single wrong final digit produces a warned candidate', () => {
  assert.equal(rows.length, 600);
  for (const { company_number: id } of rows) {
    const typo = id.slice(0, -1) + ((Number(id.at(-1)) + 1) % 10);
    check(directory.search(id), 'number', [id]);
    check(directory.search(typo), 'approx-number', [id]);
  }
});

test('every CIN remains discoverable with a warning after a single edit at each position', () => {
  for (const { company_number: id } of rows) {
    for (let i = 0; i < id.length; i++) {
      const before = id.slice(0, i);
      const after = id.slice(i + 1);
      const other = id[i] === 'X' ? 'Y' : 'X';
      const inputs = [before + other + id.slice(i), before + after, before + other + after];
      if (after && id[i] !== after[0]) inputs.push(before + after[0] + id[i] + after.slice(1));
      for (const input of inputs) {
        const response = directory.search(input);
        assert.ok(['approx-number', 'partial-number'].includes(response.kind), input);
        assert.match(response.warning, /CIN/);
        assert.ok(response.results.some(hit => hit.record.company_number === id), input);
      }
    }
  }
});

test('CIN prefix, middle and suffix searches return all contiguous matches with a warning', () => {
  for (const part of ['U56674', 'u56674rj', 'RJ1991PTC', 'PTC160', '160417', cin.slice(0, -1)]) {
    const expected = rows.map(row => row.company_number).filter(id => id.includes(part.toUpperCase()));
    assert.ok(expected.length > 0);
    check(directory.search(part), 'partial-number', expected);
  }
});

test('one substitution, lookalike letter, adjacent swap, deletion or insertion is approximate', () => {
  for (const input of ['U56674RJ1991PTC160418', 'U56674RJ1991PTC16O417',
    'U56674RJ1991PTC160471', 'U56674RJ1991PTC16417', 'U56674RJ1991PTC1600417']) {
    check(directory.search(input), 'approx-number', [cin]);
  }
});

test('ignoring formatting is disclosed while case and surrounding whitespace are harmless', () => {
  check(directory.search('  ' + cin.toLowerCase() + ' '), 'number', [cin]);
  for (const separator of [' ', '-']) {
    const input = ['U56674', 'RJ', '1991', 'PTC', '160417'].join(separator);
    check(directory.search(input), 'formatted-number', [cin]);
  }
});

test('short fragments, mistyped fragments, two edits and unrelated CINs never get guesses', () => {
  for (const input of ['U5667', 'PTC16', '16041', 'U56673RJ', 'U56674RJ1991PTC160499',
    'U00000XX0000ZZZ000000', 'U56674RJ1991PTC16041700']) {
    const result = directory.search(input);
    assert.equal(result.total, 0, input);
    assert.deepEqual(result.results, []);
    assert.equal(result.suggestion, '');
  }
});

test('filters narrow partial CINs without hiding that two different companies matched', () => {
  const input = 'RJ1991PTC';
  check(directory.search(input), 'partial-number', [cin, 'U71977RJ1991PTC131099']);
  check(directory.search(input, { state: 'Rajasthan', status: 'Active' }), 'partial-number', [cin], 2);
  check(directory.search(input, { state: 'Delhi', status: 'Active' }), 'partial-number', [], 2);
});

test('equally close numbers stay separate and filtering an exact hit never promotes another CIN', () => {
  const record = rows.find(row => row.company_number === cin);
  const other = 'U56674RJ1991PTC160419';
  const pair = create([record, { ...record, company_number: other, status: 'Strike Off' }]);
  const typo = 'U56674RJ1991PTC160418';
  check(pair.search(typo), 'approx-number', [cin, other]);
  check(pair.search(typo, { status: 'Strike Off' }), 'approx-number', [other], 2);
  check(pair.search(typo, { state: 'Delhi' }), 'approx-number', [], 2);
  check(pair.search(cin), 'number', [cin]);
  check(pair.search(cin, { status: 'Strike Off' }), 'number', [], 1);
});
