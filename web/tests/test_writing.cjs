// Pure offset checks and the actual browser controller, with a small DOM test double.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const { editParts, validateResult } = require('../static/writing.js');
const source = readFileSync(join(__dirname, '../static/writing.js'), 'utf8');
const categories = {
  degree_adverb_misuse: { name: '程度副詞誤用', english: 'Degree-adverb misuse' },
  article_omission: { name: '冠詞遺漏', english: 'Missing a/an' },
};
const sentence = '🌿 I very enjoy quiet mornings.';
const failure = (status, text = sentence, mode = 'sample') => ({
  status, mode, original_text: text, reason_code: status === 'no_target_error' ? null : 'example',
  category: null, corrected_text: null, edit: null, location_kind: null, explanation_zh: null,
});
function success(text = sentence, mode = 'sample') {
  const start = Array.from(text.slice(0, text.indexOf('very'))).length;
  return { ...failure('ok', text, mode), reason_code: null, category: 'degree_adverb_misuse',
    corrected_text: text.replace('very', 'really'), edit: { span: [start, start + 4], replacement: 'really' },
    location_kind: 'span', explanation_zh: 'really 可以直接修飾 enjoy。' };
}

test('replacement offsets count code points, including emoji before the error', () => {
  assert.deepEqual(editParts(sentence, { span: [4, 8], replacement: 'really' }, 'span'), {
    before: '🌿 I ', removed: 'very', after: ' enjoy quiet mornings.', replacement: 'really',
    corrected: '🌿 I really enjoy quiet mornings.',
  });
  assert.equal(validateResult(success(), sentence, 'sample', categories).removed, 'very');
});

test('insertion, deletion, and boundary edits preserve every character outside the range', () => {
  const text = '🪴 Nora is illustrator.';
  const parts = editParts(text, { span: [10, 10], replacement: 'an ' }, 'insertion');
  assert.equal(parts.corrected, '🪴 Nora is an illustrator.');
  assert.equal(parts.removed, '');
  assert.equal(editParts('😀ab', { span: [1, 2], replacement: '' }, 'span').corrected, '😀b');
  assert.equal(editParts('😀', { span: [0, 0], replacement: 'Hi ' }, 'insertion').corrected, 'Hi 😀');
  assert.equal(editParts('😀', { span: [1, 1], replacement: '!' }, 'insertion').corrected, '😀!');
});

test('rejects invalid spans, incorrect insertion kinds, and no-op corrections', () => {
  for (const span of [[-1, 2], [3, 2], [0, 999], [0.5, 2], [true, 2], [NaN, 2], [0], [0, 1, 2]]) {
    assert.throws(() => editParts(sentence, { span, replacement: 'x' }, 'span'));
  }
  assert.throws(() => editParts(sentence, { span: [4, 8], replacement: 'really' }, 'insertion'));
  assert.throws(() => editParts(sentence, { span: [4, 4], replacement: 'x' }, 'span'));
  assert.throws(() => editParts(sentence, { span: [4, 8], replacement: 'very' }, 'span'));
  assert.throws(() => editParts('a', { span: [0, 1], replacement: '' }, 'span'));
});

test('rejects changed original text, mode mismatch, unknown category, and inconsistent correction', () => {
  for (const change of [
    { mode: 'live' }, { original_text: 'different' }, { category: 'constructor' },
    { corrected_text: 'whole sentence rewrite' }, { explanation_zh: '' },
    { explanation_zh: 'English-only explanation' }, { status: 'unknown' },
  ]) assert.throws(() => validateResult({ ...success(), ...change }, sentence, 'sample', categories));
  assert.throws(() => validateResult({ ...failure('abstained'), corrected_text: 'invented correction' }, sentence, 'sample', categories));
});

