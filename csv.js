// Read the comma-delimited FileSure export. Preserve names, spaces and leading zeros.
(function () {
  'use strict';
  const columns = [
    'company_number', 'name', 'old_name', 'state',
    'incorporated', 'status', 'paid_up_capital_inr'
  ];

  function parse(source) {
    const text = source.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], value = '', quoted = false;
    for (let i = 0; i <= text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === undefined) throw new Error('Unclosed CSV quote');
        if (c !== '"') value += c;
        else if (text[i + 1] === '"') { value += '"'; i++; }
        else quoted = false;
      } else if (c === '"' && !value) {
        quoted = true;
      } else if (c === ',' || c === '\n' || c === '\r' || c === undefined) {
        row.push(value);
        value = '';
        if (c === ',') continue;
        if (row.length > 1 || row[0]) rows.push(row);
        row = [];
        if (c === '\r' && text[i + 1] === '\n') i++;
      } else value += c;
    }
    const headers = rows.shift() || [];
    if (columns.some(key => !headers.includes(key)) || !rows.length) {
      throw new Error('Expected a company export with headers and records');
    }
    const positions = columns.map(key => headers.indexOf(key));
    return rows.map((fields, index) => {
      if (fields.length !== headers.length) throw new Error('Check CSV row ' + (index + 2));
      return Object.fromEntries(columns.map((key, i) => [key, fields[positions[i]]]));
    });
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { parse };
  else globalThis.CompanyCSV = { parse };
})();
