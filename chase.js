/* GB Diary - Chase desk (a page of its own for chasing overdue invoices, one client at a time).
 *
 * Where things are kept: every chase, promise and hold is saved as a NOTE in the main portal (on the job, or on the invoice when there is no
 * job), in the same style as the WhatsApp chase notes the diary already writes. The page reads those notes back from the portal's activity
 * log, so every phone and computer, and every member of staff, sees the same history. The copy kept on a device is only a speed-up.
 *
 * Nothing is ever sent by this page by itself: WhatsApp and the mail app open with the message typed in, and a person presses Send.
 * The page builds its own screen, buttons and styles, so it only needs this one file (index.html loads it after mobile.js).
 */
(() => {
'use strict';
if (window.__chaseDesk) return;
window.__chaseDesk = { ver: '20261224c' };

/* ---------- small helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;
const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const gbp = n => '\u00a3' + Number(n || 0).toFixed(2);                       // inside notes: no thousands comma, like the existing chase notes
const money = n => '\u00a3' + Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = n => '\u00a3' + Math.round(Number(n || 0)).toLocaleString('en-GB');
const pad = n => String(n).padStart(2, '0');
const isPhone = () => window.matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)').matches;
const who = () => { try { return (user && (user.name || user.email)) || 'Staff'; } catch { return 'Staff'; } };
const startOfDay = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const endOfDay = t => { const d = new Date(t); d.setHours(23, 59, 59, 999); return d.getTime(); };
const fmtDay = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const dmy = t => { const d = new Date(t); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); };
const parseDMY = s => { const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || ''); return m ? new Date(+m[3], +m[2] - 1, +m[1], 23, 59, 59).getTime() : 0; };
const nowStr = () => new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const iso = t => new Date(t).toISOString().slice(0, 10);
function ago(t) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 2) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' hour' + (h === 1 ? '' : 's') + ' ago';
  const d = Math.round((startOfDay(Date.now()) - startOfDay(t)) / DAY);
  return d <= 1 ? 'yesterday' : d + ' days ago';
}
function ukPhoneClean(p) {
  let s = String(p || '').replace(/[\s\-().]/g, '');
  if (s.indexOf('00') === 0) s = s.slice(2);
  if (s.charAt(0) === '+') s = s.slice(1);
  if (s.indexOf('440') === 0) s = '44' + s.slice(3);
  if (s.charAt(0) === '0') s = '44' + s.slice(1);
  return /^\d{9,15}$/.test(s) ? s : '';
}
// a phone field sometimes holds a name or two numbers ("PARMJEET SINGH- 07528858545", "07859740388 or 02046340903"): use the first number found
function ukPhone(p) {
  const a = ukPhoneClean(p); if (a) return a;
  const m = String(p || '').match(/\+?\d[\d\s().-]{7,}\d/g) || [];
  for (const x of m) { const r = ukPhoneClean(x); if (r) return r; }
  return '';
}
// WhatsApp for Windows shows emoji in a typed-in link as diamonds, so computers get the message without them
const plain = t => String(t).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

/* ---------- constants ---------- */
const HKEY = 'gb_chase_hist', PKEY = 'gb_chase_prefs', QKEY = 'gb_chase_noteq', LKEY = 'gb_chase_local';
const HIST_FIRST_DAYS = 30, HIST_KEEP_DAYS = 90, HIST_PAGE = 200;
const E = { wa: '\ud83d\udcf1', mail: '\u2709', call: '\ud83d\udcde', other: '\ud83d\udcac', promise: '\ud83e\udd1d', hold: '\u23f8', dispute: '\u26a0', paid: '\ud83d\udcb7', resume: '\u25b6', invmail: '\ud83d\udce7' };
const STEP_NAME = ['', 'Friendly', 'Reminder', 'Firm', 'Final notice'];
const GROUPS = [['landlord', 'Landlords'], ['developer', 'Developers'], ['agency', 'Agencies'], ['agent', 'Agents'], ['other', 'Others']];
const grpOf = t => { t = String(t || '').toLowerCase(); if (t === 'builder') t = 'developer'; return (t === 'landlord' || t === 'developer' || t === 'agency' || t === 'agent') ? t : 'other'; };   // the portal's "builder" type is called Developer in the diary
const grpName = g => (GROUPS.find(x => x[0] === g) || [0, 'Others'])[1];
const CHASE_KINDS = ['wa', 'email', 'call', 'other', 'noanswer', 'invmail'];

/* ---------- state ---------- */
const S = {
  inv: [], clients: [], byNo: {}, byKey: {},
  invAt: 0,
  hist: [],                       // [{t, x}] raw chase notes: t = time (ms), x = note text
  histOK: null, histNote: '', histAt: 0,
  loading: false, loaded: false, error: '', partial: false,
  tab: 'todo', q: '', open: null, mode: null,
  prefs: Object.assign({ types: { landlord: 1, developer: 1 }, minDays: 1, minAmt: 0, cooldown: 7, sort: 'amount' }, jget(PKEY, {})),
};
const savePrefs = () => jset(PKEY, S.prefs);

/* ---------- reading chase notes ---------- */
// One note -> what happened. Notes written by the diary's own WhatsApp chase (Invoices page, phone) are understood too.
function parseNote(text, t) {
  if (typeof text !== 'string' || !text) return null;
  const x = text.replace(/\ufe0f/g, '');
  let kind = null, date = 0;
  if (x.indexOf(E.wa) === 0 && /whatsapp chase/i.test(x)) kind = 'wa';
  else if (x.indexOf(E.mail) === 0 && /^.{0,3}\s*email chase/i.test(x)) kind = 'email';
  else if (x.indexOf(E.call) === 0 && /phone chase/i.test(x)) kind = /no answer/i.test(x) ? 'noanswer' : 'call';
  else if (x.indexOf(E.other) === 0 && /chase sent another way/i.test(x)) kind = 'other';
  else if (x.indexOf(E.promise) === 0 && /promise to pay/i.test(x)) { kind = 'promise'; date = parseDMY((/\bby\s+(\d{2}\/\d{2}\/\d{4})/i.exec(x) || [])[1]); }
  else if (x.indexOf(E.hold) === 0 && /chase on hold/i.test(x)) { kind = 'hold'; date = parseDMY((/\buntil\s+(\d{2}\/\d{2}\/\d{4})/i.exec(x) || [])[1]); }
  else if (x.indexOf(E.dispute) === 0 && /invoice disputed/i.test(x)) kind = 'dispute';
  else if (x.indexOf(E.paid) === 0 && /client says paid/i.test(x)) kind = 'claimpaid';
  else if (x.indexOf(E.resume) === 0 && /chase resumed/i.test(x)) kind = 'resume';
  else if (x.indexOf(E.invmail) === 0 && /^.{0,3}\s*invoice\s+\S+\s+emailed/i.test(x)) kind = 'invmail';
  if (!kind) return null;
  const parts = x.split(' \u2014 ');
  const by = parts.length >= 3 ? parts[parts.length - 2].trim() : '';
  const nums = [];
  x.split(/[\s,;:()]+/).forEach(w => { const n = w.toUpperCase(); if (S.byNo[n] && nums.indexOf(n) < 0) nums.push(n); });
  return { t, kind, nums, by, date, text: x };
}

async function loadHistory() {
  const cache = jget(HKEY, { w: 0, ev: [] });
  const first = !cache.w;
  const cutoff = first ? Date.now() - HIST_FIRST_DAYS * DAY : cache.w - 15 * 60000;
  const found = [];
  let newest = cache.w || 0, page = 1, stop = false, ok = false, fail = null;
  const wave = first ? 4 : 1;
  while (!stop && page <= 80) {
    const pages = Array.from({ length: wave }, (_, i) => page + i);
    const res = await Promise.all(pages.map(p => trpcQuery('audit.list', { action: 'job.add_note', pageSize: HIST_PAGE, page: p }).catch(e => { fail = e; return null; })));
    for (const r of res) {
      if (!r) { stop = true; break; }
      ok = true;
      const rows = r.rows || [];
      for (const w of rows) {
        const t = Date.parse(w.createdAt);
        if (!(t >= cutoff)) { stop = true; continue; }
        if (t > newest) newest = t;
        const x = w.after && w.after.text;
        if (typeof x === 'string' && /^[\ud83d\ud83e\u2709\u23f8\u26a0\u25b6]/.test(x) && parseNote(x, t)) found.push({ t, x });
      }
      if (!r.hasMore) stop = true;
      if (stop) break;
    }
    page += wave;
  }
  S.histAt = Date.now();
  if (!ok) {
    S.histOK = false;
    S.histNote = /HTTP 40[13]/.test(String(fail && fail.message)) ? 'Your sign-in cannot read the portal\u2019s activity log, so only chases made on this device are shown.' : 'Could not read the shared chase history just now (' + String((fail && fail.message) || 'no answer') + '). Showing what this device knows.';
  } else { S.histOK = true; S.histNote = ''; }
  const keep = Date.now() - HIST_KEEP_DAYS * DAY, seen = {}, merged = [];
  (ok ? cache.ev.concat(found) : cache.ev).forEach(e => { if (e.t >= keep && !seen[e.x]) { seen[e.x] = 1; merged.push(e); } });
  if (ok) jset(HKEY, { w: newest || Date.now(), ev: merged });
  // chases made on this device a moment ago that the activity log may not show yet
  jget(LKEY, []).forEach(e => { if (e.t >= Date.now() - 3 * DAY && !seen[e.x]) { seen[e.x] = 1; merged.push(e); } });
  S.hist = merged;
}

/* ---------- invoices -> clients ---------- */
const isChaseable = i => i && i.kind !== 'credit_note' && !/^INV-CR/i.test(i.invoiceNo || '') && i.effectiveStatus === 'overdue' && Math.max(0, i.balance || 0) > 0;

function buildClients() {
  const today = startOfDay(Date.now()), map = {};
  S.byNo = {};
  S.inv.forEach(i => {
    const key = i.contactId || ('n:' + String(i.contactName || '').trim().toLowerCase());
    const c = map[key] || (map[key] = { key, id: i.contactId || '', name: i.contactName || '(no name)', type: '', phone: '', email: '', inv: [], total: 0, late: 0, ev: [] });
    const due = i.dueAt ? startOfDay(Date.parse(i.dueAt)) : today;
    const late = Math.max(0, Math.round((today - due) / DAY));
    const row = { id: i.id, no: i.invoiceNo || '', bal: Math.max(0, i.balance || 0), addr: i.siteAddress || '', jobId: i.jobId || '', due, late };
    c.inv.push(row); c.total += row.bal; if (late > c.late) c.late = late;
    if (!c.type && i.contactType) c.type = i.contactType;
    if (!c.phone && i.contactPhone) c.phone = i.contactPhone;
    if (!c.email && i.contactEmail) c.email = i.contactEmail;
    S.byNo[String(i.invoiceNo || '').toUpperCase()] = key;
  });
  Object.values(map).forEach(c => { c.inv.sort((a, b) => b.late - a.late || String(a.no).localeCompare(String(b.no), undefined, { numeric: true })); c.grp = grpOf(c.type); });
  S.byKey = map; S.clients = Object.values(map);
}

// who did what, per client
function applyHistory() {
  S.clients.forEach(c => { c.ev = []; });
  const seen = {};
  S.hist.forEach(h => {
    if (seen[h.x]) return; seen[h.x] = 1;
    const e = parseNote(h.x, h.t); if (!e || !e.nums.length) return;
    const keys = {};
    e.nums.forEach(n => { keys[S.byNo[n]] = 1; });
    Object.keys(keys).forEach(k => {
      const c = S.byKey[k]; if (!c) return;
      if (e.kind === 'invmail') {                      // an invoice e-mailed again AFTER it fell due counts as a reminder; the first sending does not
        const due = Math.min(...e.nums.filter(n => S.byKey[S.byNo[n]] === c).map(n => (c.inv.find(r => String(r.no).toUpperCase() === n) || {}).due || Infinity));
        if (!(e.t > due + DAY)) return;
      }
      c.ev.push(e);
    });
  });
  const now = Date.now(), cool = S.prefs.cooldown * DAY;
  S.clients.forEach(c => {
    c.ev.sort((a, b) => a.t - b.t);
    const att = c.ev.filter(e => CHASE_KINDS.indexOf(e.kind) >= 0);
    c.last = att.length ? att[att.length - 1] : null;
    const moments = {}; att.filter(e => e.kind !== 'noanswer').forEach(e => { moments[Math.floor(e.t / (45 * 60000))] = 1; });
    c.nChase = Object.keys(moments).length;
    let st = null;
    c.ev.forEach(e => {
      if (e.kind === 'promise') st = { kind: 'promise', date: e.date, t: e.t, by: e.by };
      else if (e.kind === 'hold') st = { kind: 'hold', date: e.date, t: e.t, by: e.by };
      else if (e.kind === 'dispute') st = { kind: 'dispute', t: e.t, by: e.by };
      else if (e.kind === 'claimpaid') st = { kind: 'claimpaid', t: e.t, by: e.by };
      else if (e.kind === 'resume') st = null;
    });
    c.state = null; c.broken = null; c.dueToday = false;
    if (st) {
      if (st.kind === 'promise') {
        if (st.date >= now) { c.state = st; c.dueToday = startOfDay(st.date) === startOfDay(now); }
        else if (!att.some(e => e.t > st.date)) c.broken = st;      // the date has passed and nobody has chased since
      } else if (st.kind === 'hold') { if (st.date >= now) c.state = st; }
      else if (st.kind === 'claimpaid') { if (now - st.t < 3 * DAY) c.state = st; }
      else c.state = st;
    }
    const coolFor = c.last ? (c.last.kind === 'noanswer' ? DAY : cool) : 0;
    c.nextOK = c.last ? c.last.t + coolFor : 0;
    c.reach = !!(ukPhone(c.phone) || c.email);
    c.step = Math.min(4, Math.max(c.late <= 14 ? 1 : c.late <= 30 ? 2 : c.late <= 60 ? 3 : 4, Math.min(3, c.nChase + 1)));
    c.q = c.state ? 'wait' : (!c.reach ? 'nocontact' : (c.nextOK > now ? 'wait' : 'todo'));
  });
}

const passes = c => {
  const p = S.prefs;
  if (!p.types[c.grp]) return false;
  if (c.late < p.minDays || c.total < p.minAmt) return false;
  return true;
};
const matchQ = c => {
  const q = S.q.trim().toLowerCase(); if (!q) return true;
  return (c.name + ' ' + c.phone + ' ' + c.email + ' ' + c.inv.map(i => i.no + ' ' + i.addr).join(' ')).toLowerCase().includes(q);
};
function sortList(list) {
  const how = S.prefs.sort;
  return list.slice().sort((a, b) => ((b.broken ? 1 : 0) - (a.broken ? 1 : 0)) || ((b.dueToday ? 1 : 0) - (a.dueToday ? 1 : 0)) ||
    (how === 'oldest' ? b.late - a.late || b.total - a.total : how === 'name' ? a.name.localeCompare(b.name) : b.total - a.total || b.late - a.late));
}
const listFor = tab => S.clients.filter(c => passes(c) && matchQ(c) && (tab === 'all' || c.q === tab));

/* ---------- messages ---------- */
function buildMsg(c, items, step, links, short) {
  const n = items.length, total = items.reduce((s, i) => s + i.bal, 0), oldest = Math.max(0, ...items.map(i => i.late));
  const cut = short && n > 6 ? 5 : n, rest = n - cut;                 // short version: the five oldest invoices, then how many more and the total
  const lines = items.slice(0, cut).map(i => {
    let s = '*' + i.no + '* - ' + money(i.bal);
    if (i.addr) s += ' - ' + (i.addr.length > 60 ? i.addr.slice(0, 57) + '...' : i.addr);
    if (i.late > 0) s += ' (' + i.late + ' day' + (i.late === 1 ? '' : 's') + ' overdue)';
    if (links && i.link) s += '\n' + i.link;
    return s;
  }).join('\n') + (rest > 0 ? '\n...and ' + rest + ' more overdue invoice' + (rest === 1 ? '' : 's') + ' (we can send the full list)' : '');
  const tot = n > 1 ? ['', '*Total: ' + money(total) + '*'] : [];
  const name = c.name;
  const L = [];
  if (step === 1) L.push('Hi ' + name + ', this is GB Electrical \ud83d\udc4b', '', 'Just a friendly reminder that ' + (n > 1 ? 'these invoices are' : 'this invoice is') + ' now due:', '', lines, ...tot, '',
    'Could you please arrange payment when you can and send us a screenshot so we can mark it as paid. \ud83d\ude4f', '', 'Thank you!', 'GB Electrical Team');
  else if (step === 2) L.push('Hi ' + name + ', this is GB Electrical.', '', 'Our records show ' + (n > 1 ? n + ' invoices are' : 'this invoice is') + ' overdue:', '', lines, ...tot, '',
    'Please arrange payment this week and send us a screenshot of the transfer so we can mark it as paid. If you have already paid, please tell us the date so we can check.', '', 'Thank you,', 'GB Electrical Team');
  else if (step === 3) L.push('Hi ' + name + ', this is GB Electrical.', '', 'We have contacted you before about ' + (n > 1 ? 'the overdue invoices' : 'the overdue invoice') + ' below. The oldest is now ' + oldest + ' days past its due date.', '', lines, ...tot, '',
    'Please pay within 7 days, or call us today to let us know when payment will be made. If there is any problem with an invoice, please tell us now so we can put it right.', '', 'Thank you,', 'GB Electrical Team');
  else L.push('Hi ' + name + ', this is GB Electrical.', '', 'FINAL REMINDER: ' + (n > 1 ? 'the invoices below are' : 'the invoice below is') + ' now ' + oldest + ' days overdue.', '', lines, ...tot, '',
    'Please pay in full within 5 days, or call us today to agree a payment date.', '', 'GB Electrical Team');
  return L.join('\n');
}
const mailSubject = (items, step) => (step === 4 ? 'Final reminder' : 'Payment reminder') + ' - ' + (items.length > 1 ? items.length + ' overdue invoices' : 'invoice ' + items[0].no) + ' - ' + money(items.reduce((s, i) => s + i.bal, 0));
const mailBody = t => plain(t).replace(/\*/g, '').replace(/\n/g, '\r\n');

/* ---------- saving notes in the portal ---------- */
function noteText(kind, items, x) {
  x = x || {};
  const ids = items.map(i => i.no + ' ' + gbp(i.bal)).join(', '), total = items.reduce((s, i) => s + i.bal, 0), tail = ' \u2014 ' + who() + ' \u2014 ' + nowStr();
  switch (kind) {
    case 'wa': return items.length > 1 ? E.wa + ' Consolidated WhatsApp chase \u2014 ' + ids + ' \u2014 Total ' + gbp(total) + tail : E.wa + ' WhatsApp chase sent \u2014 Invoice ' + ids + tail;
    case 'email': return E.mail + '\ufe0f Email chase \u2014 ' + ids + ' \u2014 Total ' + gbp(total) + tail;
    case 'call': return E.call + ' Phone chase \u2014 spoke to the client \u2014 ' + ids + (x.msg ? ' \u2014 ' + x.msg : '') + tail;
    case 'noanswer': return E.call + ' Phone chase \u2014 no answer \u2014 ' + ids + tail;
    case 'other': return E.other + ' Chase sent another way \u2014 ' + ids + tail;
    case 'promise': return E.promise + ' Promise to pay \u2014 ' + ids + ' \u2014 by ' + dmy(x.date) + (x.msg ? ' \u2014 ' + x.msg : '') + tail;
    case 'hold': return E.hold + '\ufe0f Chase on hold until ' + dmy(x.date) + ' \u2014 ' + ids + (x.msg ? ' \u2014 ' + x.msg : '') + tail;
    case 'dispute': return E.dispute + '\ufe0f Invoice disputed \u2014 ' + ids + (x.msg ? ' \u2014 ' + x.msg : '') + tail;
    case 'claimpaid': return E.paid + ' Client says paid \u2014 check the bank \u2014 ' + ids + tail;
    case 'resume': return E.resume + '\ufe0f Chase resumed \u2014 ' + ids + tail;
  }
  return '';
}
const queue = () => jget(QKEY, []);
const setQueue = q => jset(QKEY, q);
let flushing = false;
async function flushQueue() {
  if (flushing) return;
  flushing = true;
  try {
    let q = queue();
    for (const n of q.slice()) {
      try {
        await trpcMutate(n.jobId ? 'jobs.addNote' : 'invoices.addNote', n.jobId ? { id: n.jobId, text: n.text } : { invoiceId: n.invoiceId, text: n.text });
        q = queue().filter(x => x.k !== n.k); setQueue(q);
      } catch (e) { if (/HTTP 401/.test(String(e && e.message))) break; n.tries = (n.tries || 0) + 1; if (n.tries >= 6) { setQueue(queue().filter(x => x.k !== n.k)); } }
    }
  } finally { flushing = false; paintQueueNote(); }
}
function paintQueueNote() { const el = $('#ch-qnote'); const n = queue().length; if (el) { el.style.display = n ? 'block' : 'none'; el.textContent = n ? n + ' note' + (n === 1 ? '' : 's') + ' not saved in the portal yet - they will be tried again. Keep this page open.' : ''; } }

// Save one chase / promise / hold ... : one note on each job involved, kept on the device until the portal has it
function record(kind, c, items, x) {
  const text = noteText(kind, items, x), t = Date.now(), seen = {}, q = queue();
  items.forEach(i => {
    const key = i.jobId || ('inv:' + i.id); if (seen[key]) return; seen[key] = 1;
    q.push({ k: t + ':' + key, jobId: i.jobId || '', invoiceId: i.jobId ? '' : i.id, text, at: t });
  });
  setQueue(q);
  const loc = jget(LKEY, []).filter(e => e.t > t - 3 * DAY); loc.push({ t, x: text }); jset(LKEY, loc);
  S.hist.push({ t, x: text });
  // keep the Invoices page's own chase marks in step (they are what its "not chased" filters read)
  try {
    if (kind === 'wa') items.forEach(i => { _invWaLog[i.id] = { time: new Date(t).toISOString(), user: who() }; }), localStorage.setItem('_invWaLog', JSON.stringify(_invWaLog));
    if (kind === 'email') items.forEach(i => { _invEmailLog[i.id] = { time: new Date(t).toISOString(), user: who(), jobId: i.jobId, invNo: i.no }; }), localStorage.setItem('_invEmailLog', JSON.stringify(_invEmailLog));
  } catch {}
  applyHistory(); updateBadge(); paint(); if (S.open) renderSheet();
  flushQueue();
}
// make the Invoices page's WhatsApp marks reflect chases other people made (they are only kept on one device otherwise)
function shareToInvoicesPage() {
  try {
    let any = false, anyMail = false;
    S.clients.forEach(c => c.ev.forEach(e => {
      if (e.kind !== 'wa' && e.kind !== 'email') return;
      // WhatsApp chases go to the Invoices page's WhatsApp marks; email chases made on other devices go to its "emailed" marks (_invEmailSeen, never _invEmailLog: that one is for emails sent from this device)
      const log = e.kind === 'wa' ? _invWaLog : _invEmailSeen;
      e.nums.forEach(n => { const row = c.inv.find(r => String(r.no).toUpperCase() === n); if (!row) return; const cur = log[row.id]; if (!cur || Date.parse(cur.time) < e.t) { log[row.id] = { time: new Date(e.t).toISOString(), user: e.by || 'Staff' }; if (e.kind === 'wa') any = true; else anyMail = true; } });
    }));
    if (any) localStorage.setItem('_invWaLog', JSON.stringify(_invWaLog));
    if (anyMail) localStorage.setItem('m_email_seen', JSON.stringify(_invEmailSeen));
  } catch {}
}

/* ---------- loading ---------- */
async function loadAll(force) {
  if (S.loading) return;
  if (S.loaded && !force && Date.now() - S.histAt < 45000) return;
  S.loading = true; S.error = '';
  const body = $('#ch-body');
  if (!S.loaded && body) body.innerHTML = '<div class="ch-load"><div class="spinner"></div><span id="ch-lmsg">Loading overdue invoices\u2026</span></div>';
  try {
    if (!S.loaded || force || Date.now() - S.invAt > 10 * 60000) {    // the invoice list itself is read again after 10 minutes
      const prog = { loaded: 0, expected: 0, failed: false, limit: false, cut: false, tick() { const m = $('#ch-lmsg'); if (m && this.expected > 100) m.textContent = 'Loading overdue invoices\u2026 ' + this.loaded + ' of ' + this.expected; } };
      const list = await _invFetchList({ view: 'overdue' }, prog);
      S.partial = prog.failed || prog.limit;
      if (prog.failed && !list.length) throw new Error('The invoices did not load. Check the connection and press Refresh.');
      S.inv = list.filter(isChaseable); S.invAt = Date.now();
      buildClients();
    }
    const m = $('#ch-lmsg'); if (m) m.textContent = jget(HKEY, null) ? 'Checking for new chases\u2026' : 'Reading the chase history from the portal (first time on this device, a few seconds)\u2026';
    await loadHistory();
    applyHistory(); shareToInvoicesPage();
    S.loaded = true;
  } catch (e) { S.error = String((e && e.message) || e); }
  finally { S.loading = false; }
  if (S.loaded) { updateBadge(); maybeAlert(); }
  paint(); if (S.open) renderSheet();
  flushQueue();
}

/* ---------- the page ---------- */
const CSS = `
#view-chase{background:var(--bg)}
#ch-body{flex:1;overflow:auto;padding:12px 14px 40px}
.ch-wrap{max-width:1160px;margin:0 auto}
.ch-load{display:flex;gap:10px;align-items:center;justify-content:center;padding:60px 10px;color:var(--text2)}
.ch-sum{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}
.ch-stat{background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:10px 12px;cursor:pointer;text-align:left;color:var(--text)}
.ch-stat b{display:block;font-size:21px;line-height:1.2}.ch-stat span{font-size:11.5px;color:var(--text2)}
.ch-stat.on{outline:2px solid var(--red)}.ch-stat.red b{color:var(--red)}.ch-stat.grn b{color:#16a34a}
.ch-ctl{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.ch-ctl label{font-size:11.5px;color:var(--text2);display:flex;align-items:center;gap:5px}
.ch-ctl select,.ch-ctl input[type=search]{background:var(--bg2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:7px 8px;font-size:13px}
.ch-ctl input[type=search]{min-width:200px;flex:1}
.ch-chip{border:1px solid var(--border);background:var(--bg2);color:var(--text2);border-radius:999px;padding:6px 12px;font-size:12.5px;font-weight:600;cursor:pointer}
.ch-chip.on{background:var(--red);border-color:var(--red);color:#fff}
.ch-hid{background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.45);border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:12.5px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.ch-hid button{border:1px solid var(--border);background:var(--bg2);color:var(--text);border-radius:8px;padding:4px 10px;font-weight:600;cursor:pointer;font-size:12px}
.ch-tabs{display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:10px;overflow-x:auto}
.ch-tabs button{background:none;border:0;border-bottom:3px solid transparent;color:var(--text2);padding:9px 12px;font-weight:700;font-size:13px;cursor:pointer;white-space:nowrap}
.ch-tabs button.on{color:var(--text);border-bottom-color:var(--red)}
.ch-mfbtn{display:none}
.ch-note{font-size:12px;color:var(--text2);margin:6px 0 10px}
.ch-warn{background:rgba(225,37,27,.08);border:1px solid rgba(225,37,27,.35);border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:12.5px}
.ch-card{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:11px 13px;margin-bottom:8px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 14px;align-items:center}
.ch-card.broken{border-left:4px solid var(--red)}
.ch-nm{font-size:15px;font-weight:800}.ch-ty{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:var(--text2);border:1px solid var(--border);border-radius:5px;padding:1px 6px;margin-left:6px;vertical-align:2px}
.ch-amt{font-size:16px;font-weight:800;text-align:right}.ch-amt small{display:block;font-size:11.5px;font-weight:500;color:var(--text2)}
.ch-st{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px;font-size:12px}
.ch-pill{border-radius:999px;padding:2px 9px;background:var(--bg3);color:var(--text2);font-weight:600}
.ch-pill.red{background:rgba(225,37,27,.14);color:var(--red)}.ch-pill.blu{background:rgba(37,99,235,.14);color:#2563eb}.ch-pill.org{background:rgba(245,158,11,.18);color:#b45309}.ch-pill.grn{background:rgba(22,163,74,.15);color:#15803d}.ch-pill.pur{background:rgba(124,58,237,.15);color:#7c3aed}
.ch-btns{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:6px}
.ch-b{border:1px solid var(--border);background:var(--bg3);color:var(--text);border-radius:9px;padding:8px 13px;font-weight:700;font-size:13px;cursor:pointer;text-decoration:none;display:inline-block}
.ch-b.wa{background:#1ebe5d;border-color:#1ebe5d;color:#fff}.ch-b.red{background:var(--red);border-color:var(--red);color:#fff}.ch-b.sm{padding:5px 9px;font-size:12px}.ch-b[disabled]{opacity:.45;cursor:not-allowed}
.ch-empty{text-align:center;color:var(--text2);padding:36px 10px}
#ch-qnote{display:none;background:rgba(245,158,11,.14);border:1px solid rgba(245,158,11,.5);border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:12.5px}
#ch-sheet{position:fixed;inset:0;z-index:7500;display:none}
#ch-sheet.on{display:block}
#ch-sheet .bk{position:absolute;inset:0;background:rgba(0,0,0,.55)}
#ch-sheet .box{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(720px,96vw);max-height:92vh;display:flex;flex-direction:column;background:var(--bg2);color:var(--text);border:1px solid var(--border);border-radius:14px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.4)}
#ch-sheet .bh{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-bottom:1px solid var(--border)}
#ch-sheet .bh .t{flex:1;min-width:0}.bh b{font-size:16px}.bh small{display:block;color:var(--text2);font-size:12px;margin-top:2px}
#ch-sheet .bb{padding:12px 14px;overflow:auto}
.ch-x{border:0;background:var(--bg3);color:var(--text);border-radius:8px;width:34px;height:34px;font-size:18px;cursor:pointer}
.ch-mode{display:flex;gap:8px;align-items:center;background:var(--bg3);border-radius:10px;padding:7px 10px;margin-bottom:10px;font-size:12.5px;font-weight:700}
.ch-mode .sp{flex:1}
.ch-callbox{display:flex;flex-wrap:wrap;gap:8px;background:var(--bg3);border-radius:10px;padding:10px;margin-bottom:10px}
.ch-inv{width:100%;border-collapse:collapse;font-size:12.5px;margin-bottom:10px}
.ch-inv td{padding:6px 5px;border-bottom:1px solid var(--border);vertical-align:top}.ch-inv td:last-child{text-align:right;font-weight:700;white-space:nowrap}
.ch-sec{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text2);margin:12px 0 6px}
.ch-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:8px}
.ch-row select,.ch-row input[type=date],.ch-row input[type=text]{background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:7px 8px;font-size:13px}
#ch-msg{width:100%;min-height:210px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:10px;padding:10px;font-size:13px;line-height:1.4;resize:vertical}
.ch-hist{font-size:12px;color:var(--text2)}.ch-hist div{padding:4px 0;border-bottom:1px solid var(--border)}
.ch-info{font-size:12px;color:var(--text2);margin:4px 0}
.ch-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:90px;z-index:8000;background:#1e293b;color:#fff;padding:10px 16px;border-radius:10px;font-size:13px;max-width:92vw;display:none}
@media (max-width:700px){
  #ch-body{padding:10px 10px calc(86px + env(safe-area-inset-bottom,0px))}
  .ch-sum{grid-template-columns:repeat(4,1fr);gap:6px}
  .ch-stat{padding:7px 8px}.ch-stat b{font-size:16px}.ch-stat span{font-size:10.5px}
  .ch-ctl input[type=search]{min-width:100%;order:9}
  .ch-mfbtn{display:inline-block}
  .ch-more{display:none}.ch-more.open{display:flex}
  .ch-hid button[data-g]{display:none}
  body:has(#view-chase.active) #m-fab{display:none!important}
  #ch-sheet .bb{padding-bottom:calc(14px + env(safe-area-inset-bottom,0px))}
  .ch-ctl select,.ch-ctl input,.ch-row select,.ch-row input[type=date],.ch-row input[type=text],#ch-msg{font-size:16px}
  #ch-sheet .box{left:0;right:0;top:auto;bottom:0;transform:none;width:100%;max-height:94vh;border-radius:16px 16px 0 0}
  .ch-b{flex:1;text-align:center}
}
.ch-today{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;margin-bottom:10px}
.ch-today .tl{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text2);margin:9px 0 5px}.ch-today .tl:first-child{margin-top:0}
.ch-today .ch-chip{margin:0 6px 6px 0;font-size:12px;padding:5px 10px}.ch-today .ch-chip.bad{border-color:var(--red);color:var(--red)}
.ch-badge{display:inline-block;min-width:16px;height:16px;line-height:16px;border-radius:8px;background:var(--red);color:#fff;font-size:10px;font-weight:800;text-align:center;margin-left:5px;padding:0 4px;vertical-align:1px}
#ch-alert{position:fixed;right:16px;bottom:16px;z-index:7400;display:none;gap:10px;align-items:center;background:#1e293b;color:#fff;border-radius:12px;padding:10px 12px;font-size:13px;max-width:min(460px,92vw);box-shadow:0 8px 28px rgba(0,0,0,.4)}
#ch-alert button{border:0;border-radius:8px;padding:6px 10px;font-weight:700;cursor:pointer}
#ch-alert [data-al=open]{background:var(--red);color:#fff}#ch-alert [data-al=x]{background:rgba(255,255,255,.15);color:#fff}
.ch-sumt{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px}
.ch-sumt th,.ch-sumt td{padding:7px 8px;border-bottom:1px solid var(--border);text-align:right}
.ch-sumt th:first-child,.ch-sumt td:first-child{text-align:left}
.ch-sumt th{font-size:11px;text-transform:uppercase;letter-spacing:.4px;color:var(--text2)}
.ch-sumt tr.tot td{font-weight:800}
@media (max-width:700px){
  #ch-alert{left:8px;right:8px;bottom:calc(76px + env(safe-area-inset-bottom,0px));max-width:none}
  #m-bar [data-t=chase]{position:relative}
  #m-bar .ch-badge{position:absolute;top:3px;left:calc(50% + 6px);margin:0}
  .ch-sumt{font-size:12px}.ch-sumt th,.ch-sumt td{padding:6px 3px}.ch-sumt th{font-size:9.5px}
}
`;

function ensureDom() {
  if (!$('#ch-style')) { const s = document.createElement('style'); s.id = 'ch-style'; s.textContent = CSS; document.head.appendChild(s); }
  if (!$('#view-chase')) {
    const v = document.createElement('div'); v.id = 'view-chase'; v.className = 'view';
    v.innerHTML = '<div class="app-header"><span class="hdr-logo">GB</span><button class="nav-btn" id="ch-back" style="font-size:11px;padding:5px 10px">\u2190 Diary</button>' +
      '<span class="m-title">Chase</span><span style="font-size:15px;font-weight:800;margin-left:6px">Chase</span><div class="spacer"></div>' +
      '<button class="btn-icon" id="ch-refresh" title="Refresh">\u21bb</button><button class="btn-icon" id="ch-theme" title="Toggle theme">\ud83c\udf19</button><button class="btn-icon" id="ch-logout" title="Sign out">\u238b</button>' +
      '<button type="button" class="m-menu-btn" aria-label="Menu">\u2630</button></div>' +
      '<div id="ch-body"></div><div class="status-bar"><span id="ch-status">Ready</span></div>';
    const after = $('#view-statements') || $('#view-invoices') || document.body.lastElementChild;
    after.parentNode.insertBefore(v, after.nextSibling);
    $('#ch-back').onclick = () => switchView('day');
    $('#ch-refresh').onclick = () => loadAll(true);
    $('#ch-theme').onclick = () => toggleTheme();
    $('#ch-logout').onclick = () => logout();
    $('#ch-body').addEventListener('click', onBodyClick);
    $('#ch-body').addEventListener('input', onBodyInput);
    $('#ch-body').addEventListener('change', onBodyChange);
  }
  if (!$('#ch-sheet')) {
    const sh = document.createElement('div'); sh.id = 'ch-sheet'; sh.innerHTML = '<div class="bk"></div><div class="box" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(sh);
    $('.bk', sh).onclick = closeSheet;
    sh.addEventListener('click', onSheetClick); sh.addEventListener('input', onSheetInput); sh.addEventListener('change', onSheetChange);
  }
  if (!$('#ch-toast')) { const t = document.createElement('div'); t.id = 'ch-toast'; t.className = 'ch-toast'; document.body.appendChild(t); }
  // a Chase button next to the other pages in the top bars
  $$('#week-inv-btn,#day-inv-btn,#month-inv-btn').forEach(b => {
    if (b.parentNode.querySelector('[data-view="chase"]')) return;
    const n = document.createElement('button'); n.className = 'vbtn'; n.dataset.view = 'chase'; n.id = b.id.replace('inv', 'chase'); n.textContent = '\ud83d\udcde Chase';
    n.addEventListener('click', () => switchView('chase'));
    b.after(n);
  });
  const ih = $('#view-invoices .app-header');
  if (ih && !$('#inv-chase-btn')) {
    const n = document.createElement('button'); n.className = 'btn-icon'; n.id = 'inv-chase-btn'; n.style.cssText = 'width:auto;font-size:12px;font-weight:700;padding:5px 10px'; n.textContent = '\ud83d\udcde Chase desk';
    n.onclick = () => switchView('chase');
    const sp = $('.spacer', ih); ih.insertBefore(n, sp);
  }
}
let toastT = null;
function toast(msg) { const t = $('#ch-toast'); if (!t) return; t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, 4200); }

function stateLine(c) {
  const out = [];
  if (c.broken) out.push('<span class="ch-pill red">Promise broken - was due ' + fmtDay(c.broken.date) + '</span>');
  if (c.state) {
    const s = c.state;
    if (s.kind === 'promise') out.push(c.dueToday ? '<span class="ch-pill org">Promised for TODAY - check the bank first</span>' : '<span class="ch-pill blu">Promised for ' + fmtDay(s.date) + '</span>');
    else if (s.kind === 'hold') out.push('<span class="ch-pill">On hold until ' + fmtDay(s.date) + '</span>');
    else if (s.kind === 'dispute') out.push('<span class="ch-pill org">Disputed</span>');
    else if (s.kind === 'claimpaid') out.push('<span class="ch-pill pur">Says paid - check the bank</span>');
  }
  if (c.last) out.push('<span class="ch-pill ' + (c.q === 'wait' && !c.state ? 'grn' : '') + '">' + (c.last.kind === 'noanswer' ? 'Called, no answer ' : 'Chased ') + ago(c.last.t) + (c.last.by ? ' by ' + esc(c.last.by) : '') + (c.last.kind === 'wa' ? ' (WhatsApp)' : c.last.kind === 'email' ? ' (email)' : c.last.kind === 'call' ? ' (phone)' : '') + '</span>');
  else out.push('<span class="ch-pill">' + (S.histOK ? 'Not chased in the last ' + HIST_FIRST_DAYS + ' days' : 'No chase known') + '</span>');
  if (c.q === 'wait' && !c.state && c.nextOK > Date.now()) out.push('<span class="ch-pill">Next chase from ' + fmtDay(c.nextOK) + '</span>');
  out.push('<span class="ch-pill">Step ' + c.step + ' - ' + STEP_NAME[c.step] + '</span>');
  if (!c.reach) out.push('<span class="ch-pill red">No phone or email</span>');
  return out.join('');
}
function cardHtml(c) {
  const wa = ukPhone(c.phone);
  return '<div class="ch-card' + (c.broken ? ' broken' : '') + '" data-k="' + esc(c.key) + '">' +
    '<div><span class="ch-nm">' + esc(c.name) + '</span><span class="ch-ty">' + esc(grpName(c.grp).replace(/s$/, '').replace('Agencie', 'Agency')) + '</span></div>' +
    '<div class="ch-amt">' + money(c.total) + '<small>' + c.inv.length + ' invoice' + (c.inv.length === 1 ? '' : 's') + ' - oldest ' + c.late + ' days late</small></div>' +
    '<div class="ch-st">' + stateLine(c) + '</div>' +
    '<div class="ch-btns"><button class="ch-b wa" data-act="open" data-ch="wa"' + (wa ? '' : ' disabled') + '>WhatsApp</button><button class="ch-b" data-act="open" data-ch="mail"' + (c.email ? '' : ' disabled') + '>Email</button>' +
    '<button class="ch-b" data-act="open" data-ch="call"' + (wa ? '' : ' disabled') + '>Call</button><button class="ch-b" data-act="open" data-ch="more">Details</button></div></div>';
}

// on a phone the row of tabs scrolls sideways: keep the chosen tab in view
function showTab() { const tb = $('.ch-tabs'), on = tb && $('.ch-tabs .on'); if (tb && on) tb.scrollLeft = Math.max(0, on.offsetLeft - 24); }
function paint() {
  const body = $('#ch-body'); if (!body) return;
  const keepScroll = body.scrollTop;
  if (S.error && !S.loaded) { body.innerHTML = '<div class="ch-wrap"><div class="ch-warn">' + esc(S.error) + '</div><button class="ch-b red" data-act="reload">Try again</button></div>'; return; }
  if (!S.loaded) return;
  const base = S.clients.filter(c => passes(c) && matchQ(c));
  const cnt = t => base.filter(c => c.q === t).length, sum = t => base.filter(c => c.q === t).reduce((s, c) => s + c.total, 0);
  const today0 = startOfDay(Date.now());
  const doneToday = new Set(); S.clients.forEach(c => { if (c.ev.some(e => CHASE_KINDS.indexOf(e.kind) >= 0 && e.kind !== 'noanswer' && e.t >= today0)) doneToday.add(c.key); });
  const brokenN = base.filter(c => c.broken).length;
  const hidden = S.clients.filter(c => !S.prefs.types[c.grp]);
  const hidBy = {}; hidden.forEach(c => { const h = hidBy[c.grp] || (hidBy[c.grp] = { n: 0, sum: 0 }); h.n++; h.sum += c.total; });
  const hidTotal = hidden.reduce((s, c) => s + c.total, 0);
  const list = S.tab === 'summary' ? [] : sortList(listFor(S.tab));
  const tabs = [['todo', 'To chase'], ['wait', 'Waiting'], ['nocontact', 'No contact'], ['all', 'All'], ['summary', 'Summary']];
  let h = '<div class="ch-wrap"><div id="ch-qnote"></div>';
  if (S.histNote) h += '<div class="ch-warn">' + esc(S.histNote) + '</div>';
  if (S.partial) h += '<div class="ch-warn">Some invoices did not load, so this list may be incomplete. Press Refresh.</div>';
  h += '<div class="ch-sum">' +
    '<button class="ch-stat red' + (S.tab === 'todo' ? ' on' : '') + '" data-act="tab" data-t="todo"><b>' + money0(sum('todo')) + '</b><span>' + cnt('todo') + ' to chase now</span></button>' +
    '<button class="ch-stat' + (S.tab === 'wait' ? ' on' : '') + '" data-act="tab" data-t="wait" title="Chased lately, promised, on hold or disputed"><b>' + cnt('wait') + '</b><span>waiting (' + money0(sum('wait')) + ')</span></button>' +
    '<button class="ch-stat grn" data-act="tab" data-t="all"><b>' + doneToday.size + '</b><span>chased today</span></button>' +
    '<button class="ch-stat' + (brokenN ? ' red' : '') + '" data-act="tab" data-t="todo"><b>' + brokenN + '</b><span>broken promises</span></button></div>';
  h += '<div class="ch-ctl">' + GROUPS.map(g => '<button class="ch-chip' + (S.prefs.types[g[0]] ? ' on' : '') + '" data-act="type" data-g="' + g[0] + '">' + g[1] + '</button>').join('') +
    '<button class="ch-chip ch-mfbtn' + (S.moreF ? ' on' : '') + '" data-act="morefilters">Filters</button><input type="search" id="ch-q" placeholder="Search client, invoice, address, phone" value="' + esc(S.q) + '"></div>';
  h += '<div class="ch-ctl ch-more' + (S.moreF ? ' open' : '') + '"><label>Late by at least <select data-pref="minDays">' + [[1, '1 day'], [7, '7 days'], [14, '14 days'], [30, '30 days'], [60, '60 days'], [90, '90 days']].map(o => '<option value="' + o[0] + '"' + (S.prefs.minDays === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
    '<label>Owing at least <select data-pref="minAmt">' + [[0, 'any amount'], [100, '\u00a3100'], [250, '\u00a3250'], [500, '\u00a3500'], [1000, '\u00a31,000'], [2500, '\u00a32,500']].map(o => '<option value="' + o[0] + '"' + (S.prefs.minAmt === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
    '<label>Chase again after <select data-pref="cooldown">' + [3, 5, 7, 10, 14].map(d => '<option value="' + d + '"' + (S.prefs.cooldown === d ? ' selected' : '') + '>' + d + ' days</option>').join('') + '</select></label>' +
    '<label>Order <select data-pref="sort"><option value="amount"' + (S.prefs.sort === 'amount' ? ' selected' : '') + '>Biggest first</option><option value="oldest"' + (S.prefs.sort === 'oldest' ? ' selected' : '') + '>Oldest first</option><option value="name"' + (S.prefs.sort === 'name' ? ' selected' : '') + '>Name A-Z</option></select></label></div>';
  if (hidden.length) h += '<div class="ch-hid"><span>Not shown: <b>' + hidden.length + ' client' + (hidden.length === 1 ? '' : 's') + '</b> owing <b>' + money0(hidTotal) + '</b> (' +
    Object.keys(hidBy).map(g => esc(grpName(g)) + ' ' + hidBy[g].n + ' - ' + money0(hidBy[g].sum)).join(', ') + ')</span>' +
    Object.keys(hidBy).map(g => '<button data-act="type" data-g="' + g + '">Show ' + esc(grpName(g).toLowerCase()) + '</button>').join('') + '<button data-act="showall">Show everyone</button></div>';
  h += '<div class="ch-tabs">' + tabs.map(t => '<button data-act="tab" data-t="' + t[0] + '" class="' + (S.tab === t[0] ? 'on' : '') + '">' + t[1] + (t[0] === 'summary' ? '' : ' (' + (t[0] === 'all' ? base.length : cnt(t[0])) + ')') + '</button>').join('') + '</div>';
  if (S.tab === 'summary') { h += summaryHtml() + '</div>'; body.innerHTML = h; body.scrollTop = keepScroll; showTab(); paintQueueNote(); const st0 = $('#ch-status'); if (st0) st0.textContent = 'Summary'; return; }
  if (S.tab === 'todo') h += todayCard(base);
  if (list.length) h += '<div class="ch-row">' + (S.tab === 'todo' ? '<button class="ch-b red" data-act="mode">Start chase mode - ' + list.length + ' client' + (list.length === 1 ? '' : 's') + ' one after another</button>' : '') + (S.tab === 'todo' && list.some(c => c.email) ? '<button class="ch-b" data-act="mailmode" title="Goes through the clients one by one, opening your mail app each time">Email chase mode - ' + list.filter(c => c.email).length + ' with email</button>' : '') + '<button class="ch-b" data-act="csv" title="A spreadsheet of the clients shown below">Download this list (CSV)</button></div>';
  const dueN = base.filter(c => c.dueToday).length;
  if (S.tab === 'wait' && dueN) h += '<div class="ch-warn"><b>' + dueN + ' promise' + (dueN === 1 ? '' : 's') + ' fall' + (dueN === 1 ? 's' : '') + ' due today.</b> Check the bank first. If the money has not arrived by tonight, the client moves to Broken promises.</div>';
  if (S.tab === 'nocontact') h += '<div class="ch-note">These clients have no phone number (for WhatsApp) and no email on their invoices. Add a number or email in the Directory, then refresh.</div>';
  h += list.length ? list.map(cardHtml).join('') : '<div class="ch-empty">' + (S.tab === 'todo' ? 'Nothing to chase right now with these filters.' : 'Nothing here.') + '</div>';
  h += '<div class="ch-note">' + S.inv.length + ' overdue invoices from ' + S.clients.length + ' clients' + (S.histOK ? ' - chase history read from the portal ' + ago(S.histAt) : '') + '. Messages are never sent by this page: WhatsApp or your mail app opens with the words typed in and you press Send.</div></div>';
  body.innerHTML = h; body.scrollTop = keepScroll; showTab(); paintQueueNote();
  const st = $('#ch-status'); if (st) st.textContent = cnt('todo') + ' to chase - ' + money0(sum('todo'));
}

/* ---------- spreadsheet of the list shown ---------- */
function statusText(c) {
  if (c.broken) return 'Promise broken (was due ' + dmy(c.broken.date) + ')';
  if (c.state) { const s = c.state; return s.kind === 'promise' ? 'Promised for ' + dmy(s.date) : s.kind === 'hold' ? 'On hold until ' + dmy(s.date) : s.kind === 'dispute' ? 'Disputed' : 'Says paid - check the bank'; }
  return c.q === 'nocontact' ? 'No phone or email' : c.q === 'wait' ? 'Waiting (chased lately)' : 'To chase';
}
function exportCsv() {
  const list = sortList(listFor(S.tab)); if (!list.length) return;
  const q = v => { v = String(v == null ? '' : v); if (/^[=@\t\r]/.test(v) || /^[+\-][^\d\s]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const head = ['Client', 'Type', 'Phone', 'Email', 'Owed (GBP)', 'Invoices', 'Oldest days late', 'Status', 'Last chase', 'Last chased by', 'Next chase from', 'Invoice numbers'];
  const rows = list.map(c => [c.name, grpName(c.grp).replace(/s$/, '').replace('Agencie', 'Agency'), c.phone, c.email, c.total.toFixed(2), c.inv.length, c.late, statusText(c),
    c.last ? dmy(c.last.t) : '', c.last ? c.last.by : '', c.q === 'wait' && !c.state && c.nextOK > Date.now() ? dmy(c.nextOK) : '', c.inv.map(i => i.no).join(' ')]);
  const csv = '\ufeff' + [head].concat(rows).map(r => r.map(q).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = 'chase-list-' + iso(Date.now()) + '.csv'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('Downloaded ' + list.length + ' client' + (list.length === 1 ? '' : 's') + ' as a spreadsheet.');
}

/* ---------- morning card, weekly summary, alerts ---------- */
const BKEY = 'gb_chase_badge', AKEY = 'gb_chase_alert';
const longDay = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
function todayCard(base) {
  const big = l => l.slice().sort((a, b) => b.total - a.total);
  const brokenL = big(base.filter(c => c.broken)), dueL = big(base.filter(c => c.dueToday));
  const top = big(base.filter(c => c.q === 'todo' && !c.broken)).slice(0, 3);
  if (!brokenL.length && !dueL.length && !top.length) return '';
  const chip = (c, cls, txt) => '<button class="ch-chip' + (cls ? ' ' + cls : '') + '" data-act="open" data-ch="more" data-k="' + esc(c.key) + '">' + esc(c.name) + ' ' + money0(c.total) + (txt ? ' - ' + txt : '') + '</button>';
  return '<div class="ch-today"><div class="tl">Today - ' + longDay() + '</div>' +
    (brokenL.length ? '<div class="tl">Broken promises - chase these first</div>' + brokenL.map(c => chip(c, 'bad', 'was due ' + fmtDay(c.broken.date))).join('') : '') +
    (dueL.length ? '<div class="tl">Promised for today - check the bank first</div>' + dueL.map(c => chip(c, '', '')).join('') : '') +
    (top.length ? '<div class="tl">Biggest to chase</div>' + top.map(c => chip(c, '', c.late + ' days late')).join('') : '') +
    '<div class="ch-row" style="margin:4px 0 0"><button class="ch-b sm" data-act="copylist">Copy today\u2019s list</button></div></div>';
}
function listText() {
  const base = S.clients.filter(c => passes(c) && matchQ(c));
  const todo = sortList(base.filter(c => c.q === 'todo')), broken = todo.filter(c => c.broken), rest = todo.filter(c => !c.broken);
  const line = (c, i) => (i + 1) + '. ' + c.name + ' - ' + money(c.total) + ' (' + c.inv.length + ' invoice' + (c.inv.length === 1 ? '' : 's') + ', ' + c.late + ' days late)' + (c.phone ? ' - ' + c.phone : '');
  const L = ['Chase list - ' + new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })];
  if (broken.length) { L.push('', 'Broken promises:'); broken.forEach((c, i) => L.push(line(c, i))); }
  L.push('', 'To chase now (' + rest.length + ', ' + money(rest.reduce((s, c) => s + c.total, 0)) + '):');
  rest.slice(0, 40).forEach((c, i) => L.push(line(c, i)));
  if (rest.length > 40) L.push('...and ' + (rest.length - 40) + ' more');
  return L.join('\n');
}
const weekStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
function summaryData() {
  const now = Date.now(), w0 = weekStart(now), p0 = w0 - 7 * DAY, seen = {}, evs = [];
  S.hist.forEach(h => { if (seen[h.x]) return; seen[h.x] = 1; const e = parseNote(h.x, h.t); if (e) evs.push(e); });
  const KINDS = ['wa', 'email', 'call', 'noanswer', 'other', 'promise'];
  const span = (from, to) => {
    const by = {}, tot = { wa: 0, email: 0, calls: 0, promise: 0, other: 0 };
    evs.forEach(e => {
      if (e.t < from || e.t >= to || KINDS.indexOf(e.kind) < 0) return;
      const k = e.kind === 'call' || e.kind === 'noanswer' ? 'calls' : e.kind, who = e.by || 'Someone';
      const r = by[who] || (by[who] = { wa: 0, email: 0, calls: 0, promise: 0, other: 0 }); r[k]++; tot[k]++;
    });
    return { by, tot };
  };
  const since = now - 30 * DAY; let made = 0, cleared = 0;
  evs.forEach(e => {
    if (e.kind !== 'promise' || e.t < since) return; made++;
    const nums = (e.text.match(/\bINV-[A-Z0-9]+(?:-[A-Z0-9]+)*/gi) || []).map(x => x.toUpperCase());
    if (nums.length && nums.every(n => !S.byNo[n])) cleared++;                     // none of its invoices is overdue any more (paid or cancelled)
  });
  return { week: span(w0, now + 1), last: span(p0, w0), made, cleared };
}
const SUMCOLS = [['wa', 'WhatsApp'], ['email', 'Email'], ['calls', 'Calls'], ['promise', 'Promises'], ['other', 'Other']];
function summaryHtml() {
  const d = summaryData();
  const table = (title, s) => {
    const names = Object.keys(s.by).sort((a, b) => Object.values(s.by[b]).reduce((x, y) => x + y, 0) - Object.values(s.by[a]).reduce((x, y) => x + y, 0));
    if (!names.length) return '<div class="ch-sec">' + title + '</div><div class="ch-note">Nothing recorded.</div>';
    return '<div class="ch-sec">' + title + '</div><table class="ch-sumt"><tr><th>Who</th>' + SUMCOLS.map(c => '<th>' + c[1] + '</th>').join('') + '</tr>' +
      names.map(n => '<tr><td>' + esc(n) + '</td>' + SUMCOLS.map(c => '<td>' + s.by[n][c[0]] + '</td>').join('') + '</tr>').join('') +
      '<tr class="tot"><td>Total</td>' + SUMCOLS.map(c => '<td>' + s.tot[c[0]] + '</td>').join('') + '</tr></table>';
  };
  return table('This week (since Monday)', d.week) + table('Last week', d.last) +
    '<div class="ch-sec">Promises to pay</div><div class="ch-info" style="font-size:13px;color:var(--text)">' + d.made + ' made in the last 30 days. ' + d.cleared + ' of them have every invoice cleared now (paid or cancelled); ' + (d.made - d.cleared) + ' still have something owing.</div>' +
    '<div class="ch-row" style="margin-top:10px"><button class="ch-b" data-act="copysummary">Copy this summary</button></div>' +
    '<div class="ch-note">Counted from the chase notes in the portal, so it includes everyone who uses this page or the WhatsApp button on the Invoices page.' + (S.histOK ? '' : ' The shared history could not be read just now, so this may be incomplete.') + ' History is kept for 90 days at most.</div>';
}
function summaryText() {
  const d = summaryData(), L = ['Chase summary - ' + longDay()];
  const lab = (k, n) => k === 'wa' ? 'WhatsApp' : k === 'email' ? 'email' + (n === 1 ? '' : 's') : k === 'calls' ? 'call' + (n === 1 ? '' : 's') : k === 'promise' ? (n === 1 ? 'promise to pay' : 'promises to pay') : 'other';
  const counts = r => SUMCOLS.filter(c => r[c[0]] > 0).map(c => r[c[0]] + ' ' + lab(c[0], r[c[0]])).join(', ') || 'nothing';
  const part = (title, s) => { L.push('', title); const names = Object.keys(s.by); if (!names.length) { L.push('Nothing recorded.'); return; } names.forEach(n => L.push(n + ': ' + counts(s.by[n]))); L.push('Total: ' + counts(s.tot)); };
  part('This week (since Monday)', d.week); part('Last week', d.last);
  L.push('', 'Promises to pay in the last 30 days: ' + d.made + ' made, ' + d.cleared + ' fully cleared, ' + (d.made - d.cleared) + ' still owing.');
  return L.join('\n');
}
// the red number on the Chase buttons: broken promises plus promises falling due today (only for the client types shown)
function updateBadge() {
  const base = S.clients.filter(passes);
  jset(BKEY, { t: Date.now(), broken: base.filter(c => c.broken).length, due: base.filter(c => c.dueToday).length, todo: base.filter(c => c.q === 'todo').length });
  paintBadge();
}
function paintBadge() {
  const b = jget(BKEY, null), n = b ? (b.broken || 0) + (b.due || 0) : 0;
  $$('.vbtn[data-view="chase"], #inv-chase-btn, #m-bar [data-t="chase"]').forEach(el => {
    let sp = el.querySelector('.ch-badge');
    if (!n) { if (sp) sp.remove(); return; }
    if (!sp) { sp = document.createElement('span'); sp.className = 'ch-badge'; el.appendChild(sp); }
    sp.textContent = n; sp.title = b.broken + ' broken promise(s), ' + b.due + ' promise(s) due today';
  });
}
// once a day on each device, after the list has loaded: say so if promises have broken or fall due today
function maybeAlert() {
  const b = jget(BKEY, null); if (!b || (!b.broken && !b.due)) return;
  if (typeof user === 'undefined' || !user || $('#view-chase.active')) return;
  const day = iso(Date.now()); if ((jget(AKEY, {}) || {}).day === day) return;
  jset(AKEY, { day });
  let el = $('#ch-alert');
  if (!el) {
    el = document.createElement('div'); el.id = 'ch-alert'; document.body.appendChild(el);
    el.addEventListener('click', e => { const a = e.target.closest('[data-al]'); if (!a) return; el.style.display = 'none'; if (a.dataset.al === 'open') switchView('chase'); });
  }
  const parts = []; if (b.broken) parts.push(b.broken + ' broken promise' + (b.broken === 1 ? '' : 's')); if (b.due) parts.push(b.due + ' promise' + (b.due === 1 ? '' : 's') + ' due today');
  el.innerHTML = '<span><b>Chase desk:</b> ' + parts.join(', ') + '.</span><button data-al="open">Open Chase</button><button data-al="x" aria-label="Dismiss">\u00d7</button>';
  el.style.display = 'flex';
}
// a quiet refresh in the background (at most every 30 minutes) so the red numbers and the daily alert are right without opening the page
function bgTick() {
  try {
    if (document.hidden || S.loading) return;
    if (typeof user === 'undefined' || !user) return;
    const b = jget(BKEY, null);
    if (S.loaded) { if (Date.now() - S.histAt < 30 * 60000) return; }
    else if (b && Date.now() - b.t < 30 * 60000) { paintBadge(); return; }
    loadAll(false);
  } catch {}
}

/* ---------- page events ---------- */
function onBodyClick(e) {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act;
  if (act === 'tab') { S.tab = b.dataset.t; paint(); }
  else if (act === 'type') { S.prefs.types[b.dataset.g] = S.prefs.types[b.dataset.g] ? 0 : 1; savePrefs(); paint(); }
  else if (act === 'morefilters') { S.moreF = !S.moreF; paint(); }
  else if (act === 'showall') { GROUPS.forEach(g => { S.prefs.types[g[0]] = 1; }); savePrefs(); paint(); }
  else if (act === 'reload') loadAll(true);
  else if (act === 'csv') exportCsv();
  else if (act === 'mode' || act === 'mailmode') { const em = act === 'mailmode'; const ks = sortList(listFor('todo')).filter(c => !em || c.email).map(c => c.key); if (ks.length) { S.mode = { keys: ks, i: 0, em }; openSheet(ks[0], modeCh(ks[0])); } }
  else if (act === 'copylist') { copyText(listText()).then(() => toast('Today\u2019s list copied.')).catch(() => toast('Could not copy - try again.')); }
  else if (act === 'copysummary') { copyText(summaryText()).then(() => toast('Summary copied.')).catch(() => toast('Could not copy - try again.')); }
  else if (act === 'open') { if (b.disabled) return; const key = (b.closest('.ch-card') || b).dataset.k; if (key) { S.mode = null; openSheet(key, b.dataset.ch); } }
}
let qT = null;
function onBodyInput(e) { if (e.target.id === 'ch-q') { S.q = e.target.value; clearTimeout(qT); qT = setTimeout(() => { paint(); const q = $('#ch-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }, 250); } }
function onBodyChange(e) {
  const k = e.target.dataset && e.target.dataset.pref; if (!k) return;
  S.prefs[k] = k === 'sort' ? e.target.value : Number(e.target.value); savePrefs(); applyHistory(); paint();
}

/* ---------- the client sheet ---------- */
const O = () => S.open;
const clientOf = () => S.open && S.byKey[S.open.key];
const selItems = () => { const o = S.open, c = clientOf(); return o && c ? c.inv.filter(i => o.sel[i.id]).map(i => Object.assign({}, i, { link: o.links ? (o.linkMap[i.id] || '') : '' })) : []; };
function regen() { const o = S.open, c = clientOf(); if (!o || !c) return; const it = selItems(); o.text = it.length ? buildMsg(c, it, o.step, o.links, o.short) : ''; }

async function openSheet(key, ch) {
  const c = S.byKey[key]; if (!c) return;
  S.open = { key, ch: ch || 'wa', step: c.step, sel: {}, links: false, short: c.inv.length > 6, linkMap: {}, text: '', panel: '' };   // links start off: long web addresses make long messages
  c.inv.forEach(i => { S.open.sel[i.id] = true; });
  regen(); $('#ch-sheet').classList.add('on'); renderSheet();
  // somebody else may have chased a moment ago: look again before the first button is pressed
  if (Date.now() - S.histAt > 20000) loadHistory().then(() => { applyHistory(); if (S.open && S.open.key === key) renderSheet(); paint(); }).catch(() => {});
  // the client's current phone / email can be newer than the one printed on the invoices
  if (c.id && !c._looked) {
    c._looked = true;
    trpcQuery('directory.contacts.byId', { contactId: c.id }).then(r => {
      const d = r && (r.contact || r); if (!d) return;
      const ph = d.whatsapp || d.phone || '', em = d.email || '';
      if (ph && ukPhone(ph)) c.phone = ph; if (em) c.email = em;
      c.reach = !!(ukPhone(c.phone) || c.email); if (S.open && S.open.key === key) renderSheet();
    }).catch(() => {});
  }
}
function closeSheet() { S.open = null; S.mode = null; const s = $('#ch-sheet'); if (s) s.classList.remove('on'); paint(); }
// chase mode picks the best way to reach each client: WhatsApp if there is a phone, else email (email-only mode always uses email)
const modeCh = key => { const c = S.byKey[key]; if (!c) return 'wa'; if (S.mode && S.mode.em) return 'mail'; return ukPhone(c.phone) ? 'wa' : (c.email ? 'mail' : 'wa'); };
function nextInMode() {
  if (!S.mode) return closeSheet();
  const keep = S.mode.keys.slice(S.mode.i + 1).filter(k => S.byKey[k] && S.byKey[k].q === 'todo');
  if (!keep.length) { S.mode = null; closeSheet(); toast('That is everyone on the list.'); return; }
  const rest = S.mode.keys.length; S.mode.keys = S.mode.keys.slice(0, S.mode.i + 1).concat(keep); S.mode.i++; S.mode.total = rest;
  openSheet(S.mode.keys[S.mode.i], modeCh(S.mode.keys[S.mode.i]));
}

function histRows(c) {
  const rows = c.ev.slice().reverse().slice(0, 12), seen = {};
  const nm = { wa: 'WhatsApp chase', email: 'Email chase', call: 'Phone call', noanswer: 'Called, no answer', other: 'Chased another way', promise: 'Promise to pay', hold: 'On hold', dispute: 'Disputed', claimpaid: 'Says paid', resume: 'Chasing resumed', invmail: 'Invoice emailed again' };
  return rows.filter(e => { if (seen[e.text]) return false; seen[e.text] = 1; return true; }).map(e => '<div><b>' + esc(nm[e.kind] || e.kind) + '</b>' + (e.date ? ' - ' + fmtDay(e.date) : '') + ' - ' + esc(e.by || 'someone') + ' - ' + ago(e.t) + '</div>').join('') || '<div>No chases found in the portal notes.</div>';
}
function quickDates(kind) {
  const d = n => startOfDay(Date.now() + n * DAY);
  const opts = kind === 'promise' ? [['Tomorrow', 1], ['In 3 days', 3], ['In 7 days', 7], ['In 14 days', 14]] : [['Tomorrow', 1], ['3 days', 3], ['7 days', 7], ['14 days', 14], ['30 days', 30]];
  return opts.map(o => '<button class="ch-b sm" data-sa="date" data-n="' + o[1] + '">' + o[0] + '</button>').join('');
}

function renderSheet() {
  const o = S.open, c = clientOf(), box = $('#ch-sheet .box'); if (!o || !c || !box) return;
  const items = selItems(), total = items.reduce((s, i) => s + i.bal, 0), wa = ukPhone(c.phone);
  const recent = c.last && Date.now() - c.last.t < 24 * 3600000 ? '<div class="ch-warn">Already chased ' + ago(c.last.t) + (c.last.by ? ' by <b>' + esc(c.last.by) + '</b>' : '') + '. Check before you send another.</div>' : '';
  const modeBar = S.mode ? '<div class="ch-mode">Chase mode' + (S.mode.em ? ' (email)' : '') + ' - client ' + (S.mode.i + 1) + ' of ' + S.mode.keys.length + '<span class="sp"></span><button class="ch-b sm" data-sa="skip">Skip</button><button class="ch-b sm" data-sa="stopmode">Stop</button></div>' : '';
  const callBox = (o.ch === 'call' && wa) ? '<div class="ch-callbox"><a class="ch-b wa" href="tel:+' + wa + '" data-sa="tel">Call ' + esc(c.phone) + '</a><button class="ch-b" data-sa="call">Spoke to them</button><button class="ch-b" data-sa="noanswer">No answer</button></div>' : '';
  let panel = '';
  if (o.panel === 'promise' || o.panel === 'hold') {
    panel = '<div class="ch-sec">' + (o.panel === 'promise' ? 'Client promised to pay by' : 'Do not chase until') + '</div><div class="ch-row">' + quickDates(o.panel) + '<input type="date" id="ch-date" min="' + iso(Date.now()) + '" value="' + esc(o.date || '') + '"></div>' +
      '<div class="ch-row"><input type="text" id="ch-pnote" placeholder="Note (optional)" style="flex:1;min-width:160px" value="' + esc(o.pnote || '') + '"><button class="ch-b red" data-sa="savedate">Save ' + (o.panel === 'promise' ? 'promise' : 'hold') + '</button><button class="ch-b" data-sa="panel" data-p="">Cancel</button></div>';
  } else if (o.panel === 'dispute') {
    panel = '<div class="ch-sec">What is the problem?</div><div class="ch-row"><input type="text" id="ch-pnote" placeholder="Reason (optional)" style="flex:1;min-width:160px" value="' + esc(o.pnote || '') + '"><button class="ch-b red" data-sa="savedispute">Save</button><button class="ch-b" data-sa="panel" data-p="">Cancel</button></div>';
  }
  box.innerHTML =
    '<div class="bh"><div class="t"><b>' + esc(c.name) + '</b><small>' + esc(grpName(c.grp).replace(/s$/, '').replace('Agencie', 'Agency')) + ' - ' + money(c.total) + ' over ' + c.inv.length + ' invoice' + (c.inv.length === 1 ? '' : 's') + ' - oldest ' + c.late + ' days late</small>' +
    '<small>' + (c.phone ? esc(c.phone) : 'no phone') + ' - ' + (c.email ? esc(c.email) : 'no email') + '</small></div><button class="ch-x" data-sa="close" aria-label="Close">\u00d7</button></div>' +
    '<div class="bb">' + modeBar + recent + callBox + '<div class="ch-row">' + stateLine(c) + '</div>' +
    '<div class="ch-sec">Invoices to include</div><table class="ch-inv">' + c.inv.map(i => '<tr><td style="width:26px"><input type="checkbox" data-inv="' + esc(i.id) + '"' + (o.sel[i.id] ? ' checked' : '') + '></td><td><b>' + esc(i.no) + '</b><br><span style="color:var(--text2)">' + esc(i.addr || '') + '</span></td><td>' + i.late + ' days late</td><td>' + money(i.bal) + '</td></tr>').join('') + '</table>' +
    '<div class="ch-sec">Message</div><div class="ch-row"><label>Wording <select id="ch-step">' + [1, 2, 3, 4].map(s => '<option value="' + s + '"' + (o.step === s ? ' selected' : '') + '>Step ' + s + ' - ' + STEP_NAME[s] + (s === c.step ? ' (suggested)' : '') + '</option>').join('') + '</select></label>' +
    '<label><input type="checkbox" id="ch-links"' + (o.links ? ' checked' : '') + '> Add a link to each invoice PDF</label>' +
    (items.length > 6 ? '<label><input type="checkbox" id="ch-short"' + (o.short ? ' checked' : '') + '> Short message (5 oldest invoices, then the total)</label>' : '') + '</div>' +
    '<textarea id="ch-msg" spellcheck="true">' + esc(o.text) + '</textarea>' +
    '<div class="ch-info" id="ch-len"></div>' +
    '<div class="ch-row" style="margin-top:8px"><button class="ch-b wa" data-sa="wa"' + (wa && items.length ? '' : ' disabled') + '>Open WhatsApp' + (S.mode ? ' and go to the next client' : '') + '</button>' +
    '<button class="ch-b' + (S.mode && (S.mode.em || !wa) ? ' red' : '') + '" data-sa="mail"' + (c.email && items.length ? '' : ' disabled') + '>Email' + (S.mode ? ' and go to the next client' : '') + '</button><button class="ch-b" data-sa="copy"' + (items.length ? '' : ' disabled') + '>Copy message</button>' +
    (wa ? '<a class="ch-b" href="tel:+' + wa + '" data-sa="tel">Call</a>' : '') + (c.id ? '<button class="ch-b" data-sa="stmt" title="Open this client\u2019s statement">Statement</button>' : '') + '</div>' +
    '<div class="ch-info">Opening WhatsApp or the mail app saves a chase note in the portal on ' + (items.length > 1 ? 'these invoices' : 'this invoice') + '. ' + (isPhone() ? '' : 'On a computer the message goes without emoji, because WhatsApp for Windows shows them as diamonds.') + '</div>' +
    '<div class="ch-sec">After a call, or other news</div><div class="ch-row">' +
    '<button class="ch-b sm" data-sa="call">Called - spoke to them</button><button class="ch-b sm" data-sa="noanswer">Called - no answer</button><button class="ch-b sm" data-sa="other">I chased another way</button>' +
    '<button class="ch-b sm" data-sa="panel" data-p="promise">Promised to pay</button><button class="ch-b sm" data-sa="panel" data-p="hold">Hold for a while</button>' +
    '<button class="ch-b sm" data-sa="panel" data-p="dispute">Disputed</button><button class="ch-b sm" data-sa="claimpaid">Says they have paid</button>' + ((c.state || c.broken) ? '<button class="ch-b sm" data-sa="resume">Resume chasing</button>' : '') + '</div>' +
    panel + '<div class="ch-sec">History from the portal notes</div><div class="ch-hist">' + histRows(c) + '</div></div>';
  updLen();
}
function updLen() { const o = S.open, el = $('#ch-len'); if (!o || !el) return; const n = o.text.length, long = n > 1700; el.innerHTML = n + ' characters' + (long ? ' - <b>long</b>: turn off the PDF links or leave out some invoices, WhatsApp or a mail app may cut it off.' : ''); }

function onSheetInput(e) { if (e.target.id === 'ch-msg' && S.open) { S.open.text = e.target.value; updLen(); } if (e.target.id === 'ch-pnote' && S.open) S.open.pnote = e.target.value; }
async function onSheetChange(e) {
  const o = S.open; if (!o) return; const t = e.target;
  if (t.dataset.inv) { o.sel[t.dataset.inv] = t.checked; if (o.links) await ensureLinks(); regen(); renderSheet(); }
  else if (t.id === 'ch-step') { o.step = Number(t.value); regen(); renderSheet(); }
  else if (t.id === 'ch-short') { o.short = t.checked; regen(); renderSheet(); }
  else if (t.id === 'ch-links') { o.links = t.checked; if (o.links) await ensureLinks(); regen(); renderSheet(); }
  else if (t.id === 'ch-date') o.date = t.value;
}
async function ensureLinks() {
  const o = S.open; if (!o) return;
  const need = clientOf().inv.filter(i => o.sel[i.id] && !o.linkMap[i.id]);
  if (!need.length) return;
  const el = $('#ch-len'); if (el) el.textContent = 'Getting the PDF links\u2026';
  await Promise.all(need.map(async i => { try { const r = await _invGetPdfUrl(i.id); o.linkMap[i.id] = r.viewUrl || ''; } catch { o.linkMap[i.id] = ''; } }));
  if (!need.some(i => o.linkMap[i.id])) toast('Could not get the PDF links just now.');
}

// opens WhatsApp / the mail app by clicking a link (the same thing a person pressing a link does)
function openLink(href, newTab) {
  const a = document.createElement('a'); a.href = href; a.rel = 'noopener'; a.dataset.chaseOpen = '1'; if (newTab) a.target = '_blank';
  a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
}
function copyText(t) {
  if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t);
  return new Promise((res, rej) => { const ta = $('#ch-msg'); if (!ta) return rej(); ta.focus(); ta.select(); try { document.execCommand('copy') ? res() : rej(); } catch (x) { rej(x); } });
}
async function onSheetClick(e) {
  const b = e.target.closest('[data-sa]'); if (!b) return;
  const o = S.open, c = clientOf(); if (!o || !c) return;
  const act = b.dataset.sa, items = selItems();
  const done = (kind, x, msg) => { record(kind, c, items.length ? items : c.inv, x); if (msg) toast(msg); if (S.mode) setTimeout(nextInMode, 450); else if (o.panel) { o.panel = ''; renderSheet(); } };
  if (act === 'close') return closeSheet();
  if (act === 'skip') return nextInMode();
  if (act === 'stopmode') { S.mode = null; return renderSheet(); }
  if (act === 'panel') { o.panel = b.dataset.p || ''; o.date = ''; return renderSheet(); }
  if (act === 'date') { o.date = iso(Date.now() + Number(b.dataset.n) * DAY); const i = $('#ch-date'); if (i) i.value = o.date; return; }
  if (act === 'wa') {
    const ph = ukPhone(c.phone); if (!ph || !items.length) return;
    const txt = isPhone() ? o.text : plain(o.text);
    openLink('https://wa.me/' + ph + '?text=' + encodeURIComponent(txt), true);
    return done('wa', {}, 'WhatsApp opened - the chase is noted in the portal.');
  }
  if (act === 'mail') {
    if (!c.email || !items.length) return;
    // With the mail service connected the email is sent from the company address by GB Diary itself (Brevo) and kept as a conversation.
    if (window.gbMail && window.gbMail.ready()) {
      const r = await window.gbMail.compose({ title: 'Email ' + (c.name || 'client'), to: c.email, name: c.name, subject: mailSubject(items, o.step), text: mailBody(o.text), kind: 'chase', refs: items.map(i => i.no) });
      if (r && r.sent) return done('email', {}, 'Email sent from the company address - the chase is noted in the portal.');
      if (!(r && r.mailApp)) return;   // closed without sending: nothing is noted
    }
    const href = 'mailto:' + encodeURIComponent(c.email).replace('%40', '@') + '?subject=' + encodeURIComponent(mailSubject(items, o.step)) + '&body=' + encodeURIComponent(mailBody(o.text));
    if (href.length > 1900) toast('The message is long - if your mail app shows it cut off, use Copy message.');
    openLink(href, false);
    return done('email', {}, 'Mail app opened - the chase is noted in the portal.');
  }
  if (act === 'stmt') {
    if (!c.id) return toast('This client has no saved record, so there is no statement to open.');
    closeSheet();
    try {
      await openStatements();
      _stmtContactId = c.id; _stmtContactName = c.name; _stmtContactType = c.type || '';
      const inp = document.getElementById('stmt-contact-inp'); if (inp) inp.value = c.name;
      if (c.grp === 'agency') await _loadStmtAgency(c.id, c.name);
      else { const bar = document.getElementById('stmt-agency-bar'); if (bar) bar.style.display = 'none'; await _loadStatement(c.id, c.name); }
    } catch (x) { toast('Could not open the statement just now.'); }
    return;
  }
  if (act === 'copy') { try { await copyText(o.text); toast('Message copied. Press "I chased another way" after you send it.'); } catch { toast('Could not copy - press and hold the message to copy it.'); } return; }
  if (act === 'call') return done('call', {}, 'Phone call noted.');
  if (act === 'noanswer') return done('noanswer', {}, 'Noted: no answer.');
  if (act === 'other') return done('other', {}, 'Chase noted.');
  if (act === 'claimpaid') return done('claimpaid', {}, 'Noted: the client says they paid. It stays off the list for 3 days - check the bank.');
  if (act === 'resume') return done('resume', {}, 'Chasing resumed.');
  if (act === 'savedate') {
    const d = o.date ? new Date(o.date + 'T23:59:59').getTime() : 0;
    if (!d || d < Date.now() - DAY) return toast('Pick a date first.');
    return done(o.panel, { date: d, msg: (o.pnote || '').trim() }, o.panel === 'promise' ? 'Promise saved - this client stays off the list until ' + fmtDay(d) + '.' : 'On hold until ' + fmtDay(d) + '.');
  }
  if (act === 'savedispute') return done('dispute', { msg: (o.pnote || '').trim() }, 'Marked as disputed.');
}

/* ---------- opening the page ---------- */
async function openChase() {
  ensureDom();
  showView('chase');
  await loadAll(false);
}
function install() {
  ensureDom();
  const orig = window.switchView;
  if (typeof orig === 'function' && !orig._chase) {
    const wrapped = async function (name) { if (name === 'chase') return openChase(); return orig.apply(this, arguments); };
    wrapped._chase = true; window.switchView = wrapped;
  }
  // other people chase too: look again when the page comes back in front, and every few minutes while it is open
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.open) closeSheet(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#view-chase.active') && Date.now() - S.histAt > 60000) loadAll(false); });
  setInterval(() => { if (!document.hidden && $('#view-chase.active') && !S.open && Date.now() - S.histAt > 180000) loadAll(false); }, 60000);
  setTimeout(paintBadge, 1500); setInterval(paintBadge, 20000);
  setTimeout(bgTick, 8000); setInterval(bgTick, 120000);
  flushQueue();
}
window.__chaseDesk.parseNote = parseNote; window.__chaseDesk.buildMsg = buildMsg; window.__chaseDesk.state = S; window.__chaseDesk.open = openChase;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