function node(tag = 'div') {
  const classes = new Set();
  return {
    tag, textContent: '', children: [], dataset: {}, attributes: {}, listeners: {}, value: '', hidden: false,
    disabled: false, classes,
    classList: {
      toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); },
      contains(name) { return classes.has(name); },
    },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; this.textContent = ''; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, handler) { this.listeners[name] = handler; },
    focus() { this.focused = true; },
    scrollIntoView(opts) { this.scrolled = true; this.scrollOptions = opts; },
  };
}
const textOf = element => element.textContent + element.children.map(textOf).join('');

function ui(mode = 'sample', { reviewer = false, bank = false, loading = false, reducedMotion = false } = {}) {
  const ids = ['writing-lab', 'sentence-input', 'analyze-sentence', 'writing-form', 'diagnosis-result',
    'category-metadata', 'writing-count', 'input-error', 'copy-status', 'copy-correction',
    'retry-analysis', 'try-another', 'analysis-loading', 'analysis-checking', 'analysis-generating-banner',
    'analysis-generating-category', 'diagnosis-success', 'diagnosis-alternatives',
    'result-kicker', 'result-symbol-spark', 'result-symbol-check', 'result-clean-badge',
    'original-sentence', 'corrected-sentence', 'insertion-label',
    'diagnosis-category', 'diagnosis-category-en', 'diagnosis-explanation', 'diagnosis-explanation-en', 'targeted-practice',
    'diagnosis-title', 'diagnosis-message', 'service-indicator', 'service-indicator-text', 'live-availability'];
  const nodes = Object.fromEntries(ids.map(id => [id, node()]));
  nodes['writing-lab'].dataset = { mode, maxLength: '500', reviewer: String(reviewer), modelLoading: String(loading) };
  if (bank) nodes['bank-sentence'] = node('select');
  nodes['category-metadata'].textContent = JSON.stringify(categories);
  const sample = node('button'); sample.dataset.sampleText = sentence;
  nodes['writing-lab'].querySelectorAll = () => [sample];
  const requests = [], copied = [], timers = [];
  let health = { model_ready: false, model_loading: true };
  let hold = false, release, offline = false, clipboardFails = false, customFetch = null;
  let respond = text => mode === 'live' ? failure('generation_failed', text, mode) : success(text);
  runInNewContext(source, {
    document: {
      querySelector: () => nodes['writing-lab'], getElementById: id => nodes[id],
      createElement: tag => node(tag), createTextNode: text => Object.assign(node('#text'), { textContent: text }),
    },
    window: {
      setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; },
      clearTimeout() {},
      matchMedia: () => ({ matches: reducedMotion }),
      requestAnimationFrame: fn => fn(),
    },
    AbortController, TextDecoder,
    navigator: { clipboard: { async writeText(text) { if (clipboardFails) throw Error('Blocked'); copied.push(text); } } },
    fetch: async (url, options) => {
      if (url === '/health') { requests.push({ url }); return { ok: true, json: async () => health }; }
      const { text } = JSON.parse(options.body);
      requests.push({ url, text });
      if (customFetch) return customFetch(text, options);
      if (hold) await new Promise(resolve => { release = resolve; });
      if (offline) throw Error('Offline');
      return { ok: mode !== 'live', status: mode === 'live' ? 503 : 200, json: async () => respond(text) };
    },
  });
  nodes['writing-form'].requestSubmit = () => nodes['writing-form'].listeners.submit({ preventDefault() {} });
  return { nodes, requests, copied, sample, timers, health(value) { health = value; },
    input(text) { nodes['sentence-input'].value = text; nodes['sentence-input'].listeners.input(); },
    submit: () => nodes['writing-form'].requestSubmit(),
    async click(id) { await nodes[id].listeners.click(); await new Promise(setImmediate); },
    respond(fn) { respond = fn; }, hold(value) { hold = value; }, release() { release(); },
    offline(value) { offline = value; }, clipboardFails(value) { clipboardFails = value; },
    customFetch(fn) { customFetch = fn; },
  };
}

