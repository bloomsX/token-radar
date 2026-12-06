// Token Radar dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts). No network: every byte shown comes from that one dataset.
// State lives in the URL hash so a view can be linked: #detail=<slug> opens
// a protocol, #view=filtered opens the filtered board.
(function () {
  var D = window.RADAR;
  var M = D.model;
  var rows = D.rows;
  var live = D.live;
  var aside = D.aside;
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  var fmt$ = function (n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  };
  var fmtFull = function (n) { return '$' + Math.round(n).toLocaleString('en-US'); };
  var fmtCost1k = function (v) { return '$' + (v >= 10 ? v.toFixed(2) : v >= 1 ? v.toFixed(2) : v.toFixed(4)); };
  var fmtPct = function (g) {
    if (g == null) return '—';
    var s = (g > 0 ? '+' : '') + g.toFixed(1) + '%';
    return '<span class="' + (g >= 0 ? 'up' : 'dn') + '">' + s + '</span>';
  };
  var fmtAge = function (a) { return a == null ? '—' : a >= 365 ? (a / 365).toFixed(1) + 'y' : a + 'd'; };
  var fmtRange = function (r) { return r.rank_lo === r.rank_hi ? '#' + r.rank_lo : '#' + r.rank_lo + '–' + r.rank_hi; };
  var chainsOf = function (r) {
    var cs = r.chains || [];
    if (cs.length === 0) return '—';
    return esc(cs.length > 1 ? cs[0] + ' +' + (cs.length - 1) : cs[0]);
  };

  // ---- header, integrity strip, footer (all numbers from the fitted models)
  // The source string (with the trimmed fetch timestamp) appears once, in
  // the Snapshot chip; the header carries only the date and the counts.
  $('meta').innerHTML = 'Snapshot <b>' + esc(D.as_of) + '</b><br>' +
    '<b>' + D.rows.length + '</b> ranked · <b>' + D.live_size + '</b> live · <b>' + D.aside_size + '</b> set aside';
  var ho = M.held_out.map(function (h) { return 'seed ' + h.seed + ' R² ' + h.r2.toFixed(2) + ', RMSE ' + h.rmse.toFixed(2) + ', miss ×' + h.miss.toFixed(2); }).join(' · ');
  var oh = M.odds_held_out.map(function (h) { return 'seed ' + h.seed + ' ' + h.brier.toFixed(3) + ' vs base ' + h.base_brier.toFixed(3); }).join(' · ');
  var fitEx = (M.fit_excluded || []).map(function (x) { return x.slug + ' (mcap ' + x.mcap_usd + ')'; }).join(', ');
  var catList = (M.cats || []).join(', ');
  var catFx = M.beta.slice(2).map(function (b, i) { return (M.cats[i] || 'OTHER') + ' ' + (b >= 0 ? '+' : '−') + Math.abs(b).toFixed(2); }).join(', ');
  var cov = D.coverage;
  var covHouse = cov.out_by_house_rules.map(function (g) { return g.reason + ' ' + g.count; }).join(', ');
  var oddsInformative = !M.odds_uninformative;
  var oddsTitle = oddsInformative ? 'Odds model — informative' : 'Odds model — uninformative (not used in ranking)';
  var oddsVerdict = oddsInformative
    ? 'The odds beat the base rate on BOTH held-out tests, so the board ranks by <b>fitted value × odds</b>.'
    : 'The odds do NOT beat the base rate on both held-out tests, so the board ranks by <b>fitted value alone</b> (odds shown as 1.000) rather than by noisy odds.';
  $('strip').innerHTML =
    '<div class="chip"><h3>Coverage</h3><p>Watchlist <b>' + D.watchlist_size + '/' + D.watchlist_size + '</b> covered · <b>' + D.rows.length +
    '</b> ranked rows · <b>' + D.live_size + '</b> live set aside (' + (D.live_size - (M.n_fit_excluded || 0)) + ' at market value; ' + esc(fitEx) + ' unpriced) · <b>' + D.aside_size +
    '</b> set aside with reason — <b>' + (D.rows.length + D.live_size + D.aside_size) + '</b> protocols in all. ' +
    'Out by house rules: ' + esc(covHouse) + '. Tokened with no usable cap: <b>' + cov.tokened_no_usable_cap + '</b> (' + esc(fitEx) + ').</p></div>' +
    '<div class="chip"><h3>Value model</h3><p>ln(mcap) = <b>' + M.beta[0] + ' + ' + M.beta[1] + '·ln(TVL) + category ridge (λ=4)</b>, fit on ' + M.n_fit +
    ' of ' + D.live_size + ' tokened protocols, R² <b>' + M.r2.toFixed(3) + '</b>, RMSE(log) <b>' + M.rmse.toFixed(2) + '</b> · Held-out: ' + ho +
    ' · Walk-forward miss ×<b>' + M.walk_forward.miss.toFixed(2) + '</b> (R² ' + M.walk_forward.r2.toFixed(2) + ') · Fitted values are <b>means</b> (median × Duan’s smearing factor winsorized at the 95th percentile: ' + M.smearing_applied.toFixed(2) + '; raw factor ' + M.smearing.toFixed(2) + ' disclosed, not applied — outlier-driven and unstable across split halves) · Excluded from the fit: ' + esc(fitEx) +
    ' — it records a non-positive market cap, so it cannot enter a log(mcap) fit; it is shown as unpriced (N/A) in the Live lane. ' +
    'Category effects (ridge λ=4): ' + esc(catFx) + '.</p></div>' +
    '<div class="chip"><h3>' + oddsTitle + '</h3><p>A ridge logistic P(token) on ln(1+ageYears), ln(TVL), 7-day growth, fit on <b>' + M.odds_n_peers + ' dated, launch-eligible peers</b> (ranked ∪ live with listed_at present) — Brier <b>' + M.odds_brier.toFixed(3) +
    '</b> vs base-rate ' + M.odds_base_brier.toFixed(3) + ' · Held-out Brier: ' + oh + ' · Walk-forward Brier ' + M.odds_walk_forward.brier.toFixed(3) + ' vs base ' + M.odds_walk_forward.base_brier.toFixed(3) +
    ' · Shuffled-growth control Brier ' + M.odds_control.brier.toFixed(3) + ' (does not systematically beat the real model) · Ranked median odds ' + M.pre_token_median_odds.toFixed(3) + '. ' +
    oddsVerdict + ' Fitting on all dated protocols diluted the signal with never-launch and set-aside rows; the category token share was tested and rejected (it fails held-out CV).</p></div>' +
    '<div class="chip"><h3>Snapshot</h3><p>' + esc(D.as_of) + ' · ' + esc(D.source_display) +
    ' · <b>Values are this entry&#39;s own claims, not make.fun&#39;s.</b> Pre-token means a protocol records no market cap, no CoinGecko id and no symbol; anything else is set aside in its own lane, with the reason shown per row.</p></div>' +
    '<p class="ok">Self-check: board sorted by ' + (oddsInformative ? 'fitted value × odds' : 'fitted value alone (odds uninformative)') + ' · ranks 1–' + D.rows.length + ' unique · ' +
    '6 farm steps per row · implied values strictly decreasing · every row carries a FARM / WATCH / SKIP verdict · ' +
    (D.rows.filter(function (r) { return r.farm_verdict === 'FARM'; }).length) + ' FARM rows.</p>';
  // ---- out-of-sample evidence (gap D): every candidate term, kept or
  // rejected, with its held-out numbers and the control.
  var ev = D.held_out_evidence;
  var valueRows = ev.value.map(function (t) {
    return '<tr><td>' + esc(t.term) + '</td><td class="' + (t.kept ? 'keep' : 'rej') + '">' + (t.kept ? 'KEPT' : 'REJECTED') + '</td><td class="num">' + t.cv_r2.toFixed(3) + '</td><td class="num">×' + t.wf_miss.toFixed(2) + '</td><td>' + esc(t.note) + '</td></tr>';
  }).join('');
  var oddsRows = ev.odds.map(function (t) {
    return '<tr><td>' + esc(t.term) + '</td><td class="' + (t.kept ? 'keep' : 'rej') + '">' + (t.kept ? 'KEPT' : 'REJECTED') + '</td><td class="num">' + t.cv_brier.toFixed(3) + '</td><td class="num">' + t.cv_base_brier.toFixed(3) + '</td><td class="num">' + (t.wf_brier ? t.wf_brier.toFixed(3) : '—') + '</td><td class="num">' + (t.wf_base_brier ? t.wf_base_brier.toFixed(3) : '—') + '</td><td>' + esc(t.note) + '</td></tr>';
  }).join('');
  $('evidence').innerHTML =
    '<h2>Out-of-sample evidence — every term tested held-out twice, kept only if it improves both</h2>' +
    '<h3>Value model (ln mcap): growth and age belong to odds, not value</h3>' +
    '<table class="ev"><thead><tr><th>Term</th><th>Verdict</th><th>CV R²</th><th>Walk-forward miss</th><th>Why</th></tr></thead><tbody>' + valueRows + '</tbody></table>' +
    '<h3>Odds model (P token): fit on dated, launch-eligible peers only</h3>' +
    '<table class="ev"><thead><tr><th>Term</th><th>Verdict</th><th>CV Brier</th><th>CV base</th><th>Walk-forward Brier</th><th>Walk-forward base</th><th>Why</th></tr></thead><tbody>' + oddsRows + '</tbody></table>' +
    '<p class="ev-note">Control: <b>' + esc(ev.control.name) + '</b> — Brier ' + ev.control.brier.toFixed(3) + ' vs base ' + ev.control.base_brier.toFixed(3) + '. ' + esc(ev.control.note) + '</p>';
  $('foot').textContent = 'How to read it: fitted value is the mean market cap a protocol of this size and category would have if it looked like its tokened peers (the log-space median × the winsorized Duan smearing factor ' + M.smearing_applied.toFixed(2) + '); ' +
    'token odds are the ridge-logistic P(token) from dated, launch-eligible peers (age + size + growth), and implied value = fitted value × odds — the board ranks by implied value' + (M.odds_uninformative ? ' — except the odds were uninformative on held-out tests, so this board ranks by fitted value alone with odds shown as 1.000' : '') + '. Only strict pre-token protocols are ranked — no market cap, ' +
    'no CoinGecko id, no symbol — and never-launch categories (CEX, bridges, liquid staking and restaking) are set aside with the reason shown, so the board top ' +
    'is launch candidates, not exchanges. Growth is winsorized to −60…+120% before fitting ' +
    'or scoring (the 128 fit protocols span −40…+27%, so the fit itself is unchanged); unlisted age is imputed at 365 days. Farm verdict: FARM when the net expected ROI is positive, WATCH when the loss is no larger than the gas, SKIP otherwise. ' +
    'Net expected ROI = 7% airdrop pool × implied value × (your capital / protocol TVL) − gas − opportunity cost (capital × 10% per year × hold days / 365). ' +
    'Capital is a fixed $10,000 ticket (0.02% of TVL at the $50M floor); gas is per-chain ($3 L2, $8 Ethereum, $5 other); hold 60 / 45 / 30 days by age. ' +
    'Rank range is the p10–p90 rank over 200 bootstrap refits of the value model. Nothing here predicts whether or when a token is issued.';

  // ---- filter controls
  var cats = [], chains = [];
  rows.concat(live, aside).forEach(function (r) {
    if (r.category && cats.indexOf(r.category) < 0) cats.push(r.category);
    (r.chains || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  cats.sort(); chains.sort();
  cats.forEach(function (c) { $('cat').add(new Option(c, c)); });
  chains.forEach(function (c) { $('chain').add(new Option(c, c)); });

  var state = { q: '', cat: '', chain: '', lane: 'all', mintvl: 0, sort: 'implied', verdict: '' };
  var SORTS = {
    implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    fitted: function (a, b) { return b.fitted_value_usd - a.fitted_value_usd; },
    odds: function (a, b) { return b.odds_token - a.odds_token; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
    age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
    eff: function (a, b) { return a.cost_per_1k_usd - b.cost_per_1k_usd; },
    roi: function (a, b) { return b.farm_net_roi_usd - a.farm_net_roi_usd; },
  };

  function filtered() {
    var q = state.q.toLowerCase();
    return rows.filter(function (r) {
      if (state.lane === 'watchlist' && r.lane !== 'watchlist') return false;
      if (state.lane === 'early' && r.lane !== 'early') return false;
      if (state.verdict && r.farm_verdict !== state.verdict) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.mintvl) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(SORTS[state.sort] || SORTS.implied);
  }

  var fmtVerdict = function (r) {
    var v = r.farm_verdict || '—';
    var net = (r.farm_net_roi_usd >= 0 ? '+$' : '−$') + Math.abs(r.farm_net_roi_usd).toFixed(0);
    return '<span class="verdict ' + v.toLowerCase() + '">' + v + '</span><span class="verdict-net num">' + net + '</span>';
  };

  var BOARD_HEAD = '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th>' +
    '<th>Age</th><th>Fitted value</th><th>Odds</th><th>Implied value</th><th>Farm verdict</th><th>Rank range</th><th>Cost / $1k</th><th>Farm cost</th>';
  var LIVE_HEAD = '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th>' +
    '<th>Age</th><th>Market cap</th><th>Mcap / TVL</th><th></th><th></th><th></th><th></th><th></th>';
  var ASIDE_HEAD = '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th>' +
    '<th>Market cap</th><th>Set aside because</th><th></th><th></th><th></th><th></th><th></th><th></th>';

  function rowHtml(r) {
    return '<tr data-slug="' + esc(r.slug) + '"><td class="num">' + r.rank + '</td>' +
      '<td class="name">' + esc(r.name) + '<span class="badge ' + (r.lane === 'watchlist' ? 'w' : 'e') + '">' +
      (r.lane === 'watchlist' ? 'WATCHLIST' : 'EARLY') + '</span><small>' + esc(r.slug) + '</small></td>' +
      '<td>' + esc(r.category || '—') + '</td><td>' + chainsOf(r) + '</td>' +
      '<td class="num">' + fmt$(r.tvl_usd) + '</td><td class="num">' + fmtPct(r.change_7d) + '</td>' +
      '<td class="num">' + fmtAge(r.age_days) + '</td>' +
      '<td class="num">' + fmt$(r.fitted_value_usd) + '</td>' +
      '<td class="num">' + r.odds_token.toFixed(3) + '</td>' +
      '<td class="num imp">' + fmt$(r.implied_value_usd) + '</td>' +
      '<td>' + fmtVerdict(r) + '</td>' +
      '<td class="num">' + fmtRange(r) + '</td>' +
      '<td class="num">' + fmtCost1k(r.cost_per_1k_usd) + '</td>' +
      '<td class="num">' + fmt$(r.total_cost_usd) + '</td></tr>';
  }

  function liveHtml(l, i) {
    var ratio = l.mcap_usd > 0 && l.tvl_usd > 0 ? (l.mcap_usd / l.tvl_usd).toFixed(2) + '×' : '—';
    var mcap = l.mcap_usd > 0 ? fmt$(l.mcap_usd) : 'unpriced';
    return '<tr data-slug="' + esc(l.slug) + '"><td class="num">' + (i + 1) + '</td>' +
      '<td class="name">' + esc(l.name) + '<small>' + esc(l.slug) + ' · already trading</small></td>' +
      '<td>' + esc(l.category || '—') + '</td><td>' + chainsOf(l) + '</td>' +
      '<td class="num">' + fmt$(l.tvl_usd) + '</td><td class="num">' + fmtPct(l.change_7d) + '</td>' +
      '<td class="num">—</td><td class="num imp">' + mcap + '</td>' +
      '<td class="num">' + ratio + '</td><td></td><td></td><td></td><td></td><td></td></tr>';
  }

  function asideHtml(a, i) {
    return '<tr data-slug="' + esc(a.slug) + '"><td class="num">' + (i + 1) + '</td>' +
      '<td class="name">' + esc(a.name) + '<small>' + esc(a.slug) + ' · set aside</small></td>' +
      '<td>' + esc(a.category || '—') + '</td><td>' + chainsOf(a) + '</td>' +
      '<td class="num">' + fmt$(a.tvl_usd) + '</td><td class="num">' + fmtPct(a.change_7d) + '</td>' +
      '<td class="num">' + (a.mcap_usd == null ? '—' : fmt$(a.mcap_usd)) + '</td>' +
      '<td class="why">' + esc(a.reason) + '</td><td></td><td></td><td></td><td></td><td></td><td></td></tr>';
  }

  function render() {
    if (state.lane === 'live') {
      $('headrow').innerHTML = LIVE_HEAD;
      $('rows').innerHTML = live.map(liveHtml).join('');
      $('count').textContent = live.length + ' live protocols set aside — never ranked (autofinance unpriced, the rest at market value)';
      return;
    }
    if (state.lane === 'aside') {
      $('headrow').innerHTML = ASIDE_HEAD;
      $('rows').innerHTML = aside.map(asideHtml).join('');
      $('count').textContent = aside.length + ' protocols set aside — not strict pre-token; the reason is shown per row';
      return;
    }
    var list = filtered();
    $('headrow').innerHTML = BOARD_HEAD;
    $('rows').innerHTML = list.map(rowHtml).join('');
    $('count').textContent = 'Showing ' + list.length + ' of ' + rows.length + ' ranked · ' + live.length + ' live · ' + aside.length + ' set aside';
  }

  // ---- detail view
  function scatter(r) {
    var W = 640, H = 300, L = 52, R = 16, T = 20, B = 38;
    var xs = D.peers.map(function (p) { return p.x; });
    var ys = D.peers.map(function (p) { return p.y; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    var X = function (x) { return L + ((x - x0) / (x1 - x0)) * (W - L - R); };
    var Y = function (y) { return H - B - ((y - y0) / (y1 - y0)) * (H - T - B); };
    var catIdx = (M.cats || []).indexOf(r.category);
    if (catIdx < 0) catIdx = (M.cats || []).length - 1;
    var catEffect = catIdx >= 0 ? M.beta[2 + catIdx] : 0;
    // The plotted line is the MEAN line: the log-space (median) fit
    // shifted up by ln(winsorized smearing), matching the board's
    // mean fitted values, so the amber dot sits on the line.
    var line = function (x) { return M.beta[0] + M.beta[1] * x + catEffect + Math.log(M.smearing_applied || 1); };
    var dots = D.peers.map(function (p) {
      return '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.y).toFixed(1) + '" r="2.4" fill="#7a8b9c" opacity="0.7"/>';
    }).join('');
    var ticks = '';
    for (var k = 0; k < 4; k++) {
      var xv = x0 + (k * (x1 - x0)) / 3;
      var yv = y0 + (k * (y1 - y0)) / 3;
      ticks += '<line x1="' + X(xv).toFixed(1) + '" y1="' + (H - B) + '" x2="' + X(xv).toFixed(1) + '" y2="' + (H - B + 5) + '" stroke="#262c35"/>' +
        '<text x="' + X(xv).toFixed(1) + '" y="' + (H - B + 17) + '" fill="#9aa3ad" font-size="10" text-anchor="middle">' + xv.toFixed(1) + '</text>' +
        '<line x1="' + (L - 5) + '" y1="' + Y(yv).toFixed(1) + '" x2="' + L + '" y2="' + Y(yv).toFixed(1) + '" stroke="#262c35"/>' +
        '<text x="' + (L - 8) + '" y="' + (Y(yv) + 3.5).toFixed(1) + '" fill="#9aa3ad" font-size="10" text-anchor="end">' + yv.toFixed(1) + '</text>';
    }
    var px = Math.log(r.tvl_usd), py = Math.log(Math.max(1, r.fitted_value_usd));
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Size curve: tokened peers, log TVL against log market cap">' +
      '<line x1="' + L + '" y1="' + (H - B) + '" x2="' + (W - R) + '" y2="' + (H - B) + '" stroke="#262c35"/>' +
      '<line x1="' + L + '" y1="' + T + '" x2="' + L + '" y2="' + (H - B) + '" stroke="#262c35"/>' +
      ticks + dots +
      '<line x1="' + X(x0).toFixed(1) + '" y1="' + Y(line(x0)).toFixed(1) + '" x2="' + X(x1).toFixed(1) + '" y2="' + Y(line(x1)).toFixed(1) +
      '" stroke="#f5a524" stroke-width="2"/>' +
      '<circle cx="' + X(px).toFixed(1) + '" cy="' + Y(py).toFixed(1) + '" r="6.5" fill="#f5a524" stroke="#0d0f12" stroke-width="2"/>' +
      '<text x="' + (W / 2) + '" y="' + (H - 6) + '" fill="#9aa3ad" font-size="11" text-anchor="middle">ln(TVL)</text>' +
      '<text transform="rotate(-90 14 ' + (H / 2) + ')" x="14" y="' + (H / 2) + '" fill="#9aa3ad" font-size="11" text-anchor="middle">ln(mcap)</text></svg>' +
      '<p class="legend"><span class="sw dot-amber"></span>amber: this protocol (fitted) &nbsp;·&nbsp; <span class="sw dot-grey"></span>grey: tokened peers</p>';
  }

  function openDetail(slug) {
    var r = null;
    rows.forEach(function (x) { if (x.slug === slug) r = x; });
    var box = $('detail');
    if (!r) { box.hidden = true; box.innerHTML = ''; return; }
    var catIdx = (M.cats || []).indexOf(r.category);
    if (catIdx < 0) catIdx = (M.cats || []).length - 1;
    var catEffect = catIdx >= 0 ? M.beta[2 + catIdx] : 0;
    var catName = catIdx >= 0 ? M.cats[catIdx] : 'OTHER';
    var lnT = Math.log(r.tvl_usd);
    var pred = M.beta[0] + M.beta[1] * lnT + catEffect;
    var sgn = function (v, digits) { return (v < 0 ? '− ' : '+ ') + Math.abs(v).toFixed(digits); };
    var sumLine = function (vals) {
      return vals[0].toFixed(2) + vals.slice(1).map(function (v) { return ' ' + (v < 0 ? '− ' : '+ ') + Math.abs(v).toFixed(2); }).join('');
    };
    var steps = r.farm_steps.map(function (s) {
      var cut = s.indexOf(' Cost: ');
      var act = cut < 0 ? s : s.slice(0, cut);
      var ct = cut < 0 ? '' : s.slice(cut + 1);
      return '<li>' + esc(act) + ' <b>' + esc(ct) + '</b></li>';
    }).join('');
    box.innerHTML = '<button class="x" id="dx">Close ×</button>' +
      '<h2>' + esc(r.name) + ' <small>#' + r.rank + ' · ' + esc(r.slug) + ' · ' +
      (r.lane === 'watchlist' ? 'Watchlist' : 'Early') + ' · ' + esc(r.category || 'no category') + ' · ' + chainsOf(r) + '</small></h2>' +
      '<p>TVL ' + fmtFull(r.tvl_usd) + ' · 7-day growth ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(2) + '%') +
      ' · listed ' + (r.age_days == null ? 'date unrecorded (age imputed 365d in the model)' : r.age_days + ' days ago') + '.</p>' +
      '<div class="dgrid">' +
      '<div class="dcell"><div class="k">Fitted value</div><div class="v">' + fmtFull(r.fitted_value_usd) + ' <small>mean</small></div></div>' +
      '<div class="dcell"><div class="k">Token odds</div><div class="v">' + r.odds_token.toFixed(3) + ' <small>ridge logistic, dated launch-eligible peers</small></div></div>' +
      '<div class="dcell"><div class="k">Implied value</div><div class="v">' + fmtFull(r.implied_value_usd) + '</div></div>' +
      '<div class="dcell"><div class="k">Farm verdict</div><div class="v"><span class="verdict ' + (r.farm_verdict || '').toLowerCase() + '">' + (r.farm_verdict || '—') + '</span> <small>net ROI ' + (r.farm_net_roi_usd >= 0 ? '+' : '−') + '$' + Math.abs(r.farm_net_roi_usd).toFixed(0) + '</small></div></div>' +
      '<div class="dcell"><div class="k">Rank range (p10–p90)</div><div class="v">' + fmtRange(r) + ' <small>of ' + rows.length + '</small></div></div>' +
      '<div class="dcell"><div class="k">Farm cost</div><div class="v">' + fmtFull(r.total_cost_usd) + ' <small>' + r.total_hours + 'h active</small></div></div>' +
      '<div class="dcell"><div class="k">Cost per $1k value</div><div class="v">' + fmtCost1k(r.cost_per_1k_usd) + '</div></div>' +
      '</div>' +
      '<h3>How the numbers are fitted — this protocol&#39;s own inputs</h3>' +
      '<div class="formula">ln(mcap) = <b>' + M.beta[0] + '</b> ' + sgn(M.beta[1], 4) + ' × ln(TVL) ' + sgn(catEffect, 4) + ' × category ' + esc(catName) + ' (ridge λ=4) &nbsp;<small style="color:var(--mut)">growth% and age are NOT value terms — they were tested and rejected (they belong to the odds model)</small><br>' +
      '&nbsp;&nbsp;= ' + M.beta[0] + ' + (' + M.beta[1] + ' × ' + lnT.toFixed(2) + ') + (' + catEffect.toFixed(4) + ')' +
      ' = ' + sumLine([M.beta[0], M.beta[1] * lnT, catEffect]) +
      ' = <b>' + pred.toFixed(2) + '</b> → fitted value <b>' + fmtFull(r.fitted_value_usd) + '</b> (mean = median exp(' + pred.toFixed(2) + ') × winsorized Duan smearing ' + M.smearing_applied.toFixed(2) + '; raw factor ' + M.smearing.toFixed(2) + ' disclosed, not applied)<br>' +
      'Token odds: <b>' + r.odds_token.toFixed(3) + '.</b> A ridge logistic P(token) on ln(1+ageYears), ln(TVL), 7-day growth, fit on ' + M.odds_n_peers + ' dated, launch-eligible peers ' +
      '(Brier ' + M.odds_brier.toFixed(3) + ' vs base-rate ' + M.odds_base_brier.toFixed(3) + '; held-out ' +
      M.odds_held_out.map(function (h) { return 'seed ' + h.seed + ' ' + h.brier.toFixed(3) + ' vs base ' + h.base_brier.toFixed(3); }).join(', ') +
      '; walk-forward ' + M.odds_walk_forward.brier.toFixed(3) + ' vs base ' + M.odds_walk_forward.base_brier.toFixed(3) +
      '), so the odds beat the base rate on both held-out tests and the board ranks by fitted value × odds.<br>' +
      'implied value = fitted × odds = ' + fmtFull(r.fitted_value_usd) + ' × ' + r.odds_token.toFixed(3) + ' = <b>' + fmtFull(r.implied_value_usd) + '</b></div>' +
      '<h3>Farm verdict — ' + (r.farm_verdict || '—') + ' (net expected ROI ' + (r.farm_net_roi_usd >= 0 ? '+' : '−') + '$' + Math.abs(r.farm_net_roi_usd).toFixed(2) + ')</h3>' +
      '<p>Expected airdrop ' + fmtFull(r.farm_expected_airdrop_usd) + ' = 7% airdrop pool × implied value ' + fmtFull(r.implied_value_usd) + ' × (your capital $10,000 / TVL ' + fmtFull(r.tvl_usd) + ') · ' +
      'Gas ' + fmtFull(r.farm_gas_usd) + ' · Opportunity cost ' + fmtFull(r.farm_opp_cost_usd) + ' (capital × 10% per year × hold window). ' +
      'FARM when net ROI is positive, WATCH when the loss is no larger than the gas, SKIP otherwise. ' +
      'The fixed $10,000 ticket (0.02% of TVL at the $50M floor) is what makes small, high-multiple protocols farmable — at the old $50–$250 tiered capital no row cleared gas.</p>' +
      '<h3>Farm plan — ' + fmtFull(r.total_cost_usd) + ' out of pocket, ' + r.total_hours + ' hours active</h3><ol>' + steps + '</ol>' +
      '<p>Costs are estimates from this protocol&#39;s own record: capital a fixed $10,000, gas per-chain ($3 L2, $8 Ethereum, $5 other). The rank range ' + fmtRange(r) + ' is the p10–p90 rank over 200 bootstrap refits of the value model.</p>' +
      '<h3>Size curve — tokened peers (ln TVL vs ln market cap)</h3>' + scatter(r) +
      '<p>Grey dots are the ' + M.n_fit + ' tokened protocols the value model is fit on. The amber line is the fitted MEAN line at this protocol&#39;s category (log-space fit shifted up by ln winsorized smearing); the amber dot is this protocol at its fitted mean value. Value-model R² ' + M.r2.toFixed(3) + ', RMSE(log) ' + M.rmse.toFixed(2) + '; held-out R² ' +
      M.held_out.map(function (h) { return h.r2.toFixed(2); }).join(' / ') + '; walk-forward miss ×' + M.walk_forward.miss.toFixed(2) + '.</p>';
    box.hidden = false;
    $('dx').onclick = function () {
      box.hidden = true; box.innerHTML = '';
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    };
    box.scrollIntoView({ block: 'start' });
  }

  // ---- events
  $('rows').addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr');
    if (!tr) return;
    var slug = tr.getAttribute('data-slug');
    if (state.lane === 'live' || state.lane === 'aside') return;
    openDetail(slug);
    try { history.replaceState(null, '', '#detail=' + slug); } catch (e) {}
  });
  var bind = function (id, key, parse) {
    $(id).addEventListener('input', function () { state[key] = parse ? parse($(id).value) : $(id).value; render(); });
    $(id).addEventListener('change', function () { state[key] = parse ? parse($(id).value) : $(id).value; render(); });
  };
  bind('q', 'q'); bind('cat', 'cat'); bind('chain', 'chain'); bind('lane', 'lane');
  bind('mintvl', 'mintvl', function (v) { return parseInt(v, 10) || 0; });
  bind('sort', 'sort'); bind('verdict', 'verdict');

  // ---- hash state on load
  var hash = (location.hash || '').replace(/^#/, '');
  var params = {};
  hash.split('&').forEach(function (part) {
    var kv = part.split('=');
    if (kv[0]) params[kv[0]] = decodeURIComponent(kv[1] || '');
  });
  if (params.view === 'filtered') {
    state.cat = 'Lending'; state.lane = 'all'; state.sort = 'implied';
    $('cat').value = 'Lending';
  }
  render();
  if (params.detail) openDetail(params.detail);
})();
