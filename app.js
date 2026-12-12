const analyzeButton = document.querySelector('#analyze-button');
const chartList = document.querySelector('#chart-list');
const addChartButton = document.querySelector('#add-chart-button');
const toast = document.querySelector('#toast');
const apiStatus = document.querySelector('#api-status');
const journalModal = document.querySelector('#journal-modal');
const riskModal = document.querySelector('#risk-modal');
const journalList = document.querySelector('#journal-list');
const JOURNAL_KEY = 'boma.tradeJournal.v1';
const chartTimeframes = ['10s', '1m', '5m', '15m', '30m', '1H', '4H', '1D'];
const chartEntries = [];
let nextChartId = 0;
let toastTimer;
let currentAnalysis = null;
let journalEntries = readJournal();

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function updateChartControls() {
  const hasImage = chartEntries.some(entry => entry.file);
  const uploaded = chartEntries.filter(entry => entry.file);
  const totalBytes = uploaded.reduce((total, entry) => total + entry.file.size, 0);
  analyzeButton.disabled = !hasImage;
  addChartButton.disabled = chartEntries.length >= 3;
  addChartButton.textContent = chartEntries.length >= 3 ? 'Maximum of 3 screenshots added' : '＋ Add another timeframe screenshot';
  document.querySelector('#chart-upload-note').textContent = `${uploaded.length} of 3 screenshots selected · ${(totalBytes / 1024 / 1024).toFixed(2)} / 4 MB combined`;
  chartEntries.forEach(entry => {
    const removeButton = entry.card.querySelector('.remove-chart-button');
    removeButton.disabled = chartEntries.length === 1;
    removeButton.setAttribute('aria-hidden', chartEntries.length === 1 ? 'true' : 'false');
    removeButton.tabIndex = chartEntries.length === 1 ? -1 : 0;
  });
}

function addChartCard(timeframe = '1H') {
  if (chartEntries.length >= 3) return;
  const id = nextChartId++;
  const card = document.createElement('div');
  card.className = 'chart-input-card';
  card.innerHTML = `<div class="chart-card-head"><label><span>SCREENSHOT TIMEFRAME</span><div class="select-wrap"><select class="chart-timeframe" aria-label="Screenshot timeframe">${chartTimeframes.map(value => `<option value="${value}"${value === timeframe ? ' selected' : ''}>${value}</option>`).join('')}</select><span>⌄</span></div></label><button class="remove-chart-button" type="button" aria-label="Remove this screenshot">×</button></div><label class="dropzone chart-dropzone" for="chart-file-${id}"><input id="chart-file-${id}" class="chart-file" type="file" accept="image/png,image/jpeg,image/webp" hidden><div class="upload-visual chart-visual"><div class="upload-arrow">↑</div></div><div class="drop-copy chart-drop-copy"><b>Drop a chart screenshot here</b><span>or <u>choose an image</u> from your device</span></div><div class="file-meta"><span>Selected timeframe</span><span>MAX 4 MB TOTAL</span></div></label>`;
  const entry = {id, card, file: null, previewUrl: null, timeframe};
  chartEntries.push(entry);
  chartList.append(card);

  const input = card.querySelector('.chart-file');
  const dropzone = card.querySelector('.chart-dropzone');
  input.addEventListener('change', () => {
    setChartFile(entry, input.files[0]);
    input.value = '';
  });
  ['dragenter', 'dragover'].forEach(type => dropzone.addEventListener(type, event => {
    event.preventDefault();
    dropzone.classList.add('dragging');
  }));
  ['dragleave', 'drop'].forEach(type => dropzone.addEventListener(type, event => {
    event.preventDefault();
    dropzone.classList.remove('dragging');
  }));
  dropzone.addEventListener('drop', event => setChartFile(entry, event.dataTransfer.files[0]));
  card.querySelector('.chart-timeframe').addEventListener('change', event => {
    const duplicate = chartEntries.some(other => other !== entry && other.timeframe === event.target.value);
    if (duplicate) {
      event.target.value = entry.timeframe;
      showToast('Choose a different timeframe for each screenshot.');
      return;
    }
    entry.timeframe = event.target.value;
  });
  card.querySelector('.remove-chart-button').addEventListener('click', () => {
    if (chartEntries.length === 1) return;
    if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
    chartEntries.splice(chartEntries.indexOf(entry), 1);
    card.remove();
    updateChartControls();
  });
  updateChartControls();
}