test('empty/over-limit input never submits or truncates; counter counts emoji as one code point', async () => {
  const page = ui();
  page.input('   '); await page.submit();
  assert.equal(page.requests.length, 0);
  assert.equal(page.nodes['input-error'].hidden, false);
  page.input('😀'.repeat(501)); await page.submit();
  assert.equal(page.requests.length, 0);
  assert.equal(page.nodes['sentence-input'].value.length, 1002);
  assert.equal(page.nodes['writing-count'].textContent, '501 / 500 字');
  page.input('😀'.repeat(500));
  page.respond(text => failure('no_target_error', text)); await page.submit();
  assert.equal(page.requests.length, 1);
  assert.equal(page.requests[0].text, '😀'.repeat(500));
});

test('locks pending requests, renders the exact highlighted error, and links to the right lesson', async () => {
  const page = ui();
  page.input(sentence); page.hold(true);
  const pending = page.submit(); await page.submit();
  assert.equal(page.requests.length, 1);
  assert.equal(page.nodes['sentence-input'].disabled, true);
  assert.equal(page.sample.disabled, true);
  assert.equal(page.nodes['analysis-loading'].hidden, false);
  page.release(); await pending;
  assert.equal(page.nodes['sentence-input'].disabled, false);
  assert.equal(page.nodes['diagnosis-success'].hidden, false);
  const marked = page.nodes['original-sentence'].children.find(n => n.tag === 'mark');
  assert.equal(marked.textContent, 'very');
  assert.equal(textOf(page.nodes['corrected-sentence']), '🌿 I really enjoy quiet mornings.');
  assert.equal(page.nodes['targeted-practice'].href, '/practice/degree_adverb_misuse');
  assert.equal(page.nodes['analysis-loading'].hidden, true);
});

test('insertion has a visible accessible caret and copy contains only the corrected sentence', async () => {
  const page = ui(); const original = '🪴 Nora is illustrator.';
  page.input(original);
  page.respond(text => ({ ...success(), original_text: text, category: 'article_omission',
    edit: { span: [10, 10], replacement: 'an ' }, location_kind: 'insertion',
    corrected_text: '🪴 Nora is an illustrator.' }));
  await page.submit();
  const caret = page.nodes['original-sentence'].children.find(n => n.className === 'insertion-caret');
  assert.equal(caret.textContent, '▏');
  assert.equal(caret.attributes.role, 'img');
  assert.equal(page.nodes['insertion-label'].hidden, false);
  await page.click('copy-correction');
  assert.deepEqual(page.copied, ['🪴 Nora is an illustrator.']);
  assert.match(page.nodes['copy-correction'].textContent, /已複製/);
});

test('sentence markup is rendered as literal text and English explanation is rendered as text', async () => {
  const page = ui(); const original = '<img src=x> I very enjoy this.';
  page.input(original);
  page.respond(text => ({ ...success(text), explanation_en: '<b>English</b> explanation' }));
  await page.submit();
  assert.equal(textOf(page.nodes['original-sentence']), original);
  assert.equal(page.nodes['original-sentence'].children.some(n => n.tag === 'img'), false);
  assert.equal(page.nodes['diagnosis-explanation-en'].textContent, '<b>English</b> explanation');
});

test('every non-success state preserves input, hides corrections, and offers general practice', async () => {
  for (const status of ['no_target_error', 'abstained', 'invalid_input', 'unsupported_prediction', 'generation_failed']) {
    const page = ui(); page.input(sentence); page.respond(text => failure(status, text));
    await page.submit();
    assert.equal(page.nodes['sentence-input'].value, sentence);
    assert.equal(page.nodes['diagnosis-success'].hidden, true);
    assert.equal(page.nodes['diagnosis-alternatives'].hidden, false);
    assert.equal(textOf(page.nodes['corrected-sentence']), '');
    await page.click('copy-correction'); assert.equal(page.copied.length, 0);
  }
});

