(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const pageSize = 10;
  const query = $('query'), state = $('stateFilter'), status = $('statusFilter');
  const sortBy = $('sortBy');
  const dateFormat = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC'
  });
  let directory, response, lastQuery, page = 1, timer, noticeTimer;

  // Local files cannot reliably fetch a sibling CSV. The offline snapshot and
  // single-page preview are both generated from exactly the same CSV by build.cjs.
  async function loadCSV() {
    if (globalThis.embeddedCSV != null) return globalThis.embeddedCSV;
    if (location.protocol === 'file:') {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'snapshot.js';
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      return globalThis.embeddedCSV;
    }
    const source = await fetch('companies.csv', { cache: 'no-cache' });
    if (!source.ok) throw new Error('CSV error ' + source.status);
    return source.text();
  }

  // Decorative industry symbols use the words already in the registered name.
  const designs = {
    Textiles: ['#ebeefe','#4e60cf','M8 3 3 5 1 10l4 2 1-2v11h12V10l1 2 4-2-2-5-5-2a4 4 0 0 1-8 0Z'],
    Infra: ['#e3f5f7','#117d89','M2 21h20M5 21V4l10-2v19m0-13h5v13M9 7h2M9 11h2M9 15h2M9 19h2'],
    Trading: ['#fff1df','#b6671e','M3 10V8l2-5h14l2 5v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0ZM4 13v8h16v-8M9 21v-5h6v5M9 10l1-7m5 7-1-7'],
    Agro: ['#e6f6e8','#328254','M20 3C14 6 4 3 4 13a7 7 0 0 0 7 7C21 20 20 10 20 3ZM3 21l12-11'],
    Logistics: ['#e7efff','#3066d8','M3 17H2V5h13v12H7m8-9h4l3 5v4h-2m-5 0h1M3 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0m13 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0m-1-4h7'],
    Healthcare: ['#fcebef','#bd4c77','M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z'],
    Software: ['#e7efff','#3066d8','M3 4h18v13H3ZM8 21h8m-4-4v4M9 8l-3 2.5L9 13m6-5 3 2.5-3 2.5'],
    Chemicals: ['#eee9ff','#765acb','M8 3h8m-6 0v7L4 19a1.5 1.5 0 0 0 1.4 2h13.2a1.5 1.5 0 0 0 1.4-2l-6-9V3M8 14h8'],
    Packaging: ['#fff1df','#b6671e','m3 7 9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5v4'],
    Electricals: ['#fff3dc','#ad6c0d','M14 2 4 14h7l-1 8 10-12h-7Z'],
    Steels: ['#e9eff8','#506889','M3 21V9l6 4V9l6 4 1-10h3l2 18ZM7 17h1m3 0h1m3 0h1'],
    Foods: ['#e3f6f1','#137a62','M4 3v5a4 4 0 0 0 8 0V3M8 3v18m12 0V3c-3 2-5 6-5 11h5']
  };

  function element(tag, className = '', text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // Only locally defined icons, never CSV data or user input, become markup.
  const icon = name => '<svg aria-hidden="true" class="ico"><use href="#' + name + '"/></svg>';
  function avatar(name) {
    const [bg, fg, path] = designs[name.split(' ')[1]] || designs.Infra;
    const tile = element('span', 'avatar');
    tile.style.setProperty('--bg', bg);
    tile.style.setProperty('--fg', fg);
    tile.innerHTML = '<svg aria-hidden="true" class="ico" viewBox="0 0 24 24"><path d="' + path + '"/></svg>';
    return tile;
  }

  async function copyNumber(button, number) {
    try {
      await navigator.clipboard.writeText(number);
      button.innerHTML = icon('tick');
      button.classList.add('success');
      $('toast').textContent = 'Company number copied';
      setTimeout(() => {
        button.innerHTML = icon('copy');
        button.classList.remove('success');
      }, 1600);
    } catch {
      const range = document.createRange();
      range.selectNodeContents(button.previousElementSibling);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      $('toast').textContent = 'Number selected. Use Copy on your device.';
    }
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { $('toast').textContent = ''; }, 2100);
  }

  function resultRow({ record: row, match }) {
    const tr = element('tr');
    tr.setAttribute('role', 'row');
    const title = element('div', 'identity');
    const names = element('div');
    names.append(element('div', 'company', row.name));
    if (row.old_name) {
      const hit = match.startsWith('former');
      const prefix = hit ? 'Matched former name · ' : 'Formerly ';
      names.append(element('span', hit ? 'former hit' : 'former', prefix + row.old_name));
    }
    title.append(avatar(row.name), names);

    const numberCell = element('div');
    const cin = element('div', 'cin');
    const copy = element('button', 'copy');
    copy.title = 'Copy company number';
    copy.setAttribute('aria-label', 'Copy ' + row.company_number);
    copy.innerHTML = icon('copy');
    copy.onclick = () => copyNumber(copy, row.company_number);
    cin.append(element('span', '', row.company_number), copy);
    numberCell.append(cin);
    // Keep the warning close to the number even when the top notice scrolls away.
    if (response.warning) {
      let note = 'Formatting ignored';
      if (match === 'partial-number') note = 'Partial CIN match';
      if (match === 'approx-number') {
        const entered = query.value.toUpperCase().replace(/[\s-]/g, '');
        if (entered.length < row.company_number.length) note = 'One character missing in search';
        else if (entered.length > row.company_number.length) note = 'One extra character in search';
        else {
          const differences = [...entered].filter((c, i) => c !== row.company_number[i]).length;
          note = differences === 2 ? 'Adjacent characters swapped' : 'One character differs';
        }
      }
      numberCell.append(element('small', 'cin-note', note));
    }

    const badge = element('span', 'badge', row.status);
    badge.dataset.status = row.status;
    const date = element('time', '', dateFormat.format(new Date(row.incorporated)));
    date.dateTime = row.incorporated;
    date.setAttribute('aria-label', 'Incorporated ' + date.textContent);
    const capital = element('span', 'capital', CompanySort.formatCapital(row.paid_up_capital_inr));
    for (const content of [title, numberCell, row.state, date, badge, capital]) {
      const cell = tr.insertCell();
      cell.setAttribute('role', 'cell');
      cell.append(content);
    }
    return tr;
  }

  function renderPage() {
    const { results } = response;
    const start = (page - 1) * pageSize;
    const last = Math.ceil(results.length / pageSize);
    $('rows').replaceChildren(...results.slice(start, start + pageSize).map(resultRow));
    $('range').textContent = (start + 1) + '–' + Math.min(start + pageSize, results.length) + ' of ' + results.length;
    $('pager').hidden = $('pages').hidden = last <= 1;
    $('prev').disabled = page === 1;
    $('nextPage').disabled = page === last;
    const nav = $('pages');
    nav.replaceChildren();
    if (last <= 1) return;
    // Keep both endpoints accessible even for all 60 pages.
    const firstVisible = Math.min(Math.max(page - 1, 2), Math.max(2, last - 3));
    function pageButton(target, label, arrow) {
      const button = element('button', '', target);
      button.setAttribute('aria-label', label);
      if (arrow) button.innerHTML = icon(arrow);
      else if (target === page) button.setAttribute('aria-current', 'page');
      button.disabled = target < 1 || target > last;
      button.onclick = () => goToPage(target, true);
      nav.append(button);
    }
    pageButton(page - 1, 'Previous results', 'previous');
    let previous = 0;
    for (let i = 1; i <= last; i++) {
      if (i !== 1 && i !== last && (i < firstVisible || i >= firstVisible + 3)) continue;
      if (i > previous + 1) nav.append(element('span', '', '…'));
      pageButton(i, 'Page ' + i);
      previous = i;
    }
    pageButton(page + 1, 'Next results', 'next');
  }

  function goToPage(target, fromBottom = false) {
    page = target;
    renderPage();
    $('announcement').textContent = (response.warning ? response.warning + ' ' : '') +
      'Showing companies ' + $('range').textContent;
    if (fromBottom) {
      $('heading').focus({ preventScroll: true });
      $('results').scrollIntoView({ block: 'start' });
    }
  }

  function resetFilters() { state.value = status.value = ''; }

  function showEmpty() {
    let title = 'No companies found';
    let hint = 'Check the spelling, try fewer words or search using a full company number.';
    let action = 'Clear search';
    if (response.total) {
      const count = response.total;
      title = 'No companies match these filters';
      hint = (count === 1 ? '1 company is' : count + ' companies are') +
        ' hidden by your state or status selection.';
      action = 'Clear filters';
    } else if (response.kind === 'invalid-number') {
      title = 'Check the company number';
      hint = 'Enter 6 or more consecutive CIN characters, or use the full 21-character number. You can also search by name.';
    } else if (response.kind === 'unknown-number') {
      title = 'No matching CIN found';
      hint = 'Check the characters or try a shorter section of the CIN with at least 6 characters. You can also search by name.';
    }
    $('emptyTitle').textContent = title;
    $('emptyHint').textContent = hint;
    $('recover').textContent = action;
    $('recover').onclick = () => {
      if (response.total) resetFilters();
      else query.value = '';
      update();
      query.focus();
    };
  }

  function update(event) {
    clearTimeout(timer);
    if (!directory) return;
    // A new query gets its default. Filters and pagination keep the user's choice.
    const text = query.value.trim();
    if (text !== lastQuery && event?.target !== sortBy) sortBy.value = CompanySort.defaultSort(text);
    lastQuery = text;
    const filtered = Boolean(state.value || status.value);
    state.classList.toggle('active', Boolean(state.value));
    status.classList.toggle('active', Boolean(status.value));
    response = directory.search(query.value, { state: state.value, status: status.value });
    response.results = CompanySort.sortResults(response.results, sortBy.value);
    page = 1;
    const count = response.results.length;
    const typo = response.kind === 'typo';
    $('cinNotice').hidden = !response.warning;
    $('cinWarning').textContent = response.warning;
    $('enteredCIN').textContent = response.warning ? query.value.trim() : '';
    const uncertain = typo || response.kind === 'approx-number' || response.kind === 'partial-number';
    $('label').textContent = uncertain ? 'Possible matches' :
      response.kind === 'all' && !filtered ? 'All companies' : 'Search results';
    $('count').hidden = false;
    $('count').textContent = count;
    $('sortControl').hidden = count === 0;
    $('reset').hidden = !filtered;
    $('clearQuery').hidden = !query.value;
    $('suggestion').hidden = !typo;
    $('correction').textContent = response.suggestion;
    $('directory').hidden = count === 0;
    $('empty').hidden = count !== 0;
    if (!count) showEmpty();
    renderPage();
    $('announcement').textContent = (response.warning ? response.warning + ' ' : '') +
      (typo ? 'Possible matches for ' + response.suggestion + '. ' : '') +
      (count ? count + (count === 1 ? ' company' : ' companies') : $('emptyTitle').textContent + '. ' + $('emptyHint').textContent);
  }

  function setQuery(text) {
    query.value = text;
    update();
    query.focus();
    query.setSelectionRange(text.length, text.length);
  }

  $('tips').onclick = () => $('guide').showModal();
  for (const example of document.querySelectorAll('.examples button')) {
    example.onclick = () => {
      $('guide').close();
      resetFilters();
      setQuery(example.textContent);
    };
  }
  $('clearQuery').onclick = () => setQuery('');
  $('reset').onclick = () => {
    resetFilters();
    sortBy.value = CompanySort.defaultSort('');
    setQuery('');
  };
  $('correction').onclick = () => setQuery(response.suggestion);
  $('prev').onclick = () => goToPage(page - 1);
  $('nextPage').onclick = () => goToPage(page + 1);
  $('searchForm').onsubmit = event => { event.preventDefault(); update(); query.blur(); };
  query.oninput = () => {
    clearTimeout(timer);
    $('clearQuery').hidden = !query.value;
    timer = setTimeout(update, 100);
  };
  state.onchange = status.onchange = sortBy.onchange = update;

  async function start() {
    try {
      const records = CompanyCSV.parse(await loadCSV());
      directory = CompanySearch.create(records);
      const states = new Set(records.map(row => row.state));
      for (const option of [...states].sort()) state.add(new Option(option, option));
      const statuses = new Set(records.map(row => row.status));
      for (const option of [...statuses].sort()) status.add(new Option(option, option));
      $('summary').textContent = 'Explore ' + records.length + ' fictional companies across ' + states.size + ' Indian states.';
      $('loading').hidden = true;
      update();
    } catch (error) {
      console.error(error);
      $('loading').hidden = true;
      $('label').textContent = 'Directory unavailable';
      $('empty').hidden = false;
      $('emptyTitle').textContent = 'Could not load companies';
      $('emptyHint').textContent = 'Check that the data file is present and complete, then try again.';
      $('recover').textContent = 'Try again';
      $('recover').onclick = () => location.reload();
    }
  }
  start();
})();
