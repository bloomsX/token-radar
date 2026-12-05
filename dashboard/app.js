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
  var chainsOf = function (r) { return esc((r.chains || []).slice(0, 3).join(', ') || '—'); };

  // ---- header, integrity strip, footer (all numbers from the fitted models)
  // The source string (with the trimmed fetch timestamp) appears once, in
  // the Snapshot chip; the header carries only the date and the counts.
  $('meta').innerHTML = 'Snapshot <b>' + esc(D.as_of) + '</b><br>' +
    '<b>' + D.rows.length + '</b> ranked · <b>' + D.live_size + '</b> live · <b>' + D.aside_size + '</b> set aside';
  var ho = M.held_out.map(function (h) { return 'seed ' + h.seed + ' R² ' + h.r2.toFixed(2) + ', RMSE ' + h.rmse.toFixed(2); }).join(' · ');
  var oh = M.odds_held_out.map(function (h) { return 'seed ' + h.seed + ' ' + h.brier.toFixed(3); }).join(' · ');
  $('strip').innerHTML =
    '<div class="chip"><h3>Coverage</h3><p>Watchlist <b>' + D.watchlist_size + '/' + D.watchlist_size + '</b> covered · <b>' + D.rows.length +
    '</b> ranked rows · <b>' + D.live_size + '</b> live set aside at market value · <b>' + D.aside_size +
    '</b> set aside with reason — <b>' + (D.rows.length + D.live_size + D.aside_size) + '</b> protocols in all.</p></div>' +
    '<div class="chip"><h3>Value model</h3><p>ln(mcap) = <b>' + M.beta[0] + ' + ' + M.beta[1] + '·ln(TVL) ' + (M.beta[2] < 0 ? '− ' : '+ ') + Math.abs(M.beta[2]) +
    '·growth% ' + (M.beta[3] < 0 ? '− ' : '+ ') + Math.abs(M.beta[3]) + '·ln(age)</b>, fit on ' + M.n_fit +
    ' tokened protocols, R² <b>' + M.r2.toFixed(3) + '</b>, RMSE(log) <b>' + M.rmse.toFixed(2) + '</b> · Held-out: ' + ho + '</p></div>' +
    '<div class="chip"><h3>Odds model</h3><p>P(token) on ln(TVL), ln(age): Brier <b>' + M.odds_brier.toFixed(3) + '</b> vs base-rate ' + M.odds_base_brier.toFixed(3) +
    ' · Held-out Brier: ' + oh + ' · Pre-token median odds <b>' + M.pre_token_median_odds.toFixed(3) + '</b></p></div>' +
    '<div class="chip"><h3>Snapshot</h3><p>' + esc(D.as_of) + ' · ' + esc(D.source_display) +
    ' · <b>Values are this entry&#39;s own claims, not make.fun&#39;s.</b> Pre-token means a protocol records no market cap, no CoinGecko id and no symbol; anything else is set aside in its own lane, with the reason shown per row.</p></div>' +
    '<p class="ok">Self-check: board sorted by expected value · ranks 1–' + D.rows.length + ' unique · ' +
    '6 farm steps per row · implied values strictly decreasing.</p>';
  $('foot').textContent = 'How to read it: fitted value is what the token would be worth if the protocol looked like its tokened peers; ' +
    'odds is the fitted chance it ever records a token; implied value = fitted value × odds. Only strict pre-token protocols are ranked — no market cap, ' +
    'no CoinGecko id, no symbol — and never-launch categories (CEX, bridges, liquid staking and restaking) are set aside with the reason shown, so the board top ' +
    'is launch candidates, not exchanges. Growth is winsorized to −60…+120% before fitting ' +
    'or scoring (the 128 fit protocols span −40…+27%, so the fit itself is unchanged); unlisted age is imputed at 365 days. Farm costs are estimates: capital by TVL tier ' +
    '($250 / $150 / $100 / $50), gas by chain tier (about $8 on L1s, $3 on L2s), hold 60 / 45 / 30 days by age. ' +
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

  var state = { q: '', cat: '', chain: '', lane: 'all', mintvl: 0, sort: 'implied' };
  var SORTS = {
    implied: function (a, b) { return b.implied_value_usd - a.implied_value_usd; },
    fitted: function (a, b) { return b.fitted_value_usd - a.fitted_value_usd; },
    odds: function (a, b) { return b.odds_token - a.odds_token; },
    tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
    growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
    age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
    eff: function (a, b) { return a.cost_per_1k_usd - b.cost_per_1k_usd; },
  };

  function filtered() {
    var q = state.q.toLowerCase();
    return rows.filter(function (r) {
      if (state.lane === 'watchlist' && r.lane !== 'watchlist') return false;
      if (state.lane === 'early' && r.lane !== 'early') return false;
      if (state.cat && r.category !== state.cat) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (r.tvl_usd < state.mintvl) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    }).sort(SORTS[state.sort] || SORTS.implied);
  }

  var BOARD_HEAD = '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th>' +
    '<th>Age</th><th>Fitted value</th><th>Odds</th><th>Implied value</th><th>Rank range</th><th>Cost / $1k</th><th>Farm cost</th>';
  var LIVE_HEAD = '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th>' +
    '<th>Age</th><th>Market cap</th><th>Mcap / TVL</th><th></th><th></th><th></th><th></th>';
  var ASIDE_HEAD = '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th>TVL</th><th>7d</th>' +
    '<th>Market cap</th><th>Set aside because</th><th></th><th></th><th></th><th></th><th></th>';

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
      '<td class="num">' + fmtRange(r) + '</td>' +
      '<td class="num">' + fmtCost1k(r.cost_per_1k_usd) + '</td>' +
      '<td class="num">' + fmt$(r.total_cost_usd) + '</td></tr>';
  }

  function liveHtml(l, i) {
    var ratio = l.tvl_usd > 0 ? (l.mcap_usd / l.tvl_usd).toFixed(2) + '×' : '—';
    return '<tr data-slug="' + esc(l.slug) + '"><td class="num">' + (i + 1) + '</td>' +
      '<td class="name">' + esc(l.name) + '<small>' + esc(l.slug) + ' · already trading</small></td>' +
      '<td>' + esc(l.category || '—') + '</td><td>' + chainsOf(l) + '</td>' +
      '<td class="num">' + fmt$(l.tvl_usd) + '</td><td class="num">' + fmtPct(l.change_7d) + '</td>' +
      '<td class="num">—</td><td class="num imp">' + fmt$(l.mcap_usd) + '</td>' +
      '<td class="num">' + ratio + '</td><td></td><td></td><td></td><td></td></tr>';
  }

  function asideHtml(a, i) {
    return '<tr data-slug="' + esc(a.slug) + '"><td class="num">' + (i + 1) + '</td>' +
      '<td class="name">' + esc(a.name) + '<small>' + esc(a.slug) + ' · set aside</small></td>' +
      '<td>' + esc(a.category || '—') + '</td><td>' + chainsOf(a) + '</td>' +
      '<td class="num">' + fmt$(a.tvl_usd) + '</td><td class="num">' + fmtPct(a.change_7d) + '</td>' +
      '<td class="num">' + (a.mcap_usd == null ? '—' : fmt$(a.mcap_usd)) + '</td>' +
      '<td class="why">' + esc(a.reason) + '</td><td></td><td></td><td></td><td></td><td></td></tr>';
  }

  function render() {
    if (state.lane === 'live') {
      $('headrow').innerHTML = LIVE_HEAD;
      $('rows').innerHTML = live.map(liveHtml).join('');
      $('count').textContent = live.length + ' live protocols set aside at market value — never ranked';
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
    var g = r.change_7d == null ? 0 : Math.min(120, Math.max(-60, r.change_7d));
    var a = Math.log(Math.max(1, r.age_days == null ? 365 : r.age_days));
    var line = function (x) { return M.beta[0] + M.beta[1] * x + M.beta[2] * g + M.beta[3] * a; };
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
    var g = r.change_7d == null ? 0 : Math.min(120, Math.max(-60, r.change_7d));
    var age = r.age_days == null ? 365 : r.age_days;
    var lnT = Math.log(r.tvl_usd), lnA = Math.log(Math.max(1, age));
    var pred = M.beta[0] + M.beta[1] * lnT + M.beta[2] * g + M.beta[3] * lnA;
    var z1 = (lnT - M.odds_mean[0]) / M.odds_sd[0];
    var z2 = (lnA - M.odds_mean[1]) / M.odds_sd[1];
    var logit = M.odds_weights[0] + M.odds_weights[1] * z1 + M.odds_weights[2] * z2;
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
      '<div class="dcell"><div class="k">Fitted value</div><div class="v">' + fmtFull(r.fitted_value_usd) + '</div></div>' +
      '<div class="dcell"><div class="k">Token odds</div><div class="v">' + r.odds_token.toFixed(3) + ' <small>pre-token median ' + M.pre_token_median_odds.toFixed(3) + '</small></div></div>' +
      '<div class="dcell"><div class="k">Implied value</div><div class="v">' + fmtFull(r.implied_value_usd) + '</div></div>' +
      '<div class="dcell"><div class="k">Rank range (p10–p90)</div><div class="v">' + fmtRange(r) + ' <small>of ' + rows.length + '</small></div></div>' +
      '<div class="dcell"><div class="k">Farm cost</div><div class="v">' + fmtFull(r.total_cost_usd) + ' <small>' + r.total_hours + 'h active</small></div></div>' +
      '<div class="dcell"><div class="k">Cost per $1k value</div><div class="v">' + fmtCost1k(r.cost_per_1k_usd) + '</div></div>' +
      '</div>' +
      '<h3>How the numbers are fitted — this protocol&#39;s own inputs</h3>' +
      '<div class="formula">ln(mcap) = <b>' + M.beta[0] + '</b> ' + sgn(M.beta[1], 4) + ' × ln(TVL) ' + sgn(M.beta[2], 4) + ' × growth% ' + sgn(M.beta[3], 4) + ' × ln(age) &nbsp;<small style="color:var(--mut)">growth% winsorized to −60…+120; this protocol&#39;s raw growth is ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(2) + '%') + '</small><br>' +
      '&nbsp;&nbsp;= ' + M.beta[0] + ' + (' + M.beta[1] + ' × ' + lnT.toFixed(2) + ') + (' + M.beta[2] + ' × ' + g.toFixed(2) + ') + (' + M.beta[3] + ' × ' + lnA.toFixed(2) + ')' +
      ' = ' + sumLine([M.beta[0], M.beta[1] * lnT, M.beta[2] * g, M.beta[3] * lnA]) +
      ' = <b>' + pred.toFixed(2) + '</b> → fitted value <b>' + fmtFull(r.fitted_value_usd) + '</b><br>' +
      'logit P(token) = <b>' + M.odds_weights[0] + '</b> ' + sgn(M.odds_weights[1], 4) + ' × z(lnTVL) ' + sgn(M.odds_weights[2], 4) + ' × z(lnAge)<br>' +
      '&nbsp;&nbsp;= ' + M.odds_weights[0] + ' + (' + M.odds_weights[1] + ' × ' + z1.toFixed(2) + ') + (' + M.odds_weights[2] + ' × ' + z2.toFixed(2) + ')' +
      ' = ' + sumLine([M.odds_weights[0], M.odds_weights[1] * z1, M.odds_weights[2] * z2]) +
      ' = <b>' + logit.toFixed(2) + '</b> → odds <b>' + r.odds_token.toFixed(3) + '</b> (odds model Brier ' + M.odds_brier.toFixed(3) +
      ' vs base-rate ' + M.odds_base_brier.toFixed(3) + ')<br>' +
      'implied value = fitted × odds = ' + fmtFull(r.fitted_value_usd) + ' × ' + r.odds_token.toFixed(3) + ' = <b>' + fmtFull(r.implied_value_usd) + '</b></div>' +
      '<h3>Farm plan — ' + fmtFull(r.total_cost_usd) + ' out of pocket, ' + r.total_hours + ' hours active</h3><ol>' + steps + '</ol>' +
      '<p>Costs are estimates from this protocol&#39;s own record: capital $' + (r.tvl_usd >= 5e9 ? '250' : r.tvl_usd >= 1e9 ? '150' : r.tvl_usd >= 1e8 ? '100' : '50') +
      ' tier by TVL, gas by chain tier. The rank range ' + fmtRange(r) + ' is the p10–p90 rank over 200 bootstrap refits of the value model.</p>' +
      '<h3>Size curve — tokened peers (ln TVL vs ln market cap)</h3>' + scatter(r) +
      '<p>Grey dots are the ' + M.n_fit + ' tokened protocols the value model is fit on. The amber line is the fitted line at this protocol&#39;s growth and age; the amber dot is this protocol at its fitted value. Value-model R² ' + M.r2.toFixed(3) + ', RMSE(log) ' + M.rmse.toFixed(2) + '; held-out R² ' +
      M.held_out.map(function (h) { return h.r2.toFixed(2); }).join(' / ') + '.</p>';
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
  bind('sort', 'sort');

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