test('offline or unsafe responses do not fabricate corrections; retry preserves original input', async () => {
  const page = ui(); page.input(sentence); page.offline(true); await page.submit();
  assert.equal(page.nodes['retry-analysis'].hidden, false);
  assert.equal(page.nodes['sentence-input'].value, sentence);
  page.offline(false); await page.click('retry-analysis');
  assert.equal(page.nodes['diagnosis-success'].hidden, false);
  page.input(sentence); page.respond(text => ({ ...success(text), corrected_text: 'unvalidated rewrite' }));
  await page.submit();
  assert.equal(page.nodes['diagnosis-success'].hidden, true);
  assert.equal(textOf(page.nodes['corrected-sentence']), '');
});

test('live 503 remains an unavailable service response rather than a sample or a success', async () => {
  const page = ui('live'); page.input(sentence); await page.submit();
  assert.equal(page.nodes['diagnosis-success'].hidden, true);
  assert.match(page.nodes['diagnosis-message'].textContent, /尚未連接即時模型/);
  assert.equal(page.nodes['sentence-input'].value, sentence);
});

test('service_unavailable clears the ready indicator and reports the outage', async () => {
  const page = ui('live');
  page.nodes['writing-lab'].dataset.modelReady = 'true';
  page.input(sentence);
  page.respond(text => ({ ...failure('generation_failed', text, 'live'), reason_code: 'service_unavailable' }));
  await page.submit();
  assert.equal(page.nodes['writing-lab'].dataset.modelReady, 'false');
  assert.match(page.nodes['diagnosis-title'].textContent, /診斷服務暫時無法使用/);
  assert.equal(page.nodes['diagnosis-success'].hidden, true);
  assert.equal(page.nodes['sentence-input'].value, sentence);
});

test('a connected service and rejected generation get honest messages without saying models are disconnected', async () => {
  const page = ui('live');
  page.nodes['writing-lab'].dataset.modelReady = 'true';
  page.input(sentence); await page.submit();
  assert.match(page.nodes['diagnosis-message'].textContent, /無法完成這次的修正/);
  assert.doesNotMatch(page.nodes['diagnosis-message'].textContent, /尚未連接/);
  page.respond(text => ({ ...failure('generation_failed', text, 'live'), reason_code: 'invalid_generation' }));
  await page.submit();
  assert.match(page.nodes['diagnosis-message'].textContent, /修正結果沒有通過檢查/);
  assert.equal(page.nodes['diagnosis-success'].hidden, true);
  assert.equal(page.nodes['sentence-input'].value, sentence);
});

test('model prediction failures and busy requests give useful messages without blaming input', async () => {
  for (const [reason, title] of [
    ['invalid_prediction', /診斷結果沒有通過檢查/], ['service_busy', /系統忙碌中/],
  ]) {
    const page = ui('live');
    page.nodes['writing-lab'].dataset.modelReady = 'true';
    page.input(sentence);
    page.respond(text => ({ ...failure('generation_failed', text, 'live'), reason_code: reason }));
    await page.submit();
    assert.match(page.nodes['diagnosis-title'].textContent, title);
    assert.doesNotMatch(page.nodes['diagnosis-message'].textContent, /非空白的英文|尚未連接/);
    assert.equal(page.nodes['sentence-input'].value, sentence);
    assert.equal(page.nodes['diagnosis-success'].hidden, true);
    assert.equal(page.nodes['retry-analysis'].hidden, false);
    assert.equal(page.nodes['analyze-sentence'].disabled, false);
  }
});

test('bank selection fills exact input, resets the selection and locks while submitting', async () => {
  const page = ui('sample', { bank: true });
  page.nodes['bank-sentence'].value = sentence;
  page.nodes['bank-sentence'].listeners.change();
  assert.equal(page.nodes['sentence-input'].value, sentence);
  assert.equal(page.nodes['bank-sentence'].value, '');
  page.hold(true); const pending = page.submit();
  assert.equal(page.nodes['bank-sentence'].disabled, true);
  page.release(); await pending;
  assert.equal(page.nodes['bank-sentence'].disabled, false);
});

