// Exercise the actual quiz controller: scoring boundaries, async failures, and retries.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(join(__dirname, '../static/practice.js'), 'utf8');

function node(tag = 'div') {
  const classes = new Set();
  return {
    tag, children: [], listeners: {}, hidden: false, disabled: false, textContent: '',
    dataset: {}, attributes: {}, value: '', checked: false,
    classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, callback) { this.listeners[name] = callback; },
    focus() { this.focused = true; },
  };
}

function quiz({ uuidAvailable = true, cryptoAvailable = true } = {}) {
  const ids = ['practice-session', 'lesson', 'start-practice', 'practice-again', 'answer-fields',
    'check-answer', 'next-question', 'round-error', 'quiz-workspace', 'quiz-results', 'quiz-error',
    'question-index', 'question-prompt', 'question-sentence', 'answer-controls', 'quiz-title',
    'answer-form', 'answer-feedback', 'feedback-title', 'feedback-answer', 'feedback-explanation',
    'save-status', 'retry-save', 'result-score', 'result-accuracy', 'result-xp', 'missed-items',
    'review-title', 'results-title', 'back-to-lesson'];
  const nodes = Object.fromEntries(ids.map(id => [id, node()]));
  nodes['practice-session'].dataset.category = 'degree_adverb_misuse';
  const steps = Array.from({ length: 5 }, () => node());
  const descend = element => [element, ...element.children.flatMap(descend)];
  const inputs = () => descend(nodes['answer-controls']).filter(n => n.tag === 'input');
  nodes['practice-session'].querySelector = () => inputs().find(input => input.checked) || null;
  const questions = Array.from({ length: 5 }, (_, index) => ({
    id: `q${index}`, type: index < 3 ? 'multiple_choice' : 'fill_blank',
    prompt_zh: '選出適當的字。', sentence: 'I ___ like this game.',
    ...(index < 3 ? { options: [{ id: 'a', text: 'really' }, { id: 'b', text: 'very' }] } : {}),
  }));
  const requests = [], saves = [];
  let fail = false, hold = false, release, saveWorks = true, sequence = 0;
  const fetchMock = async (url, options) => {
    requests.push({ url, options });
    if (hold) await new Promise(resolve => { release = resolve; });
    if (fail) throw new Error('Offline');
    if (url.endsWith('/round')) return { ok: true, json: async () => ({ category: 'degree_adverb_misuse', questions }) };
    const answer = JSON.parse(options.body).answer;
    return { ok: true, json: async () => ({ correct: answer === 'a' || answer === 'really',
      correct_answer: 'really', explanation_zh: 'really 可以修飾 like。' }) };
  };
  runInNewContext(source, {
    document: {
      querySelector: () => nodes['practice-session'],
      querySelectorAll: () => steps,
      getElementById: id => nodes[id] || descend(nodes['answer-controls']).find(n => n.id === id),
      createElement: tag => node(tag),
    },
    window: {
      setTimeout() { return 1; }, clearTimeout() {},
      PatternLabProgress: { saveCompletedSession(summary) { saves.push(summary); return { saved: saveWorks, message: saveWorks ? 'saved' : 'not saved' }; } },
    },
    fetch: fetchMock, AbortController,
    ...(cryptoAvailable ? { crypto: uuidAvailable ? { randomUUID: () => `round-${++sequence}` } : {} } : {}),
  });
  return {
    nodes, requests, saves,
    click: id => nodes[id].listeners.click(),
    answer(value = 'a') { const choices = inputs(); const target = choices.find(input => input.value === value) || choices[0]; target.value = value; target.checked = true; },
    submit: () => nodes['answer-form'].listeners.submit({ preventDefault() {} }),
    fail(value) { fail = value; }, hold(value) { hold = value; }, release() { release(); },
    saveWorks(value) { saveWorks = value; },
  };
}

test('locks successful checks, records first attempts, and saves only after five answers', async () => {
  const ui = quiz();
  await ui.click('start-practice');
  for (let index = 0; index < 5; index++) {
    ui.answer(index === 1 ? 'b' : index < 3 ? 'a' : 'really');
    await ui.submit();
    assert.equal(ui.nodes['answer-fields'].disabled, true);
    const requests = ui.requests.length;
    await ui.submit();
    assert.equal(ui.requests.length, requests, 'a checked question cannot be scored twice');
    assert.equal(ui.saves.length, 0, 'no incomplete round is saved');
    await ui.click('next-question');
  }
  assert.equal(ui.nodes['result-score'].textContent, '4/5');
  assert.equal(ui.nodes['result-xp'].textContent, '+40 XP');
  assert.equal(ui.saves.length, 1);
  assert.equal(ui.saves[0].correct, 4);
  assert.equal(ui.nodes['missed-items'].children.length, 1);
  assert.equal(ui.nodes['quiz-results'].hidden, false);
});

