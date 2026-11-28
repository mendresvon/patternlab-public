// Optional, dependency-free JS tests: node --test web/tests/test_progress.cjs
// Run the actual browser script with a tiny DOM/storage test double.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '../static/app.js'), 'utf8');
const KEY = 'patternlab.progress.v1';

function element(dataset = {}) {
  return {
    dataset, textContent: '', hidden: false, listeners: {}, attributes: {},
    classList: { add() {}, remove() {}, contains() { return false; } },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, handler) { this.listeners[name] = handler; },
    showModal() { this.open = true; },
  };
}

function dashboard(raw = null, blocked = false, writeBlocked = false) {
  const selectors = ['.nav-shell', '.menu-toggle', '#category-metadata',
    '[data-storage-note]', '[data-accuracy-caption]', '[data-continue-title]',
    '[data-continue-eyebrow]', '[data-continue-description]', '[data-continue-link]',
    '.reset-progress', '#reset-dialog', '.toast'];
  const nodes = Object.fromEntries(selectors.map(selector => [selector, element()]));
  nodes['#category-metadata'].textContent = JSON.stringify({
    article_omission: { name: '冠詞遺漏' }, degree_adverb_misuse: { name: '程度副詞誤用' },
  });
  const stats = ['sessions', 'accuracy', 'xp'].map(stat => element({ stat }));
  const chips = ['article_omission', 'degree_adverb_misuse'].map(categoryProgress => element({ categoryProgress }));
  const store = new Map([['another-app', 'keep me']]);
  if (raw !== null) store.set(KEY, raw);
  const events = {};
  const browserWindow = {
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: (name, callback) => { events[name] = callback; },
    setTimeout() {},
  };
  runInNewContext(source, {
    document: {
      querySelector: selector => nodes[selector] || null,
      querySelectorAll: selector => selector === '[data-stat]' ? stats : chips,
    },
    window: browserWindow,
    localStorage: {
      getItem(key) { if (blocked) throw new Error('Blocked'); return store.get(key) || null; },
      removeItem(key) { if (blocked) throw new Error('Blocked'); store.delete(key); },
      setItem(key, value) { if (blocked || writeBlocked) throw new Error('Blocked'); store.set(key, value); },
    },
  });
  return {
    nodes, stats, chips, store, events, save: browserWindow.PatternLabProgress.saveCompletedSession,
    values: () => Object.fromEntries(stats.map(node => [node.dataset.stat, node.textContent])),
    reset(value) { nodes['#reset-dialog'].returnValue = value; nodes['#reset-dialog'].listeners.close(); },
  };
}

function session(id, correct, category = 'article_omission', date = '2026-10-16T12:00:00Z') {
  return { id, category, correct, total: 5, completed_at: date };
}
const progress = sessions => JSON.stringify({ version: 1, xp: 999999, sessions });

test('empty progress shows a dash and does not create stored progress', () => {
  const ui = dashboard();
  assert.deepEqual(ui.values(), { sessions: 0, accuracy: '-', xp: 0 });
  assert.equal(ui.store.has(KEY), false);
});

test('deduplicates completed sessions, derives XP, and sorts latest by time', () => {
  const latest = session('new', 4, 'degree_adverb_misuse', '2026-10-16T13:00:00Z');
  const raw = progress([latest, session('old', 1), latest]);
  const ui = dashboard(raw);
  assert.deepEqual(ui.values(), { sessions: 2, accuracy: '50%', xp: 50 });
  assert.equal(ui.nodes['[data-continue-link]'].href, '/practice/degree_adverb_misuse');
  assert.equal(ui.chips[1].textContent, '上次答對 4 / 5 題');
  assert.equal(ui.store.get(KEY), raw);
});

test('incomplete, impossible, unknown, and malformed sessions cannot award XP', () => {
  const ui = dashboard(progress([
    { ...session('short', 2), total: 3 }, session('negative', -1), session('over', 6),
    session('fraction', 2.5), session('unknown', 4, '../../writing'),
    session('invalid-date', 4, 'article_omission', 'not a date'), null, {},
  ]));
  assert.deepEqual(ui.values(), { sessions: 0, accuracy: '-', xp: 0 });
  assert.equal(ui.nodes['[data-storage-note]'].hidden, false);
});

