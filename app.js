const fileInput = document.querySelector('#chart-file');
const dropzone = document.querySelector('#dropzone');
const analyzeButton = document.querySelector('#analyze-button');
const uploadVisual = document.querySelector('#upload-visual');
const dropCopy = document.querySelector('.drop-copy');
const toast = document.querySelector('#toast');
const apiStatus = document.querySelector('#api-status');
const topApiStatus = document.querySelector('#top-api-status');
let selectedFile = null;
let previewUrl = null;
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 4000);
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
}

function setFile(file) {
  if (!file) return;
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    showToast('Choose a PNG, JPG or WEBP chart screenshot.');
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    showToast('This image is over 10 MB. Choose a smaller screenshot.');
    return;
  }
  selectedFile = file;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  uploadVisual.style.background = `center / cover no-repeat url("${previewUrl}")`;
  uploadVisual.style.borderRadius = '8px';
  uploadVisual.style.width = '55px';
  uploadVisual.style.height = '42px';
  uploadVisual.querySelectorAll('.upload-arrow,.upload-orbit').forEach(el => el.style.display = 'none');
  dropCopy.innerHTML = `<b>${escapeHtml(file.name)}</b><span>${(file.size / 1024 / 1024).toFixed(2)} MB · <u>change image</u></span>`;
  analyzeButton.disabled = false;
}

async function checkServer() {
  try {
    const response = await fetch('/api/health');
    const status = await response.json();
    apiStatus.innerHTML = `<i></i> ${status.configured ? 'API KEY SET' : 'ADD API KEY'}`;
    topApiStatus.innerHTML = `<i></i> ${status.configured ? 'OpenAI API configured' : 'OpenAI API key required'}`;
    apiStatus.classList.toggle('api-ready', status.configured);
    if (!status.configured) apiStatus.title = 'Set OPENAI_API_KEY in .env and restart Boma.';
  } catch {
    apiStatus.innerHTML = '<i></i> SERVER OFFLINE';
    topApiStatus.innerHTML = '<i></i> Server offline';
    apiStatus.title = 'Run python3 server.py to start Boma.';
  }
}

fileInput.addEventListener('change', () => setFile(fileInput.files[0]));
['dragenter', 'dragover'].forEach(type => dropzone.addEventListener(type, event => {
  event.preventDefault();
  dropzone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach(type => dropzone.addEventListener(type, event => {
  event.preventDefault();
  dropzone.classList.remove('dragging');
}));
dropzone.addEventListener('drop', event => setFile(event.dataTransfer.files[0]));

document.querySelectorAll('.timeframes button').forEach(button => button.addEventListener('click', () => {
  document.querySelectorAll('.timeframes button').forEach(item => item.classList.remove('selected'));
  button.classList.add('selected');
}));

function setText(selector, value, fallback = '—') {
  document.querySelector(selector).textContent = value || fallback;
}

function renderAnalysis(data) {
  setText('#result-pair', data.instrument_selected.replace('/', ' / '));
  setText('#result-time', `${data.timeframe} chart · ${data.instrument_seen || data.instrument_selected}`);
  const direction = data.direction;
  setText('#bias', direction === 'bullish' ? 'Bullish scenario' : direction === 'bearish' ? 'Bearish scenario' : 'No clear bias');
  document.querySelector('#bias').className = direction === 'bullish' ? 'buy-text' : direction === 'bearish' ? 'sell-text' : 'neutral-text';
  setText('#confidence', `CLARITY ${data.confidence}%`);
  setText('#confidence-value', `${data.confidence}%`);
  setText('#setup-text', data.setup);
  setText('#readable-tag', data.chart_readable ? 'CHART READ' : 'LOW LEGIBILITY');
  setText('#entry-level', data.entry_low === data.entry_high ? data.entry_low : `${data.entry_low} – ${data.entry_high}`);
  setText('#stop-level', data.stop_loss);
  setText('#target-level', data.take_profit_1);
  setText('#second-target', `Target 2 · ${data.take_profit_2 || '—'}`);
  setText('#observations', (data.observations || []).join(' · '));
  setText('#confirmation', `Confirm: ${data.confirmation}`);
  setText('#invalidation', `Invalidation: ${data.invalidation}`);
  setText('#analysis-caution', data.caution || 'Educational market information only. Verify every level on your platform.');
  document.querySelector('#empty-preview').classList.add('hidden');
  document.querySelector('#analysis-result').classList.remove('hidden');
  document.querySelector('#analysis-result').scrollTop = 0;
}

analyzeButton.addEventListener('click', async () => {
  if (!selectedFile || analyzeButton.disabled) return;
  const selected = document.querySelector('.timeframes .selected');
  const form = new FormData();
  form.append('image', selectedFile, selectedFile.name);
  form.append('instrument', document.querySelector('#pair').value);
  form.append('timeframe', selected.textContent);
  form.append('balance', document.querySelector('#balance').value);
  form.append('currency', document.querySelector('#currency').value);
  form.append('risk_percent', document.querySelector('#risk').value);
  form.append('stop_distance', document.querySelector('#stop-distance').value);
  form.append('pip_value', document.querySelector('#pip-value').value);
  analyzeButton.disabled = true;
  analyzeButton.querySelector('span:first-child').textContent = 'Reading chart…';
  try {
    const response = await fetch('/api/analyze', {method: 'POST', body: form});
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not analyze the screenshot.');
    renderAnalysis(payload.analysis);
    showToast('Chart analysis is ready. Review the levels before trading.');
  } catch (error) {
    showToast(error.message || 'Could not reach Boma. Check that the server is running.');
  } finally {
    analyzeButton.disabled = !selectedFile;
    analyzeButton.querySelector('span:first-child').textContent = 'Analyze chart';
  }
});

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