function setChartFile(entry, file) {
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    showToast('Choose a PNG, JPG or WEBP chart screenshot.');
    return;
  }
  const currentTotal = chartEntries.reduce((total, item) => total + (item === entry ? 0 : item.file?.size || 0), 0);
  if (currentTotal + file.size > 4 * 1024 * 1024) {
    showToast('Keep all uploaded screenshots under 4 MB combined.');
    return;
  }
  entry.file = file;
  if (entry.previewUrl) URL.revokeObjectURL(entry.previewUrl);
  entry.previewUrl = URL.createObjectURL(file);
  const visual = entry.card.querySelector('.chart-visual');
  const copy = entry.card.querySelector('.chart-drop-copy');
  visual.style.background = `center / cover no-repeat url("${entry.previewUrl}")`;
  visual.classList.add('has-preview');
  copy.innerHTML = `<b>${escapeHtml(file.name)}</b><span>${(file.size / 1024 / 1024).toFixed(2)} MB · <u>change image</u></span>`;
  entry.card.querySelector('.file-meta span:first-child').textContent = `${entry.timeframe} screenshot`;
  updateChartControls();
}

addChartButton.addEventListener('click', () => {
  const defaults = ['1H', '30m', '10s'];
  const used = new Set(chartEntries.map(entry => entry.timeframe));
  addChartCard(defaults.find(value => !used.has(value)) || chartTimeframes.find(value => !used.has(value)));
});
addChartCard('1H');

async function checkServer() {
  try {
    const response = await fetch('/api/health');
    const status = await response.json();
    const providerName = status.provider === 'openrouter' ? 'OPENROUTER FREE' : status.provider === 'openai' ? 'OPENAI' : 'UNKNOWN PROVIDER';
    apiStatus.innerHTML = `<i></i> ${status.configured ? `${providerName} READY` : `ADD ${providerName} KEY`}`;
    apiStatus.classList.toggle('api-ready', status.configured);
    if (!status.configured) {
      if (status.provider !== 'openai' && status.provider !== 'openrouter') {
        apiStatus.title = 'Set BOMA_AI_PROVIDER to openai or openrouter in .env.';
      } else {
        const keyName = status.provider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'OPENAI_API_KEY';
        apiStatus.title = `Set ${keyName} in .env and restart Boma.`;
      }
    }
  } catch {
    apiStatus.innerHTML = '<i></i> SERVER OFFLINE';
    apiStatus.title = 'Run python3 server.py to start Boma.';
  }
}

function setText(selector, value, fallback = '—') {
  document.querySelector(selector).textContent = value || fallback;
}

