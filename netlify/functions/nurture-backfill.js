// Protected import and dry-run for the teaching-tip list.
// POST https://dotheygetit.app/.netlify/functions/nurture-backfill
// Header: x-lead-secret: <LEAD_WEBHOOK_SECRET>  (same secret as fb-lead)
// Never sends email and never re-sends the day-0 PDF.
//
//   { "action": "import", "people": [...], "planDate": "2026-12-01" }
//     people[]: email, firstName, subject, source ("facebook"|"site"),
//               consent (must be yes), enrolledAt (original signup ISO time)
//     Response lists first names and step counts only, not email addresses.
//   { "action": "plan", "date": "2026-12-01" }
//   { "action": "status", "date": "2026-12-01" }

const crypto = require('crypto');
const { openStore } = require('./lib/nurture-store');
const { importConsented, planPeople, loadAll, redactPlan } = require('./lib/nurture');

const res = (statusCode, body) => ({
  statusCode,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  body: JSON.stringify(body),
});

function header(event, name) {
  const headers = (event && event.headers) || {};
  const want = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() !== want) continue;
    const value = headers[key];
    return Array.isArray(value) ? value[0] : value;
  }
  return '';
}

function authorized(event) {
  const expected = String(process.env.LEAD_WEBHOOK_SECRET || '').trim();
  if (!expected) return false;
  const got = String(header(event, 'x-lead-secret') || '').trim();
  const ha = crypto.createHash('sha256').update(got, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function bodyOf(event) {
  let raw = event && event.body;
  if (raw == null || raw === '') return {};
  if (event.isBase64Encoded) raw = Buffer.from(raw, 'base64').toString('utf8');
  if (typeof raw !== 'string') return raw;
  return JSON.parse(raw);
}

function asOf(value) {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  if (value) return new Date(value);
  return new Date();
}

function statusOf(people, plan) {
  const byLastStep = {};
  for (const row of people) {
    const key = String(row.lastStepSent || 0);
    byLastStep[key] = (byLastStep[key] || 0) + 1;
  }
  const redacted = redactPlan(plan);
  return {
    subscriberCount: people.length,
    byLastStep,
    plan: redacted,
  };
}

exports.handler = async (event) => {
  if (!authorized(event)) {
    if (!String(process.env.LEAD_WEBHOOK_SECRET || '').trim()) console.error('LEAD_WEBHOOK_SECRET not set');
    else console.error('nurture backfill unauthorized');
    return res(401, { error: 'unauthorized' });
  }
  if (event.httpMethod && String(event.httpMethod).toUpperCase() !== 'POST') return res(405, { error: 'method' });

  let data;
  try {
    data = bodyOf(event || {});
  } catch (e) {
    return res(400, { error: 'bad json' });
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return res(400, { error: 'bad json' });

  const action = String(data.action || '').trim().toLowerCase();
  if (action !== 'import' && action !== 'plan' && action !== 'status') {
    return res(400, { error: 'bad action' });
  }

  let store;
  try {
    store = await openStore(event);
  } catch (e) {
    console.error('nurture backfill store failed:', e.message);
    return res(500, { error: 'no store' });
  }
  if (!store) return res(500, { error: 'no store' });

  try {
    if (action === 'import') {
      if (!Array.isArray(data.people)) return res(400, { error: 'people required' });
      const planDate = asOf(data.planDate || data.date);
      const imported = await importConsented(store, data.people, new Date(), planDate);
      const people = await loadAll(store);
      const plan = redactPlan(planPeople(people, planDate));
      console.log('nurture backfill imported ' + imported.enrolled.length + ', skipped ' + imported.skipped.length);
      return res(200, {
        imported: imported.enrolled.length,
        skipped: imported.skipped,
        enrolled: imported.enrolled,
        plan,
      });
    }

    const people = await loadAll(store);
    const plan = planPeople(people, asOf(data.planDate || data.date));
    if (action === 'plan') return res(200, redactPlan(plan));
    return res(200, statusOf(people, plan));
  } catch (e) {
    const detail = String((e && e.message) || e || 'error').slice(0, 180).replace(/[A-Za-z0-9_\-+/=]{24,}/g, '[redacted]');
    console.error('nurture backfill failed:', detail);
    return res(500, { error: 'error', detail });
  }
};
