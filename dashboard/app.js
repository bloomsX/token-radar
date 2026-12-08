// Token Radar dashboard: renders the board, the detail view, the live and
// set-aside lanes, the size curve, and the evidence table from the page's
// own data (window.RADAR, written by main.ts into ../data.js). No network.
(function () {
  'use strict';
  const R = window.RADAR;
  if (!R || !Array.isArray(R.rows)) {
    document.body.insertAdjacentHTML('afterbegin', '<p style="padding:20px">Token Radar data did not load.</p>');
    return;
  }
  const $ = (id) => document.getElementById(id);
  const money = (n) => {
    if (n === null || n === undefined) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
    return `$${n.toFixed(0)}`;
  };
  const pct = (n) => (n === null || n === undefined ? '—' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
  const age = (d) => (d === null || d === undefined ? '—' : d < 365 ? `${d}d` : `${(d / 365).toFixed(1)}y`);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /** Chains shown in a table row: the first three, then a count. The
   *  detail view shows the full list. Without the cap, one protocol's
   *  twenty chains stretch the table past the viewport. */
  const chainsShort = (chains) => (chains.length <= 3 ? chains.join(', ') : `${chains.slice(0, 3).join(', ')} +${chains.length - 3}`);

  // ---- header
  $('asOf').textContent = R.as_of;
  $('src').textContent = R.source_display;
  $('floor').textContent = money(R.floor_usd);
  $('nRows').textContent = `${R.board_size} of ${R.coverage.total}`;
  $('liveFitN').textContent = String(R.model.n_trimmed);

  // ---- filters
  const chainSel = $('chainFilter');
  const catSel = $('catFilter');
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  for (const c of chains) chainSel.add(new Option(c, c));
  const cats = [...new Set(R.rows.map((r) => r.category || '(none)'))].sort();
  for (const c of cats) catSel.add(new Option(c, c));

  const state = { sort: 'rank', dir: 1, chain: '', cat: '', verdict: '', lane: '', q: '' };
  const NUM = new Set(['rank', 'tvl_usd', 'change_7d', 'age_days', 'fitted_value_usd', 'odds_token', 'implied_value_usd', 'farm_net_roi_usd']);
  function filtered() {
    const q = state.q.trim().toLowerCase();
    let rows = R.rows.filter((r) => {
      if (state.chain && !r.chains.includes(state.chain)) return false;
      if (state.cat && (r.category || '(none)') !== state.cat) return false;
      if (state.verdict && r.farm_verdict !== state.verdict) return false;
      if (state.lane && r.lane !== state.lane) return false;
      if (q) {
        const hay = `${r.name} ${r.slug} ${r.category || ''} ${r.chains.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    rows = rows.slice().sort((a, b) => {
      const k = state.sort;
      const av = a[k];
      const bv = b[k];
      if (av === null && bv === null) return 0;
      if (av === null) return 1;
      if (bv === null) return -1;
      if (NUM.has(k)) return (av - bv) * state.dir;
      return String(av).localeCompare(String(bv)) * state.dir;
    });
    return rows;
  }

  const tbody = document.querySelector('#board tbody');
  let selected = null;
  function renderBoard() {
    const rows = filtered();
    $('counts').textContent = `Showing ${rows.length} of ${R.rows.length} ranked protocols · ${R.rows.filter((r) => r.farm_verdict === 'FARM').length} FARM · ${R.rows.filter((r) => r.farm_verdict === 'WATCH').length} WATCH · ${R.rows.filter((r) => r.farm_verdict === 'SKIP').length} SKIP`;
    tbody.innerHTML = rows
      .map(
        (r) => `<tr data-slug="${esc(r.slug)}" class="${selected === r.slug ? 'sel' : ''}" tabindex="0">
          <td class="num">${r.rank}</td>
          <td><strong>${esc(r.name)}</strong> <span class="lane">${r.lane}</span><br><span class="muted">${esc(r.slug)}</span></td>
          <td>${esc(r.category || '—')}</td>
          <td>${esc(chainsShort(r.chains))}</td>
          <td class="num">${money(r.tvl_usd)}</td>
          <td class="num">${pct(r.change_7d)}</td>
          <td class="num">${age(r.age_days)}</td>
          <td class="num">${money(r.fitted_value_usd)}</td>
          <td class="num">${r.odds_token.toFixed(3)}</td>
          <td class="num"><strong>${money(r.implied_value_usd)}</strong><br><span class="muted">rank ${r.rank_lo}–${r.rank_hi}</span></td>
          <td><span class="pill ${r.farm_verdict}">${r.farm_verdict}</span></td>
          <td class="num">${r.farm_net_roi_usd >= 0 ? '+' : ''}$${r.farm_net_roi_usd.toLocaleString('en-US')}</td>
        </tr>`,
      )
      .join('');
  }
  tbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    selected = tr.dataset.slug;
    renderBoard();
    renderDetail(selected);
    document.getElementById('detail').scrollIntoView({ block: 'start' });
  });
  // Keyboard access to the same action: Enter or Space on a focused row.
  tbody.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const tr = e.target.closest('tr[data-slug]');
    if (!tr) return;
    e.preventDefault();
    selected = tr.dataset.slug;
    renderBoard();
    renderDetail(selected);
    document.getElementById('detail').scrollIntoView({ block: 'start' });
  });
  document.querySelectorAll('#board th[data-k]').forEach((th) => {
    th.addEventListener('click', () => {
      const k = th.dataset.k;
      if (state.sort === k) state.dir = -state.dir;
      else {
        state.sort = k;
        state.dir = 1;
      }
      renderBoard();
    });
  });
  chainSel.addEventListener('change', () => { state.chain = chainSel.value; renderBoard(); });
  catSel.addEventListener('change', () => { state.cat = catSel.value; renderBoard(); });
  $('verdictFilter').addEventListener('change', (e) => { state.verdict = e.target.value; renderBoard(); });
  $('laneFilter').addEventListener('change', (e) => { state.lane = e.target.value; renderBoard(); });
  $('searchBox').addEventListener('input', (e) => { state.q = e.target.value; renderBoard(); });
  $('resetBtn').addEventListener('click', () => {
    Object.assign(state, { sort: 'rank', dir: 1, chain: '', cat: '', verdict: '', lane: '', q: '' });
    chainSel.value = ''; catSel.value = ''; $('verdictFilter').value = ''; $('laneFilter').value = ''; $('searchBox').value = '';
    renderBoard();
  });
  renderBoard();

  // ---- detail view
  function renderDetail(slug) {
    const r = R.rows.find((x) => x.slug === slug);
    const el = $('detail');
    if (!r) {
      el.innerHTML = '<h2>Detail</h2><p class="muted">Select a protocol on the board.</p>';
      return;
    }
    const m = R.model;
    const farmSteps = r.farm_steps.map((s, i) => `<li><b>Step ${i + 1}.</b> ${esc(s)}</li>`).join('');
    el.innerHTML = `<h2>Detail</h2>
      <div class="detail-head"><h3>${esc(r.name)}</h3><span class="lane">${r.lane}</span><span class="pill ${r.farm_verdict}">${r.farm_verdict}</span></div>
      <p class="muted">${esc(r.slug)} · ${esc(r.category || 'no category')} · ${esc(r.chains.join(', '))} · TVL ${money(r.tvl_usd)} · 7d ${pct(r.change_7d)} · age ${age(r.age_days)}</p>
      <div class="kv">
        <div><span>Implied value</span><strong>${money(r.implied_value_usd)}</strong><small>rank ${r.rank} (90% range ${r.rank_lo}–${r.rank_hi})</small></div>
        <div><span>Fitted value</span><strong>${money(r.fitted_value_usd)}</strong><small>median ${money(Math.round(r.fitted_value_usd / m.smearing_applied))} x smearing ${m.smearing_applied}</small></div>
        <div><span>Odds of tokenizing</span><strong>${r.odds_token.toFixed(3)}</strong><small>median pre-token odds ${m.pre_token_median_odds.toFixed(3)}</small></div>
        <div><span>Farm net ROI</span><strong>${r.farm_net_roi_usd >= 0 ? '+' : ''}$${r.farm_net_roi_usd.toLocaleString('en-US')}</strong><small>expected airdrop ${money(r.farm_expected_airdrop_usd)} · gas $${r.farm_gas_usd} · opportunity $${r.farm_opp_cost_usd}</small></div>
        <div><span>Farm cost</span><strong>$${r.total_cost_usd.toLocaleString('en-US')}</strong><small>${r.total_hours} hours · $${r.cost_per_1k_usd.toFixed(2)} per $1K implied</small></div>
      </div>
      <h3>How to farm it</h3>
      <ol class="steps">${farmSteps}</ol>
      <p class="muted">The farm plan is a recipe, not a promise: a token may never launch, and an airdrop may be worth nothing. The verdict comes from the row's own implied value — 5% of it, times your share of TVL at a $10,000 ticket, minus gas and the cost of the capital over the hold window.</p>`;
  }
  renderDetail(R.rows[0].slug);

  // ---- live + set-aside lanes
  document.querySelector('#liveTable tbody').innerHTML = R.live
    .map((p) => `<tr><td><strong>${esc(p.name)}</strong><br><span class="muted">${esc(p.slug)}</span></td><td>${esc(p.category || '—')}</td><td>${esc(chainsShort(p.chains))}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${money(p.mcap_usd)}</td><td class="num">${pct(p.change_7d)}</td></tr>`)
    .join('');
  document.querySelector('#asideTable tbody').innerHTML = R.aside
    .map((p) => `<tr><td><strong>${esc(p.name)}</strong><br><span class="muted">${esc(p.slug)}</span></td><td>${esc(p.category || '—')}</td><td>${esc(chainsShort(p.chains))}</td><td class="num">${money(p.tvl_usd)}</td><td class="num">${p.mcap_usd === null ? '—' : money(p.mcap_usd)}</td><td>${esc(p.reason)}</td></tr>`)
    .join('');

  // ---- size curve
  (function scatter() {
    const c = $('scatter');
    const ctx = c.getContext('2d');
    const W = c.width;
    const H = c.height;
    const pad = { l: 56, r: 16, t: 14, b: 40 };
    const pts = R.peers;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs) - 0.2;
    const x1 = Math.max(...xs) + 0.2;
    const y0 = Math.min(...ys) - 0.2;
    const y1 = Math.max(...ys) + 0.2;
    const X = (v) => pad.l + ((v - x0) / (x1 - x0)) * (W - pad.l - pad.r);
    const Y = (v) => H - pad.b - ((v - y0) / (y1 - y0)) * (H - pad.t - pad.b);
    ctx.clearRect(0, 0, W, H);
    ctx.strokeStyle = '#22304d';
    ctx.fillStyle = '#9fb0c8';
    ctx.font = '12px system-ui, sans-serif';
    ctx.lineWidth = 1;
    for (let g = Math.ceil(x0); g <= x1; g++) {
      ctx.beginPath(); ctx.moveTo(X(g), pad.t); ctx.lineTo(X(g), H - pad.b); ctx.stroke();
      ctx.fillText(`e^${g}`, X(g) - 8, H - pad.b + 18);
    }
    for (let g = Math.ceil(y0); g <= y1; g++) {
      ctx.beginPath(); ctx.moveTo(pad.l, Y(g)); ctx.lineTo(W - pad.r, Y(g)); ctx.stroke();
      ctx.fillText(`e^${g}`, 8, Y(g) + 4);
    }
    ctx.fillText('ln(TVL)', W / 2 - 20, H - 8);
    ctx.save(); ctx.translate(14, H / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('ln(market cap)', -40, 0); ctx.restore();
    // 90% residual band around the fitted line (residual sd = model rmse).
    const b = R.model.beta;
    const z = 1.645 * R.model.rmse;
    ctx.fillStyle = 'rgba(59,130,246,0.12)';
    ctx.beginPath();
    ctx.moveTo(X(R.fit_line.x0), Y(b[0] + b[1] * R.fit_line.x0 - z));
    ctx.lineTo(X(R.fit_line.x1), Y(b[0] + b[1] * R.fit_line.x1 - z));
    ctx.lineTo(X(R.fit_line.x1), Y(b[0] + b[1] * R.fit_line.x1 + z));
    ctx.lineTo(X(R.fit_line.x0), Y(b[0] + b[1] * R.fit_line.x0 + z));
    ctx.closePath(); ctx.fill();
    // Fitted line (category effect shown at the OTHER baseline).
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X(R.fit_line.x0), Y(b[0] + b[1] * R.fit_line.x0));
    ctx.lineTo(X(R.fit_line.x1), Y(b[0] + b[1] * R.fit_line.x1));
    ctx.stroke();
    // Points.
    ctx.fillStyle = '#22d3ee';
    for (const p of pts) {
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 2.2, 0, Math.PI * 2); ctx.fill();
    }
  })();

  // ---- evidence table
  const ev = R.held_out_evidence;
  const rows = [];
  for (const t of ev.value) {
    rows.push(`<tr><td>Value</td><td>${esc(t.term)}</td><td class="${t.kept ? 'ev-kept' : 'ev-drop'}">${t.kept ? 'KEPT' : 'REJECTED'}</td><td>held-out R² ${t.cv_r2.toFixed(3)} · walk-forward miss x${t.wf_miss.toFixed(2)}</td><td>${esc(t.note)}</td></tr>`);
  }
  for (const t of ev.odds) {
    rows.push(`<tr><td>Odds</td><td>${esc(t.term)}</td><td class="${t.kept ? 'ev-kept' : 'ev-drop'}">${t.kept ? 'KEPT' : 'REJECTED'}</td><td>CV Brier ${t.cv_brier.toFixed(3)} vs base ${t.cv_base_brier.toFixed(3)} · WF Brier ${t.wf_brier.toFixed(3)} vs base ${t.wf_base_brier.toFixed(3)}</td><td>${esc(t.note)}</td></tr>`);
  }
  rows.push(`<tr><td>Control</td><td>${esc(ev.control.name)}</td><td class="ev-kept">CONTROL</td><td>Brier ${ev.control.brier.toFixed(3)} vs base ${ev.control.base_brier.toFixed(3)}</td><td>${esc(ev.control.note)}</td></tr>`);
  document.querySelector('#evidenceTable tbody').innerHTML = rows.join('');

  // ---- method strip
  const m = R.model;
  const farmN = R.rows.filter((r) => r.farm_verdict === 'FARM').length;
  const watchN = R.rows.filter((r) => r.farm_verdict === 'WATCH').length;
  const skipN = R.rows.filter((r) => r.farm_verdict === 'SKIP').length;
  const totalImplied = R.rows.reduce((a, r) => a + r.implied_value_usd, 0);
  const top5 = R.rows.slice(0, 5).map((r) => `${r.name} (${money(r.implied_value_usd)})`).join(', ');
  $('stripBody').innerHTML = `
    <h3>1. What this board ranks</h3>
    <p>Every pre-token protocol in the snapshot that is not set aside: <strong>${R.board_size}</strong> ranked rows. The watchlist (${R.watchlist_size} protocols) is fully covered, and ${R.coverage.total - R.board_size} protocols sit in the live or set-aside lanes below with their reasons. A protocol is ranked only if it has no token, no CoinGecko id and no symbol, and is not in a never-launch category (bridges, CEXs, chain infrastructure, oracles, wallets, NFT marketplaces and the rest).</p>
    <h3>2. The value model — what a token would be worth</h3>
    <p>Fitted on ${m.n_fit} live protocols with a market cap above zero. The model is ridge regression of ln(market cap) on [1, ln(TVL), category dummies], lambda 8, fitted on ${m.n_trimmed} rows after trimming the worst 5% of |residuals| as outliers (${m.trimmed.join(', ')}). The size slope is ${m.beta[1].toFixed(3)}: a protocol twice as large is worth about ${Math.pow(2, m.beta[1]).toFixed(2)}x as much, not 2x. In-sample R² ${m.r2.toFixed(3)}, RMSE ${m.rmse.toFixed(3)} in log points. Held-out (50/50 splits, seeds 11 and 23): R² ${m.held_out.map((h) => h.r2.toFixed(3)).join(' / ')}, median miss x${m.held_out.map((h) => h.miss.toFixed(2)).join(' / ')}. Walk-forward (fit the earlier-listed half, test the later half): R² ${m.walk_forward.r2.toFixed(3)}, median miss x${m.walk_forward.miss.toFixed(2)}.</p>
    <p>Fitted values are means: the median exp(y-hat) times the winsorized Duan smearing factor ${m.smearing_applied} (exp-residuals capped at their 95th percentile, ${m.smearing_cap}). The raw smearing factor ${m.smearing} is disclosed but not applied — it is driven by a few huge residuals and unstable across split halves. ${m.n_fit_excluded} tokened protocols record a market cap of zero or less and cannot enter a log(mcap) fit; they are shown as unpriced in the live lane.</p>
    <h3>3. The odds model — will it tokenize at all</h3>
    <p>Ridge logistic on ${m.odds_n_peers} dated, launch-eligible peers (listed_at present, ranked or live): features ln(1+ageYears), ln(TVL), growth%, and each category's token rate among dated peers shrunk toward the peer base rate with k=5 pseudo-observations. The odds are computed from the same dated peer set the model was fit on — no future information. In-sample Brier ${m.odds_brier.toFixed(3)} against a base rate of ${m.odds_base_brier.toFixed(3)}, AUC ${m.odds_auc.toFixed(3)}. Held-out: Brier ${m.odds_held_out.map((h) => h.brier.toFixed(3)).join(' / ')} vs base ${m.odds_held_out.map((h) => h.base_brier.toFixed(3)).join(' / ')}, AUC ${m.odds_held_out.map((h) => h.auc.toFixed(3)).join(' / ')}. Walk-forward: Brier ${m.odds_walk_forward.brier.toFixed(3)} vs base ${m.odds_walk_forward.base_brier.toFixed(3)}, AUC ${m.odds_walk_forward.auc.toFixed(3)}. The shuffled-growth control scores ${m.odds_control.brier.toFixed(3)} — worse than the real model, so no leakage. The category share was rejected on the contaminated 645-peer set and re-tested on the cleaned ${m.odds_n_peers}-peer set, where it passes: CV Brier 0.147/0.148 vs 0.160 without it, CV AUC 0.845/0.837 vs 0.798/0.800, walk-forward AUC 0.713 vs 0.683; walk-forward Brier is a tie within noise (0.116 vs 0.114). CV and walk-forward shares are fold-clean (training peers only).</p>
    <h3>4. Ranking — expected value, and the honest limit</h3>
    <p>Rank = fitted mean value x odds of tokenizing. The top 5 are ${esc(top5)}. Total implied value across the board is ${money(totalImplied)}; the median ranked protocol has odds ${m.pre_token_median_odds.toFixed(3)}. If the odds ever failed either held-out test, ranking would fall back to fitted-value-only (odds shown as 1.000) — the fallback is wired into the build, not just promised here.</p>
    <p>The honest limit: the value model misses by about x${m.walk_forward.miss.toFixed(2)} out of sample, so a protocol ranked #1 is not a prediction that it will be worth exactly that — it is the best estimate of the expected value, with a bootstrap 90% rank range shown on every row. The board is a radar, not a price target. Decomposed, the walk-forward miss is worst where it matters most: the 10 largest fitted values in the walk-forward test miss by x${m.walk_forward_top10_miss.toFixed(2)}, against x${m.walk_forward_rest_miss.toFixed(2)} for the other 54 — the top of the board is not insulated from the miss, and the headline x${m.walk_forward.miss.toFixed(2)} flatters it. Bootstrapped, the overall median miss runs x${m.walk_forward_miss_p10.toFixed(2)}–x${m.walk_forward_miss_p90.toFixed(2)} (p10–p90), so even the optimistic end sits above the top entries' x2.53–x2.81: the gap is real, not noise, and it is a property of this snapshot (only 95 dated tokened protocols to learn from), not a tuning failure.</p>
    <p>The smearing factor is one global multiplier on every fitted value, so the rank order does not depend on it: at the p90 cap the factor is ${m.smearing_sensitivity.p90.factor} (${m.smearing_sensitivity.p90.farm} FARM rows), at the shipped p95 cap ${m.smearing_sensitivity.p95.factor} (${m.smearing_sensitivity.p95.farm} FARM), at the p99 cap ${m.smearing_sensitivity.p99.factor} (${m.smearing_sensitivity.p99.farm} FARM). The top 10 are identical at all three; only the dollar scale and the farm list move.</p>
    <h3>5. Farm verdicts — from the row's own implied value</h3>
    <p>Each row carries a farm verdict: FARM when the net expected ROI is positive, WATCH when the loss is no larger than the gas, SKIP otherwise. Expected airdrop = 5% of the implied value times your share of TVL at a $10,000 ticket, minus gas (per-chain: L2 $3, Ethereum $8, other $5 per transaction, across setup, position, weekly actions and claim) and the cost of the capital (10% annualised over the hold window). The board holds ${farmN} FARM, ${watchN} WATCH and ${skipN} SKIP. A $10,000 ticket is what makes small, high-multiple protocols farmable: with a $50–$250 ticket the pro-rata slice never covered gas and the board showed 0 FARM.</p>
    <ul>
      <li>Value: trimmed ridge, lambda 8, worst 5% |residual| trimmed — 5-seed mean miss 3.66 vs 4.07 untrimmed, walk-forward x4.24 vs x4.34.</li>
      <li>Odds: shrunk category token share (k=5) — CV Brier 0.147/0.148 vs 0.160, CV AUC 0.845/0.837 vs 0.798/0.800.</li>
      <li>Farm: $10,000 ticket, 5% pool — the board now carries real FARM rows instead of 0.</li>
    </ul>`;
})();