test('English explanation is rendered for learners and clears with stale results', async () => {
  const learner = ui();
  learner.input(sentence);
  learner.respond(text => ({ ...success(text), explanation_en: 'Bilingual explanation.' }));
  await learner.submit();
  assert.equal(learner.nodes['diagnosis-explanation-en'].textContent, 'Bilingual explanation.');
  learner.input('A new sentence.');
  assert.equal(learner.nodes['diagnosis-explanation-en'].textContent, '');
});

test('model token limits explain shortening without truncating the input', async () => {
  const page = ui();
  page.input(sentence);
  page.respond(text => ({ ...failure('unsupported_prediction', text), reason_code: 'input_too_long' }));
  await page.submit();
  assert.match(page.nodes['diagnosis-message'].textContent, /超過模型可以完整處理的長度/);
  assert.equal(page.nodes['sentence-input'].value, sentence);
  assert.equal(page.nodes['diagnosis-success'].hidden, true);
});

test('new input dismisses stale results and clipboard failure has an honest fallback', async () => {
  const page = ui(); page.input(sentence); await page.submit();
  page.clipboardFails(true); await page.click('copy-correction');
  assert.match(page.nodes['copy-status'].textContent, /手動複製/);
  page.input('A different sentence.');
  assert.equal(page.nodes['diagnosis-result'].hidden, true);
  assert.equal(textOf(page.nodes['corrected-sentence']), '');
  await page.click('try-another'); assert.equal(page.nodes['sentence-input'].value, '');
  page.sample.listeners.click(); assert.equal(page.nodes['sentence-input'].value, sentence);
});

const loadingReply = text => ({ ...failure('generation_failed', text, 'live'), reason_code: 'model_loading' });

test('while models load, the page says so, checks /health, and switches to ready in place', async () => {
  const page = ui('live', { loading: true });
  page.respond(loadingReply);
  page.input(sentence); await page.submit();
  assert.match(page.nodes['diagnosis-message'].textContent, /仍在載入中/);
  const checks = () => page.timers.filter(timer => timer.ms === 15000);
  assert.equal(checks().length, 1);
  await checks()[0].fn();
  assert.equal(checks().length, 2);
  page.health({ model_ready: true, model_loading: false });
  await checks()[1].fn();
  assert.equal(checks().length, 2);
  assert.equal(page.nodes['writing-lab'].dataset.modelReady, 'true');
  assert.equal(page.nodes['service-indicator-text'].textContent, '即時診斷已就緒 · Live ready');
  assert.match(page.nodes['live-availability'].textContent, /即時模型已連接/);
});

test('a failed load stops the checks and says the model is not connected', async () => {
  const page = ui('live', { loading: true });
  page.health({ model_ready: false, model_loading: false });
  await page.timers.find(timer => timer.ms === 15000).fn();
  assert.equal(page.nodes['writing-lab'].dataset.modelLoading, 'false');
  assert.equal(page.nodes['service-indicator-text'].textContent, '即時診斷尚未連接 · Offline');
  assert.equal(page.timers.filter(timer => timer.ms === 15000).length, 1);
});

test('the checks give up after 40 tries so a forgotten tab does not keep the GPU awake', async () => {
  const page = ui('live', { loading: true });
  for (let i = 0; i < 45; i++) {
    const pending = page.timers.filter(timer => timer.ms === 15000);
    if (pending.length <= i) break;
    await pending[i].fn();
  }
  assert.equal(page.requests.filter(request => request.url === '/health').length, 40);
});