function renderAnalysis(data) {
  currentAnalysis = data;
  const symbol = { 'EUR/USD': '€', 'GBP/USD': '£', 'USD/JPY': '¥', 'XAU/USD': 'Au', 'BTC/USD': '₿' }[data.instrument_selected] || '•';
  setText('#pair-symbol', symbol);
  setText('#result-pair', data.instrument_selected.replace('/', ' / '));
  const selectedTimeframes = data.timeframes || [data.timeframe];
  const seenTimeframes = data.timeframes_seen || [];
  setText('#result-time', `Selected frame${selectedTimeframes.length === 1 ? '' : 's'}: ${selectedTimeframes.join(' · ')}`);
  setText('#result-chart', `Chart shows: ${data.instrument_seen || 'Not readable'}${seenTimeframes.length ? ` · ${seenTimeframes.join(' · ')}` : ''}`);
  setText('#result-approach', `${data.trading_style} · ${data.analysis_method}`);
  const instrumentMatch = data.instrument_match || 'unclear';
  setText('#instrument-match', `Instrument check · ${instrumentMatch}`);
  document.querySelector('#instrument-match').className = `instrument-check check-${instrumentMatch}`;
  const timeframeMatch = data.timeframe_match || 'unclear';
  setText('#timeframe-match', `Frame label check · ${timeframeMatch}`);
  document.querySelector('#timeframe-match').className = `timeframe-check check-${timeframeMatch}`;
  setText('#timeframe-alignment', `Timeframe read · ${(data.timeframe_alignment || 'single timeframe').replaceAll('_', ' ')}`);
  document.querySelector('#timeframe-alignment').className = `timeframe-alignment alignment-${(data.timeframe_alignment || 'single-timeframe').replaceAll(' ', '-')}`;
  const direction = data.direction;
  const hasTradePlan = Boolean(data.tradeable_setup);
  const decision = !hasTradePlan ? 'WAIT / NO TRADE' : direction === 'bullish' ? 'BUY / LONG' : 'SELL / SHORT';
  setText('#bias', decision);
  document.querySelector('#bias').className = !hasTradePlan ? 'neutral-text' : direction === 'bullish' ? 'buy-text' : 'sell-text';
  setText('#entry-label', !hasTradePlan ? 'ENTRY · WAIT' : direction === 'bullish' ? 'BUY ENTRY' : 'SELL ENTRY');
  setText('#entry-hint', !hasTradePlan ? 'Wait until the chart checks pass' : 'Enter only with the stated confirmation');
  setText('#confidence', `CLARITY ${data.confidence}%`);
  setText('#confidence-value', `${data.confidence}%`);
  setText('#setup-text', data.setup);
  setText('#readable-tag', data.tradeable_setup ? 'CONDITIONAL PLAN' : 'WAIT / NO TRADE');
  document.querySelector('#readable-tag').classList.toggle('no-trade', !data.tradeable_setup);
  setText('#entry-level', data.entry_low === data.entry_high ? data.entry_low : `${data.entry_low} – ${data.entry_high}`);
  setText('#stop-level', data.stop_loss);
  setText('#target-level', data.take_profit_1);
  setText('#second-target', `Target 2 · ${data.take_profit_2 || '—'}`);
  setText('#risk-reward', data.risk_reward);
  setText('#observations', (data.observations || []).join(' · '));
  setText('#confirmation', `Confirm: ${data.confirmation}`);
  setText('#invalidation', `Invalidation: ${data.invalidation}`);
  const caution = data.tradeable_setup ? data.tradeability_reason : `${data.tradeability_reason} ${data.caution || ''}`;
  setText('#analysis-caution', `${caution} Clarity is not a win probability.`);
  document.querySelector('#empty-preview').classList.add('hidden');
  document.querySelector('#analysis-result').classList.remove('hidden');
  document.querySelector('#analysis-result').scrollTop = 0;
}

analyzeButton.addEventListener('click', async () => {
  const charts = chartEntries.filter(entry => entry.file);
  if (!charts.length || analyzeButton.disabled) return;
  const form = new FormData();
  charts.forEach(entry => form.append('images', entry.file, entry.file.name));
  form.append('timeframes', JSON.stringify(charts.map(entry => entry.timeframe)));
  form.append('instrument', document.querySelector('#pair').value);
  form.append('trading_style', document.querySelector('#trading-style').value);
  form.append('analysis_method', document.querySelector('#analysis-method').value);
  form.append('balance', document.querySelector('#balance').value);
  form.append('currency', document.querySelector('#currency').value);
  form.append('risk_percent', document.querySelector('#risk').value);
  form.append('stop_distance', document.querySelector('#stop-distance').value);
  form.append('pip_value', document.querySelector('#pip-value').value);
  analyzeButton.disabled = true;
  analyzeButton.querySelector('span:first-child').textContent = charts.length > 1 ? 'Comparing timeframes…' : 'Reading chart…';
  try {
    const response = await fetch('/api/analyze', {method: 'POST', body: form});
    const responseText = await response.text();
    let payload;
    try {
      payload = JSON.parse(responseText);
    } catch {
      throw new Error(`The deployed server returned an unexpected response (HTTP ${response.status}). Check the Vercel Function logs.`);
    }
    if (!response.ok) throw new Error(payload.error || 'Could not analyze the screenshot.');
    renderAnalysis(payload.analysis);
    showToast(charts.length > 1 ? 'Multi-timeframe analysis is ready. Review the alignment and levels.' : 'Chart analysis is ready. Review the levels before trading.');
  } catch (error) {
    showToast(error.message || 'Could not reach Boma. Check that the server is running.');
  } finally {
    analyzeButton.disabled = !chartEntries.some(entry => entry.file);
    analyzeButton.querySelector('span:first-child').textContent = 'Analyze chart';
  }
});

