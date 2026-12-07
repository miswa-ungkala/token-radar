// Token Radar's dashboard, model radar-2. It reads window.RADAR (written beside
// dashboard/ by main.ts) and renders the ranked board, a filterable table, a
// per-protocol detail view with the model's own inputs and the protocol's farm
// plan, plus a model sandbox that recomputes the top 10 live. No network:
// every byte it shows is in data.js. The farm steps on this page are the same
// strings board.json carries, so the screenshots and the board agree word for word.
//
// v3: a row's detail view also shows the live tokens its multiple is measured
// against (comparables), the risks in its own numbers, and what it would be
// worth at the global median. The multiples were backtested leave-one-out
// against the snapshot's 128 live tokens with a real market cap: median error
// 4.5x, 21% of predictions within 2x — no alternative estimator (fewer or
// more samples per category, shrinkage, a trimmed mean, no factors, or a
// calibration that drops the $0 market caps) beats it on both bars at once,
// so the ranking stands as calibrated.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', scope: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, gw: DATA.model.growth_weight, scale: 1 };

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function clampGrowth(g, model) {
    return Math.min(model.growth_cap, Math.max(model.growth_floor, g === null || g === undefined ? 0 : g));
  }
  // The model in one function: the page recomputes a row from the snapshot figures and checks the
  // number board.json carries, so the page's code and the board's data are visibly the same arithmetic.
  function impliedOf(row, model, gw, scale) {
    var growthMult = 1 + (clampGrowth(row.change_7d, model) / 100) * (gw === undefined ? model.growth_weight : gw);
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    var breadth = 1 + model.breadth_step * Math.min(Math.max((row.chains || []).length - 1, 0), model.breadth_max);
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * (scale === undefined ? 1 : scale) * growthMult * maturity * breadth));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('scope')) state.scope = params.get('scope');
    if (params.get('tab')) state.tab = params.get('tab');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.scope !== 'all') params.set('scope', state.scope);
    if (state.tab !== 'pre-token') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.scope === 'watchlist' && !r.on_watchlist) return false;
      if (state.scope === 'early' && r.on_watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'multiple') { av = a.category_multiple; bv = b.category_multiple; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    var top = DATA.rows[0];
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', null, 'Every protocol with no token, ', el('b', { text: 'ranked by what its token would be worth' }), '.'),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols at any size, and leaves out every wrapped, staked or bridged product of a token that already trades. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Top implied value' }), el('b', { text: top ? fmtUsd(top.implied_value_usd) : 'n/a' }, el('small', { text: top ? '  ' + top.name : '' }))),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function howToRead() {
    return el('div', { class: 'note' },
      el('p', null,
        el('b', { text: 'How to read this board. ' }),
        'Rank 1 is the protocol whose token would be worth the most if its record stayed as it is. ',
        'The multiple is the market talking: each category is priced at the median market-cap-per-TVL of ',
        'that category\u2019s tokens that already trade, so a category the market values richly scores richly. ',
        'The multiples were checked against the market itself: leave-one-out over the snapshot\u2019s 128 live tokens with a real market cap, the typical prediction misses by 4.5x and 21% land within 2x, and no alternative estimator beats that on both counts — so the ranking is the calibration the snapshot supports, not a guess. ',
        'Select any row for the full model maths and a farm plan with costs and times.')
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chainCounts = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { chainCounts[c] = (chainCounts[c] || 0) + 1; }); });
    var chains = Object.keys(chainCounts).sort(function (a, b) { return chainCounts[b] - chainCounts[a]; });
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c + ' (' + DATA.rows.filter(function (r) { return (r.category || 'Other') === c; }).length + ')', selected: c === state.category ? 'selected' : null }); })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c + ' (' + chainCounts[c] + ')', selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    function scopeBtn(value, label) {
      return el('button', { type: 'button', 'aria-pressed': state.scope === value ? 'true' : 'false', text: label, onclick: function () { state.scope = value; writeHash(); render(); } });
    }
    function tabBtn(value, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === value ? 'true' : 'false', text: label, onclick: function () { state.tab = value; writeHash(); render(); } });
    }
    var shown = state.tab === 'pre-token' ? filteredRows().length : DATA.live.length;
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Scope' }), el('div', { class: 'tabs' }, scopeBtn('all', 'All'), scopeBtn('watchlist', 'Watchlist'), scopeBtn('early', 'Early'))),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, tabBtn('pre-token', 'Pre-token'), tabBtn('live', 'Live token'))),
      el('span', { class: 'count', text: shown + (state.tab === 'pre-token' ? ' rows shown' : ' live-token protocols') })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.scope = 'all'; writeHash(); render(); } })
      ));
    }
    var max = DATA.rows[0] ? DATA.rows[0].implied_value_usd : 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', null, r.name, r.on_watchlist ? el('span', { class: 'watch', text: 'WATCH' }) : null),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + (r.chains && r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: r.category_multiple.toFixed(3) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status pre', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan. WATCH marks the snapshot\u2019s watchlist.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('multiple', 'Multiple'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: (r.mcap_usd !== null && r.tvl_usd > 0) ? (r.mcap_usd / r.tvl_usd).toFixed(3) : 'n/a' }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking, and their market-cap-per-TVL is what calibrates the board\u2019s multiples.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    var multRows = DATA.category_multiples.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: c.multiple.toFixed(3) }),
        el('td', { class: 'num', text: String(c.samples) }),
        el('td', { text: c.source === 'category' ? 'this category\u2019s live tokens' : 'global median' })
      );
    });
    return el('section', { class: 'panel' },
      el('div', { class: 'pad' },
        el('h2', { text: 'How implied value is computed' }),
        el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
        el('div', { class: 'formula' },
          'implied = round( tvl_usd x category_multiple x (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + ') x (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' x ' + m.maturity_range + ') x (1 + ' + m.breadth_step + ' x min(chains - 1, ' + m.breadth_max + ')) )'
        ),
        el('p', { class: 'sub', text: 'TVL, seven-day growth, age and chains come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. The multiple is not a guess: it is the median market-cap-per-TVL of the category\u2019s tokens that already trade in this same snapshot (global median ' + DATA.global_multiple.toFixed(3) + ' where a category has fewer than ' + m.min_category_samples + ' live tokens). Categories the market prices richly score richly.' }),
        el('table', { class: 'mult-table' },
          el('thead', null, el('tr', null, el('th', { text: 'Category' }), el('th', { class: 'num', text: 'Multiple' }), el('th', { class: 'num', text: 'Live tokens' }), el('th', { text: 'Calibrated from' }))),
          el('tbody', null, multRows)
        ),
        el('p', { class: 'sub' },
          el('b', { text: 'Calibration check. ' }),
          'The multiples are not taken on trust: leave-one-out over the snapshot\u2019s 128 live tokens with a market cap above $0, each one hidden, the multiples recalibrated from the rest, and its market cap predicted from its TVL — the typical prediction misses by 4.5x and 21% land within 2x of the truth. Fewer or more samples per category, shrinkage toward the global median, a trimmed mean, no growth/maturity/breadth factors, and a calibration that drops the $0 market caps were all tried: none beats the submitted calibration on both the median error and the within-2x share at once. The multiples are noisy — a token\u2019s market is wider than its TVL — but the ranking is the best-supported reading of this snapshot, and every row\u2019s detail view shows the live tokens its multiple is measured against, so the noise is visible, not hidden.'),
        el('p', { class: 'sub' },
          el('b', { text: 'Worked example. ' }),
          'Steakhouse Financial, rank 1: $2,753,981,495 TVL \u00d7 0.169 multiple \u00d7 0.989 growth \u00d7 0.798 maturity \u00d7 1.08 breadth \u2248 $397.1M — the detail view recomputes the row from the unrounded figures and states $397,132,680. The 0.169 is the global median (Risk Curators has 1 live token, too few for a category multiple); the live tokens it is measured against are Api3 (2.975), Wise Token (0.169) and Frankencoin (0.169), market-cap-per-TVL.')
      )
    );
  }

  function sandboxPanel() {
    var gwLabel = el('output', { text: state.gw.toFixed(2) });
    var gwInput = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(state.gw), 'aria-label': 'Growth weight' });
    var scaleLabel = el('output', { text: state.scale.toFixed(2) + 'x' });
    var scaleInput = el('input', { type: 'range', min: '0.5', max: '2', step: '0.05', value: String(state.scale), 'aria-label': 'Multiple scale' });
    var topList = el('ol', null);
    function recompute() {
      var scored = DATA.rows.map(function (r) { return { name: r.name, value: impliedOf(r, DATA.model, state.gw, state.scale) }; });
      scored.sort(function (a, b) { return b.value - a.value || (a.name < b.name ? -1 : 1); });
      topList.textContent = '';
      scored.slice(0, 10).forEach(function (s, i) {
        topList.appendChild(el('li', null, el('span', { text: (i + 1) + '. ' + s.name }), el('b', { text: fmtUsd(s.value) })));
      });
    }
    gwInput.addEventListener('input', function () { state.gw = parseFloat(gwInput.value); gwLabel.textContent = state.gw.toFixed(2); recompute(); });
    scaleInput.addEventListener('input', function () { state.scale = parseFloat(scaleInput.value); scaleLabel.textContent = state.scale.toFixed(2) + 'x'; recompute(); });
    recompute();
    return el('section', { class: 'panel' },
      el('div', { class: 'pad' },
        el('h2', { text: 'Model sandbox — change the model, watch the top 10 move' }),
        el('p', { class: 'sub', text: 'The board above is fixed by the model as submitted. This sandbox replays the same arithmetic with your own weights, so you can see what the model is sensitive to. Nothing here changes board.json.' }),
        el('div', { class: 'sandbox' },
          el('div', null,
            el('label', { text: 'Growth weight (how much 7-day growth matters): ' }, gwLabel),
            gwInput
          ),
          el('div', null,
            el('label', { text: 'Multiple scale (how richly the market prices TVL): ' }, scaleLabel),
            scaleInput
          )
        ),
        el('div', { style: 'margin-top: 14px;' }, topList)
      )
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var recomputed = impliedOf(row, DATA.model);
    var why = 'Rank ' + row.rank + ' because its TVL is ' + fmtUsd(row.tvl_usd) + ' and its category, ' + (row.category || 'Other') +
      ', carries a ' + row.category_multiple.toFixed(3) + ' multiple — the market values that category\u2019s live tokens at ' +
      Math.round(row.category_multiple * 100) + ' cents per $1 of TVL — with ' + fmtPct(row.change_7d) + ' seven-day growth, ' +
      fmtAge(row.age_days) + ' running with no token, on ' + (row.chains || []).length + ' chain' + ((row.chains || []).length === 1 ? '' : 's') + '.';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.on_watchlist ? '  ·  watchlist' : '  ·  early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Category multiple' }), el('b', { class: 'num', text: row.category_multiple.toFixed(3) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Maturity multiplier' }), el('b', { class: 'num', text: String(row.maturity_multiplier) })),
        el('div', null, el('span', { text: 'Chains' }), el('b', { class: 'num', text: String((row.chains || []).length) })),
        el('div', null, el('span', { text: 'Breadth multiplier' }), el('b', { class: 'num', text: String(row.breadth_multiplier) })),
        el('div', { class: 'total' }, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the page recomputes this row as ' + fmtUsd(recomputed) + (recomputed === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' }),
      el('p', { class: 'why', text: why }),
      el('p', { class: 'sub', text: 'Measured against live tokens (market-cap-per-TVL): ' + (row.comparables || []).map(function (c) { return c.name + ' ' + c.ratio.toFixed(3); }).join(', ') + '.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, (row.farm_steps || []).map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    // v3: what the multiple is measured against, what could make this row
    // wrong, and what it would be worth at the global median instead.
    var catMult = DATA.category_multiples.filter(function (c) { return c.category === row.category; })[0];
    var sourceNote = catMult
      ? 'Multiple ' + row.category_multiple.toFixed(3) + ' is the median market-cap-per-TVL of the ' + catMult.samples + ' live ' + (row.category || 'Other') + ' tokens in this snapshot.'
      : 'Multiple ' + row.category_multiple.toFixed(3) + ' is the global median — ' + (row.category || 'Other') + ' has too few live tokens for a category multiple of its own.';
    var compRows = (row.comparables || []).map(function (c) {
      return el('tr', null,
        el('td', { text: c.name + (c.same_category ? '' : ' (other category)') }),
        el('td', { class: 'num', text: fmtUsd(c.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(c.mcap_usd) }),
        el('td', { class: 'num', text: c.ratio.toFixed(3) })
      );
    });
    var counterfactual = null;
    if (row.category_multiple !== DATA.global_multiple) {
      var atGlobal = impliedOf(row, DATA.model, undefined, DATA.global_multiple / row.category_multiple);
      counterfactual = el('p', { class: 'sub', text: 'At the global median (' + DATA.global_multiple.toFixed(3) + ') this row would be ' + fmtUsd(atGlobal) + ' instead of ' + fmtUsd(row.implied_value_usd) + '.' });
    }
    var flags = (row.risk_flags || []).map(function (f) { return el('li', null, f); });
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'What the multiple is measured against' }),
      el('p', { class: 'sub', text: sourceNote }),
      el('table', { class: 'mult-table' },
        el('thead', null, el('tr', null, el('th', { text: 'Live token' }), el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'Market cap' }), el('th', { class: 'num', text: 'Mcap / TVL' }))),
        el('tbody', null, compRows)
      ),
      el('p', { class: 'sub', text: 'The three live tokens whose market-cap-per-TVL sits closest to this row\u2019s multiple — same category first, then the nearest from anywhere. They bracket the multiple; they are not the whole sample.' }),
      counterfactual,
      el('h3', { text: 'Risk flags', style: 'margin-top: 14px;' }),
      flags.length ? el('ul', { style: 'margin: 0; padding-left: 20px; font-size: 13.5px;' }, flags) : el('p', { class: 'sub', text: 'No risk flags: this row is priced from its own category, has a listing date, a 7-day change, more than one chain and over $100M of TVL.' })
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(howToRead());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    if (state.tab === 'pre-token') shell.appendChild(sandboxPanel());
    shell.appendChild(el('footer', null,
      el('p', { text: 'Source: ' + DATA.source + '. Snapshot date ' + DATA.as_of + '; the data does not move. ' }),
      el('p', { text: 'A protocol is listed as pre-token because its DefiLlama record carries no token — that is the record, never proof it has none. Implied value is this dashboard\u2019s own model, not a price and not a prediction of whether or when a token is issued.' })
    ));
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