test('a tab opened before scale-to-zero switches to loading and checks /health once', async () => {
  const page = ui('live');
  page.nodes['writing-lab'].dataset.modelReady = 'true';
  page.respond(loadingReply);
  page.input(sentence); await page.submit();
  assert.match(page.nodes['diagnosis-message'].textContent, /仍在載入中/);
  assert.equal(page.nodes['writing-lab'].dataset.modelReady, 'false');
  assert.equal(page.nodes['service-indicator-text'].textContent, '模型載入中，約需數分鐘 · Loading models...');
  await page.submit();
  assert.equal(page.timers.filter(timer => timer.ms === 15000).length, 1);
});

test('an error or unexpected /health reply keeps checking instead of giving up', async () => {
  const page = ui('live', { loading: true });
  page.health({ detail: 'proxy error' });
  await page.timers.find(timer => timer.ms === 15000).fn();
  assert.equal(page.nodes['writing-lab'].dataset.modelLoading, 'true');
  assert.equal(page.timers.filter(timer => timer.ms === 15000).length, 2);
});

test('without a warm-up, the page never checks /health', () => {
  assert.equal(ui('live').timers.length, 0);
});

test('no_target_error renders a clear error-free success state with checkmark and badge', async () => {
  const page = ui();
  page.input('The lantern is very bright.');
  page.respond(text => failure('no_target_error', text));
  await page.submit();
  assert.equal(page.nodes['diagnosis-result'].classList.contains('is-clean'), true);
  assert.equal(page.nodes['result-clean-badge'].hidden, false);
  assert.equal(page.nodes['result-symbol-check'].hidden, false);
  assert.equal(page.nodes['result-symbol-spark'].hidden, true);
  assert.equal(page.nodes['result-kicker'].textContent, 'LOOKS GREAT');
  assert.match(page.nodes['diagnosis-title'].textContent, /沒有偵測到目標錯誤/);
});

test('streaming generating event shows the prominent Model 2 banner before final result', async () => {
  const page = ui('live');
  page.input(sentence);
  const enc = new TextEncoder();
  let releaseResult;
  const resultGate = new Promise(resolve => { releaseResult = resolve; });
  const chunks = [
    async () => ({ value: enc.encode(JSON.stringify({ event: 'generating', category: 'degree_adverb_misuse' }) + '\n'), done: false }),
    async () => {
      await resultGate;
      return { value: enc.encode(JSON.stringify({ event: 'result', status_code: 200, data: success(sentence, 'live') }) + '\n'), done: false };
    },
    async () => ({ value: undefined, done: true }),
  ];
  let idx = 0;
  page.customFetch(async () => ({
    ok: true,
    status: 200,
    headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/x-ndjson' : null },
    body: { getReader: () => ({ read: () => chunks[idx++]() }) },
  }));
  const pending = page.submit();
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  assert.equal(page.nodes['analysis-loading'].classList.contains('is-generating'), true);
  assert.equal(page.nodes['analysis-generating-banner'].hidden, false);
  assert.equal(page.nodes['analysis-checking'].hidden, true);
  assert.match(page.nodes['analysis-generating-category'].textContent, /程度副詞誤用/);
  releaseResult();
  await pending;
  assert.equal(page.nodes['analysis-loading'].hidden, true);
  assert.equal(page.nodes['diagnosis-success'].hidden, false);
});

test('scrolls smoothly to results unless prefers-reduced-motion is enabled', async () => {
  const smoothPage = ui();
  smoothPage.input(sentence);
  await smoothPage.submit();
  assert.equal(smoothPage.nodes['diagnosis-result'].scrollOptions.block, 'start');
  assert.equal(smoothPage.nodes['diagnosis-result'].scrollOptions.behavior, 'smooth');

  const reducedPage = ui('sample', { reducedMotion: true });
  reducedPage.input(sentence);
  await reducedPage.submit();
  assert.equal(reducedPage.nodes['diagnosis-result'].scrollOptions.block, 'start');
  assert.equal(reducedPage.nodes['diagnosis-result'].scrollOptions.behavior, 'auto');
});
