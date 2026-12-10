'use strict';

const crypto = require('crypto');
const aura = require('./aura');

function rid(n) { return crypto.randomBytes(n || 8).toString('hex'); }

function ensure(store) {
  if (!store || typeof store !== 'object') return;
  if (!Array.isArray(store.pupils)) store.pupils = [];
  if (!Array.isArray(store.stuck)) store.stuck = [];
  if (!Array.isArray(store.consents)) store.consents = [];
}

function nameKey(name) { return String(name || '').trim().toLowerCase(); }

function topicKey(topic) { return String(topic || '').trim().toLowerCase(); }

function cleanName(name) {
  const s = String(name || '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 60) return '';
  return s;
}

function sessionsOf(store, classId) {
  return (store.sessions || [])
    .filter(s => s.classId === classId)
    .slice()
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id)));
}

function latestSession(store, classId) {
  const list = sessionsOf(store, classId);
  return list.length ? list[list.length - 1] : null;
}

function classByCode(store, code) {
  const c = String(code || '').trim().toLowerCase();
  if (!c) return null;
  return (store.classes || []).find(x => x.code === c) || null;
}

function effectiveLevel(st) {
  if (!st) return '';
  return aura.levelOf(st.teacherLevel || (st.verdict && st.verdict.level) || '');
}

function awardRow(session, key) {
  return ((session && session.students) || []).find(st => nameKey(st.name) === key && st.auraEligible) || null;
}

function recomputePupil(store, classId, key) {
  ensure(store);
  const topicPrev = {};
  const flags = [];
  for (const session of sessionsOf(store, classId)) {
    const row = awardRow(session, key);
    const level = effectiveLevel(row);
    const done = !!(row && level);
    flags.push(done);
    if (!row) continue;
    if (!done) {
      row.aura = null;
      continue;
    }
    const tk = topicKey(session.topic);
    const streakCount = aura.trailingStreak(flags);
    row.aura = aura.award({
      level,
      previousLevel: topicPrev[tk] || '',
      streakCount,
      bonusCorrect: Number(row.bonusCorrect) || 0
    });
    topicPrev[tk] = level;
  }
}

function recomputeClass(store, classId) {
  ensure(store);
  const keys = new Set();
  (store.pupils || []).forEach(p => { if (p.classId === classId) keys.add(p.nameKey); });
  (store.sessions || []).forEach(s => {
    if (s.classId !== classId) return;
    (s.students || []).forEach(st => { if (st.auraEligible) keys.add(nameKey(st.name)); });
  });
  keys.forEach(key => { if (key) recomputePupil(store, classId, key); });
}

function summaryFor(store, classId, key) {
  const flags = [];
  const awards = [];
  let effort = 0;
  for (const session of sessionsOf(store, classId)) {
    const row = awardRow(session, key);
    const done = !!(row && effectiveLevel(row) && row.aura);
    flags.push(!!(row && effectiveLevel(row)));
    if (done) {
      awards.push(row.aura);
      effort += 1;
    }
  }
  const total = aura.fairAura(awards);
  return { aura: total, fairAura: total, effort, streak: aura.displayStreak(flags) };
}

function latestLevel(store, classId, key) {
  const sessions = sessionsOf(store, classId);
  for (let i = sessions.length - 1; i >= 0; i--) {
    const row = awardRow(sessions[i], key) || ((sessions[i].students || []).find(st => nameKey(st.name) === key));
    const level = effectiveLevel(row);
    if (level) return level;
  }
  return '';
}

function findPupil(store, classId, name) {
  const key = nameKey(name);
  return (store.pupils || []).find(p => p.classId === classId && p.nameKey === key) || null;
}

function pupilByToken(store, token) {
  ensure(store);
  const t = String(token || '');
  if (!t) return null;
  return (store.pupils || []).find(p => p.token === t) || null;
}

function boardFor(store, classId, viewerId) {
  const rows = (store.pupils || [])
    .filter(p => p.classId === classId)
    .map(p => {
      const sum = summaryFor(store, classId, p.nameKey);
      return { id: p.id, name: p.name, quiet: !!p.quiet, aura: sum.fairAura, fairAura: sum.fairAura };
    });
  return aura.rankBoard(rows).map((row, index) => {
    const isYou = !!(viewerId && row.id === viewerId);
    return {
      place: index + 1,
      name: aura.boardName(row, viewerId),
      fairAura: row.fairAura,
      aura: row.fairAura,
      isYou,
      quiet: !!row.quiet && !isYou
    };
  });
}

function publicNotes(store, pupil) {
  return (store.stuck || [])
    .filter(n => n.pupilId === pupil.id)
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, 10)
    .map(n => ({
      id: n.id,
      note: n.note,
      topic: n.topic || '',
      status: n.status,
      label: aura.stuckLabel(n.status),
      at: n.createdAt
    }));
}

