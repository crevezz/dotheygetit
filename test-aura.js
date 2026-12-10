/* Aura on the real store: join, the existing marker, the board, stuck notes, under 13. */
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'getit-aura-'));
const PORT = 4623;
const B = 'http://127.0.0.1:' + PORT;

const srv = spawn(process.execPath, ['server.js'], {
  cwd: __dirname,
  env: Object.assign({}, process.env, {
    PORT: String(PORT),
    DATA_DIR: DIR,
    ADMIN_EMAIL: 'owner@test.com',
    SIGNUP_CODE: '',
    API_KEY: 'x',
    MOCK_AI: '1',
    GEMINI_API_KEY: '',
    OPENROUTER_API_KEY: '',
    REDIS_URL: ''
  }),
  stdio: ['ignore', 'pipe', 'pipe']
});
let serverLog = '';
srv.stdout.on('data', d => { serverLog += d; });
srv.stderr.on('data', d => { serverLog += d; });

const jar = {};
async function call(who, p, body, method) {
  const r = await fetch(B + p, {
    method: method || (body === undefined ? 'GET' : 'POST'),
    headers: Object.assign({ 'Content-Type': 'application/json' }, jar[who] ? { Cookie: jar[who] } : {}),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
  if (sc.length) {
    const next = sc.map(c => c.split(';')[0]);
    const prev = jar[who] ? jar[who].split('; ').filter(Boolean) : [];
    const map = {};
    prev.concat(next).forEach(part => {
      const i = part.indexOf('=');
      if (i > 0) map[part.slice(0, i)] = part;
    });
    jar[who] = Object.values(map).join('; ');
  }
  let j = null;
  try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
}

const pass = [];
const fail = [];
const check = (ok, what, extra) => (ok ? pass : fail).push(what + (extra ? ' -> ' + extra : ''));

async function waitUp() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(B + '/api/me');
      if (r.status) return;
    } catch (e) {}
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('server did not start\n' + serverLog);
}

async function mark(who, code, name, level) {
  const transcript = 'Examiner: What is one thing you remember about this?\nStudent: MOCK_LEVEL:' + level + ' the idea is right and I can say why';
  const v = await call(who, '/api/verdict', {
    topic: 'Fractions',
    transcript,
    code,
    name,
    questions: ['What is one thing you remember about this?'],
    marks: [['says the idea', 'says why']]
  });
  const saved = await call(who, '/api/result', {
    code,
    name,
    transcript,
    verdict: { level: 'red' },
    gradeId: v.j && v.j.gradeId
  });
  return { verdict: v.j && v.j.verdict, saved: saved.j, status: saved.status, vstatus: v.status };
}

