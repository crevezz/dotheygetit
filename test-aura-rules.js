'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const aura = require('./aura');
const data = require('./aura-data');

test('green, amber and red use the config, and red still pays for trying', () => {
  assert.equal(aura.award({ level: 'green' }).mark, aura.AURA.green);
  assert.equal(aura.award({ level: 'amber' }).mark, aura.AURA.amber);
  assert.equal(aura.award({ level: 'red' }).mark, aura.AURA.red);
  assert.equal(aura.award({ level: 'green' }).total, 10);
  assert.equal(aura.award({ level: 'amber' }).total, 5);
  assert.equal(aura.award({ level: 'red' }).total, 2);
  assert.equal(aura.AURA.red, 2);
});

test('speed and time never change the total', () => {
  const plain = aura.award({ level: 'green', previousLevel: 'red', streakCount: 5, bonusCorrect: 1 });
  const rushed = aura.award({ level: 'green', previousLevel: 'red', streakCount: 5, bonusCorrect: 1, seconds: 4, speed: 99, minutes: 1 });
  assert.equal(rushed.total, plain.total);
  assert.equal(rushed.speed, undefined);
  assert.equal(rushed.seconds, undefined);
  assert.equal(plain.total, 10 + 5 + 10 + 3);
});

test('improvement is only red or amber last time, then green', () => {
  assert.equal(aura.improvementPoints('red', 'green'), 5);
  assert.equal(aura.improvementPoints('amber', 'green'), 5);
  assert.equal(aura.improvementPoints('green', 'green'), 0);
  assert.equal(aura.improvementPoints('', 'green'), 0);
  assert.equal(aura.improvementPoints('red', 'amber'), 0);
  assert.equal(aura.improvementPoints('red', 'red'), 0);
});

test('a streak pays every 5 finished lessons, and an open check does not break it', () => {
  assert.equal(aura.streakPoints(4), 0);
  assert.equal(aura.streakPoints(5), 10);
  assert.equal(aura.streakPoints(6), 0);
  assert.equal(aura.streakPoints(10), 10);
  assert.equal(aura.displayStreak([true, true, true, true, true]), 5);
  assert.equal(aura.displayStreak([true, true, true, true, false]), 4);
  assert.equal(aura.displayStreak([true, false, true]), 1);
  assert.equal(aura.trailingStreak([true, false, true]), 1);
});

test('bonus questions pay per correct answer, and they stop at the cap', () => {
  assert.equal(aura.award({ level: 'amber', bonusCorrect: 2 }).bonus, 6);
  assert.equal(aura.award({ level: 'red', bonusCorrect: 9 }).bonusCorrect, aura.AURA.bonusCap);
  assert.equal(aura.award({ level: 'red', bonusCorrect: 9 }).bonus, aura.AURA.bonusCap * aura.AURA.bonusCorrect);
});

test('fair aura is the sum, and the board is one class ordered by it', () => {
  const rows = aura.rankBoard([
    { id: 'b', name: 'B', aura: 12 },
    { id: 'a', name: 'A', aura: 40 },
    { id: 'c', name: 'C', aura: 12 }
  ]);
  assert.equal(rows[0].id, 'a');
  assert.deepEqual(rows.slice(1).map(r => r.id), ['b', 'c']);
  assert.equal(aura.fairAura([{ total: 10 }, { total: 5 }, { total: 2 }]), 17);
});

test('quiet mode hides the name from everyone else', () => {
  const row = { id: 'hana', name: 'HanaPelling', quiet: true, aura: 10 };
  assert.equal(aura.boardName(row, 'other'), 'Quiet');
  assert.equal(aura.boardName(row, 'hana'), 'HanaPelling');
  assert.equal(aura.boardName({ id: 'x', name: 'Otto', quiet: false }, 'other'), 'Otto');
});

test('under 13 is yes or no, never a date', () => {
  assert.equal(aura.readUnder13('yes'), true);
  assert.equal(aura.readUnder13('no'), false);
  assert.equal(aura.readUnder13(true), true);
  assert.equal(aura.readUnder13('2014-03-02'), null);
  assert.equal(aura.readUnder13(''), null);
  assert.equal(aura.validEmail('parent@example.com'), 'parent@example.com');
  assert.equal(aura.validEmail('not-an-email'), '');
});

test('the same rules recompute a class: streak, improvement, and no second class', () => {
  const store = {
    classes: [
      { id: 'c', code: 'oak', name: 'Oak', teacherId: 't' },
      { id: 'd', code: 'elm', name: 'Elm', teacherId: 't' }
    ],
    sessions: [], pupils: [], stuck: [], consents: [], teachers: [], tokens: {}
  };
  function sit(classId, topic, name, level, bonus) {
    const session = {
      id: classId + store.sessions.length,
      classId, topic,
      createdAt: store.sessions.length + 1,
      students: [{ name, auraEligible: true, bonusCorrect: bonus || 0, verdict: { level } }]
    };
    store.sessions.push(session);
    data.recomputeClass(store, classId);
    return session.students[0].aura;
  }
  const totals = [];
  for (let i = 0; i < 5; i++) totals.push(sit('c', 'Fractions', 'Maya', 'green').total);
  assert.deepEqual(totals, [10, 10, 10, 10, 20]);
  assert.equal(data.summaryFor(store, 'c', 'maya').fairAura, 60);
  assert.equal(data.summaryFor(store, 'c', 'maya').effort, 5);
  assert.equal(data.summaryFor(store, 'c', 'maya').streak, 5);

  assert.equal(sit('c', 'Fractions', 'Ivy', 'red').total, 2);
  const better = sit('c', 'Fractions', 'Ivy', 'green');
  assert.equal(better.mark, 10);
  assert.equal(better.improvement, 5);
  assert.equal(better.streak, 0);

  sit('d', 'Rivers', 'Nia', 'green');
  store.pupils.push(
    { id: 'maya', classId: 'c', name: 'Maya', nameKey: 'maya', quiet: true },
    { id: 'ivy', classId: 'c', name: 'Ivy', nameKey: 'ivy', quiet: false },
    { id: 'nia', classId: 'd', name: 'Nia', nameKey: 'nia', quiet: false }
  );
  const board = data.boardFor(store, 'c', 'ivy');
  assert.deepEqual(board.map(r => r.name), ['Quiet', 'Ivy']);
  assert.equal(board[0].fairAura, 60);
  assert.equal(JSON.stringify(board).includes('Maya'), false);
  assert.equal(JSON.stringify(board).includes('Nia'), false);
});