function readJournal() {
  try {
    const saved = JSON.parse(localStorage.getItem(JOURNAL_KEY) || '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function persistJournal() {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(journalEntries));
    updateJournalCount();
    return true;
  } catch {
    showToast('Could not save journal. Check browser storage settings.');
    return false;
  }
}

function updateJournalCount() {
  const count = document.querySelector('#journal-count');
  count.textContent = String(journalEntries.length);
  count.classList.toggle('hidden', journalEntries.length === 0);
}

function formatMoney(amount, currency) {
  const value = Number(amount) || 0;
  return `${currency} ${value.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}

function renderJournal() {
  const closed = journalEntries.filter(entry => ['Win', 'Loss', 'Breakeven'].includes(entry.status));
  const wins = closed.filter(entry => entry.status === 'Win').length;
  const groupedPnl = {};
  journalEntries.forEach(entry => {
    if (entry.pnl !== '' && entry.pnl !== null && Number.isFinite(Number(entry.pnl))) {
      groupedPnl[entry.currency] = (groupedPnl[entry.currency] || 0) + Number(entry.pnl);
    }
  });
  const pnlSummary = Object.entries(groupedPnl).map(([currency, value]) => formatMoney(value, currency)).join(' · ') || '—';
  document.querySelector('#journal-stats').innerHTML = `<div><span>SAVED PLANS</span><b>${journalEntries.length}</b></div><div><span>WIN RATE</span><b>${closed.length ? Math.round(wins / closed.length * 100) + '%' : '—'}</b></div><div><span>REALIZED P/L</span><b>${escapeHtml(pnlSummary)}</b></div>`;
  if (!journalEntries.length) {
    journalList.innerHTML = '<div class="journal-empty"><span>◷</span><b>Your journal is empty</b><p>Analyze a chart and save its plan to start tracking your decisions.</p></div>';
    document.querySelector('#clear-journal').disabled = true;
    return;
  }
  document.querySelector('#clear-journal').disabled = false;
  journalList.innerHTML = journalEntries.map(entry => {
    const created = new Date(entry.createdAt).toLocaleString(undefined, {dateStyle: 'medium', timeStyle: 'short'});
    const statuses = ['Planned', 'Taken', 'Win', 'Loss', 'Breakeven', 'Skipped'];
    return `<article class="journal-entry" data-entry="${escapeHtml(entry.id)}">
      <div class="journal-entry-head"><div><b>${escapeHtml(entry.instrument)}</b><span>${escapeHtml(entry.timeframe)} · ${escapeHtml(created)}</span></div><button type="button" class="journal-delete" data-delete="${escapeHtml(entry.id)}" aria-label="Delete saved plan">×</button></div>
      <div class="journal-entry-setup"><span class="journal-direction ${escapeHtml(entry.direction)}">${escapeHtml(entry.direction)}</span><span class="journal-strategy">${escapeHtml(entry.tradingStyle)} · ${escapeHtml(entry.analysisMethod)}</span><b>${escapeHtml(entry.setup)}</b></div>
      <div class="journal-levels"><span>Entry <b>${escapeHtml(entry.entry)}</b></span><span>Stop <b>${escapeHtml(entry.stop)}</b></span><span>Target <b>${escapeHtml(entry.target)}</b></span><span>R:R <b>${escapeHtml(entry.riskReward)}</b></span></div>
      <div class="journal-edit"><label>OUTCOME<select class="journal-status" data-id="${escapeHtml(entry.id)}">${statuses.map(status => `<option${entry.status === status ? ' selected' : ''}>${status}</option>`).join('')}</select></label><label>REALIZED P/L (${escapeHtml(entry.currency)})<input class="journal-pnl" data-id="${escapeHtml(entry.id)}" type="number" step="0.01" value="${entry.pnl === null ? '' : escapeHtml(String(entry.pnl))}" placeholder="Optional"></label></div>
      <label class="journal-notes-label">NOTES<textarea class="journal-note" data-id="${escapeHtml(entry.id)}" rows="2" placeholder="What did you learn from this trade?">${escapeHtml(entry.notes || '')}</textarea></label>
    </article>`;
  }).join('');
}

document.querySelector('#save-plan').addEventListener('click', () => {
  if (!currentAnalysis) return;
  const data = currentAnalysis;
  const entry = {
    id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: new Date().toISOString(),
    instrument: data.instrument_selected,
    timeframe: (data.timeframes || [data.timeframe]).join(' · '),
    tradingStyle: data.trading_style,
    analysisMethod: data.analysis_method,
    direction: data.direction,
    setup: data.setup,
    entry: data.entry_low === data.entry_high ? data.entry_low : `${data.entry_low} – ${data.entry_high}`,
    stop: data.stop_loss,
    target: data.take_profit_1,
    riskReward: data.risk_reward,
    currency: data.account.currency,
    status: 'Planned',
    pnl: null,
    notes: '',
  };
  journalEntries.unshift(entry);
  if (persistJournal()) {
    showToast('Plan saved in your local trade journal.');
    renderJournal();
  } else {
    journalEntries.shift();
  }
});

document.querySelector('#journal-link').addEventListener('click', event => {
  event.preventDefault();
  renderJournal();
  journalModal.classList.remove('hidden');
  document.querySelector('#journal-modal .journal-close').focus();
});
document.querySelector('#risk-link').addEventListener('click', event => {
  event.preventDefault();
  riskModal.classList.remove('hidden');
  document.querySelector('#risk-modal .journal-close').focus();
});
document.querySelectorAll('[data-close-journal]').forEach(button => button.addEventListener('click', () => journalModal.classList.add('hidden')));
function activateBottomNav(link) {
  document.querySelectorAll('.bottom-nav-item').forEach(item => {
    item.classList.remove('active');
    item.removeAttribute('aria-current');
  });
  link.classList.add('active');
  link.setAttribute('aria-current', 'page');
}
function closeRiskModal() {
  riskModal.classList.add('hidden');
  activateBottomNav(document.querySelector('.bottom-nav-item[href="#analysis"]'));
}
document.querySelectorAll('[data-close-risk]').forEach(button => button.addEventListener('click', closeRiskModal));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !journalModal.classList.contains('hidden')) journalModal.classList.add('hidden');
  if (event.key === 'Escape' && !riskModal.classList.contains('hidden')) closeRiskModal();
});
journalList.addEventListener('change', event => {
  const id = event.target.dataset.id;
  if (!id) return;
  const entry = journalEntries.find(item => item.id === id);
  if (!entry) return;
  if (event.target.matches('.journal-status')) entry.status = event.target.value;
  else if (event.target.matches('.journal-pnl')) entry.pnl = event.target.value === '' ? null : Number(event.target.value);
  else if (event.target.matches('.journal-note')) entry.notes = event.target.value.slice(0, 2000);
  else return;
  persistJournal();
  renderJournal();
});
journalList.addEventListener('click', event => {
  const button = event.target.closest('[data-delete]');
  if (!button) return;
  journalEntries = journalEntries.filter(entry => entry.id !== button.dataset.delete);
  persistJournal();
  renderJournal();
});
document.querySelector('#clear-journal').addEventListener('click', () => {
  if (!journalEntries.length || !window.confirm('Clear all saved journal entries from this browser?')) return;
  journalEntries = [];
  persistJournal();
  renderJournal();
});
updateJournalCount();

document.querySelectorAll('.bottom-nav-item').forEach(link => link.addEventListener('click', () => {
  activateBottomNav(link);
}));

function updateSizing() {
  const balance = Math.max(0, Number(document.querySelector('#balance').value) || 0);
  const risk = Math.max(0, Number(document.querySelector('#risk').value) || 0);
  const stop = Math.max(0, Number(document.querySelector('#stop-distance').value) || 0);
  const pipValue = Math.max(0, Number(document.querySelector('#pip-value').value) || 0);
  const currency = document.querySelector('#currency').value;
  const amount = balance * risk / 100;
  const lots = stop && pipValue ? amount / (stop * pipValue) : 0;
  document.querySelector('#currency-label').textContent = currency;
  document.querySelector('#pip-currency').textContent = currency;
  document.querySelector('#lot-size').innerHTML = `${lots.toFixed(2)} <small>lots</small>`;
  document.querySelector('#risk-amount').textContent = `${currency} ${amount.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}
['balance', 'risk', 'stop-distance', 'pip-value'].forEach(id => document.querySelector(`#${id}`).addEventListener('input', updateSizing));
document.querySelector('#currency').addEventListener('change', updateSizing);
updateSizing();
checkServer();
