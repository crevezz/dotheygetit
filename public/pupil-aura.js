/* Pupil aura, the class board, and the private stuck note.
   The numbers come from the server. This file only draws them. */
(function () {
  let pending = { code: '', name: '' };
  let state = null;
  let poll = null;

  function levelWord(level) {
    if (window.COPY && COPY.verdictLabel) return COPY.verdictLabel(level);
    if (level === 'green') return 'Gets it';
    if (level === 'amber') return 'Partly there, some gaps';
    if (level === 'red') return 'Not there yet';
    return 'Marked';
  }

  function howText(a) {
    a = a || {};
    const g = a.green != null ? a.green : 10;
    const am = a.amber != null ? a.amber : 5;
    const r = a.red != null ? a.red : 2;
    const b = a.bonusCorrect != null ? a.bonusCorrect : 3;
    const imp = a.improvement != null ? a.improvement : 5;
    const every = a.streakEvery != null ? a.streakEvery : 5;
    const st = a.streak != null ? a.streak : 10;
    return 'Green earns ' + g + ' aura. Amber earns ' + am + '. Red earns ' + r + ' for trying. A bonus question you get right earns ' + b + '. If you were red or amber on this topic last time and you are green now, that is ' + imp + ' more. ' + every + ' lessons in a row earns ' + st + '. Nothing is added for being fast.';
  }

  function auraLines(a) {
    if (!a) return '<p>Your answers have gone to your teacher.</p>';
    const bits = [];
    if (a.mark) bits.push('+' + a.mark + ' for this check');
    if (a.improvement) bits.push('+' + a.improvement + ' for improving on this topic');
    if (a.streak) bits.push('+' + a.streak + ' for ' + a.streakCount + ' lessons in a row');
    if (a.bonus) bits.push('+' + a.bonus + ' for bonus questions');
    return '<p class="award-total"><b>' + esc(String(a.total)) + '</b> aura this check</p>'
      + (bits.length ? '<ul class="award-bits">' + bits.map(bit => '<li>' + esc(bit) + '</li>').join('') + '</ul>' : '');
  }

  function checkHtml(j) {
    const c = j.check;
    if (!c) return '<p class="muted">No check is ready yet. When your teacher starts one, it will show here. Your aura and the class board are already here.</p>';
    if (!c.done) {
      return '<div class="aura-next"><p class="muted">Today&rsquo;s check</p><h3>' + esc(c.topic || 'Check') + '</h3>'
        + '<button type="button" class="primary" data-aura="start">Answer the check</button></div>';
    }
    const bonus = c.canBonus
      ? '<div class="btnrow"><button type="button" class="primary" data-aura="bonus">Try a bonus question</button></div><p class="muted tiny">' + esc(String((j.amounts && j.amounts.bonusCorrect) || 3)) + ' aura if you get it right. Nothing for being fast.</p><div class="bonus-box"></div>'
      : '<p class="muted tiny">Bonus questions for this check are done.</p>';
    return '<div class="award lv-' + esc(c.level || 'unclear') + '">'
      + '<p class="muted">Today&rsquo;s check · ' + esc(c.topic || '') + '</p>'
      + '<p class="award-level">' + esc(levelWord(c.level)) + '</p>'
      + auraLines(c.aura)
      + bonus
      + '</div>';
  }

  function boardHtml(rows) {
    if (!rows || !rows.length) return '<li class="board-empty">No one on the board yet.</li>';
    return rows.map(r => '<li class="' + (r.isYou ? 'you' : '') + (r.quiet ? ' quiet' : '') + '">'
      + '<span class="place">' + esc(String(r.place)) + '</span>'
      + '<span class="who">' + esc(r.name) + (r.isYou ? ' (you)' : '') + '</span>'
      + '<span class="pts"><b>' + esc(String(r.fairAura)) + '</b> aura</span></li>').join('');
  }

  function stuckMineHtml(list) {
    if (!list || !list.length) return '';
    return '<ul class="stuck-mine">' + list.map(n =>
      '<li><span class="tag stuck-tag">' + esc(n.label || 'Sent') + '</span><span>' + esc(n.note) + '</span></li>'
    ).join('') + '</ul>';
  }

  function currentCode() {
    const fromBox = document.getElementById('joinCode');
    let code = fromBox && fromBox.value ? fromBox.value.trim().toLowerCase() : '';
    if (!code) {
      try { code = (new URLSearchParams(location.search).get('join') || '').trim().toLowerCase(); } catch (e) {}
    }
    return code;
  }

  function paintStrip() {
    const el = document.getElementById('checkAuraStrip');
    if (!el || !state) { if (el) el.textContent = ''; return; }
    const n = Number(state.streak) || 0;
    el.textContent = (state.aura || 0) + ' aura · ' + n + ' ' + (n === 1 ? 'lesson in a row' : 'lessons in a row');
  }

  function focusedIn(id) {
    const box = document.getElementById(id);
    return !!(box && document.activeElement && box.contains(document.activeElement));
  }

  function showHome(j) {
    state = j;
    const join = document.getElementById('joinCard');
    const under = document.getElementById('under13Card');
    const home = document.getElementById('pupilHome');
    const check = document.getElementById('checkCard');
    if (join) join.classList.add('hidden');
    if (under) under.classList.add('hidden');
    if (check) check.classList.add('hidden');
    if (home) home.classList.remove('hidden');
    const hello = document.getElementById('pupilHello');
    if (hello) hello.textContent = (j.pupil && j.pupil.name) || 'Your class';
    const line = document.getElementById('pupilClassLine');
    if (line) line.textContent = j.className || 'Your class';
    const auraEl = document.getElementById('pupilAura');
    if (auraEl) auraEl.textContent = String(j.fairAura != null ? j.fairAura : j.aura || 0);
    const streakEl = document.getElementById('pupilStreak');
    const streakSub = document.getElementById('pupilStreakSub');
    const n = Number(j.streak) || 0;
    if (streakEl) streakEl.textContent = String(n);
    if (streakSub) streakSub.textContent = n === 1 ? 'Lesson in a row' : 'Lessons in a row';
    const checkBox = document.getElementById('pupilCheck');
    if (checkBox && !focusedIn('pupilCheck')) checkBox.innerHTML = checkHtml(j);
    const note = document.getElementById('pupilBoardNote');
    if (note) {
      note.textContent = j.pupil && j.pupil.quiet
        ? 'Quiet mode is on. Your name is hidden from the class. You still earn aura.'
        : 'Only this class. A pupil in quiet mode is shown as Quiet, and they still earn.';
    }
    const board = document.getElementById('pupilBoard');
    if (board) board.innerHTML = boardHtml(j.board);
    const mine = document.getElementById('stuckMine');
    if (mine) mine.innerHTML = stuckMineHtml(j.stuck);
    const checkMine = document.getElementById('checkStuckMine');
    if (checkMine) checkMine.innerHTML = stuckMineHtml(j.stuck);
    const quiet = document.getElementById('quietMode');
    if (quiet && document.activeElement !== quiet) quiet.checked = !!(j.pupil && j.pupil.quiet);
    const how = document.getElementById('auraHow');
    if (how) how.textContent = howText(j.amounts);
    paintStrip();
    startPoll();
    const view = document.getElementById('view-student');
    if (view) view.classList.remove('hidden');
  }

  function showUnder(className) {
    const join = document.getElementById('joinCard');
    const home = document.getElementById('pupilHome');
    const card = document.getElementById('under13Card');
    if (join) join.classList.add('hidden');
    if (home) home.classList.add('hidden');
    if (card) card.classList.remove('hidden');
    const line = document.getElementById('under13Class');
    const who = className ? 'Joining ' + className + '. ' : '';
    if (line) line.textContent = who + 'Are you under 13? This is a yes or no. We never ask for your date of birth.';
  }

  function startPoll() {
    if (poll) clearInterval(poll);
    poll = setInterval(() => { refresh().catch(() => {}); }, 8000);
  }
  function stopPoll() {
    if (poll) clearInterval(poll);
    poll = null;
  }

  async function refresh() {
    if (!state) return;
    const code = state.classCode || currentCode();
    const j = await api('/api/pupil/home' + (code ? '?code=' + encodeURIComponent(code) : ''));
    if (!j || j.needsJoin) return;
    const home = document.getElementById('pupilHome');
    const homeOpen = home && !home.classList.contains('hidden');
    state = j;
    paintStrip();
    const checkMine = document.getElementById('checkStuckMine');
    if (checkMine) checkMine.innerHTML = stuckMineHtml(j.stuck);
    if (!homeOpen) return;
    const auraEl = document.getElementById('pupilAura');
    if (auraEl) auraEl.textContent = String(j.fairAura != null ? j.fairAura : 0);
    const streakEl = document.getElementById('pupilStreak');
    const streakSub = document.getElementById('pupilStreakSub');
    const n = Number(j.streak) || 0;
    if (streakEl) streakEl.textContent = String(n);
    if (streakSub) streakSub.textContent = n === 1 ? 'Lesson in a row' : 'Lessons in a row';
    if (!focusedIn('pupilCheck')) {
      const checkBox = document.getElementById('pupilCheck');
      if (checkBox) checkBox.innerHTML = checkHtml(j);
    }
    const board = document.getElementById('pupilBoard');
    if (board) board.innerHTML = boardHtml(j.board);
    const mine = document.getElementById('stuckMine');
    if (mine && !focusedIn('stuckBlock')) mine.innerHTML = stuckMineHtml(j.stuck);
    const note = document.getElementById('pupilBoardNote');
    if (note && j.pupil) {
      note.textContent = j.pupil.quiet
        ? 'Quiet mode is on. Your name is hidden from the class. You still earn aura.'
        : 'Only this class. A pupil in quiet mode is shown as Quiet, and they still earn.';
    }
  }

  async function enter(code, name) {
    pending = { code, name };
    const j = await post('/api/pupil/join', { code, name });
    if (j.needsConsent) {
      showUnder(j.className);
      return;
    }
    showHome(j);
  }

  async function saveUnder() {
    const yesBtn = document.getElementById('underYes');
    const noBtn = document.getElementById('underNo');
    const msg = document.getElementById('underMsg');
    const yes = !!(yesBtn && yesBtn.classList.contains('active'));
    const no = !!(noBtn && noBtn.classList.contains('active'));
    if (msg) { msg.classList.remove('ok'); msg.textContent = ''; }
    if (!yes && !no) { if (msg) msg.textContent = 'Choose yes or no.'; return; }
    const body = { code: pending.code, name: pending.name, under13: !!yes };
    if (yes) {
      body.guardianEmail = (document.getElementById('guardianEmail') || {}).value || '';
      body.guardianAgreed = !!(document.getElementById('guardianAgree') || {}).checked;
    }
    const btn = document.getElementById('btnUnderSave');
    if (btn) btn.disabled = true;
    try {
      const j = await post('/api/pupil/join', body);
      if (j.needsConsent) { if (msg) msg.textContent = 'Choose yes or no.'; return; }
      showHome(j);
    } catch (e) {
      if (msg) msg.textContent = e.message;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function sendStuck(boxId, msgId) {
    const box = document.getElementById(boxId);
    const msg = document.getElementById(msgId);
    const note = box ? box.value.trim() : '';
    if (msg) { msg.classList.remove('ok'); msg.textContent = ''; }
    if (!note) { if (msg) msg.textContent = 'Tell your teacher what you are stuck on.'; return; }
    try {
      await post('/api/pupil/stuck', { note });
      if (box) box.value = '';
      if (msg) { msg.textContent = 'Sent. Only your teacher can see it.'; msg.classList.add('ok'); }
      await refresh();
    } catch (e) {
      if (msg) msg.textContent = e.message;
    }
  }

  function bonusHost(node) {
    return (node && node.closest && (node.closest('.award') || node.closest('#awardSlot') || node.closest('#pupilCheck'))) || document;
  }

  async function beginBonus(node) {
    const host = bonusHost(node);
    let box = host.querySelector('.bonus-box');
    if (!box) {
      box = document.createElement('div');
      box.className = 'bonus-box';
      host.appendChild(box);
    }
    box.innerHTML = '<p class="muted">Writing a question...</p>';
    try {
      const j = await post('/api/pupil/bonus', {});
      const each = (state && state.amounts && state.amounts.bonusCorrect) || 3;
      box.innerHTML = '<p class="bonus-q">' + esc(j.question.text) + '</p>'
        + '<div class="row"><input class="bonus-answer" placeholder="Your answer" autocomplete="off"/>'
        + '<button type="button" class="primary" data-aura="bonus-send" data-qid="' + esc(j.question.id) + '">Send</button></div>'
        + '<p class="muted tiny">' + esc(String(each)) + ' aura if you get it right.</p>'
        + '<p class="msg bonus-msg"></p>';
      const input = box.querySelector('.bonus-answer');
      if (input) {
        input.focus();
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            const btn = box.querySelector('[data-aura="bonus-send"]');
            if (btn) btn.click();
          }
        });
      }
    } catch (e) {
      box.innerHTML = '<p class="msg">' + esc(e.message) + '</p>';
    }
  }

  async function sendBonus(node) {
    const host = bonusHost(node);
    const input = host.querySelector('.bonus-answer');
    const msg = host.querySelector('.bonus-msg');
    const answer = input ? input.value.trim() : '';
    if (msg) { msg.classList.remove('ok'); msg.textContent = ''; }
    if (!answer) { if (msg) msg.textContent = 'Type an answer first.'; return; }
    node.disabled = true;
    try {
      const j = await post('/api/pupil/bonus/answer', { questionId: node.getAttribute('data-qid'), answer });
      const word = levelWord(j.level);
      const extra = j.correct ? ' +' + j.gained + ' aura.' : ' No aura for this one.';
      if (msg) { msg.textContent = word + '.' + extra; msg.classList.add('ok'); }
      if (input) input.disabled = true;
      await refresh();
      if (j.canBonus) {
        const again = document.createElement('div');
        again.className = 'btnrow';
        again.innerHTML = '<button type="button" class="ghost" data-aura="bonus">Try another</button>';
        host.appendChild(again);
      }
    } catch (e) {
      if (msg) msg.textContent = e.message;
      node.disabled = false;
    }
  }

  function onFinished(award) {
    const back = document.getElementById('btnBackHome');
    if (back) back.classList.remove('hidden');
    const stuck = document.getElementById('checkStuck');
    if (stuck) stuck.classList.remove('hidden');
    paintStrip();
    if (!award) return;
    const slot = document.getElementById('awardSlot');
    if (!slot) return;
    const each = (state && state.amounts && state.amounts.bonusCorrect) || 3;
    slot.innerHTML = '<div class="award lv-' + esc(award.level || 'unclear') + '">'
      + '<p class="award-level">' + esc(levelWord(award.level)) + '</p>'
      + auraLines(award.aura)
      + '<div class="bonus-box"></div>'
      + '<div class="btnrow"><button type="button" class="primary" data-aura="bonus">Try a bonus question</button></div>'
      + '<p class="muted tiny">' + esc(String(each)) + ' aura if you get it right. Nothing for being fast.</p>'
      + '</div>';
    const slotNode = slot.querySelector('.award');
    if (slotNode) slotNode.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  async function restore() {
    const view = document.getElementById('view-student');
    if (!view || view.classList.contains('hidden')) return;
    const check = document.getElementById('checkCard');
    if (check && !check.classList.contains('hidden')) return;
    const code = currentCode();
    try {
      const j = await api('/api/pupil/home' + (code ? '?code=' + encodeURIComponent(code) : ''));
      if (!j || j.needsJoin) return;
      showHome(j);
    } catch (e) {}
  }

  function levelTag(level) {
    if (!level) return '<span class="muted">No check yet</span>';
    return '<span class="tag lv-' + esc(level) + '">' + esc(levelWord(level)) + '</span>';
  }

  let paintGen = 0;
  async function paintTeacher(classId) {
    const box = document.getElementById('auraTeacher');
    if (!box || !classId) return;
    const gen = ++paintGen;
    box.classList.remove('hidden');
    let j;
    try { j = await api('/api/class/aura?classId=' + encodeURIComponent(classId)); }
    catch (e) { return; }
    if (gen !== paintGen) return;
    const effort = document.getElementById('effortList');
    const stuck = document.getElementById('stuckList');
    const pupils = j.pupils || [];
    if (effort) {
      effort.innerHTML = pupils.length ? pupils.map(p => {
        const bits = [];
        if (p.quiet) bits.push('Hidden on the class board');
        if (p.under13 && p.guardianAgreed) bits.push('Under 13. A parent or guardian agreed');
        const checks = p.effort === 1 ? '1 check' : (p.effort || 0) + ' checks';
        return '<div class="effort-row"><div class="effort-name">' + esc(p.name) + ' ' + levelTag(p.latest) + (p.stuck ? ' <span class="tag stuck-tag">Stuck</span>' : '') + '</div>'
          + '<div class="effort-meta"><b>' + esc(String(p.fairAura)) + '</b> aura · ' + esc(checks) + ' · streak ' + esc(String(p.streak || 0)) + '</div>'
          + (bits.length ? '<div class="muted tiny">' + esc(bits.join(' · ')) + '</div>' : '')
          + '</div>';
      }).join('') : '<p class="muted">Pupils appear here once they join with the class code and answer the under 13 question.</p>';
    }
    const notes = j.stuck || [];
    if (stuck) {
      stuck.innerHTML = notes.length ? notes.map(n => '<div class="stuck-row">'
        + '<p><b>' + esc(n.name) + '</b> <span class="tag stuck-tag">' + esc(n.label || 'Sent') + '</span>'
        + (n.topic ? ' <span class="muted">' + esc(n.topic) + '</span>' : '') + '</p>'
        + '<p>' + esc(n.note) + '</p>'
        + '<div class="stuck-actions">'
        + '<button type="button" class="small-btn' + (n.status === 'seen' ? ' on' : '') + '" data-stuck="' + esc(n.id) + '" data-status="seen">Seen</button>'
        + '<button type="button" class="small-btn' + (n.status === 'helping' ? ' on' : '') + '" data-stuck="' + esc(n.id) + '" data-status="helping">Help in class</button>'
        + '<button type="button" class="small-btn' + (n.status === 'done' ? ' on' : '') + '" data-stuck="' + esc(n.id) + '" data-status="done">Done</button>'
        + '</div></div>').join('') : '<p class="muted">No one is waiting.</p>';
    }
  }

  document.addEventListener('click', async (e) => {
    const stuckBtn = e.target.closest && e.target.closest('[data-stuck]');
    if (stuckBtn) {
      e.preventDefault();
      e.stopPropagation();
      try {
        await post('/api/stuck/status', { id: stuckBtn.getAttribute('data-stuck'), status: stuckBtn.getAttribute('data-status') });
        if (window.refreshAuraTeacher) await window.refreshAuraTeacher();
      } catch (err) { toast(err.message); }
      return;
    }
    const t = e.target.closest && e.target.closest('[data-aura]');
    if (!t) return;
    const act = t.getAttribute('data-aura');
    if (act === 'start') {
      t.disabled = true;
      try {
        const out = await window.startPupilCheck(state.classCode, state.pupil.name);
        if (out && out.done) await refresh();
      } catch (err) {
        const box = document.getElementById('pupilCheck');
        if (box) {
          const p = document.createElement('p');
          p.className = 'msg';
          p.textContent = err.message;
          box.appendChild(p);
        }
      }
      t.disabled = false;
    } else if (act === 'bonus') {
      beginBonus(t);
    } else if (act === 'bonus-send') {
      sendBonus(t);
    }
  });

  const yes = document.getElementById('underYes');
  const no = document.getElementById('underNo');
  if (yes) yes.addEventListener('click', () => {
    yes.classList.add('active');
    if (no) no.classList.remove('active');
    const fields = document.getElementById('guardianFields');
    if (fields) fields.classList.remove('hidden');
  });
  if (no) no.addEventListener('click', () => {
    no.classList.add('active');
    if (yes) yes.classList.remove('active');
    const fields = document.getElementById('guardianFields');
    if (fields) fields.classList.add('hidden');
  });
  const underSave = document.getElementById('btnUnderSave');
  if (underSave) underSave.addEventListener('click', saveUnder);
  const stuckSend = document.getElementById('btnStuckSend');
  if (stuckSend) stuckSend.addEventListener('click', () => sendStuck('stuckNote', 'stuckMsg'));
  const checkStuckSend = document.getElementById('btnCheckStuckSend');
  if (checkStuckSend) checkStuckSend.addEventListener('click', () => sendStuck('checkStuckNote', 'checkStuckMsg'));
  const checkStuckBtn = document.getElementById('btnCheckStuck');
  if (checkStuckBtn) checkStuckBtn.addEventListener('click', () => {
    const box = document.getElementById('checkStuckBox');
    if (box) box.classList.toggle('hidden');
  });
  const leave = document.getElementById('btnPupilLeave');
  if (leave) leave.addEventListener('click', async () => {
    try { await post('/api/pupil/leave', {}); } catch (e) {}
    stopPoll();
    state = null;
    const home = document.getElementById('pupilHome');
    const join = document.getElementById('joinCard');
    if (home) home.classList.add('hidden');
    if (join) join.classList.remove('hidden');
  });
  const quiet = document.getElementById('quietMode');
  if (quiet) quiet.addEventListener('change', async () => {
    try {
      const j = await post('/api/pupil/quiet', { on: quiet.checked });
      showHome(j);
    } catch (e) {
      quiet.checked = !quiet.checked;
      toast(e.message);
    }
  });
  const back = document.getElementById('btnBackHome');
  if (back) back.addEventListener('click', async () => {
    try { await refresh(); showHome(state); }
    catch (e) { toast(e.message); }
  });

  window.PupilAura = { enter, restore, showHome, onFinished, paintStrip, paintTeacher };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { restore(); });
  } else {
    restore();
  }
})();