test('pending and failed submissions never double-score or advance', async () => {
  const ui = quiz();
  await ui.click('start-practice');
  ui.answer('a');
  ui.hold(true);
  const pending = ui.submit();
  await ui.submit();
  assert.equal(ui.requests.length, 2, 'one round request and one check');
  assert.equal(ui.nodes['check-answer'].disabled, true);
  ui.fail(true);
  ui.release();
  await pending;
  assert.equal(ui.nodes['quiz-error'].hidden, false);
  assert.equal(ui.nodes['answer-fields'].disabled, false);
  assert.equal(ui.nodes['question-index'].textContent, '第 1 / 5 題');
  assert.equal(ui.saves.length, 0);
  ui.hold(false); ui.fail(false);
  await ui.submit();
  await ui.click('next-question');
  assert.equal(ui.nodes['question-index'].textContent, '第 2 / 5 題');
});

test('unavailable rounds can retry, and abandoned rounds do not save', async () => {
  const ui = quiz();
  ui.fail(true);
  await ui.click('start-practice');
  assert.equal(ui.nodes['round-error'].hidden, false);
  assert.equal(ui.nodes['start-practice'].disabled, false);
  ui.fail(false);
  await ui.click('start-practice');
  ui.answer('a'); await ui.submit();
  await ui.click('back-to-lesson');
  assert.equal(ui.nodes.lesson.hidden, false);
  assert.equal(ui.saves.length, 0);
});

test('storage retries retain the same completion ID and repeated rounds get new IDs', async () => {
  const ui = quiz();
  ui.saveWorks(false);
  await ui.click('start-practice');
  for (let i = 0; i < 5; i++) {
    ui.answer(i < 3 ? 'a' : 'really'); await ui.submit(); await ui.click('next-question');
  }
  assert.equal(ui.nodes['retry-save'].hidden, false);
  assert.equal(ui.nodes['result-score'].textContent, '5/5');
  assert.equal(ui.nodes['missed-items'].children.length, 0);
  ui.saveWorks(true);
  await ui.click('retry-save');
  assert.equal(ui.saves[0].id, ui.saves[1].id);
  assert.equal(ui.nodes['retry-save'].hidden, true);
  await ui.click('practice-again');
  assert.equal(ui.nodes['question-index'].textContent, '第 1 / 5 題');
  assert.equal(ui.nodes['quiz-results'].hidden, true);
  for (let i = 0; i < 5; i++) {
    ui.answer(i < 3 ? 'a' : 'really'); await ui.submit(); await ui.click('next-question');
  }
  assert.notEqual(ui.saves[0].id, ui.saves[2].id);
});

for (const cryptoAvailable of [true, false]) test(`HTTP practice works without randomUUID (crypto present: ${cryptoAvailable})`, async () => {
  const ui = quiz({ uuidAvailable: false, cryptoAvailable });
  for (let round = 0; round < 2; round++) {
    await ui.click(round ? 'practice-again' : 'start-practice');
    assert.equal(ui.nodes['practice-session'].hidden, false);
    assert.equal(ui.nodes['round-error'].hidden, true);
    for (let i = 0; i < 5; i++) {
      ui.answer(i < 3 ? 'a' : 'really'); await ui.submit(); await ui.click('next-question');
    }
  }
  assert.equal(ui.saves.length, 2);
  assert.equal(typeof ui.saves[0].id, 'string');
  assert.ok(ui.saves[0].id.length > 0 && ui.saves[0].id.length <= 200);
  assert.notEqual(ui.saves[0].id, ui.saves[1].id);
  await ui.click('retry-save');
  assert.equal(ui.saves[1].id, ui.saves[2].id);
});

test('zero correct answers still completes a round, awards no XP, and reviews all five', async () => {
  const ui = quiz();
  await ui.click('start-practice');
  for (let i = 0; i < 5; i++) {
    ui.answer(i < 3 ? 'b' : 'very'); await ui.submit(); await ui.click('next-question');
  }
  assert.equal(ui.nodes['result-score'].textContent, '0/5');
  assert.equal(ui.nodes['result-accuracy'].textContent, '0%');
  assert.equal(ui.nodes['result-xp'].textContent, '+0 XP');
  assert.equal(ui.nodes['missed-items'].children.length, 5);
  assert.equal(ui.saves.length, 1);
  assert.equal(ui.saves[0].correct, 0);
});
