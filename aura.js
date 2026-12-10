'use strict';

/* Aura amounts. This is the only place they are set.
   Change a number here and the pupil screen, the class board and the
   teacher list all follow. Nothing in here rewards speed or raw time. */
const AURA = Object.freeze({
  green: 10,
  amber: 5,
  red: 2,
  bonusCorrect: 3,
  improvement: 5,
  streak: 10,
  streakEvery: 5,
  bonusCap: 3
});

const LEVELS = Object.freeze(['green', 'amber', 'red']);
const STUCK_STATUS = Object.freeze(['sent', 'seen', 'helping', 'done']);

function levelOf(level) {
  const l = String(level || '').trim().toLowerCase();
  return LEVELS.includes(l) ? l : '';
}

function markPoints(level, config) {
  const cfg = config || AURA;
  const l = levelOf(level);
  if (!l) return 0;
  const n = Number(cfg[l]);
  return n > 0 ? n : 0;
}

/* Last time on this topic was red or amber, and this time is green. */
function improvementPoints(previousLevel, level, config) {
  const cfg = config || AURA;
  if (levelOf(level) !== 'green') return 0;
  const prev = levelOf(previousLevel);
  if (prev === 'red' || prev === 'amber') return Math.max(0, Number(cfg.improvement) || 0);
  return 0;
}

/* flags are the class's checks, oldest first. true means this pupil finished that one. */
function trailingStreak(flags) {
  let n = 0;
  const list = Array.isArray(flags) ? flags : [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (!list[i]) break;
    n += 1;
  }
  return n;
}

/* The newest check may still be open. Missing it later breaks the run.
   Not having started it yet does not. */
function displayStreak(flags) {
  const list = Array.isArray(flags) ? flags : [];
  if (!list.length) return 0;
  if (!list[list.length - 1]) return trailingStreak(list.slice(0, -1));
  return trailingStreak(list);
}

function streakPoints(streakCount, config) {
  const cfg = config || AURA;
  const every = Number(cfg.streakEvery) || 5;
  const n = Number(streakCount) || 0;
  if (every > 0 && n > 0 && n % every === 0) return Math.max(0, Number(cfg.streak) || 0);
  return 0;
}

function award(input, config) {
  const cfg = config || AURA;
  const src = input || {};
  const level = levelOf(src.level);
  const mark = markPoints(level, cfg);
  const improvement = improvementPoints(src.previousLevel, level, cfg);
  const streakCount = Math.max(0, Number(src.streakCount) || 0);
  const streak = streakPoints(streakCount, cfg);
  const cap = Math.max(0, Number(cfg.bonusCap) || 0);
  const bonusCorrect = Math.max(0, Math.min(cap, Number(src.bonusCorrect) || 0));
  const each = Math.max(0, Number(cfg.bonusCorrect) || 0);
  const bonus = bonusCorrect * each;
  return {
    level,
    mark,
    improvement,
    streak,
    streakCount,
    bonusCorrect,
    bonus,
    total: mark + improvement + streak + bonus
  };
}

/* Fair aura is the sum of those awards. It is not minutes, and it is not speed. */
function fairAura(awards) {
  return (awards || []).reduce((n, row) => n + (row && Number(row.total) || 0), 0);
}

function rankBoard(rows) {
  return [...(rows || [])].sort((a, b) => {
    const d = (Number(b.aura) || 0) - (Number(a.aura) || 0);
    if (d) return d;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

/* Quiet mode hides the name from the rest of the class. The pupil still earns,
   and they can still see their own row. */
function boardName(row, viewerId) {
  const isYou = !!(viewerId && row && row.id === viewerId);
  if (row && row.quiet && !isYou) return 'Quiet';
  return row && row.name ? String(row.name) : 'Pupil';
}

function validEmail(value) {
  const s = String(value || '').trim().toLowerCase();
  if (!s || s.length > 254) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) return '';
  return s;
}

/* Yes or no only. A date string is not an answer, and it is not stored. */
function readUnder13(value) {
  if (value === true) return true;
  if (value === false) return false;
  const s = String(value == null ? '' : value).trim().toLowerCase();
  if (s === 'yes' || s === 'true') return true;
  if (s === 'no' || s === 'false') return false;
  return null;
}

function stuckLabel(status) {
  if (status === 'seen') return 'Seen';
  if (status === 'helping') return 'Help in class';
  if (status === 'done') return 'Done';
  return 'Sent';
}

module.exports = {
  AURA,
  LEVELS,
  STUCK_STATUS,
  levelOf,
  markPoints,
  improvementPoints,
  trailingStreak,
  displayStreak,
  streakPoints,
  award,
  fairAura,
  rankBoard,
  boardName,
  validEmail,
  readUnder13,
  stuckLabel
};