test('rounds accuracy only after summing the answers', () => {
  const ui = dashboard(progress([session('a', 1), session('b', 1), session('c', 0)]));
  assert.equal(ui.values().accuracy, '13%');
});

test('corrupt or future-version storage stays intact with an explanatory notice', () => {
  for (const raw of ['{broken', 'null', '{"version":2,"sessions":[]}', '{"version":1,"sessions":{}}']) {
    const ui = dashboard(raw);
    assert.equal(ui.values().accuracy, '-');
    assert.equal(ui.nodes['[data-storage-note]'].hidden, false);
    assert.equal(ui.store.get(KEY), raw);
  }
});

test('blocked browser storage does not break the dashboard or claim reset success', () => {
  const ui = dashboard(null, true);
  assert.equal(ui.values().sessions, 0);
  assert.equal(ui.nodes['[data-storage-note]'].hidden, false);
  ui.reset('reset');
  assert.match(ui.nodes['.toast'].textContent, /進度未重設/);
});

test('reset cancellation preserves data; confirmation removes only this app key', () => {
  const raw = progress([session('a', 5)]);
  const ui = dashboard(raw);
  ui.reset('cancel');
  assert.equal(ui.store.get(KEY), raw);
  ui.reset('reset');
  assert.equal(ui.store.has(KEY), false);
  assert.equal(ui.store.get('another-app'), 'keep me');
  assert.deepEqual(ui.values(), { sessions: 0, accuracy: '-', xp: 0 });
  assert.equal(ui.nodes['[data-continue-link]'].href, '/practice/article_omission');
});

test('cross-tab updates and back navigation refresh derived progress', () => {
  const ui = dashboard();
  ui.store.set(KEY, progress([session('a', 3)]));
  ui.events.storage({ key: KEY });
  assert.equal(ui.values().xp, 30);
  ui.events.pageshow();
  assert.equal(ui.values().xp, 30);
  assert.equal(ui.values().sessions, 1);
  ui.store.delete(KEY);
  ui.events.storage({ key: null });
  assert.equal(ui.values().accuracy, '-');
});

test('completed rounds save summaries once, derive XP, and preserve other apps', () => {
  const ui = dashboard();
  const completed = { ...session('round-1', 3), answers: ['private learner answer'] };
  assert.equal(ui.save(completed).saved, true);
  assert.equal(ui.save(completed).saved, true);
  assert.deepEqual(ui.values(), { sessions: 1, accuracy: '60%', xp: 30 });
  const saved = JSON.parse(ui.store.get(KEY));
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.xp, 30);
  assert.equal(ui.store.get(KEY).includes('private learner answer'), false);
  assert.equal(ui.store.get('another-app'), 'keep me');
});

test('new completions merge current storage and reject incomplete summaries', () => {
  const ui = dashboard();
  ui.store.set(KEY, progress([session('other-tab', 2)]));
  assert.equal(ui.save(session('this-tab', 4, 'degree_adverb_misuse')).saved, true);
  assert.equal(ui.save({ ...session('incomplete', 1), total: 2 }).saved, false);
  assert.deepEqual(ui.values(), { sessions: 2, accuracy: '60%', xp: 60 });
});

test('unreadable storage is not overwritten and failures never claim a save', () => {
  for (const raw of ['{broken', progress([session('bad', 9)])]) {
    const ui = dashboard(raw);
    assert.equal(ui.save(session('new', 5)).saved, false);
    assert.equal(ui.store.get(KEY), raw);
  }
  assert.equal(dashboard(null, true).save(session('new', 5)).saved, false);
  const full = dashboard(null, false, true);
  assert.equal(full.save(session('new', 5)).saved, false);
  assert.equal(full.store.has(KEY), false);
  assert.equal(full.values().sessions, 0);
});
