'use strict';

// Run the complete suite from the project directory with node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parse } = require('../csv.js');
const { create } = require('../search.js');

const rows = parse(readFileSync(join(__dirname, '..', 'companies.csv'), 'utf8'));
const directory = create(rows);
const search = (query, filters) => directory.search(query, filters);
const numbers = response => response.results.map(hit => hit.record.company_number);
const reasons = response => response.results.map(hit => hit.match);
const aarohan = 'Aarohan Foods Pvt Ltd';
const indrayani = 'Indrayani Chemicals Private Limited';

test('empty results and all other controls have unambiguous HTML IDs', () => {
  const html = readFileSync(join(__dirname, '..', 'index.html'), 'utf8');
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(hit => hit[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(html, /<div class="empty" id="empty"/);
});

test('missing spaces, multiple prefixes and an anchored short typo are recognised', () => {
  assert.equal(search('AarohanFoods').total, 4);
  assert.equal(search('Indra Chem').total, 5);
  assert.equal(search('Aarohan Fods Pvt Ltd').kind, 'typo');
  assert.equal(search('Aarohan Fods Pvt Ltd').total, 4);
  assert.equal(search('Fods').kind, 'none');
});
const rajasthan = ['U28295RJ2014PTC169596', 'U56674RJ1991PTC160417', 'U92391RJ2004PTC176994'];

test('CSV parser handles a BOM, quoted commas, escaped quotes and Windows line endings', () => {
  const csv = '\uFEFFcompany_number,name,old_name,state,incorporated,status,paid_up_capital_inr\r\n' +
    'U12345DL2000PTC000001,"Bright, ""Blue"" Limited","Sky, Ltd",Delhi,2000-01-01,Active,150000\r\n';
  assert.deepEqual(parse(csv), [{
    company_number: 'U12345DL2000PTC000001', name: 'Bright, "Blue" Limited', old_name: 'Sky, Ltd',
    state: 'Delhi', incorporated: '2000-01-01', status: 'Active', paid_up_capital_inr: '150000'
  }]);
});

test('the full CSV loads with names intact and 600 distinct identifiers', () => {
  assert.equal(rows.length, 600);
  assert.equal(rows.filter(row => row.old_name).length, 90);
  assert.equal(new Set(rows.map(row => row.name)).size, 424);
  const all = search('');
  assert.equal(all.kind, 'all');
  assert.equal(all.total, 600);
  assert.equal(all.results.length, 600);
  assert.equal(new Set(numbers(all)).size, 600);
  assert.equal(search('U81513WB1996PTC161102').results[0].record.name,
    'Aarohan Infra (India) Private Limited');
});

test('every number returns its own record, including records with duplicate names', () => {
  for (const row of rows) {
    const response = search(row.company_number);
    assert.equal(response.kind, 'number');
    assert.deepEqual(reasons(response), ['number']);
    assert.deepEqual(response.results[0].record, row);
  }
  assert.deepEqual(numbers(search('  u56674rj1991ptc160417  ')), [rajasthan[1]]);
});

test('every current and recorded former name retrieves its identifier exactly once', () => {
  for (const { company_number, name, old_name } of rows) {
    for (const query of [name, old_name].filter(Boolean)) {
      const matches = numbers(search(query)).filter(id => id === company_number);
      assert.deepEqual(matches, [company_number], query);
    }
  }
});

test('fully compact names and common legal abbreviations retain the correct record', () => {
  for (const row of rows) {
    for (const name of [row.name, row.old_name].filter(Boolean)) {
      const compact = name.replaceAll(' ', '');
      const forms = [compact];
      if (/(Private Limited|Pvt Ltd)$/.test(name)) {
        for (const suffix of ['PvtLtd', '(P) Ltd']) {
          forms.push(name.replace(/(Private Limited|Pvt Ltd)$/, suffix));
        }
      }
      for (const form of forms) assert.ok(numbers(search(form)).includes(row.company_number), form);
    }
  }
  assert.deepEqual(numbers(search('AarohanFoodsPvtLtd')), numbers(search(aarohan)));
  assert.equal(numbers(search('Aarohan Infra (India) Private Limited'))[0], 'U81513WB1996PTC161102');
});

test('transposing the second and third letters finds every name with or without spaces', () => {
  for (const row of rows) {
    for (const name of [row.name, row.old_name].filter(Boolean)) {
      const wrong = name[0] + name[2] + name[1] + name.slice(3);
      const hit = search(wrong);
      assert.ok(numbers(hit).includes(row.company_number), wrong);
      if (wrong !== name) assert.equal(hit.kind, 'typo', wrong);
      const compact = wrong.replaceAll(' ', '');
      assert.ok(numbers(search(compact)).includes(row.company_number), compact);
    }
  }
});

test('short typos require a distinctive anchor and never suggest a generic suffix alone', () => {
  for (const term of ['Argo', 'Argo Pvt Ltd', 'Ptv Ltd', 'Fods', 'Ldt', 'Privtae Limited']) {
    assert.equal(search(term).kind, 'none', term);
  }
  const agro = search('Aarohan Argo Pvt Ltd');
  assert.equal(agro.suggestion, 'Aarohan Agro Pvt Ltd');
  assert.deepEqual(numbers(agro).sort(), ['U62177TG1996PTC124660', 'U67246MH2007PTC135483']);
  for (const suffix of ['Ptv Ltd', 'Pvt Ldt']) {
    const former = search('Everline Foods ' + suffix);
    assert.equal(former.suggestion, 'Everline Foods Pvt Ltd');
    assert.deepEqual(reasons(former), ['former-typo']);
    assert.deepEqual(numbers(former), ['U91543WB1991PTC100411']);
  }
});

test('duplicate and blank identifiers cannot silently overwrite records', () => {
  assert.throws(() => create([rows[0], { ...rows[1], company_number: rows[0].company_number }]));
  assert.throws(() => create([{ ...rows[0], company_number: '' }]));
});

test('inexact CIN hits must be labelled and must never replace the typed number', () => {
  for (const [query, kind] of [
    ['U56674RJ1991PTC16041', 'partial-number'],
    ['U56674RJ1991PTC16O417', 'approx-number'],
    ['U56674RJ1991PTC160418', 'approx-number']
  ]) {
    const response = search(query);
    assert.equal(response.kind, kind, query);
    assert.deepEqual(numbers(response), ['U56674RJ1991PTC160417']);
    assert.deepEqual(reasons(response), [kind]);
    assert.match(response.warning, kind === 'partial-number' ? /partial CIN/i : /approximate CIN/i);
    assert.equal(response.suggestion, '');
  }
});

test('joined names with one typo retain old-name reasons and enforce filters', () => {
  for (const [input, intended] of [
    ['AarohnaFoodsPvtLtd', aarohan],
    ['IndrayaniChemcialsPvtLtd', 'Indrayani Chemicals Pvt Ltd'],
    ['EverlienFoodsPvtLtd', 'Everline Foods Pvt Ltd'],
    ['IndrayniChemicals', 'Indrayani Chemicals']
  ]) {
    const result = search(input);
    assert.equal(result.kind, 'typo', input);
    assert.equal(result.suggestion, intended);
    assert.deepEqual(numbers(result), numbers(search(intended)));
  }
  assert.deepEqual(reasons(search('EverlienFoodsPvtLtd')), ['former-typo']);
  assert.deepEqual(reasons(search('AarohnaFoodsPvtLtd', { status: 'Active' })),
    ['former-typo', 'former-typo']);
  assert.equal(search('IndrayniChemcials').total, 0);
});

test('reversed whole words, abbreviated suffixes and explicit India remain distinct', () => {
  const sameSet = (left, right) => assert.deepEqual(numbers(search(left)).sort(), numbers(search(right)).sort());
  sameSet('Foods Aarohan', 'Aarohan Foods');
  sameSet('Foods Aarohan Pvt Ltd', aarohan);
  sameSet('Aarohan Foods P. Ltd.', aarohan);
  sameSet('Chemicals Indrayani', 'Indrayani Chemicals');
  sameSet('Chemicals Indrayani Pvt Ltd', indrayani);
  sameSet('Chemicals Indrayani India Pvt Ltd', 'Indrayani Chemicals India Private Limited');
  assert.equal(search('Foods Aarohan Limited').total, 0);
  assert.equal(search('Aarohan Foods XYZ').total, 0);
  const brand = search('Aarohan Pvt Ltd');
  assert.ok(brand.total > 4);
  assert.ok(brand.results.every(({ record, match }) => /^Aarohan .* (Private Limited|Pvt Ltd)$/
    .test(match.startsWith('former') ? record.old_name : record.name)));
});

test('lookalike digits in a recognisable name do not send a CIN into fuzzy name search', () => {
  for (const input of ['Aarohan F0ods Pvt Ltd', 'Aarohan F00ds Pvt Ltd']) {
    const result = search(input);
    assert.equal(result.kind, 'typo');
    assert.deepEqual(numbers(result), numbers(search(aarohan)));
  }
  assert.equal(search('Indrayani Chemica1s').total, 5);
  assert.equal(search('U56674RJ1991PTC16O417').kind, 'approx-number');
  assert.equal(search('U56674RJ1991PTC160499').total, 0);
});

test('a leading digit in a name gives a visible suggestion and keeps all matching CINs', () => {
  const query = '1ndrayani Chemicals Private Limited';
  const response = search(query);
  assert.equal(response.kind, 'typo');
  assert.equal(response.suggestion, indrayani);
  assert.deepEqual(numbers(response), rajasthan);
  assert.deepEqual(reasons(response), ['current-typo', 'current-typo', 'current-typo']);
  const filtered = search(query, { state: 'Rajasthan', status: 'Active' });
  assert.equal(filtered.total, 3);
  assert.deepEqual(numbers(filtered), rajasthan.slice(0, 2));
  assert.deepEqual(numbers(search('1ndrayani Chemicals Pvt Ltd')), rajasthan);
});

test('only recognisable name queries can treat digits as spelling errors', () => {
  for (const query of ['1 Private Limited', '1ndrayani', '1ndrayani Chemcials', '123 Foods']) {
    const result = search(query);
    assert.equal(result.total, 0, query);
    assert.equal(result.suggestion, '', query);
  }
  for (const [query, kind] of [['RJ1991PTC', 'partial-number'], ['U56674RJ1991PTC16O417', 'approx-number']]) {
    const result = search(query);
    assert.equal(result.kind, kind);
    assert.match(result.warning, /CIN/);
    assert.equal(result.suggestion, '');
  }
});

test('a missing letter in a legal abbreviation can recover a full former name', () => {
  for (const query of ['Everline Foods Pvt Ld', 'Everline Foods Pvt Lt.', 'Everline Foods Pt Ltd']) {
    const result = search(query);
    assert.equal(result.kind, 'typo', query);
    assert.equal(result.suggestion.replace(/\.$/, ''), 'Everline Foods Pvt Ltd');
    assert.deepEqual(reasons(result), ['former-typo']);
    assert.deepEqual(numbers(result), ['U91543WB1991PTC100411']);
    assert.equal(result.results[0].record.name, 'Quillon Agro India Private Limited');
    assert.equal(result.results[0].record.old_name, 'Everline Foods Pvt Ltd');
  }
  const hidden = search('Everline Foods Pvt Ld', { state: 'Delhi' });
  assert.equal(hidden.total, 1);
  assert.deepEqual(hidden.results, []);
});

test('short suffix corrections preserve ranking and never expand to broad partial matches', () => {
  const result = search('Aarohan Foods Pvt Ld');
  assert.deepEqual(reasons(result), ['current-typo', 'current-typo', 'former-typo', 'former-typo']);
  assert.deepEqual(numbers(result), numbers(search(aarohan)));
  for (const term of ['Ld', 'Pvt Ld', 'Foods Pvt Ld', 'Aarohan Pvt Ld', 'Everline Fooodz Pvt Ld',
    'Everline Foods Pvt La', 'Everline Foods Pvt Ld Trade']) {
    assert.equal(search(term).total, 0, term);
    assert.equal(search(term).suggestion, '', term);
  }
  assert.deepEqual(reasons(search('Everline Foods Pvt Li')), ['former-partial']);
});

test('a missing t in Ltd or a leading 1 for I retains every affected current and former CIN', () => {
  for (const row of rows) {
    for (const name of [row.name, row.old_name].filter(Boolean)) {
      const variants = [name.replace(/(?:Limited|Ltd)$/, 'Ld'), name.replace(/^I/, '1')];
      for (const input of variants) {
        if (input === name) continue;
        const result = search(input);
        assert.equal(result.kind, 'typo', input);
        assert.ok(numbers(result).includes(row.company_number), input);
        assert.deepEqual(numbers(result).sort(), numbers(search(name)).sort(), input);
      }
    }
  }
});

test('doubled and substituted letters in an abbreviation recover the same former name', () => {
  for (const term of ['Everline Foods Pvt Lttd', 'Everline Foods Pvt Lyd',
    'Everline Foods Pvvt Ltd', 'Everline Foods Pxt Ltd', 'EverlineFoodsPvtLyd']) {
    const response = search(term);
    assert.equal(response.kind, 'typo', term);
    assert.equal(response.suggestion, 'Everline Foods Pvt Ltd', term);
    assert.deepEqual(numbers(response), ['U91543WB1991PTC100411']);
    assert.deepEqual(reasons(response), ['former-typo']);
    assert.equal(response.results[0].record.name, 'Quillon Agro India Private Limited');
  }
});

test('a single digit in a joined name can match a known phrase and still respects filters', () => {
  for (const term of ['1ndrayaniChemicalsPrivateLimited', '1ndrayaniChemicalsPvtLtd']) {
    const result = search(term);
    assert.equal(result.kind, 'typo', term);
    assert.equal(result.suggestion, term.endsWith('PvtLtd') ? 'Indrayani Chemicals Pvt Ltd' : indrayani);
    assert.deepEqual(numbers(result), rajasthan);
    assert.deepEqual(reasons(result), ['current-typo', 'current-typo', 'current-typo']);
    const active = search(term, { state: 'Rajasthan', status: 'Active' });
    assert.equal(active.total, 3);
    assert.deepEqual(numbers(active), rajasthan.slice(0, 2));
  }
  assert.deepEqual(numbers(search('AarohanF0odsPvtLtd')), numbers(search(aarohan)));
  assert.deepEqual(reasons(search('EverlineF0odsPvtLtd')), ['former-typo']);
});

test('correcting an abbreviation preserves current-first order and filtered counts', () => {
  const q = 'Aarohan Foods Pvt Lttd';
  assert.deepEqual(numbers(search(q)), numbers(search(aarohan)));
  assert.deepEqual(reasons(search(q)), ['current-typo', 'current-typo', 'former-typo', 'former-typo']);
  const hidden = search('Everline Foods Pvt Lyd', { state: 'Delhi' });
  assert.equal(hidden.total, 1);
  assert.deepEqual(hidden.results, []);
});

test('suffix typos, unrelated digits and two errors cannot trigger broad guesses', () => {
  for (const term of ['Lyd', 'Pvt Lttd', 'Pxt Ltd', 'Foods Pvt Lyd', 'Aarohan Pvt Lttd',
    'Everline Foods Pxt Lyd', 'Everline Foods Pvt Lzz', '1ndrayaniChemcialsPrivateLimited',
    '1ndrayani', '1PrivateLimited', '123FoodsPvtLtd', 'U56674RJ1991PTC160499']) {
    const response = search(term);
    assert.deepEqual(response.results, [], term);
    assert.equal(response.suggestion, '', term);
  }
  assert.equal(search('RJ1991PTC').kind, 'partial-number');
  assert.equal(search('U56674RJ1991PTC160418').kind, 'approx-number');
});

test('one substitution or repeated letter at each abbreviated suffix position keeps the intended records', () => {
  const names = new Set(rows.flatMap(row => [row.name, row.old_name]).filter(name => name.endsWith('Pvt Ltd')));
  assert.ok(names.size > 0);
  for (const name of names) {
    const expected = numbers(search(name));
    for (let i = name.length - 7; i < name.length; i++) {
      if (name[i] === ' ') continue;
      for (const replacement of [name[i].repeat(2), 'x']) {
        const term = name.slice(0, i) + replacement + name.slice(i + 1);
        assert.deepEqual(numbers(search(term)), expected, term);
        assert.deepEqual(numbers(search(term.replaceAll(' ', ''))), expected, term);
      }
    }
  }
});

test('Aarohan expanded current names precede two literal former names', () => {
  const response = search(aarohan);
  assert.deepEqual(reasons(response), ['current-variant', 'current-variant', 'former', 'former']);
  const ids = numbers(response);
  assert.deepEqual(ids.slice(0, 2), ['U26090DL2003PTC124112', 'U30439MH2002PTC168500']);
  assert.deepEqual(ids.slice(2), ['U96869UP1985PTC178638', 'U86370TN2015PTC152471']);
  assert.ok(response.results.slice(2).every(hit => hit.record.old_name === aarohan));
  assert.deepEqual(reasons(search('Aarohan Foods Private Limited')),
    ['current', 'current', 'former-variant', 'former-variant']);
  assert.deepEqual(numbers(search('  aaRoHan   Foods PVT. LTD.  ')).sort(), ids.sort());
});

test('common suffixes, joined words and punctuation preserve the same current-first order', () => {
  const expected = ['U26090DL2003PTC124112', 'U30439MH2002PTC168500',
    'U96869UP1985PTC178638', 'U86370TN2015PTC152471'];
  for (const term of ['Aarohan Foods', 'AarohanFoodsPvtLtd', 'Aarohan Foods (P) Ltd',
    'Aarohan Foods Private Limited', 'aaROHAN Foods P.V.T. L.T.D.']) {
    assert.deepEqual(numbers(search(term)), expected, term);
  }
});

test('typos preserve current-first ranking, labels and access to filtered former names', () => {
  for (const term of ['Aarohna Foods Pvt Ltd', 'AarohnaFoodsPvtLtd']) {
    const response = search(term);
    assert.equal(response.kind, 'typo');
    assert.deepEqual(reasons(response), ['current-typo', 'current-typo', 'former-typo', 'former-typo']);
    const filtered = search(term, { state: 'Tamil Nadu', status: 'Active' });
    assert.equal(filtered.total, 4);
    assert.deepEqual(numbers(filtered), ['U86370TN2015PTC152471']);
    assert.deepEqual(reasons(filtered), ['former-typo']);
  }
});

test('the same ordering applies to other companies and leaves former-only searches intact', () => {
  const lotus = search('Lotusfield Healthcare Pvt Ltd');
  assert.deepEqual(reasons(lotus), ['current-variant', 'former', 'former']);
  assert.deepEqual(numbers(lotus), ['U90022DL2017PTC126578', 'U95186RJ1992PTC115207', 'U60065GJ2012PTC149868']);
  const everline = search('Everline Foods Pvt Ltd');
  assert.deepEqual(reasons(everline), ['former']);
  assert.equal(everline.results[0].record.name, 'Quillon Agro India Private Limited');
});

test('a single CIN matching both names uses its current full name but never a weaker partial', () => {
  const current = { ...rows[0], name: 'Aarohan Foods Private Limited', old_name: aarohan };
  const partial = { ...rows[1], name: 'Aarohan Foods Private Limited Trading', old_name: aarohan };
  const result = create([partial, current]).search(aarohan);
  assert.deepEqual(numbers(result), [current.company_number, partial.company_number]);
  assert.deepEqual(reasons(result), ['current-variant', 'former']);
});

test('all full-name searches in the CSV keep equivalent current matches ahead of former ones', () => {
  const queries = new Set(rows.flatMap(row => [row.name, row.old_name]).filter(Boolean));
  for (const term of queries) {
    const hits = reasons(search(term));
    const firstFormer = hits.findIndex(reason => reason.startsWith('former'));
    if (firstFormer >= 0) assert.ok(hits.slice(firstFormer).every(reason => reason.startsWith('former')), term);
  }
});

test('exact current and former name matches coexist without adding broader names', () => {
  const response = search('Everline Steels Private Limited');
  assert.deepEqual(reasons(response), ['current', 'former']);
  assert.deepEqual(numbers(response), ['U75622MH2000PTC154800', 'U26088TG2021PTC126852']);
  assert.equal(response.results[1].record.name, 'Bluepeak Healthcare Private Limited');
  assert.equal(search('Indrayani Healthcare Private Limited').total, 4);
});

test('precise names preserve legal forms and India, while partial queries find variants', () => {
  assert.deepEqual(numbers(search(indrayani)).sort(), rajasthan);
  assert.deepEqual(numbers(search('Indrayani Chemicals Pvt Ltd')).sort(), rajasthan);
  assert.equal(search('Indrayani Chem').total, 5);
  assert.equal(search('Indrayani Chemicals India').total, 2);
  assert.equal(search('Manthan Logistics').total, 7);
  assert.equal(search('Manthan Logistics Limited').total, 1);
  assert.equal(search('Kaveriya Trading Private Limited').total, 5);
  assert.equal(search('Vasundhra Chemicals Private Limited', { status: 'Active' }).results.length, 5);
  assert.deepEqual(numbers(search('Aarohan Infra India Private Limited')).sort(),
    ['U63509RJ2008PTC123427', 'U81513WB1996PTC161102']);
});

test('overlapping current and former partial matches produce only one result per identifier', () => {
  const index = create([{ ...rows[0], old_name: 'Chandika Trading Private Limited' }]);
  assert.deepEqual(index.search('Chandika').results.map(hit => hit.match), ['current-partial']);
});

test('one deletion, insertion, substitution or adjacent swap gives labelled suggestions', () => {
  for (const query of ['Indrayni Chemicals', 'Indrayaani Chemicals',
    'Indrayani Chemicxls', 'Indrayani Chemcials']) {
    const response = search(query);
    assert.equal(response.kind, 'typo', query);
    assert.ok(response.suggestion, query);
    assert.deepEqual(numbers(response).sort(), numbers(search('Indrayani Chemicals')).sort());
    assert.ok(response.results.every(hit => hit.match === 'current-typo'));
  }
});

test('a misspelt former name can find the renamed companies and the current matches', () => {
  const response = search('Aarohna Foods Pvt Ltd');
  assert.equal(response.kind, 'typo');
  assert.deepEqual(numbers(response).sort(), numbers(search(aarohan)).sort());
  assert.equal(reasons(response).filter(match => match === 'former-typo').length, 2);
});

test('unrelated terms and several misspellings do not produce misleading results', () => {
  for (const query of ['Aarohan Volcano', 'Indrayni Chemcials', 'Zzzqx Private Limited']) {
    const response = search(query);
    assert.equal(response.kind, 'none', query);
    assert.equal(response.suggestion, '');
    assert.deepEqual(response.results, []);
  }
});

test('state and status apply together on the initial list, names and spelling suggestions', () => {
  assert.equal(search('', { status: 'Active' }).results.length, 339);
  assert.equal(search('', { state: 'Delhi' }).results.length, 70);
  const filters = { state: 'Rajasthan', status: 'Active' };
  assert.deepEqual(numbers(search(indrayani, filters)).sort(), rajasthan.slice(0, 2));
  assert.deepEqual(numbers(search('Indrayni Chemicals Private Limited', filters)).sort(),
    rajasthan.slice(0, 2));
  assert.deepEqual(reasons(search(aarohan, { status: 'Active' })), ['former', 'former']);
  assert.deepEqual(numbers(search(aarohan, { state: 'Delhi' })), ['U26090DL2003PTC124112']);
});

test('a hidden direct match retains its count and never triggers a fuzzy fallback', () => {
  for (const [query, count] of [[aarohan, 4], [indrayani, 3], [rajasthan[0], 1]]) {
    const response = search(query, { state: 'Delhi', status: 'Active' });
    assert.equal(response.total, count);
    assert.equal(response.suggestion, '');
    assert.deepEqual(response.results, []);
  }
});

test('all 40 state and status combinations return exactly the companies in the CSV', () => {
  const states = new Set(rows.map(row => row.state));
  const statuses = new Set(rows.map(row => row.status));
  assert.equal(states.size, 10);
  assert.equal(statuses.size, 4);
  for (const state of states) {
    for (const status of statuses) {
      const expected = rows.filter(row => row.state === state && row.status === status)
        .map(row => row.company_number).sort();
      assert.deepEqual(numbers(search('', { state, status })).sort(), expected, state + ' / ' + status);
    }
  }
});