function homeFor(store, pupil) {
  ensure(store);
  const cls = (store.classes || []).find(c => c.id === pupil.classId) || null;
  const sum = summaryFor(store, pupil.classId, pupil.nameKey);
  const session = latestSession(store, pupil.classId);
  let check = null;
  if (session) {
    const row = awardRow(session, pupil.nameKey);
    const attempts = (session.bonusQuestions || []).filter(b => b.pupilKey === pupil.nameKey);
    const done = !!(row && effectiveLevel(row));
    check = {
      id: session.id,
      topic: session.topic || '',
      done,
      level: done ? effectiveLevel(row) : '',
      aura: done ? row.aura : null,
      bonusUsed: attempts.length,
      bonusCap: aura.AURA.bonusCap,
      canBonus: done && attempts.length < aura.AURA.bonusCap
    };
  }
  return {
    className: cls ? cls.name : '',
    classCode: cls ? cls.code : '',
    pupil: {
      name: pupil.name,
      quiet: !!pupil.quiet,
      under13: pupil.under13 === true,
      guardianAgreed: !!pupil.guardianAgreed
    },
    aura: sum.aura,
    fairAura: sum.fairAura,
    streak: sum.streak,
    effort: sum.effort,
    check,
    board: boardFor(store, pupil.classId, pupil.id),
    stuck: publicNotes(store, pupil),
    amounts: {
      green: aura.AURA.green,
      amber: aura.AURA.amber,
      red: aura.AURA.red,
      bonusCorrect: aura.AURA.bonusCorrect,
      improvement: aura.AURA.improvement,
      streak: aura.AURA.streak,
      streakEvery: aura.AURA.streakEvery
    }
  };
}

function home(store, pupil, code) {
  ensure(store);
  const wanted = String(code || '').trim().toLowerCase();
  if (!pupil) {
    if (!wanted) return { needsJoin: true, className: '' };
    const cls = classByCode(store, wanted);
    if (!cls) return { error: 'No class found with that code.', status: 404 };
    return { needsJoin: true, className: cls.name || '' };
  }
  const mine = (store.classes || []).find(c => c.id === pupil.classId) || null;
  if (wanted && (!mine || mine.code !== wanted)) {
    const other = classByCode(store, wanted);
    if (!other) return { error: 'No class found with that code.', status: 404 };
    return { needsJoin: true, className: other.name || '' };
  }
  return { home: homeFor(store, pupil) };
}

function agreed(value) {
  return value === true || String(value || '').trim().toLowerCase() === 'yes' || String(value || '').trim().toLowerCase() === 'true';
}

function writeConsent(store, pupil) {
  store.consents.push({
    id: rid(8),
    pupilId: pupil.id,
    classId: pupil.classId,
    under13: pupil.under13 === true,
    guardianEmail: pupil.guardianEmail || '',
    agreed: true,
    at: pupil.guardianAgreedAt || Date.now()
  });
}

/* Join with the class code the teacher already shares.
   under13 is only yes or no. A date of birth is never read and never stored. */
function joinPupil(store, cls, body) {
  ensure(store);
  const name = cleanName(body && body.name);
  if (!name) return { error: 'Enter your name.' };
  const existing = findPupil(store, cls.id, name);
  if (existing && existing.guardianAgreed) {
    return { pupil: existing, home: homeFor(store, existing) };
  }
  const under = aura.readUnder13(body && body.under13);
  if (under === null) return { needsConsent: true, className: cls.name || '' };
  let email = '';
  if (under === true) {
    email = aura.validEmail(body && body.guardianEmail);
    if (!email) return { error: 'A parent or guardian email is needed for under 13s.' };
    if (!agreed(body && body.guardianAgreed)) return { error: 'A parent or guardian needs to agree.' };
  }
  const now = Date.now();
  const pupil = existing || {
    id: rid(8),
    classId: cls.id,
    name,
    nameKey: nameKey(name),
    token: rid(24),
    quiet: false,
    createdAt: now
  };
  pupil.name = name;
  pupil.nameKey = nameKey(name);
  pupil.under13 = under === true;
  pupil.guardianEmail = under === true ? email : '';
  pupil.guardianAgreed = true;
  pupil.guardianAgreedAt = now;
  if (!pupil.token) pupil.token = rid(24);
  if (!existing) store.pupils.push(pupil);
  writeConsent(store, pupil);
  return { pupil, home: homeFor(store, pupil) };
}

function setQuiet(store, pupil, on) {
  pupil.quiet = !!on;
  return homeFor(store, pupil);
}

