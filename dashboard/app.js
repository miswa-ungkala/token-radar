// Token Radar v4 dashboard. Renders window.RADAR (written by main.ts from the
// sealed snapshot): evidence funnel, validation metrics, category offsets,
// the ranked board with filters and sorting, and a per-protocol detail view
// with comparables, risk flags and the costed farm plan.
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function money(n) {
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M';
  if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
  return '$' + Math.round(n);
}
const pct = (n) => (n === null ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%');
const age = (y) => (y === null ? '—' : y < 1 ? Math.max(1, Math.round(y * 12)) + ' mo' : y.toFixed(1) + ' yr');

// ------------------------------------------------------------- masthead
$('asof').innerHTML =
  'snapshot as of<strong>' + esc(R.asOf) + '</strong>sealed DefiLlama fetch';
const f = R.funnel;
$('evidence').innerHTML = [
  [f.scanned, 'protocols scanned'],
  [f.noTokenRecorded, 'record no token'],
  [f.excludedProducts, 'wrapped / staked / bridged / versioned excluded'],
  [f.ranked, 'pre-token ranked'],
  [f.watchlistCovered + '/' + f.watchlistTotal, 'watchlist covered'],
  [f.liveTokens, 'live tokens separated out'],
].map(([v, k], i) =>
  '<span class="chip' + (i === 3 || i === 4 ? ' good' : '') + '"><strong>' + v + '</strong>' + k + '</span>',
).join('');

// ------------------------------------------------------- validation panel
const v = R.validation;
$('validation').innerHTML = [
  ['×' + v.medianErrorX.toFixed(1), 'LOO median error, n=' + v.n + ' live tokens', ''],
  [v.within3x.toFixed(0) + '%', 'predicted within 3× of actual mcap', ''],
  ['×' + v.naiveMedianErrorX.toFixed(1), 'naive category-median, same test', ' naive'],
  [v.within2x.toFixed(0) + '%', 'within 2×', ''],
  [v.within5x.toFixed(0) + '%', 'within 5×', ''],
  ['×/÷' + v.band50X.toFixed(1), '50% band on every value', ''],
].map(([val, k, cls]) =>
  '<div class="metric' + cls + '"><span class="v">' + val + '</span><span class="k">' + k + '</span></div>',
).join('');

$('cat-table').querySelector('tbody').innerHTML = R.model.categoryTable.map((c) =>
  '<tr><td>' + esc(c.category) + '</td><td>' + c.boardCount + '</td><td>' + c.comps +
  '</td><td>×' + c.offsetX.toFixed(2) + '</td></tr>',
).join('');

// ---------------------------------------------------------------- filters
$('formula').textContent =
  'log(implied) = ' + R.model.intercept.toFixed(2) + ' + ' + R.model.slope.toFixed(2) +
  ' · log(TVL) + category offset + log(growth factor)';

const categories = [...new Set(R.rows.map((r) => r.category ?? '(uncategorised)'))].sort();
const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
$('f-category').innerHTML = '<option value="">All categories</option>' +
  categories.map((c) => '<option>' + esc(c) + '</option>').join('');
$('f-chain').innerHTML = '<option value="">All chains</option>' +
  chains.map((c) => '<option>' + esc(c) + '</option>').join('');

const state = { sortKey: 'rank', sortDir: 1, selected: R.rows[0]?.slug };

function visibleRows() {
  const q = $('f-search').value.trim().toLowerCase();
  const cat = $('f-category').value;
  const chain = $('f-chain').value;
  const tier = $('f-tier').value;
  const watchOnly = $('f-watchlist').checked;
  const rows = R.rows.filter((r) =>
    (!q || r.name.toLowerCase().includes(q)) &&
    (!cat || (r.category ?? '(uncategorised)') === cat) &&
    (!chain || r.chains.includes(chain)) &&
    (!tier || r.tier === tier) &&
    (!watchOnly || r.watchlist));
  const k = state.sortKey;
  rows.sort((a, b) => {
    const x = a[k]; const y = b[k];
    const cmp = typeof x === 'string' ? x.localeCompare(y) : (x ?? -Infinity) - (y ?? -Infinity);
    return cmp * state.sortDir || a.rank - b.rank;
  });
  return rows;
}

// ------------------------------------------------------------------ board
function renderBoard() {
  const rows = visibleRows();
  $('count').textContent = rows.length + ' of ' + R.rows.length + ' shown';
  $('board').querySelector('tbody').innerHTML = rows.map((r) => {
    const chg = r.change7d === null ? '' : r.change7d >= 0 ? 'up' : 'down';
    return '<tr data-slug="' + esc(r.slug) + '"' + (r.slug === state.selected ? ' class="selected"' : '') + '>' +
      '<td class="rank">' + r.rank + '</td>' +
      '<td class="name">' + esc(r.name) +
        (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '<span class="badge tier">' + esc(r.tier) + '</span>') +
        '<span class="sub">' + esc(r.chains.slice(0, 3).join(' · ')) +
        (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</span></td>' +
      '<td>' + esc(r.category ?? '—') + '</td>' +
      '<td class="num">' + money(r.tvlUsd) + '</td>' +
      '<td class="num ' + chg + '">' + pct(r.change7d) + '</td>' +
      '<td class="num">' + age(r.ageYears) + '</td>' +
      '<td class="num implied">' + money(r.impliedUsd) + '</td>' +
      '<td class="num band">' + money(r.band50Low) + '–' + money(r.band50High) + '</td>' +
      '<td>' + r.flags.map((fl) => '<span class="flag">' + esc(fl.label) + '</span>').join('') + '</td></tr>';
  }).join('');
  $('board-note').textContent =
    'Ranked by implied value from the model above. Click a row for comparables, risk flags ' +
    'and its costed farm plan. Bands are the backtest-measured 50% interval, not decoration.';
  for (const tr of $('board').querySelectorAll('tbody tr')) {
    tr.addEventListener('click', () => select(tr.dataset.slug, true));
  }
}

// ----------------------------------------------------------------- detail
function renderDetail(r) {
  if (!r) { $('detail').innerHTML = '<p>Select a protocol.</p>'; return; }
  const comps = r.comparables.map((c) =>
    '<tr><td>' + esc(c.name) + '</td><td>' + money(c.tvlUsd) + '</td><td>' + money(c.mcapUsd) +
    '</td><td>' + c.ratio.toFixed(2) + '</td></tr>').join('');
  $('detail').innerHTML =
    '<p class="d-name">#' + r.rank + ' ' + esc(r.name) +
      (r.watchlist ? '<span class="badge">WATCHLIST</span>' : '') + '</p>' +
    '<p class="d-meta">' + esc(r.category ?? 'Uncategorised') + ' · ' + esc(r.chains.join(', ')) +
      ' · tier: ' + esc(r.tier) + '</p>' +
    '<div class="d-value">' + money(r.impliedUsd) + '</div>' +
    '<div class="d-bands">50% band ' + money(r.band50Low) + '–' + money(r.band50High) +
      ' · 80% band ' + money(r.band80Low) + '–' + money(r.band80High) + '</div>' +
    '<dl class="kv">' +
      '<dt>TVL</dt><dd>' + money(r.tvlUsd) + '</dd>' +
      '<dt>TVL change, 7 days</dt><dd>' + pct(r.change7d) + '</dd>' +
      '<dt>Tracked for</dt><dd>' + age(r.ageYears) + '</dd>' +
      '<dt>Growth factor applied</dt><dd>×' + r.growthFactor.toFixed(2) + '</dd>' +
      '<dt>Category offset (' + r.categoryComps + ' live comps)</dt><dd>×' + r.categoryOffsetX.toFixed(2) + '</dd>' +
    '</dl>' +
    '<h3>Live comparables</h3>' +
    '<table class="comp-table"><thead><tr><th>Protocol</th><th>TVL</th><th>Market cap</th><th>mcap/TVL</th></tr></thead>' +
    '<tbody>' + comps + '</tbody></table>' +
    (r.flags.length
      ? '<h3>Risk flags</h3>' + r.flags.map((fl) =>
          '<p class="flag-detail"><strong>' + esc(fl.label) + '.</strong> ' + esc(fl.detail) + '</p>').join('')
      : '<h3>Risk flags</h3><p class="flag-detail">None from the snapshot figures.</p>') +
    '<h3>Farm plan — ' + r.farm.weeks + ' weeks, costed</h3>' +
    '<ol class="farm">' + r.farm.steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol>' +
    '<div class="farm-totals">' +
      '<span class="chip"><strong>' + money(r.farm.capitalUsd) + '</strong>position</span>' +
      '<span class="chip"><strong>' + money(r.farm.estCostUsd) + '</strong>est. bridge+gas+fees</span>' +
      '<span class="chip"><strong>' + r.farm.minutesPerWeek + ' min</strong>per week</span>' +
    '</div>';
}

function select(slug, scroll) {
  state.selected = slug;
  renderBoard();
  renderDetail(R.rows.find((r) => r.slug === slug));
  if (scroll) $('detail').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ------------------------------------------------------------------ wiring
for (const id of ['f-search', 'f-category', 'f-chain', 'f-tier', 'f-watchlist']) {
  $(id).addEventListener('input', renderBoard);
}
for (const th of document.querySelectorAll('th[data-sort]')) {
  th.addEventListener('click', () => {
    const k = th.dataset.sort;
    if (state.sortKey === k) state.sortDir *= -1;
    else { state.sortKey = k; state.sortDir = k === 'name' || k === 'category' ? 1 : -1; }
    renderBoard();
  });
}

// Hash routing so a view can be linked (and screenshotted) directly:
// #detail=<slug> opens that protocol, #cat=<category> / #watchlist=1 filter.
function applyHash() {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('cat')) $('f-category').value = h.get('cat');
  if (h.get('chain')) $('f-chain').value = h.get('chain');
  if (h.get('tier')) $('f-tier').value = h.get('tier');
  if (h.get('watchlist')) $('f-watchlist').checked = true;
  const slug = h.get('detail');
  if (slug && R.rows.some((r) => r.slug === slug)) {
    document.body.classList.add('detail-mode');
    select(slug, false);
    return;
  }
  const vis = visibleRows();
  if (vis.length && !vis.some((r) => r.slug === state.selected)) state.selected = vis[0].slug;
  renderBoard();
  renderDetail(R.rows.find((r) => r.slug === state.selected));
}
window.addEventListener('hashchange', applyHash);

$('source-line').textContent = 'Data: ' + R.source + ' · watchlist floor ' + money(R.floorUsd) + ' TVL.';
applyHash();