(async () => {
  try {
    await waitUp();
    const page = await fetch(B + '/');
    const html = await page.text();
    check(!/type="date"/i.test(html), 'the pupil page has no date field');
    check(/Are you under 13/.test(html), 'under 13 is asked as a yes or no');
    check(/id="pupilBoard"/.test(html), 'the leaderboard is on the pupil screen');
    check(/id="auraTeacher"/.test(html), 'the teacher class page has aura');

    await call('t', '/api/signup', { email: 'teacher@test.com', password: 'password123' });
    await call('o', '/api/signup', { email: 'other@test.com', password: 'password123' });
    const cls = await call('t', '/api/class', { name: 'Year 8 Maths', year: 'Year 8' });
    const code = cls.j.class.code;
    const classId = cls.j.class.id;
    const otherClass = await call('o', '/api/class', { name: 'Year 9 Science' });

    const early = await call('sam', '/api/pupil/join', { code, name: 'Sam Under' });
    check(early.j && early.j.needsConsent === true, 'a new pupil is asked under 13 before anything is stored');
    const bad = await call('sam', '/api/pupil/join', { code, name: 'Sam Under', under13: 'yes', guardianAgreed: false });
    check(bad.status === 400, 'under 13 without agreement is refused', bad.status + ' ' + (bad.j && bad.j.error));
    const noEmail = await call('sam', '/api/pupil/join', { code, name: 'Sam Under', under13: true, guardianAgreed: true, guardianEmail: 'nope' });
    check(noEmail.status === 400, 'under 13 needs a real parent email');

    const sam = await call('sam', '/api/pupil/join', {
      code, name: 'Sam Under', under13: 'yes',
      guardianEmail: 'parent@example.com', guardianAgreed: true,
      dateOfBirth: '2014-03-02', dob: '2014-03-02', birthDate: '2014-03-02'
    });
    check(sam.status === 200 && sam.j.pupil && sam.j.pupil.under13 === true, 'under 13 with agreement can join');
    check(sam.j.pupil.guardianAgreed === true, 'the agreement is stored on the pupil the screen can see');
    check(!sam.j.pupil.guardianEmail, 'the parent email is not sent back to the browser');
    const raw = fs.readFileSync(path.join(DIR, 'data.json'), 'utf8');
    check(!/dateOfBirth|birthDate|"dob"/.test(raw), 'a date of birth is never written');
    check(/parent@example.com/.test(raw), 'the parent email is kept');
    check(/"agreed": true/.test(raw), 'the agreement tick is kept');

    const homeNo = await call('maya', '/api/pupil/join', { code, name: 'Maya Lane', under13: 'no' });
    check(homeNo.j && homeNo.j.fairAura === 0 && homeNo.j.board && homeNo.j.board.some(r => r.name === 'Maya Lane'), 'a pupil lands on the class board at zero');

    const amounts = [];
    for (let n = 0; n < 5; n++) {
      const made = await call('t', '/api/session', {
        classId, topic: 'Fractions',
        questions: ['What is one thing you remember about this?'],
        marks: [['says the idea', 'says why']]
      });
      check(made.status === 200, 'check ' + (n + 1) + ' is created', made.status);
      const marked = await mark('maya', code, 'Maya Lane', 'green');
      check(marked.vstatus === 200 && marked.verdict && marked.verdict.level === 'green',
        'the existing marker says green', marked.vstatus + ' ' + (marked.verdict && marked.verdict.level));
      check(marked.saved && marked.saved.aura && marked.saved.aura.mark === 10,
        'a faked red from the browser does not change the aura', JSON.stringify(marked.saved && marked.saved.aura));
      amounts.push(marked.saved.aura);
    }
    check(amounts.map(a => a.total).join(',') === '10,10,10,10,20', 'five lessons in a row adds the streak once', amounts.map(a => a.total).join(','));
    check(amounts.every(a => a.improvement === 0), 'green again on the same topic is not an improvement bonus');
    const mayaHome = await call('maya', '/api/pupil/home?code=' + code);
    check(mayaHome.j.fairAura === 60 && mayaHome.j.streak === 5 && mayaHome.j.effort === 5, 'home shows fair aura, streak and effort', JSON.stringify({ a: mayaHome.j.fairAura, s: mayaHome.j.streak, e: mayaHome.j.effort }));

    await call('t', '/api/session', {
      classId, topic: 'Fractions',
      questions: ['What is one thing you remember about this?'],
      marks: [['says the idea', 'says why']]
    });
    const ivyJoin = await call('ivy', '/api/pupil/join', { code, name: 'Ivy Cole', under13: 'no' });
    check(ivyJoin.status === 200, 'Ivy joins');
    const red = await mark('ivy', code, 'Ivy Cole', 'red');
    check(red.saved && red.saved.aura && red.saved.aura.mark === 2 && red.saved.aura.total === 2, 'red earns 2 for trying', JSON.stringify(red.saved && red.saved.aura));
    await call('t', '/api/session', {
      classId, topic: 'Fractions',
      questions: ['What is one thing you remember about this?'],
      marks: [['says the idea', 'says why']]
    });
    const green = await mark('ivy', code, 'Ivy Cole', 'green');
    check(green.verdict && green.verdict.level === 'green', 'second mark is green', green.verdict && green.verdict.level);
    check(green.saved && green.saved.aura && green.saved.aura.improvement === 5 && green.saved.aura.mark === 10,
      'amber or red last time, green now, adds 5', JSON.stringify(green.saved && green.saved.aura));

    const bonus = await call('ivy', '/api/pupil/bonus', {});
    check(bonus.j && bonus.j.question && bonus.j.question.text, 'a bonus question is offered after the check', JSON.stringify(bonus.j));
    const answered = await call('ivy', '/api/pupil/bonus/answer', {
      questionId: bonus.j.question.id,
      answer: 'MOCK_LEVEL:green the idea is right and I can say why'
    });
    check(answered.j && answered.j.level === 'green' && answered.j.correct === true && answered.j.gained === 3,
      'a correct bonus answer earns 3 from the same marker', JSON.stringify(answered.j && { level: answered.j.level, gained: answered.j.gained, aura: answered.j.aura }));
    check(answered.j.aura && answered.j.aura.bonus === 3, 'the bonus sits on the check award');

    const quiet = await call('maya', '/api/pupil/quiet', { on: true });
    check(quiet.j && quiet.j.pupil && quiet.j.pupil.quiet === true, 'quiet mode turns on');
    check(quiet.j.fairAura === 60, 'quiet mode still keeps the aura');
    const ivyBoard = await call('ivy', '/api/pupil/home?code=' + code);
    const mayaRow = (ivyBoard.j.board || []).find(r => r.quiet || r.name === 'Quiet');
    check(!!mayaRow && mayaRow.name === 'Quiet', 'the class board hides a quiet name', JSON.stringify(ivyBoard.j.board));
    check(!JSON.stringify(ivyBoard.j.board).includes('Maya Lane'), 'the quiet pupil name is not on a classmate board');
    const mayaSelf = (quiet.j.board || []).find(r => r.isYou);
    check(mayaSelf && mayaSelf.name === 'Maya Lane', 'the pupil still sees their own name');

    const note = 'secret-note-the-class-must-not-see';
    const sent = await call('ivy', '/api/pupil/stuck', { note, audience: 'group', to: 'stranger@example.com' });
    check(sent.status === 200 && sent.j.stuck && sent.j.stuck.status === 'sent', 'a stuck note goes to the teacher', sent.status);
    const ivyAfter = await call('ivy', '/api/pupil/home');
    check((ivyAfter.j.stuck || []).some(n => n.note === note), 'the pupil can see their own note');
    const mayaAfter = await call('maya', '/api/pupil/home');
    check(!JSON.stringify(mayaAfter.j).includes(note), 'a classmate does not receive the note');
    check(!JSON.stringify(mayaAfter.j.board || []).includes(note), 'the board does not carry the note');

    const teacherView = await call('t', '/api/class/aura?classId=' + encodeURIComponent(classId));
    check(teacherView.status === 200, 'the teacher can read the class');
    const ivyTeacher = (teacherView.j.pupils || []).find(p => p.name === 'Ivy Cole');
    check(ivyTeacher && ivyTeacher.fairAura >= 15 && ivyTeacher.effort === 2, 'the teacher sees aura and effort', JSON.stringify(ivyTeacher));
    check((teacherView.j.stuck || []).some(n => n.note === note && n.name === 'Ivy Cole'), 'the teacher sees who is stuck');
    check(!JSON.stringify(teacherView.j).includes('parent@example.com'), 'the class list does not include the parent email');
    const samTeacher = (teacherView.j.pupils || []).find(p => p.name === 'Sam Under');
    check(samTeacher && samTeacher.under13 === true && samTeacher.guardianAgreed === true, 'the teacher can see that a parent agreed, not the email');

    const pupilStatus = await call('ivy', '/api/stuck/status', { id: sent.j.stuck.id, status: 'helping' });
    check(pupilStatus.status === 401, 'a pupil cannot mark the note', pupilStatus.status);
    const otherStatus = await call('o', '/api/stuck/status', { id: sent.j.stuck.id, status: 'helping' });
    check(otherStatus.status === 403, 'another teacher cannot mark the note', otherStatus.status);
    const seen = await call('t', '/api/stuck/status', { id: sent.j.stuck.id, status: 'helping' });
    check(seen.status === 200 && seen.j.label === 'Help in class', 'the teacher can set Help in class', JSON.stringify(seen.j));
    const ivySees = await call('ivy', '/api/pupil/home');
    check((ivySees.j.stuck || []).some(n => n.label === 'Help in class'), 'the pupil sees the status');

    const nia = await call('nia', '/api/pupil/join', { code: otherClass.j.class.code, name: 'Nia Brook', under13: 'no' });
    check(nia.status === 200, 'another class can join on its own code');
    const niaHome = await call('nia', '/api/pupil/home');
    check(!(niaHome.j.board || []).some(r => r.name === 'Ivy Cole' || r.name === 'Maya Lane' || r.name === 'Quiet'), 'the board is only that class');
    check(!JSON.stringify(niaHome.j).includes(note), 'another class cannot read the note');
    const denied = await call('nia', '/api/class/aura?classId=' + encodeURIComponent(classId));
    check(denied.status === 401 || denied.status === 404, 'a pupil cannot open the teacher list', denied.status);

    const live = await call('t', '/api/sessions?classId=' + encodeURIComponent(classId));
    const lastId = live.j.checks && live.j.checks[0] && live.j.checks[0].id;
    const one = await call('t', '/api/session?id=' + encodeURIComponent(lastId));
    const ivyRow = ((one.j.check && one.j.check.students) || []).find(st => st.name === 'Ivy Cole');
    check(ivyRow && ivyRow.aura && ivyRow.aura.total >= 10, 'the live check carries the aura', JSON.stringify(ivyRow && ivyRow.aura));
    check((one.j.check.stuckOpen || []).some(n => n.note === note), 'the live check lists who is stuck');
    check(!one.j.check.pendingGrades, 'pending marks are not sent to the browser');

    const gone = await call('t', '/api/class/delete', { classId });
    check(gone.status === 200, 'the class can be removed');
    const after = fs.readFileSync(path.join(DIR, 'data.json'), 'utf8');
    check(!after.includes(note), 'stuck notes go with the class');
    check(!after.includes('parent@example.com'), 'the stored agreement goes with the class');
    const left = await call('ivy', '/api/pupil/home?code=' + code);
    check(left.status === 404 || left.j.needsJoin, 'the old code no longer opens the class', left.status);
  } catch (e) {
    fail.push('threw ' + (e && e.stack || e));
  } finally {
    srv.kill();
  }

  console.log(pass.length + ' passed');
  pass.forEach(p => console.log('  ok  ' + p));
  if (fail.length) {
    console.log(fail.length + ' failed');
    fail.forEach(f => console.log('  FAIL ' + f));
    if (serverLog) console.log(serverLog.slice(-2000));
    process.exit(1);
  }
})();