function addStuck(store, pupil, body) {
  ensure(store);
  const note = String((body && body.note) || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+/g, ' ').trim();
  if (!note) return { error: 'Tell your teacher what you are stuck on.' };
  if (note.length > 400) return { error: 'Keep it short. 400 characters is enough.' };
  const open = (store.stuck || []).filter(n => n.pupilId === pupil.id && n.status !== 'done');
  if (open.length >= 5) return { error: 'Your teacher already has a few notes from you. Wait for a reply.' };
  const session = latestSession(store, pupil.classId);
  let checkId = '';
  if (session && body && body.checkId && String(body.checkId) === session.id) checkId = session.id;
  else if (session) checkId = session.id;
  const row = {
    id: rid(8),
    classId: pupil.classId,
    pupilId: pupil.id,
    pupilName: pupil.name,
    checkId,
    topic: session ? (session.topic || '') : '',
    note,
    status: 'sent',
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  store.stuck.push(row);
  return {
    stuck: {
      id: row.id,
      note: row.note,
      topic: row.topic,
      status: row.status,
      label: aura.stuckLabel(row.status),
      at: row.createdAt
    }
  };
}

function setStuckStatus(store, teacher, id, status) {
  ensure(store);
  const next = String(status || '').trim().toLowerCase();
  if (!['seen', 'helping', 'done'].includes(next)) return { error: 'Choose Seen, Help in class, or Done.' };
  const note = (store.stuck || []).find(n => n.id === String(id || ''));
  if (!note) return { error: 'That note has already gone.', status: 404 };
  const cls = (store.classes || []).find(c => c.id === note.classId && c.teacherId === teacher.id);
  if (!cls) return { error: 'That note is not in your class.', status: 403 };
  note.status = next;
  note.updatedAt = Date.now();
  return { ok: true, status: next, label: aura.stuckLabel(next) };
}

function teacherAura(store, cls) {
  ensure(store);
  const pupils = (store.pupils || [])
    .filter(p => p.classId === cls.id)
    .map(p => {
      const sum = summaryFor(store, cls.id, p.nameKey);
      const open = (store.stuck || [])
        .filter(n => n.pupilId === p.id && n.status !== 'done')
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
      return {
        name: p.name,
        aura: sum.fairAura,
        fairAura: sum.fairAura,
        effort: sum.effort,
        streak: sum.streak,
        latest: latestLevel(store, cls.id, p.nameKey),
        quiet: !!p.quiet,
        under13: p.under13 === true,
        guardianAgreed: !!p.guardianAgreed,
        stuck: open ? open.status : ''
      };
    })
    .sort((a, b) => b.fairAura - a.fairAura || a.name.localeCompare(b.name));
  const stuck = (store.stuck || [])
    .filter(n => n.classId === cls.id)
    .slice()
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map(n => ({
      id: n.id,
      name: n.pupilName,
      note: n.note,
      topic: n.topic || '',
      status: n.status,
      label: aura.stuckLabel(n.status),
      checkId: n.checkId || '',
      at: n.createdAt
    }));
  return { pupils, stuck };
}

function decorateCheck(store, session) {
  ensure(store);
  const notes = (store.stuck || []).filter(n => n.checkId === session.id);
  const students = (session.students || []).map(st => {
    const open = notes.filter(n => nameKey(n.pupilName) === nameKey(st.name) && n.status !== 'done');
    return Object.assign({}, st, { stuck: open.length ? open[0].status : '' });
  });
  const stuckOpen = notes
    .filter(n => n.status !== 'done')
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map(n => ({
      id: n.id,
      name: n.pupilName,
      note: n.note,
      topic: n.topic || '',
      status: n.status,
      label: aura.stuckLabel(n.status),
      at: n.createdAt
    }));
  const check = Object.assign({}, session, { students, stuckOpen });
  delete check.pendingGrades;
  return check;
}

function stashGrade(session, name, verdict) {
  const gradeId = rid(8);
  const clean = cleanName(name) || 'Student';
  session.pendingGrades = session.pendingGrades || {};
  const now = Date.now();
  Object.keys(session.pendingGrades).forEach(id => {
    if (now - (session.pendingGrades[id].at || 0) > 60 * 60 * 1000) delete session.pendingGrades[id];
  });
  session.pendingGrades[gradeId] = { nameKey: nameKey(clean), verdict, at: now, used: false };
  return gradeId;
}

function confirmResult(store, cls, session, name, gradeId, clientVerdict, transcript) {
  ensure(store);
  const clean = cleanName(name) || 'Student';
  const key = nameKey(clean);
  const id = String(gradeId || '').trim();
  let verdict = clientVerdict || null;
  let eligible = false;
  if (id) {
    const pending = session.pendingGrades && session.pendingGrades[id];
    if (!pending || pending.nameKey !== key) {
      return { error: 'That mark does not match this check. Send it again from the check.' };
    }
    const existing = awardRow(session, key);
    if (pending.used) {
      if (existing) return { ok: true, already: true, aura: existing.aura || null, level: effectiveLevel(existing) };
      return { error: 'That mark has already been used.' };
    }
    verdict = pending.verdict || null;
    pending.used = true;
    eligible = !existing && !!effectiveLevel({ verdict });
  }
  session.students = session.students || [];
  const row = {
    name: clean,
    transcript: String(transcript || ''),
    verdict: verdict || null,
    at: Date.now(),
    auraEligible: eligible,
    bonusCorrect: 0
  };
  session.students.push(row);
  recomputePupil(store, cls.id, key);
  const saved = awardRow(session, key);
  return {
    ok: true,
    aura: saved && saved.aura || null,
    level: saved ? effectiveLevel(saved) : effectiveLevel(row)
  };
}

function startBonus(store, pupil, made) {
  const session = latestSession(store, pupil.classId);
  if (!session) return { error: 'No check is ready for this class yet.' };
  const row = awardRow(session, pupil.nameKey);
  if (!row || !effectiveLevel(row)) return { error: 'Finish the check first.' };
  session.bonusQuestions = session.bonusQuestions || [];
  const mine = session.bonusQuestions.filter(b => b.pupilKey === pupil.nameKey);
  if (mine.length >= aura.AURA.bonusCap) return { error: 'That is all the bonus questions for this check.' };
  const open = mine.find(b => !b.answered);
  if (open) {
    return { question: { id: open.id, text: open.question }, used: mine.length, cap: aura.AURA.bonusCap };
  }
  if (!made || !made.question) return { error: 'Bonus questions are not available right now. You can try again in a moment.' };
  const marks = Array.isArray(made.marks) ? made.marks.map(m => String(m || '').trim()).filter(Boolean).slice(0, 3) : [];
  const q = {
    id: rid(8),
    pupilKey: pupil.nameKey,
    question: String(made.question).trim(),
    marks: marks.length ? marks : ['says the idea', 'says why'],
    answered: false,
    at: Date.now()
  };
  session.bonusQuestions.push(q);
  return { question: { id: q.id, text: q.question }, used: mine.length, cap: aura.AURA.bonusCap };
}

function takeBonus(store, pupil, body, verdict) {
  const session = latestSession(store, pupil.classId);
  if (!session) return { error: 'No check is ready for this class yet.' };
  const q = (session.bonusQuestions || []).find(b => b.id === String((body && body.questionId) || ''));
  if (!q || q.pupilKey !== pupil.nameKey) return { error: 'That question is not yours.' };
  if (q.answered) return { error: 'You have already answered that one.' };
  const answer = String((body && body.answer) || '').replace(/\s+/g, ' ').trim();
  if (!answer) return { error: 'Type an answer first.' };
  if (answer.length > 2000) return { error: 'That answer is too long.' };
  const level = aura.levelOf(verdict && verdict.level);
  const correct = level === 'green';
  q.answered = true;
  q.answer = answer;
  q.level = level;
  q.correct = correct;
  const row = awardRow(session, pupil.nameKey);
  if (correct && row) row.bonusCorrect = (Number(row.bonusCorrect) || 0) + 1;
  recomputePupil(store, pupil.classId, pupil.nameKey);
  const saved = awardRow(session, pupil.nameKey);
  const used = (session.bonusQuestions || []).filter(b => b.pupilKey === pupil.nameKey).length;
  return {
    ok: true,
    correct,
    level,
    gained: correct ? aura.AURA.bonusCorrect : 0,
    aura: saved && saved.aura || null,
    fairAura: summaryFor(store, pupil.classId, pupil.nameKey).fairAura,
    bonusUsed: used,
    canBonus: used < aura.AURA.bonusCap
  };
}

function forgetClasses(store, ids) {
  ensure(store);
  const set = new Set(ids || []);
  const pupilIds = new Set((store.pupils || []).filter(p => set.has(p.classId)).map(p => p.id));
  store.pupils = (store.pupils || []).filter(p => !set.has(p.classId));
  store.stuck = (store.stuck || []).filter(n => !set.has(n.classId));
  store.consents = (store.consents || []).filter(c => !set.has(c.classId) && !pupilIds.has(c.pupilId));
}

function forgetCheckNotes(store, checkId) {
  ensure(store);
  store.stuck = (store.stuck || []).filter(n => n.checkId !== checkId);
}

module.exports = {
  ensure,
  nameKey,
  cleanName,
  sessionsOf,
  latestSession,
  classByCode,
  effectiveLevel,
  recomputePupil,
  recomputeClass,
  summaryFor,
  latestLevel,
  findPupil,
  pupilByToken,
  boardFor,
  homeFor,
  home,
  joinPupil,
  setQuiet,
  addStuck,
  setStuckStatus,
  teacherAura,
  decorateCheck,
  stashGrade,
  confirmResult,
  startBonus,
  takeBonus,
  forgetClasses,
  forgetCheckNotes
};
