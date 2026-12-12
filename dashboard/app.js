// Token Radar v5 dashboard: renders window.RADAR (written by main.ts from the
// sealed snapshot). No network, no framework. Board + detail + filter, with
// the validation evidence on the same screen as the ranking it supports.
(function () {
  var D = window.RADAR;
  var app = document.getElementById('app');
  var state = { q: '', category: 'all', verdict: 'all', watchlistOnly: false, sort: 'rank', selected: null, limit: 30 };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(v) {
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2) + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(1) + 'M';
    if (v >= 1e3) return '$' + (v / 1e3).toFixed(1) + 'k';
    return '$' + Math.round(v);
  }
  function pct(v) { return (v * 100).toFixed(1) + '%'; }
  function verdictTag(v) {
    var cls = v === 'FARM NOW' ? 't-now' : v === 'FARM SMALL' ? 't-small' : v === 'WATCH' ? 't-watch' : 't-skip';
    return '<span class="tag ' + cls + '">' + v + '</span>';
  }

  function header() {
    var cv = D.validation[0], wf = D.validation[2], naive = D.validation[3];
    var stats = [
      [D.accounting[0].count, 'protocols scanned', ''],
      [D.accounting[4].count, 'pre-token ranked', 'hot'],
      [D.watchlistCovered + '/' + D.watchlistTotal, 'watchlist covered', ''],
      ['x' + wf.medianFold.toFixed(2), 'walk-forward median error', 'hot'],
      ['x' + cv.medianFold.toFixed(2), 'repeated 5-fold CV error', ''],
      ['x' + naive.medianFold.toFixed(2), 'naive baseline error', ''],
      [D.odds.auc.toFixed(3), 'odds AUC (held-out)', 'hot'],
      [D.odds.brier.toFixed(3), 'odds Brier (held-out)', ''],
    ];
    return '<h1>TOKEN RADAR <span class="v">v5</span> — value x fitted odds</h1>' +
      '<p class="sub">758 accounted &rarr; 198 pre-token ranked by expected value (implied value x launch-odds proxy). ' +
      'Snapshot ' + esc(D.asOf) + ' &middot; ' + esc(D.source) + ' &middot; live tokens separated, never ranked.</p>' +
      '<div class="strip">' + stats.map(function (s) {
        return '<div class="stat ' + s[2] + '"><b>' + s[0] + '</b><span>' + s[1] + '</span></div>';
      }).join('') + '</div>';
  }

  function funnel() {
    return '<div class="panel"><h2>758 accounting — every protocol, one bucket</h2><div class="kv">' +
      D.accounting.map(function (a) { return '<span>' + esc(a.label) + '</span><b>' + a.count + '</b>'; }).join('') +
      '</div><p class="small">Exclusion rule = the house watchlist rule at every size: wrapped / staked / bridged / ' +
      'versioned / exchange products of a traded token are not pre-token. Watchlist is the floor, never the ceiling.</p></div>';
  }

  function validation() {
    var rows = D.validation.map(function (v) {
      return '<tr><td>' + esc(v.label) + '</td><td class="num">' + v.n + '</td><td class="num"><b>x' +
        v.medianFold.toFixed(2) + '</b></td><td class="num">' + pct(v.within3x) + '</td></tr>';
    }).join('');
    var placebos = D.placebos.map(function (p) {
      return '<tr><td>' + esc(p.label) + '</td><td class="num">x' + p.medianFold.toFixed(2) + '</td><td>' + esc(p.verdict) + '</td></tr>';
    }).join('');
    var coef = D.coefficients.map(function (c) { return c.term + ' ' + c.value.toFixed(3); }).join(' &middot; ');
    return '<div class="panel"><h2>Value model — tested held-out, three ways</h2>' +
      '<div class="formula">log value = ' + coef + ' + shrunk category offset (median regression, L1)</div>' +
      '<table><tr><th>protocol</th><th class="num">n</th><th class="num">median error</th><th class="num">within 3x</th></tr>' + rows + '</table>' +
      '<p class="small">Trained on ' + D.accounting[7].count + ' live tokens with a traded market cap; identical folds judge the naive ' +
      'category-median ratio. Bands on every row: 50% x/' + D.band50.toFixed(1) + ', 80% x/' + D.band80.toFixed(1) + ' from CV residuals.</p>' +
      '<h2 style="margin-top:12px">Placebo terms — tested, dropped</h2>' +
      '<table><tr><th>variant</th><th class="num">CV error</th><th>verdict</th></tr>' + placebos + '</table></div>';
  }

  function oddsPanel() {
    var cal = D.odds.calibration.map(function (c) {
      return '<div><span class="small">' + c.bin + '</span><b>' + pct(c.observed) + '</b>' +
        '<span class="small">obs vs ' + pct(c.predicted) + ' pred<br>n=' + c.count + '</span></div>';
    }).join('');
    return '<div class="panel"><h2>Launch-odds model — calibrated, held-out</h2>' +
      '<div class="kv"><span>universe (exclusion rule applied)</span><b>' + D.odds.n + '</b>' +
      '<span>base rate records a token</span><b>' + pct(D.odds.baseRate) + '</b>' +
      '<span>AUC repeated 5-fold</span><b>' + D.odds.auc.toFixed(3) + '</b>' +
      '<span>Brier vs base-rate Brier</span><b>' + D.odds.brier.toFixed(3) + ' vs ' + D.odds.baseBrier.toFixed(3) + '</b></div>' +
      '<p class="small">Logistic on log TVL, growth, chains, age, category and chain dummies. It estimates the ' +
      'token-recorded rate for protocols that look like this — a launch-odds proxy, not a promise. ' +
      'Expected value = implied value x odds; the board ranks by it.</p>' +
      '<div class="cal">' + cal + '</div></div>';
  }

  function offsets() {
    var rows = D.categoryOffsets.slice(0, 10).map(function (o) {
      return '<tr><td>' + esc(o.category) + '</td><td class="num">x' + Math.exp(o.offset).toFixed(2) +
        '</td><td class="num">' + o.comps + '</td></tr>';
    }).join('');
    return '<div class="panel"><h2>Category offsets vs global size curve</h2>' +
      '<table><tr><th>category</th><th class="num">multiplier</th><th class="num">live comps</th></tr>' + rows + '</table>' +
      '<p class="small">Shrunk median residuals: a category with one comparable borrows most of the global curve, ' +
      'and its rows carry a thin-evidence flag.</p></div>';
  }

  function filtered() {
    var rows = D.rows.filter(function (r) {
      if (state.watchlistOnly && !r.watchlist) return false;
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (state.q && (r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().indexOf(state.q.toLowerCase()) < 0) return false;
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      if (key === 'rank') return a.rank - b.rank;
      return b[key] - a[key];
    });
    return rows;
  }

  function board() {
    var cats = ['all'].concat(Array.from(new Set(D.rows.map(function (r) { return r.category; }))).sort());
    var verdicts = ['all', 'FARM NOW', 'FARM SMALL', 'WATCH', 'SKIP FOR NOW'];
    var rows = filtered();
    var shown = rows.slice(0, state.limit);
    var body = shown.map(function (r) {
      var g = r.growth7d === null ? '—' : (r.growth7d >= 0 ? '+' : '') + r.growth7d.toFixed(1) + '%';
      return '<tr class="row' + (state.selected === r.slug ? ' sel' : '') + '" data-slug="' + esc(r.slug) + '">' +
        '<td class="rank">' + r.rank + '</td>' +
        '<td><span class="name">' + esc(r.name) + '</span>' + (r.watchlist ? ' <span class="tag t-wl">watchlist</span>' : '') +
        '<br><span class="cat">' + esc(r.category) + ' &middot; ' + esc(r.chains.join(', ')) + '</span>' +
        (r.flags.length ? '<br><span class="flag">' + esc(r.flags[0]) + '</span>' : '') + '</td>' +
        '<td class="num">' + money(r.tvl) + '<br><span class="' + (r.growth7d >= 0 ? 'pos' : 'neg') + '">' + g + '</span></td>' +
        '<td class="num">' + money(r.valueUsd) + '<br><span class="cat">x/' + r.band50.toFixed(1) + ' band</span></td>' +
        '<td class="num">' + pct(r.odds) + '<div class="bar"><i style="width:' + Math.round(r.odds * 100) + '%"></i></div></td>' +
        '<td class="num"><b>' + money(r.expectedUsd) + '</b></td>' +
        '<td>' + verdictTag(r.verdict) + '<br><span class="cat">$' + r.monthlyCost.toFixed(0) + '/mo &middot; ' + r.minutesPerWeek + ' min/wk</span></td></tr>';
    }).join('');
    return '<div class="panel"><h2>Board — ' + rows.length + ' of ' + D.rows.length + ' pre-token protocols, ranked by expected value</h2>' +
      '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search name, slug, category" value="' + esc(state.q) + '">' +
      '<select id="cat">' + cats.map(function (c) { return '<option' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<select id="ver">' + verdicts.map(function (v) { return '<option' + (state.verdict === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select>' +
      '<label class="small"><input type="checkbox" id="wl"' + (state.watchlistOnly ? ' checked' : '') + '> watchlist only</label>' +
      '<button class="ghost" id="csv">Download CSV</button>' +
      '<span class="small">click a row for detail &middot; click a header to sort</span></div>' +
      '<table><tr><th data-sort="rank">#</th><th>protocol</th><th class="num" data-sort="tvl">TVL / 7d</th>' +
      '<th class="num" data-sort="valueUsd">implied value</th><th class="num" data-sort="odds">odds</th>' +
      '<th class="num" data-sort="expectedUsd">expected value</th><th>farm verdict</th></tr>' + body + '</table>' +
      (rows.length > state.limit ? '<p><button class="ghost" id="more">Show more (' + (rows.length - state.limit) + ' hidden)</button></p>' : '') +
      '</div>';
  }

  function detail() {
    var r = D.rows.find(function (x) { return x.slug === state.selected; }) || D.rows[0];
    var comps = r.comparables.length
      ? r.comparables.map(function (c) {
          return '<tr><td>' + esc(c.name) + '</td><td class="num">' + money(c.tvl) + '</td><td class="num">' + c.ratio.toFixed(2) + 'x TVL</td></tr>';
        }).join('')
      : '<tr><td colspan="3">No live comparable in category — global curve only.</td></tr>';
    var sens = r.sensitivities.map(function (s) {
      return '<span>' + esc(s.label) + '</span><b>' + esc(s.effect) + '</b>';
    }).join('');
    return '<div class="panel"><h2>Detail — #' + r.rank + ' ' + esc(r.name) + '</h2>' +
      '<div class="kv">' +
      '<span>category / chains</span><b>' + esc(r.category) + ' / ' + esc(r.chains.join(', ')) + '</b>' +
      '<span>TVL (7d growth)</span><b>' + money(r.tvl) + ' (' + (r.growth7d === null ? '—' : r.growth7d.toFixed(1) + '%') + ')</b>' +
      '<span>implied value (50% / 80% band)</span><b>' + money(r.valueUsd) + ' (x/' + r.band50.toFixed(1) + ' / x/' + r.band80.toFixed(1) + ')</b>' +
      '<span>launch-odds proxy</span><b>' + pct(r.odds) + '</b>' +
      '<span>expected value = value x odds</span><b>' + money(r.expectedUsd) + '</b>' +
      '<span>farm verdict / cost</span><b>' + r.verdict + ' / $' + r.monthlyCost.toFixed(2) + ' per month, ' + r.minutesPerWeek + ' min/week</b>' +
      '<span>tracked since</span><b>' + esc(r.listedAt || 'not in snapshot') + '</b></div>' +
      (r.flags.length ? '<p class="flag">Flags: ' + esc(r.flags.join(' · ')) + '</p>' : '<p class="small">No structural flags on this row.</p>') +
      '<h2 style="margin-top:10px">Nearest live comparables (' + r.categoryComps + ' in category)</h2>' +
      '<table><tr><th>comparable</th><th class="num">TVL</th><th class="num">mcap/TVL</th></tr>' + comps + '</table>' +
      '<h2 style="margin-top:10px">What moves the value</h2><div class="kv">' + sens + '</div>' +
      '<h2 style="margin-top:10px">Farm plan — costed, this protocol only</h2>' +
      '<ol class="steps">' + r.farmSteps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
  }

  function render() {
    app.innerHTML = header() +
      '<div class="grid"><div>' + board() + '</div><div>' + detail() + '</div></div>' +
      '<div class="grid"><div>' + validation() + '</div><div>' + oddsPanel() + funnel() + offsets() + '</div></div>' +
      '<p class="small">Method in one line: median regression on log market cap (size, growth, chains) with shrunk ' +
      'category offsets, times a calibrated logistic launch-odds proxy; every number on this page is computed by the ' +
      'program from the sealed snapshot, and the same folds that judge the model judge the naive baseline.</p>';
    app.setAttribute('aria-busy', 'false');
    bind();
  }

  function bind() {
    var q = document.getElementById('q');
    q.addEventListener('input', function () { state.q = q.value; state.limit = 30; render(); var nq = document.getElementById('q'); nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); });
    document.getElementById('cat').addEventListener('change', function (e) { state.category = e.target.value; render(); });
    document.getElementById('ver').addEventListener('change', function (e) { state.verdict = e.target.value; render(); });
    document.getElementById('wl').addEventListener('change', function (e) { state.watchlistOnly = e.target.checked; render(); });
    var more = document.getElementById('more');
    if (more) more.addEventListener('click', function () { state.limit += 60; render(); });
    document.getElementById('csv').addEventListener('click', downloadCsv);
    app.querySelectorAll('tr.row').forEach(function (tr) {
      tr.addEventListener('click', function () { state.selected = tr.getAttribute('data-slug'); render(); });
    });
    app.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.addEventListener('click', function () { state.sort = th.getAttribute('data-sort'); render(); });
    });
  }

  function downloadCsv() {
    var head = 'rank,slug,name,category,tvl_usd,growth_7d,implied_value_usd,odds,expected_value_usd,verdict,monthly_cost_usd,minutes_per_week,watchlist';
    var lines = D.rows.map(function (r) {
      return [r.rank, r.slug, '"' + r.name.replace(/"/g, '""') + '"', '"' + r.category + '"', r.tvl,
        r.growth7d === null ? '' : r.growth7d, r.valueUsd, r.odds, r.expectedUsd, r.verdict,
        r.monthlyCost, r.minutesPerWeek, r.watchlist].join(',');
    });
    var blob = new Blob([[head].concat(lines).join('\n')], { type: 'text/csv' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'token-radar-v5.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // Screenshot states: #detail=<slug> selects a row, #filter=<category> filters.
  var hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('detail')) state.selected = hash.get('detail');
  if (hash.get('filter')) state.category = hash.get('filter');
  render();
})();
