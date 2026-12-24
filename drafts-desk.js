/* GB Diary - Drafts desk
 *
 * One page for everything between "the job is done" and "the client has the invoice":
 *   1. Drafts to send     every draft invoice, what is missing on it, a PDF preview, a quick edit, and "review, then issue and email"
 *                         for one or many at a time (review, then a confirm step, then a progress list - nothing is ever sent silently).
 *   2. Issued, not emailed  invoices that were issued but whose email never went (or bounced), with a way to email them again.
 *   3. Jobs not yet billed  finished jobs that have no invoice yet (the portal's "To bill" list), with "raise a draft".
 * It also gives PDF uploads (certificates) a proper dialog: drag and drop, PDF and 20 MB checks, preview, progress and retry.
 *
 * Everything here uses calls the portal's own pages already use (invoices.toBill, invoices.get, invoices.previewDraft, invoices.updateDraft,
 * invoices.send, invoices.raiseFromJob, certs.attachPdf), read from the portal's own program files. The old Drafts tab on the Invoices page is untouched.
 * The page builds its own screen, buttons and styles, so it only needs this one file (index.html loads it after chase.js).
 */
(() => {
'use strict';
if (window.__draftsDesk) return;
window.__draftsDesk = { ver: '20261224a' };

/* ---------- small helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;
const pad = n => String(n).padStart(2, '0');
const money = n => '\u00a3' + Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const isPhone = () => window.matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)').matches;
const who = () => { try { return (user && (user.name || user.email)) || 'Staff'; } catch (e) { return 'Staff'; } };
const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked: not needed */ } };
const dmy = t => { const d = new Date(t); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear(); };
const dShort = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const nowStr = () => new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const ageDays = t => Math.max(0, Math.floor((dayStart(Date.now()) - dayStart(t)) / DAY));
function agoText(t) {
  const d = ageDays(t);
  if (d === 0) return 'today';
  return d === 1 ? 'yesterday' : d + ' days ago';
}
const emailOK = s => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(String(s || '').trim());
const splitEmails = s => String(s || '').split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : (b || a + 's'));
const typeName = t => ({ landlord: 'Landlord', agency: 'Agency', agent: 'Agent', builder: 'Developer', developer: 'Developer', tenant: 'Tenant' }[String(t || '').toLowerCase()] || '');
const isCredit = i => /(^|-)CR-/i.test(String(i.invoiceNo || '')) || i.kind === 'credit_note' || Number(i.total) < 0;

/* ---------- state ---------- */
const S = {
  tab: 'send', q: '', sort: 'oldest', chip: 'all',
  drafts: [], jobs: [], jobsOk: true, det: {},
  loading: false, loaded: false, error: '', checking: 0, checked: 0,
  sel: new Set(), jsel: new Set(),
  issued: [], iLoaded: false, iLoading: false, iError: '', iChip: 'attention', iDays: 14, isel: new Set(),
  sg: { ok: null, oldest: 0, byNo: {}, note: '' },
  send: null, edit: null,
};
const MAX_BATCH = 25;

/* ---------- talking to the portal ---------- */
const q = (proc, input) => trpcQuery(proc, input || {});
// Dates must be sent the way the portal's own program sends them: as a real Date, which this transport marks in "meta". Other values need nothing extra.
async function mut(proc, input, dateKeys) {
  const body = { json: input };
  const vals = {};
  (dateKeys || []).forEach(k => { if (input[k] != null) vals[k] = ['Date']; });
  if (Object.keys(vals).length) body.meta = { values: vals };
  const resp = await fetch(TRPC + '/' + proc, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!resp.ok) {
    let detail = '';
    try { const j0 = await resp.json(); const j = Array.isArray(j0) ? j0[0] : j0; detail = (j && j.error && (j.error.json && j.error.json.message || j.error.message)) || ''; } catch (e) { /* no detail */ }
    throw new Error('HTTP ' + resp.status + (detail ? ': ' + detail : ''));
  }
  try { _allJobsCache.dirty = true; } catch (e) { /* only a hint for the other screens */ }
  return extractData(await resp.json());
}
function niceError(e) {
  const m = String((e && e.message) || e || 'unknown problem');
  if (/HTTP 401/.test(m)) return 'Your sign-in has run out. Sign in again, then try again.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'No connection to the portal. Check the signal and try again.';
  return m.replace(/^HTTP \d+:\s*/, '');
}

/* ---------- loading ---------- */
async function loadDraftRows() {
  const all = [];
  for (let p = 1; p <= 5; p++) {
    const res = await q('invoices.list', { view: 'draft', page: p, pageSize: 100 });
    const rows = res.items || res.invoices || [];
    all.push.apply(all, rows);
    if (!res.hasMore || !rows.length) break;
  }
  return all;
}
async function loadAll(force) {
  if (S.loading) return;
  S.loading = true; S.error = '';
  paint();
  try {
    // The drafts list has the full record (phone, client type, address); "To bill" has the hold reasons and the unbilled jobs
    // but its invoice records come back with those fields blank. So both are read and joined on the invoice id.
    const [rTb, rLs] = await Promise.allSettled([q('invoices.toBill'), loadDraftRows()]);
    const tb = rTb.status === 'fulfilled' && rTb.value && Array.isArray(rTb.value.drafts) ? rTb.value : null;
    const rows = rLs.status === 'fulfilled' ? rLs.value : null;
    if (!tb && !rows) throw (rLs.status === 'rejected' ? rLs.reason : rTb.reason) || new Error('The portal sent nothing back.');
    const full = {}, extra = {}, order = [];
    (rows || []).forEach(r => { full[r.id] = r; order.push(r.id); });
    (tb ? tb.drafts : []).forEach(d => { extra[d.invoice.id] = d; if (!full[d.invoice.id]) order.push(d.invoice.id); });
    S.drafts = order.map(id => {
      const x = extra[id], inv = Object.assign({}, x && x.invoice, full[id]);
      const mail = x && x.contactEmail != null ? x.contactEmail : (inv.contactEmail || '');
      return Object.assign(inv, { contactEmail: mail, hold: x ? (x.hold || null) : (String(mail).trim() ? null : 'no_client_email'), holdReason: x ? (x.holdReason || '') : '', _slim: !full[id] });
    });
    S.jobs = tb ? (tb.jobs || []) : [];
    S.jobsOk = !!tb;
    const ids = new Set(S.drafts.map(d => d.id));
    S.sel.forEach(id => { if (!ids.has(id)) S.sel.delete(id); });
    const jids = new Set(S.jobs.map(j => j.id));
    S.jsel.forEach(id => { if (!jids.has(id)) S.jsel.delete(id); });
    if (force) S.det = {};
    S.loaded = true;
  } catch (e) { S.error = niceError(e); }
  S.loading = false;
  paint();
  if (S.loaded) { checkDetails(); if (force || !S.iLoaded) loadIssued(force); }
}

// One look at each draft's lines and its job (4 at a time), so what is missing can be shown without opening anything.
async function checkDetails() {
  const todo = S.drafts.filter(d => !S.det[d.id]);
  if (!todo.length) return;
  S.checking = todo.length; S.checked = 0;
  let next = 0, lastPaint = 0;
  const worker = async () => {
    while (next < todo.length) {
      const d = todo[next++];
      const det = { items: null, job: null, others: [], err: '' };
      try {
        const g = await q('invoices.get', { invoiceId: d.id });
        det.items = g.items || []; det.notes = g.notes; det.vatRate = g.vatRate;
      } catch (e) { det.err = niceError(e); }
      if (d.jobId) {
        try {
          const jg = await q('jobs.get', { id: d.jobId });
          const job = jg.job || {};
          det.job = { price: job.price == null || job.price === '' ? null : Number(job.price), status: job.status || '' };
          det.others = ((jg.billing && jg.billing.invoices) || []).filter(x => x.id !== d.id && !x.cancelled && !/void|cancel/i.test(String(x.status)) && Number(x.total) > 0 && !/(^|-)CR-/i.test(String(x.invoice_no)))
            .map(x => ({ no: x.invoice_no, status: x.status, total: Number(x.total) }));
        } catch (e) { det.jobErr = niceError(e); }
      }
      S.det[d.id] = det; S.checked++;
      if (Date.now() - lastPaint > 400) { lastPaint = Date.now(); paintList(); paintTiles(); }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  S.checking = 0;
  paint();
}

/* ---------- what is missing on a draft ---------- */
function copyOf(d) {
  const key = x => [x.contactId || x.contactName, x.siteAddress || '', Number(x.total).toFixed(2)].join('|');
  const k = key(d);
  const twins = S.drafts.filter(x => x.id !== d.id && key(x) === k && Number(d.total) > 0);
  const older = twins.filter(x => (Date.parse(x.createdAt) || 0) < (Date.parse(d.createdAt) || 0) || ((Date.parse(x.createdAt) || 0) === (Date.parse(d.createdAt) || 0) && String(x.invoiceNo) < String(d.invoiceNo)));
  return older[0] || null;
}
function flagsOf(d) {
  const f = [], det = S.det[d.id];
  const mail = String(d.contactEmail || '').trim();
  if (!mail) f.push({ k: 'noemail', lv: 'red', t: 'No email address - it cannot be emailed' });
  else if (!emailOK(mail)) f.push({ k: 'bademail', lv: 'red', t: 'The email address looks wrong: ' + mail });
  if (!(Number(d.total) > 0)) f.push({ k: 'zero', lv: 'red', t: 'The total is \u00a30.00' });
  if (det && det.items && !det.items.length) f.push({ k: 'nolines', lv: 'red', t: 'No work lines on it' });
  if (det && det.others && det.others.length) f.push({ k: 'dup', lv: 'amber', t: 'This job already has ' + det.others.map(o => o.no + ' (' + o.status + ')').join(', ') });
  const cp = copyOf(d);
  if (cp) f.push({ k: 'copy', lv: 'amber', t: 'Looks like a copy of ' + cp.invoiceNo + ' (same client, address and total)' });
  if (det && det.job && det.job.price != null && Math.abs(det.job.price - Number(d.subtotal)) > 0.005) f.push({ k: 'price', lv: 'amber', t: 'The job price is ' + money(det.job.price) + ' but this invoice is ' + money(d.subtotal) + ' before VAT' });
  const age = ageDays(d.createdAt);
  if (age >= 7) f.push({ k: 'old', lv: 'amber', t: 'Waiting ' + age + ' days' });
  if (d.dueAt && Date.parse(d.dueAt) < dayStart(Date.now())) f.push({ k: 'duepast', lv: 'amber', t: 'The due date (' + dmy(d.dueAt) + ') has passed, so it will be overdue the moment it is sent' });
  if (!d._slim && !String(d.contactPhone || '').trim()) f.push({ k: 'nophone', lv: 'grey', t: 'No phone number' });
  if (det && det.err) f.push({ k: 'unread', lv: 'amber', t: 'Could not read its lines (' + det.err + ')' });
  return f;
}
const reds = d => flagsOf(d).filter(f => f.lv === 'red');
const ambers = d => flagsOf(d).filter(f => f.lv === 'amber');
const sendable = d => !reds(d).filter(f => f.k === 'zero' || f.k === 'nolines').length;
function dueText(d) {
  if (!d.dueAt) return 'Due the day it is sent';
  return 'Due ' + dmy(d.dueAt);
}

/* ---------- Issued, not emailed ---------- */
async function loadSg() {
  S.sg = { ok: false, oldest: 0, byNo: {}, note: '' };
  try {
    const r = await fetch(SG_PROXY + '/v3/messages?limit=1000', { credentials: 'include' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const list = j.messages || (Array.isArray(j) ? j : []);
    if (!list.length) throw new Error('empty');
    let oldest = Infinity;
    list.forEach(m => {
      const t = Date.parse(m.last_event_time); if (t && t < oldest) oldest = t;
      const x = /Invoice\s+([A-Za-z]+(?:-[A-Za-z]+)*-\d+)/i.exec(m.subject || '');
      if (x) (S.sg.byNo[x[1].toUpperCase()] = S.sg.byNo[x[1].toUpperCase()] || []).push(m);
    });
    S.sg.oldest = isFinite(oldest) ? oldest : 0; S.sg.ok = true;
  } catch (e) {
    S.sg.ok = false;
    S.sg.note = 'The email log cannot be read on this device, so "emailed" cannot be checked here. Only invoices with no email address on file are listed.';
  }
}
function classify(inv) {
  const no = String(inv.invoiceNo || '').toUpperCase(), msgs = S.sg.byNo[no] || [];
  const mail = String(inv.contactEmail || '').trim();
  const issuedAt = Date.parse(inv.issuedAt) || 0;
  const good = msgs.filter(m => /^(delivered|open|click|processed)$/i.test(m.status || ''));
  if (good.length) { const m = good[good.length - 1]; return { k: 'ok', t: 'Emailed to ' + m.to_email + (m.opens_count > 0 ? ' - opened' : /^processed$/i.test(m.status) ? ' - sent, delivery not confirmed yet' : ' - delivered'), to: m.to_email }; }
  if (msgs.length) { const m = msgs[msgs.length - 1]; return { k: 'failed', t: 'Email did not arrive (' + String(m.status || 'failed').replace(/_/g, ' ') + ') - ' + m.to_email, to: m.to_email }; }
  if (mail && issuedAt && Date.now() - issuedAt < 30 * 60000) return { k: 'old', t: 'Just issued - the email log can take a few minutes to show it' };
  if (S.sg.ok && issuedAt >= S.sg.oldest) return { k: 'never', t: mail ? 'No email found in the log' : 'Never emailed - no email address on file' };
  if (!mail) return { k: 'oldnoaddr', t: S.sg.ok ? 'Probably never emailed - no email address on file (older than the email log)' : 'Probably never emailed - no email address on file' };
  return { k: 'old', t: S.sg.ok ? 'Cannot tell - older than the email log' : 'Cannot tell here - the email log is not available on this device' };
}
async function loadIssued(force) {
  if (S.iLoading) return;
  S.iLoading = true; S.iError = ''; paintTiles(); if (S.tab === 'issued') paintList();
  try {
    await loadSg();
    // Every unpaid issued invoice (the portal's own "outstanding" list). The portal always lists newest-CREATED first and ignores any other order,
    // so reading until a date is passed could miss a draft that sat for weeks before it was issued; the full list is small and quick to read.
    const all = [];
    for (let p = 1; p <= 12; p++) {
      const res = await q('invoices.list', { view: 'outstanding', page: p, pageSize: 100 });
      const rows = res.items || res.invoices || [];
      all.push.apply(all, rows);
      if (!res.hasMore || !rows.length) break;
    }
    S.issued = all.filter(i => i.kind === 'invoice' && !isCredit(i) && i.status !== 'draft' && i.status !== 'void' && i.effectiveStatus !== 'void' && i.issuedAt);
    S.iLoaded = true;
  } catch (e) { S.iError = niceError(e); }
  S.iLoading = false;
  paintTiles(); if (S.tab === 'issued') paintAll();
}
function issuedView() {
  const since = Date.now() - S.iDays * DAY;
  return S.issued.filter(i => (Date.parse(i.issuedAt) || 0) >= since && Number(i.balance) > 0.004).map(i => Object.assign({ cl: classify(i) }, i));
}
function issuedCounts(list) {
  const c = { attention: 0, never: 0, failed: 0, oldnoaddr: 0, ok: 0, old: 0, all: list.length };
  list.forEach(i => { c[i.cl.k]++; if (i.cl.k === 'never' || i.cl.k === 'failed' || i.cl.k === 'oldnoaddr') c.attention++; });
  return c;
}

/* ---------- styles ---------- */
const CSS = `
#view-drafts{background:var(--bg)}
#dd-body{flex:1;overflow:auto;padding:12px 14px 40px}
.dd-wrap{max-width:1160px;margin:0 auto}
.dd-load{display:flex;gap:10px;align-items:center;justify-content:center;padding:60px 10px;color:var(--text2)}
.dd-intro{font-size:12.5px;color:var(--text2);margin:0 0 10px}
.dd-sum{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}
.dd-stat{background:var(--bg2);border:1px solid var(--border);border-radius:10px;padding:10px 12px;cursor:pointer;text-align:left;color:var(--text)}
.dd-stat b{display:block;font-size:21px;line-height:1.2}.dd-stat span{font-size:11.5px;color:var(--text2)}
.dd-stat.on{outline:2px solid var(--red)}.dd-stat.red b{color:var(--red)}.dd-stat.grn b{color:#16a34a}.dd-stat.amb b{color:#b45309}
.dd-tabs{display:flex;gap:4px;border-bottom:1px solid var(--border);margin-bottom:10px;overflow-x:auto}
.dd-tabs button{background:none;border:0;border-bottom:3px solid transparent;color:var(--text2);padding:9px 12px;font-weight:700;font-size:13px;cursor:pointer;white-space:nowrap}
.dd-tabs button.on{color:var(--text);border-bottom-color:var(--red)}
.dd-ctl{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}
.dd-ctl select,.dd-ctl input[type=search]{background:var(--bg2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:7px 8px;font-size:13px}
.dd-ctl input[type=search]{min-width:200px;flex:1}
.dd-chip{border:1px solid var(--border);background:var(--bg2);color:var(--text2);border-radius:999px;padding:6px 12px;font-size:12.5px;font-weight:600;cursor:pointer}
.dd-chip.on{background:var(--red);border-color:var(--red);color:#fff}
.dd-note{font-size:12px;color:var(--text2);margin:6px 0 10px}
.dd-warn{background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.45);border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:12.5px}
.dd-err{background:rgba(225,37,27,.08);border:1px solid rgba(225,37,27,.35);border-radius:10px;padding:8px 12px;margin-bottom:10px;font-size:12.5px}
.dd-card{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:11px 13px;margin-bottom:8px;display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:6px 12px;align-items:start}
.dd-card.bad{border-left:4px solid var(--red)}.dd-card.chk{border-left:4px solid #f59e0b}
.dd-cb{width:22px;height:22px;margin-top:2px;accent-color:var(--red)}
.dd-card .dd-no{font-size:12px;font-weight:800;color:var(--text2)}
.dd-nm{font-size:15px;font-weight:800}
.dd-ty{font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.4px;color:var(--text2);border:1px solid var(--border);border-radius:5px;padding:1px 6px;margin-left:6px;vertical-align:2px}
.dd-sub{font-size:12.5px;color:var(--text2);margin-top:2px;overflow-wrap:anywhere}
.dd-work{font-size:12.5px;margin-top:4px;overflow-wrap:anywhere}
.dd-amt{font-size:16px;font-weight:800;text-align:right;white-space:nowrap}.dd-amt small{display:block;font-size:11.5px;font-weight:500;color:var(--text2)}
.dd-st{grid-column:2/-1;display:flex;flex-wrap:wrap;gap:6px;font-size:12px}
.dd-pill{border-radius:999px;padding:2px 9px;background:var(--bg3);color:var(--text2);font-weight:600}
.dd-pill.red{background:rgba(225,37,27,.14);color:var(--red)}.dd-pill.org{background:rgba(245,158,11,.18);color:#b45309}.dd-pill.grn{background:rgba(22,163,74,.15);color:#15803d}.dd-pill.pur{background:rgba(124,58,237,.15);color:#7c3aed}.dd-pill.blu{background:rgba(37,99,235,.14);color:#2563eb}
.dd-btns{grid-column:2/-1;display:flex;flex-wrap:wrap;gap:6px}
.dd-b{border:1px solid var(--border);background:var(--bg3);color:var(--text);border-radius:9px;padding:8px 13px;font-weight:700;font-size:13px;cursor:pointer;text-decoration:none;display:inline-block}
.dd-b.red{background:var(--red);border-color:var(--red);color:#fff}.dd-b.sm{padding:5px 9px;font-size:12px}.dd-b[disabled]{opacity:.45;cursor:not-allowed}
.dd-b.grn{background:#16a34a;border-color:#16a34a;color:#fff}
.dd-empty{text-align:center;color:var(--text2);padding:36px 10px}
.dd-bar{position:sticky;bottom:0;z-index:5;display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:var(--bg3);border:1px solid var(--border);border-radius:12px;padding:9px 12px;margin:10px 0;box-shadow:0 -4px 14px rgba(0,0,0,.15)}
.dd-bar .sp{flex:1;font-weight:700;font-size:13px}
#dd-sheet,#dd-pv,#dd-up{position:fixed;inset:0;z-index:7500;display:none}
#dd-sheet.on,#dd-pv.on,#dd-up.on{display:block}
#dd-pv,#dd-up{z-index:7700}
.dd-bk{position:absolute;inset:0;background:rgba(0,0,0,.55)}
.dd-box{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(780px,96vw);max-height:92vh;display:flex;flex-direction:column;background:var(--bg2);color:var(--text);border:1px solid var(--border);border-radius:14px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.4)}
.dd-bh{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-bottom:1px solid var(--border)}
.dd-bh .t{flex:1;min-width:0}.dd-bh b{font-size:16px}.dd-bh small{display:block;color:var(--text2);font-size:12px;margin-top:2px}
.dd-bb{padding:12px 14px;overflow:auto;flex:1}
.dd-bf{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;align-items:center;padding:10px 14px;border-top:1px solid var(--border);background:var(--bg3)}
.dd-bf .sp{flex:1;font-size:12.5px;color:var(--text2)}
.dd-x{border:0;background:var(--bg3);color:var(--text);border-radius:8px;width:34px;height:34px;font-size:18px;cursor:pointer}
.dd-r{border:1px solid var(--border);border-radius:10px;padding:9px 11px;margin-bottom:8px;background:var(--bg)}
.dd-r.off{opacity:.55}
.dd-rh{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.dd-rh b{font-size:14px}.dd-rh .sp{flex:1}
.dd-r input[type=email],.dd-r input[type=text],.dd-f input,.dd-f textarea,.dd-f select{background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:7px 8px;font-size:13px;width:100%;box-sizing:border-box}
.dd-f textarea{min-height:60px;resize:vertical}.dd-ln textarea{min-height:44px;resize:vertical;font-family:inherit}
.dd-lbl{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text2);margin:10px 0 4px;display:block}
.dd-fl{font-size:12px;margin-top:4px;color:var(--text2)}.dd-fl.red{color:var(--red)}.dd-fl.org{color:#b45309}
.dd-res{font-size:12.5px;margin-top:4px}
.dd-res.ok{color:#15803d}.dd-res.warn{color:#b45309}.dd-res.bad{color:var(--red)}.dd-res.wait{color:var(--text2)}
.dd-prog{height:8px;background:var(--bg3);border-radius:6px;overflow:hidden;margin:6px 0 10px}.dd-prog i{display:block;height:100%;background:var(--red);width:0;transition:width .25s}
.dd-big{font-size:15px;font-weight:700;line-height:1.45}
.dd-tick{display:flex;gap:9px;align-items:flex-start;background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.45);border-radius:10px;padding:10px 12px;margin:10px 0;font-size:13px;line-height:1.4}
.dd-tick input{width:22px;height:22px;flex:none;accent-color:var(--red)}
.dd-ln{display:grid;grid-template-columns:minmax(0,1fr) 70px 90px 30px;gap:6px;margin-bottom:6px;align-items:center}
.dd-ln-h{font-size:11px;font-weight:800;color:var(--text2);text-transform:uppercase}
.dd-pvbox{position:absolute;inset:3vh 3vw;display:flex;flex-direction:column;background:var(--bg2);border:1px solid var(--border);border-radius:12px;overflow:hidden}
.dd-pvbox iframe{flex:1;border:0;background:#fff}
.dd-drop{border:2px dashed var(--border);border-radius:12px;padding:26px 14px;text-align:center;color:var(--text2);background:var(--bg);cursor:pointer}
.dd-drop.over{border-color:var(--red);background:rgba(225,37,27,.07);color:var(--text)}
.dd-file{display:flex;gap:8px;align-items:center;flex-wrap:wrap;border:1px solid var(--border);border-radius:10px;padding:8px 10px;margin-top:8px;background:var(--bg)}
.dd-file .nm{flex:1;min-width:140px;font-weight:700;font-size:13px;overflow-wrap:anywhere}
.dd-file small{color:var(--text2)}
.dd-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:90px;z-index:8000;background:#1e293b;color:#fff;padding:10px 16px;border-radius:10px;font-size:13px;max-width:92vw;display:none}
#dd-banner{display:none;align-items:center;gap:10px;flex-wrap:wrap;background:rgba(124,58,237,.10);border:1px solid rgba(124,58,237,.35);border-radius:10px;margin:8px 12px 0;padding:8px 12px;font-size:12.5px}
#dd-banner.on{display:flex}
#dd-banner b{flex:1;min-width:180px}
@media (max-width:700px){
  #dd-body{padding:10px 10px 24px}
  .dd-sum{grid-template-columns:repeat(2,1fr);gap:6px}
  .dd-stat{padding:8px 10px}.dd-stat b{font-size:18px}
  .dd-ctl input[type=search]{min-width:100%;order:9}
  .dd-card{grid-template-columns:auto minmax(0,1fr)}
  .dd-card .dd-amt{grid-column:2;text-align:left;order:1}.dd-card .dd-amt small{display:inline;margin-left:6px}.dd-card .dd-st{order:2}.dd-card .dd-btns{order:3}
  .dd-st,.dd-btns{grid-column:1/-1}
  .dd-b{flex:1;text-align:center;padding:11px 10px;min-height:44px}
  .dd-b.sm{min-height:40px}
  .dd-rh .dd-b,.dd-file .dd-b,.dd-bh .dd-b{flex:none}
  .dd-bar{bottom:6px}
  body:has(#view-drafts.active) #m-fab{display:none!important}
  .dd-box{left:0;right:0;top:auto;bottom:0;transform:none;width:100%;max-height:94vh;border-radius:16px 16px 0 0}
  .dd-bb{padding-bottom:calc(14px + env(safe-area-inset-bottom,0px))}
  .dd-bf{padding-bottom:calc(10px + env(safe-area-inset-bottom,0px))}
  .dd-ctl select,.dd-ctl input,.dd-r input,.dd-f input,.dd-f textarea,.dd-f select{font-size:16px}
  .dd-ln{grid-template-columns:minmax(0,1fr) 56px 76px 30px}
  .dd-pvbox{inset:0;border-radius:0}
  #dd-banner{margin:8px 8px 0}
}`;

/* ---------- the page ---------- */
function ensureDom() {
  if (!$('#dd-style')) { const s = document.createElement('style'); s.id = 'dd-style'; s.textContent = CSS; document.head.appendChild(s); }
  if (!$('#view-drafts')) {
    const v = document.createElement('div'); v.id = 'view-drafts'; v.className = 'view';
    v.innerHTML = '<div class="app-header"><span class="hdr-logo">GB</span><button class="nav-btn" id="dd-back" style="font-size:11px;padding:5px 10px">\u2190 Diary</button>' +
      '<span class="m-title">Drafts</span><span style="font-size:15px;font-weight:800;margin-left:6px">Drafts desk</span><div class="spacer"></div>' +
      '<button class="btn-icon" id="dd-inv" title="Go to the Invoices page" style="width:auto;font-size:12px;font-weight:700;padding:5px 10px">Invoices</button>' +
      '<button class="btn-icon" id="dd-refresh" title="Refresh">\u21bb</button><button class="btn-icon" id="dd-theme" title="Toggle theme">\ud83c\udf19</button><button class="btn-icon" id="dd-logout" title="Sign out">\u238b</button>' +
      '<button type="button" class="m-menu-btn" aria-label="Menu">\u2630</button></div>' +
      '<div id="dd-body"></div><div class="status-bar"><span id="dd-status">Ready</span></div>';
    const after = $('#view-chase') || $('#view-statements') || $('#view-invoices') || document.body.lastElementChild;
    after.parentNode.insertBefore(v, after.nextSibling);
    $('#dd-back').onclick = () => switchView('day');
    $('#dd-inv').onclick = () => switchView('invoices');
    $('#dd-refresh').onclick = () => loadAll(true);
    $('#dd-theme').onclick = () => toggleTheme();
    $('#dd-logout').onclick = () => logout();
    $('#dd-body').addEventListener('click', onBodyClick);
    $('#dd-body').addEventListener('input', onBodyInput);
    $('#dd-body').addEventListener('change', onBodyChange);
  }
  ['dd-sheet', 'dd-pv'].forEach(id => {
    if ($('#' + id)) return;
    const sh = document.createElement('div'); sh.id = id; sh.innerHTML = '<div class="dd-bk"></div><div class="dd-box" role="dialog" aria-modal="true"></div>';
    document.body.appendChild(sh);
  });
  $('#dd-sheet .dd-bk').onclick = () => { if (!S.send || !S.send.running) closeSheet(); };
  const sh = $('#dd-sheet');
  if (!sh._wired) { sh._wired = 1; sh.addEventListener('click', onSheetClick); sh.addEventListener('input', onSheetInput); sh.addEventListener('change', onSheetChange); }
  const pv = $('#dd-pv');
  if (pv && !pv._wired) { pv._wired = 1; pv.addEventListener('click', e => { if (e.target.closest('.dd-bk') || e.target.closest('[data-act="pvclose"]')) closePreview(); }); }
  if (!$('#dd-toast')) { const t = document.createElement('div'); t.id = 'dd-toast'; t.className = 'dd-toast'; document.body.appendChild(t); }
  $$('#week-inv-btn,#day-inv-btn,#month-inv-btn').forEach(b => {
    if (b.parentNode.querySelector('[data-view="drafts"]')) return;
    const n = document.createElement('button'); n.className = 'vbtn'; n.dataset.view = 'drafts'; n.id = b.id.replace('inv', 'drafts'); n.textContent = '\ud83d\udcdd Drafts';
    n.addEventListener('click', () => switchView('drafts'));
    (b.parentNode.querySelector('[data-view="chase"]') || b).after(n);
  });
  const ih = $('#view-invoices .app-header');
  if (ih && !$('#inv-drafts-btn')) {
    const n = document.createElement('button'); n.className = 'btn-icon'; n.id = 'inv-drafts-btn'; n.style.cssText = 'width:auto;font-size:12px;font-weight:700;padding:5px 10px'; n.textContent = '\ud83d\udcdd Drafts desk';
    n.onclick = () => switchView('drafts');
    const sp = $('.spacer', ih); ih.insertBefore(n, sp);
  }
  if ($('#view-invoices') && !$('#dd-banner')) {
    const b = document.createElement('div'); b.id = 'dd-banner';
    b.innerHTML = '<b>Sending drafts? The Drafts desk shows what is missing on each one, lets you preview and fix them, and sends many at once with a check first.</b><button type="button" class="dd-b red sm" id="dd-banner-go">Open the Drafts desk</button>';
    const top = $('#inv-top'); top.parentNode.insertBefore(b, top);
    $('#dd-banner-go').onclick = () => switchView('drafts');
  }
  syncBanner();
}
function syncBanner() {
  const b = $('#dd-banner'); if (!b) return;
  let on = false;
  try { on = typeof _invView !== 'undefined' && _invView === 'draft'; } catch (e) { on = false; }
  b.classList.toggle('on', on);
}
let toastT = null;
function toast(msg) { const t = $('#dd-toast'); if (!t) return; t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, 4200); }

const TABS = [['send', 'Drafts to send'], ['issued', 'Issued, not emailed'], ['jobs', 'Jobs not yet billed']];
function visibleDrafts() {
  const term = S.q.trim().toLowerCase();
  let l = S.drafts.slice();
  if (term) l = l.filter(d => [d.invoiceNo, d.contactName, d.siteAddress, d.jobNo, d.contactEmail].join(' ').toLowerCase().indexOf(term) >= 0);
  if (S.chip === 'ready') l = l.filter(d => !reds(d).length);
  else if (S.chip === 'fix') l = l.filter(d => reds(d).length);
  else if (S.chip === 'check') l = l.filter(d => ambers(d).length);
  const by = { oldest: (a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0), newest: (a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0), amount: (a, b) => Number(b.total) - Number(a.total), client: (a, b) => String(a.contactName).localeCompare(String(b.contactName)) };
  return l.sort(by[S.sort] || by.oldest);
}
function paintTiles() {
  const el = $('#dd-sum'); if (!el) return;
  const ready = S.drafts.filter(d => !reds(d).length), fix = S.drafts.length - ready.length;
  const ic = S.iLoaded ? issuedCounts(issuedView()).attention : null;
  const unb = S.jobs.length;
  el.innerHTML = '<button type="button" class="dd-stat grn' + (S.tab === 'send' && S.chip === 'ready' ? ' on' : '') + '" data-act="tile" data-t="ready"><b>' + ready.length + '</b><span>Ready to send \u00b7 ' + money(ready.reduce((a, d) => a + Number(d.total), 0)) + '</span></button>' +
    '<button type="button" class="dd-stat red' + (S.tab === 'send' && S.chip === 'fix' ? ' on' : '') + '" data-act="tile" data-t="fix"><b>' + fix + '</b><span>Need fixing first (no email, no lines)</span></button>' +
    '<button type="button" class="dd-stat amb' + (S.tab === 'issued' ? ' on' : '') + '" data-act="tile" data-t="issued"><b>' + (ic == null ? (S.iLoading ? '\u2026' : '-') : ic) + '</b><span>' + (S.iLoaded && !S.sg.ok ? 'Issued, no email address on file' : 'Issued but not emailed') + '</span></button>' +
    '<button type="button" class="dd-stat' + (S.tab === 'jobs' ? ' on' : '') + '" data-act="tile" data-t="jobs"><b>' + (S.jobsOk ? unb : '-') + '</b><span>Finished jobs, no invoice yet</span></button>';
}
function paintTabs() {
  const el = $('#dd-tabs'); if (!el) return;
  el.innerHTML = TABS.map(t => '<button type="button" data-act="tab" data-t="' + t[0] + '" class="' + (S.tab === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('');
}
function paintAll() { paintTiles(); paintTabs(); paintList(); }
function paint() {
  const body = $('#dd-body'); if (!body) return;
  if (S.loading && !S.loaded) { body.innerHTML = '<div class="dd-load"><span class="m-spin"></span>Reading the drafts from the portal\u2026</div>'; return; }
  if (S.error && !S.loaded) { body.innerHTML = '<div class="dd-wrap"><div class="dd-err">' + esc(S.error) + '</div><button class="dd-b red" data-act="refresh">Try again</button></div>'; return; }
  body.innerHTML = '<div class="dd-wrap"><p class="dd-intro">Invoices that are made but not sent yet. Nothing is emailed until you have checked it and pressed the final button.</p>' +
    '<div class="dd-sum" id="dd-sum"></div><div class="dd-tabs" id="dd-tabs"></div><div id="dd-list"></div></div>';
  paintAll();
}
function paintList() {
  const el = $('#dd-list'); if (!el) return;
  if (S.tab === 'send') el.innerHTML = sendTabHtml();
  else if (S.tab === 'issued') el.innerHTML = issuedTabHtml();
  else el.innerHTML = jobsTabHtml();
  const st = $('#dd-status'); if (st) st.textContent = S.checking ? 'Checking ' + S.checked + ' of ' + S.checking + ' drafts\u2026' : 'Ready';
}

/* ---------- tab 1: drafts to send ---------- */
function pillsOf(d) {
  const f = flagsOf(d), out = ['<span class="dd-pill pur" title="Not issued yet: the client cannot see it">Draft - not issued</span>'];
  f.filter(x => x.lv !== 'grey').forEach(x => out.push('<span class="dd-pill ' + (x.lv === 'red' ? 'red' : 'org') + '">' + esc(x.t) + '</span>'));
  f.filter(x => x.lv === 'grey').forEach(x => out.push('<span class="dd-pill">' + esc(x.t) + '</span>'));
  if (S.det[d.id] == null && S.checking) out.push('<span class="dd-pill">checking\u2026</span>');
  return out.join('');
}
function draftCard(d) {
  const det = S.det[d.id], f = flagsOf(d), r = f.filter(x => x.lv === 'red').length, a = f.filter(x => x.lv === 'amber').length;
  const blocked = !sendable(d);
  const first = det && det.items && det.items[0] ? det.items[0].description + (det.items.length > 1 ? ' (+' + (det.items.length - 1) + ' more)' : '') : '';
  return '<div class="dd-card' + (r ? ' bad' : a ? ' chk' : '') + '" data-id="' + esc(d.id) + '">' +
    '<input type="checkbox" class="dd-cb" data-act="pick" data-id="' + esc(d.id) + '"' + (S.sel.has(d.id) ? ' checked' : '') + (blocked ? ' disabled title="Nothing to send yet: add work lines first"' : '') + ' aria-label="Select ' + esc(d.invoiceNo) + '">' +
    '<div><div><span class="dd-no">' + esc(d.invoiceNo) + '</span></div><div><span class="dd-nm">' + esc(d.contactName || 'No client') + '</span>' + (typeName(d.contactType) ? '<span class="dd-ty">' + esc(typeName(d.contactType)) + '</span>' : '') + '</div>' +
    '<div class="dd-sub">' + esc(d.siteAddress || '') + (d.jobNo ? ' \u00b7 job ' + esc(d.jobNo) : '') + ' \u00b7 made ' + agoText(d.createdAt) + '</div>' +
    (first ? '<div class="dd-work">' + esc(first) + '</div>' : '') +
    '<div class="dd-sub">' + (String(d.contactEmail || '').trim() ? 'Goes to ' + esc(d.contactEmail) : 'No email address') + ' \u00b7 ' + esc(dueText(d)) + '</div></div>' +
    '<div class="dd-amt">' + money(d.total) + '<small>' + (Number(d.vatRate) ? 'incl. VAT' : 'no VAT') + '</small></div>' +
    '<div class="dd-st">' + pillsOf(d) + '</div>' +
    '<div class="dd-btns"><button type="button" class="dd-b sm" data-act="preview" data-id="' + esc(d.id) + '">Preview PDF</button><button type="button" class="dd-b sm" data-act="edit" data-id="' + esc(d.id) + '">Edit</button>' +
    (d.jobId ? '<button type="button" class="dd-b sm" data-act="job" data-id="' + esc(d.jobId) + '">Open job</button>' : '') +
    '<button type="button" class="dd-b sm red" data-act="sendone" data-id="' + esc(d.id) + '"' + (blocked ? ' disabled' : '') + '>Review and send\u2026</button></div></div>';
}
function sendTabHtml() {
  const all = visibleDrafts();
  const chips = [['all', 'All'], ['ready', 'Ready'], ['fix', 'Need fixing'], ['check', 'Check these']];
  const selTotal = S.drafts.filter(d => S.sel.has(d.id)).reduce((a, d) => a + Number(d.total), 0);
  let h = '<div class="dd-ctl"><input type="search" id="dd-q" placeholder="Search invoice, client, address, job\u2026" value="' + esc(S.q) + '" aria-label="Search drafts">' +
    '<select id="dd-sort" aria-label="Sort"><option value="oldest"' + (S.sort === 'oldest' ? ' selected' : '') + '>Oldest first</option><option value="newest"' + (S.sort === 'newest' ? ' selected' : '') + '>Newest first</option><option value="amount"' + (S.sort === 'amount' ? ' selected' : '') + '>Biggest first</option><option value="client"' + (S.sort === 'client' ? ' selected' : '') + '>Client A-Z</option></select>' +
    chips.map(c => '<button type="button" class="dd-chip' + (S.chip === c[0] ? ' on' : '') + '" data-act="chip" data-c="' + c[0] + '">' + c[1] + '</button>').join('') +
    '<button type="button" class="dd-chip" data-act="selready" title="Ticks the drafts with nothing wrong on them">Tick all ready (' + Math.min(S.drafts.filter(d => !reds(d).length && !ambers(d).length).length, MAX_BATCH) + ')</button></div>';
  if (S.error) h += '<div class="dd-err">' + esc(S.error) + '</div>';
  if (!S.drafts.length) return h + '<div class="dd-empty">No draft invoices waiting. Everything that was made has been sent.</div>';
  h += '<div class="dd-note">' + plural(all.length, 'draft') + ' shown. Tick the ones to send, then press "Review and send". You see every email address and warning before anything goes.</div>';
  h += all.length ? all.map(draftCard).join('') : '<div class="dd-empty">No drafts match.</div>';
  const n = S.drafts.filter(d => S.sel.has(d.id)).length;
  if (n) h += '<div class="dd-bar"><span class="sp">' + plural(n, 'draft') + ' ticked \u00b7 ' + money(selTotal) + '</span>' +
    '<button type="button" class="dd-b sm" data-act="selclear">Clear</button>' +
    '<button type="button" class="dd-b red" data-act="sendsel">Review and send ' + n + '\u2026</button></div>';
  return h;
}

/* ---------- tab 2: issued, not emailed ---------- */
function issuedTabHtml() {
  let h = '';
  if (S.iLoading && !S.iLoaded) return '<div class="dd-load"><span class="m-spin"></span>Checking the email log\u2026</div>';
  if (S.iError && !S.iLoaded) return '<div class="dd-err">' + esc(S.iError) + '</div><button class="dd-b red" data-act="iload">Try again</button>';
  const list = issuedView(), c = issuedCounts(list);
  const chips = [['attention', 'Needs attention (' + c.attention + ')'], ['never', 'Never emailed (' + c.never + ')'], ['failed', 'Email failed (' + c.failed + ')'], ['oldnoaddr', (S.sg.ok ? 'Older, no address (' : 'No address on file (') + c.oldnoaddr + ')'], ['ok', 'Emailed (' + c.ok + ')'], ['old', 'Cannot tell (' + c.old + ')'], ['all', 'All (' + c.all + ')']];
  const shown = list.filter(i => S.iChip === 'all' ? true : S.iChip === 'attention' ? (i.cl.k === 'never' || i.cl.k === 'failed' || i.cl.k === 'oldnoaddr') : i.cl.k === S.iChip);
  h += '<div class="dd-ctl"><label style="font-size:12px;color:var(--text2)">Issued in the last <select id="dd-idays">' + [7, 14, 30, 60].map(n => '<option value="' + n + '"' + (S.iDays === n ? ' selected' : '') + '>' + n + ' days</option>').join('') + '</select></label>' +
    chips.map(x => '<button type="button" class="dd-chip' + (S.iChip === x[0] ? ' on' : '') + '" data-act="ichip" data-c="' + x[0] + '">' + x[1] + '</button>').join('') +
    (shown.length ? '<button type="button" class="dd-chip" data-act="iselall">Tick all shown (' + Math.min(shown.length, MAX_BATCH) + ')</button>' : '') + '</div>';
  if (S.sg.ok) h += '<div class="dd-note">The email log reaches back to ' + dShort(S.sg.oldest) + '. For invoices issued before that, "emailed" cannot be checked, so only the ones with no email address on file are flagged. Paid invoices are not listed.</div>';
  else h += '<div class="dd-warn">' + esc(S.sg.note || 'The email log could not be read.') + '</div>';
  if (S.iError) h += '<div class="dd-err">' + esc(S.iError) + '</div>';
  if (!shown.length) return h + '<div class="dd-empty">' + (S.iChip === 'attention' ? 'Nothing to chase up: every invoice we can check has an email on record.' : 'None in this group.') + '</div>';
  h += shown.slice(0, 200).map(i => {
    const bal = Number(i.balance), pill = i.cl.k === 'ok' ? 'grn' : i.cl.k === 'old' ? '' : 'red';
    const pressed = (typeof _invEmailSeen !== 'undefined' && _invEmailSeen[i.id]) || (typeof _invEmailLog !== 'undefined' && _invEmailLog[i.id]);
    return '<div class="dd-card' + (i.cl.k === 'never' || i.cl.k === 'failed' ? ' bad' : '') + '" data-id="' + esc(i.id) + '">' +
      '<input type="checkbox" class="dd-cb" data-act="ipick" data-id="' + esc(i.id) + '"' + (S.isel.has(i.id) ? ' checked' : '') + ' aria-label="Select ' + esc(i.invoiceNo) + '">' +
      '<div><div><span class="dd-no">' + esc(i.invoiceNo) + '</span></div><div><span class="dd-nm">' + esc(i.contactName || '') + '</span>' + (typeName(i.contactType) ? '<span class="dd-ty">' + esc(typeName(i.contactType)) + '</span>' : '') + '</div>' +
      '<div class="dd-sub">' + esc(i.siteAddress || '') + ' \u00b7 issued ' + agoText(i.issuedAt) + (i.dueAt ? ' \u00b7 due ' + dmy(i.dueAt) : '') + '</div>' +
      '<div class="dd-sub">' + (String(i.contactEmail || '').trim() ? 'On file: ' + esc(i.contactEmail) : 'No email address on file') + (pressed ? ' \u00b7 Send was pressed ' + agoText(pressed.time) + ' by ' + esc(pressed.user || '') : '') + '</div></div>' +
      '<div class="dd-amt">' + money(bal) + '<small>owed</small></div>' +
      '<div class="dd-st"><span class="dd-pill blu">Issued</span><span class="dd-pill ' + pill + '">' + esc(i.cl.t) + '</span>' + (i.effectiveStatus === 'overdue' ? '<span class="dd-pill red">Overdue</span>' : '') + '</div>' +
      '<div class="dd-btns"><button type="button" class="dd-b sm" data-act="ipdf" data-id="' + esc(i.id) + '">PDF</button><button type="button" class="dd-b sm red" data-act="iemail" data-id="' + esc(i.id) + '">Email\u2026</button></div></div>';
  }).join('');
  if (shown.length > 200) h += '<div class="dd-note">Showing the first 200 of ' + shown.length + '.</div>';
  const n = S.isel.size;
  if (n) h += '<div class="dd-bar"><span class="sp">' + plural(n, 'invoice') + ' ticked</span><button type="button" class="dd-b sm" data-act="iclear">Clear</button>' +
    '<button type="button" class="dd-b red" data-act="iemailsel">Email ' + n + '\u2026</button></div>';
  return h;
}

/* ---------- tab 3: jobs not yet billed ---------- */
function jobsTabHtml() {
  if (!S.jobsOk) return '<div class="dd-warn">The portal\u2019s list of finished jobs without an invoice could not be read just now. Press the refresh button (top right) to try again.</div>';
  if (!S.jobs.length) return '<div class="dd-empty">Every finished job has an invoice.</div>';
  const ready = S.jobs.filter(j => !j.hold);
  let h = (ready.length ? '<div class="dd-ctl"><button type="button" class="dd-chip" data-act="jselall">Tick all ready (' + Math.min(ready.length, MAX_BATCH) + ')</button></div>' : '') + '<div class="dd-note">Finished jobs that nobody has invoiced yet. A job needs a price before an invoice can be made. "Make a draft" only makes a draft: nothing is emailed.</div>';
  h += S.jobs.map(j => '<div class="dd-card' + (j.hold ? ' chk' : '') + '"><input type="checkbox" class="dd-cb" data-act="jpick" data-id="' + esc(j.id) + '"' + (S.jsel.has(j.id) ? ' checked' : '') + (j.hold ? ' disabled' : '') + ' aria-label="Select ' + esc(j.jobNo) + '">' +
    '<div><div><span class="dd-no">' + esc(j.jobNo || '') + '</span></div><div><span class="dd-nm">' + esc(j.contactName || 'No client') + '</span></div><div class="dd-work">' + esc(j.title || '') + '</div><div class="dd-sub">Finished ' + (j.completedAt ? agoText(j.completedAt) : '') + '</div></div>' +
    '<div class="dd-amt">' + (Number(j.price) > 0 ? money(j.price) : 'No price') + '<small>agreed price</small></div>' +
    '<div class="dd-st">' + (j.hold ? '<span class="dd-pill org">' + esc(j.holdReason || j.hold) + '</span>' : '<span class="dd-pill grn">Ready for a draft</span>') + '</div>' +
    '<div class="dd-btns"><button type="button" class="dd-b sm" data-act="job" data-id="' + esc(j.id) + '">Open job</button>' + (j.hold ? '' : '<button type="button" class="dd-b sm red" data-act="raiseone" data-id="' + esc(j.id) + '">Make a draft\u2026</button>') + '</div></div>').join('');
  const n = S.jsel.size;
  if (n) h += '<div class="dd-bar"><span class="sp">' + plural(n, 'job') + ' ticked</span><button type="button" class="dd-b sm" data-act="jclear">Clear</button>' +
    '<button type="button" class="dd-b red" data-act="raisesel">Make ' + plural(n, 'draft') + '\u2026</button></div>';
  return h;
}

/* ---------- events on the page ---------- */
function onBodyClick(e) {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const act = t.dataset.act, id = t.dataset.id;
  if (act === 'tab' || act === 'tile') {
    const to = t.dataset.t;
    if (to === 'ready' || to === 'fix') { S.tab = 'send'; S.chip = S.chip === to ? 'all' : to; }
    else S.tab = to;
    if (S.tab === 'issued' && !S.iLoaded && !S.iLoading) loadIssued();
    paintAll(); return;
  }
  if (act === 'refresh') return loadAll(true);
  if (act === 'iload') return loadIssued(true);
  if (act === 'chip') { S.chip = t.dataset.c; paintAll(); return; }
  if (act === 'ichip') { S.iChip = t.dataset.c; paintAll(); return; }
  if (act === 'pick') { if (t.checked) { if (S.sel.size >= MAX_BATCH) { t.checked = false; toast('Up to ' + MAX_BATCH + ' at a time. Send these first, the rest will still be here.'); return; } S.sel.add(id); } else S.sel.delete(id); paintList(); return; }
  if (act === 'ipick') { if (t.checked) { if (S.isel.size >= MAX_BATCH) { t.checked = false; toast('Up to ' + MAX_BATCH + ' at a time.'); return; } S.isel.add(id); } else S.isel.delete(id); paintList(); return; }
  if (act === 'jpick') { if (t.checked) { if (S.jsel.size >= MAX_BATCH) { t.checked = false; toast('Up to ' + MAX_BATCH + ' at a time.'); return; } S.jsel.add(id); } else S.jsel.delete(id); paintList(); return; }
  if (act === 'selready') { S.sel.clear(); S.drafts.filter(d => !reds(d).length && !ambers(d).length).slice(0, MAX_BATCH).forEach(d => S.sel.add(d.id)); paintList(); return; }
  if (act === 'selclear') { S.sel.clear(); paintList(); return; }
  if (act === 'iselall') { S.isel.clear(); issuedShown().slice(0, MAX_BATCH).forEach(i => S.isel.add(i.id)); paintList(); return; }
  if (act === 'iclear') { S.isel.clear(); paintList(); return; }
  if (act === 'jselall') { S.jsel.clear(); S.jobs.filter(j => !j.hold).slice(0, MAX_BATCH).forEach(j => S.jsel.add(j.id)); paintList(); return; }
  if (act === 'jclear') { S.jsel.clear(); paintList(); return; }
  if (act === 'preview') return openPreview(id);
  if (act === 'edit') return openEdit(id);
  if (act === 'job') { if (typeof openJobDetail === 'function') openJobDetail(id); return; }
  if (act === 'sendone') return openSend('issue', [id]);
  if (act === 'sendsel') return openSend('issue', S.drafts.filter(d => S.sel.has(d.id)).map(d => d.id));
  if (act === 'iemail') return openSend('resend', [id]);
  if (act === 'iemailsel') return openSend('resend', Array.from(S.isel));
  if (act === 'ipdf') return openIssuedPdf(id);
  if (act === 'raiseone') return openRaise([id]);
  if (act === 'raisesel') return openRaise(Array.from(S.jsel));
}
let qTimer = null;
function onBodyInput(e) {
  if (e.target.id === 'dd-q') {
    S.q = e.target.value; clearTimeout(qTimer);
    qTimer = setTimeout(() => { const pos = e.target.selectionStart; paintList(); const i = $('#dd-q'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos); } catch (x) { /* not all inputs allow it */ } } }, 160);
  }
}
function onBodyChange(e) {
  if (e.target.id === 'dd-sort') { S.sort = e.target.value; paintList(); }
  if (e.target.id === 'dd-idays') { S.iDays = Number(e.target.value) || 14; S.iLoaded = false; loadIssued(true); }
}
function issuedShown() {
  const list = issuedView();
  return list.filter(i => S.iChip === 'all' ? true : S.iChip === 'attention' ? (i.cl.k === 'never' || i.cl.k === 'failed' || i.cl.k === 'oldnoaddr') : i.cl.k === S.iChip);
}

/* ---------- preview ---------- */
const pvCache = {};
let pvUrl = null;
function b64Blob(b64, type) {
  const bin = atob(b64), arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: type || 'application/pdf' });
}
function showPdf(title, sub, url) {
  const box = $('#dd-pv .dd-box'); if (!box) return;
  box.className = 'dd-pvbox';
  box.innerHTML = '<div class="dd-bh"><div class="t"><b>' + esc(title) + '</b><small>' + esc(sub || '') + '</small></div><a class="dd-b sm" href="' + esc(url) + '" target="_blank" rel="noopener">Open in a new tab</a><button type="button" class="dd-x" data-act="pvclose" aria-label="Close">\u00d7</button></div>' +
    (isPhone() ? '<div class="dd-bb"><div class="dd-big">The PDF is ready.</div><p class="dd-note">Phones show a PDF best in their own viewer. Press "Open in a new tab".</p></div>' : '<iframe title="' + esc(title) + '" src="' + esc(url) + '"></iframe>');
  $('#dd-pv').classList.add('on');
}
async function openPreview(id) {
  const d = S.drafts.find(x => x.id === id); if (!d) return;
  toast('Making the preview of ' + d.invoiceNo + '\u2026');
  try {
    const p = await q('invoices.previewDraft', { invoiceId: id });
    if (!p || !p.pdfBase64) throw new Error('The portal sent no preview.');
    const url = URL.createObjectURL(b64Blob(p.pdfBase64));
    if (pvUrl) URL.revokeObjectURL(pvUrl);
    pvUrl = url;
    const tt = $('#dd-toast'); if (tt) tt.style.display = 'none';
    showPdf('Preview of ' + (p.invoiceNo || d.invoiceNo), (p.watermark || 'DRAFT') + ' - this is what the client will get, once you send it. Issue date will be ' + dmy(p.issuedAt || Date.now()) + ', due ' + dmy(p.dueAt || Date.now()) + '.', url);
  } catch (e) { toast('Could not make the preview: ' + niceError(e)); }
}
async function openIssuedPdf(id) {
  try {
    const r = await _invGetPdfUrl(id);
    const a = document.createElement('a'); a.href = r.viewUrl; a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  } catch (e) { toast('Could not open the PDF: ' + niceError(e)); }
}
function closePreview() {
  $('#dd-pv').classList.remove('on');
  const box = $('#dd-pv .dd-box'); if (box) box.innerHTML = '';
  if (pvUrl) { URL.revokeObjectURL(pvUrl); pvUrl = null; }
}

/* ---------- sheets ---------- */
function openSheet(html) { const box = $('#dd-sheet .dd-box'); box.innerHTML = html; $('#dd-sheet').classList.add('on'); }
function closeSheet() {
  if (S.send && S.send.running) return;
  $('#dd-sheet').classList.remove('on'); $('#dd-sheet .dd-box').innerHTML = '';
  S.send = null; S.edit = null; S.raise = null;
}
function onSheetClick(e) {
  const t = e.target.closest('[data-act]'); if (!t) return;
  const act = t.dataset.act, id = t.dataset.id;
  if (act === 'close') return closeSheet();
  if (act === 'spreview') return openPreview(id);
  if (act === 'sback') { S.send.step = 'review'; renderSend(); return; }
  if (act === 'sgo') return sendToConfirm();
  if (act === 'sfire') return runBatch();
  if (act === 'sstop') { S.send.stop = true; renderSend(); return; }
  if (act === 'sretry') return retryFailed();
  if (act === 'saddmail') { const r = S.send.rows.find(x => x.id === id); if (r) { r.include = true; renderSend(); } return; }
  if (act === 'eaddline') { collectEdit(); S.edit.lines.push({ description: '', qty: 1, unitPrice: 0, vatRate: null }); renderEdit(); return; }
  if (act === 'edel') { collectEdit(); S.edit.lines.splice(Number(t.dataset.k), 1); renderEdit(); return; }
  if (act === 'esave') return editToConfirm();
  if (act === 'eback') { S.edit.step = 'form'; renderEdit(); return; }
  if (act === 'efire') return saveEdit();
  if (act === 'rgo') return runRaise();
}
function onSheetInput(e) {
  const t = e.target;
  if (S.send && t.dataset.k === 'to') { const r = S.send.rows.find(x => x.id === t.dataset.id); if (r) { r.to = t.value; const f = $('#dd-fl-' + CSS_id(r.id)); if (f) f.innerHTML = mailNote(r); const sm = $('#dd-sum2'); if (sm) sm.textContent = reviewSummary(S.send); const nx = $('[data-act="sgo"]'); if (nx) nx.disabled = !S.send.rows.some(rowReady); const card = t.closest('.dd-r'); if (card) card.classList.toggle('off', !rowReady(r)); } }
  if (S.send && t.id === 'dd-cc') { S.send.cc = t.value; }
  if (S.send && t.id === 'dd-ack' ) { S.send.ack = t.checked; const b = $('[data-act="sfire"]'); if (b) b.disabled = !t.checked; }
}
function onSheetChange(e) {
  const t = e.target;
  if (S.send && t.dataset.k === 'inc') { const r = S.send.rows.find(x => x.id === t.dataset.id); if (r) { r.include = t.checked; renderSend(); } }
  if (S.send && t.id === 'dd-ack') { S.send.ack = t.checked; const b = $('[data-act="sfire"]'); if (b) b.disabled = !t.checked; }
  if (S.send && t.id === 'dd-ack2') { S.send.ack2 = t.checked; const b = $('[data-act="sgo"]'); if (b) b.disabled = !t.checked; }
  if (S.raise && t.id === 'dd-rack') { S.raise.ack = t.checked; const b = $('[data-act="rgo"]'); if (b) b.disabled = !t.checked; }
}
function CSS_id(id) { return String(id).replace(/[^A-Za-z0-9_-]/g, '_'); }
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('#dd-pv.on')) closePreview();
  else if ($('#dd-up.on')) { if (!upBusy()) closeUpload(); }
  else if ($('#dd-sheet.on')) closeSheet();
});

/* ---------- review, confirm and send ---------- */
// mode 'issue' = drafts (sending also issues them), 'resend' = invoices that are already issued (email again)
function openSend(mode, ids) {
  if (!ids.length) return;
  const src = mode === 'issue' ? S.drafts : S.issued;
  const rows = ids.map(id => src.find(x => x.id === id)).filter(Boolean).map(inv => ({
    id: inv.id, no: inv.invoiceNo, name: inv.contactName || '', total: Number(inv.total), balance: Number(inv.balance), jobId: inv.jobId, site: inv.siteAddress || '',
    record: String(inv.contactEmail || '').trim(), to: String(inv.contactEmail || '').trim(), include: mode === 'issue' ? !reds(inv).filter(f => f.k !== 'noemail' && f.k !== 'bademail').length : true,
    warn: mode === 'issue' ? flagsOf(inv).filter(f => f.lv !== 'grey' && f.k !== 'noemail' && f.k !== 'bademail') : [], result: null, doneAt: 0,
  }));
  S.send = { mode, rows, cc: jget('gb_dd_cc', ''), step: 'review', ack: false, ack2: false, running: false, stop: false, startedAt: 0 };
  renderSend();
}
function mailNote(r) {
  const to = String(r.to || '').trim();
  if (!to) return '<span class="dd-fl red">No email address. Type one, or leave this one out.</span>';
  if (!emailOK(to)) return '<span class="dd-fl red">This does not look like an email address.</span>';
  if (r.record && to.toLowerCase() !== r.record.toLowerCase()) return '<span class="dd-fl org">Different from the client record (' + esc(r.record) + '). Only this invoice goes here: the client record is not changed.</span>';
  if (!r.record) return '<span class="dd-fl org">The client has no email on record. This address is used for this invoice only and is not saved to the client.</span>';
  return '';
}
function rowReady(r) { return r.include && emailOK(r.to); }
function reviewSummary(s) {
  const issue = s.mode === 'issue', ready = s.rows.filter(rowReady), skipped = s.rows.length - ready.length;
  return plural(ready.length, 'invoice') + ' will go \u00b7 ' + money(ready.reduce((a, r) => a + (issue ? r.total : r.balance), 0)) + (skipped ? ' \u00b7 ' + skipped + ' left out' : '');
}
function renderSend() {
  const s = S.send; if (!s) return;
  const issue = s.mode === 'issue';
  const title = issue ? 'Review, then issue and email' : 'Email these invoices again';
  const ready = s.rows.filter(rowReady), skipped = s.rows.length - ready.length;
  const sum = ready.reduce((a, r) => a + (issue ? r.total : r.balance), 0);
  let body = '', foot = '';
  const head = '<div class="dd-bh"><div class="t"><b>' + title + '</b><small>' + (s.step === 'review' ? 'Step 1 of 2: check each row' : s.step === 'confirm' ? 'Step 2 of 2: confirm' : s.step === 'run' ? 'Sending\u2026 keep this open' : 'Finished') + '</small></div>' +
    (s.running ? '' : '<button type="button" class="dd-x" data-act="close" aria-label="Close">\u00d7</button>') + '</div>';
  if (s.step === 'review') {
    body = '<p class="dd-note" style="margin-top:0">' + (issue ? 'Sending a draft also issues it: it gets put on the client\u2019s portal and emailed with its PDF. Look at each address. Untick any you do not want to send now.' : 'These are already issued. Sending again only emails the PDF once more. Nothing else changes.') + '</p>' +
      s.rows.map(r => {
        const wl = r.warn.map(w => '<div class="dd-fl ' + (w.lv === 'red' ? 'red' : 'org') + '">' + (w.lv === 'red' ? '\u2716 ' : '\u26a0 ') + esc(w.t) + '</div>').join('');
        return '<div class="dd-r' + (rowReady(r) ? '' : ' off') + '"><div class="dd-rh"><input type="checkbox" class="dd-cb" data-k="inc" data-id="' + esc(r.id) + '"' + (r.include ? ' checked' : '') + ' aria-label="Include ' + esc(r.no) + '"><b>' + esc(r.no) + '</b><span>' + esc(r.name) + '</span><span class="sp"></span><b>' + money(issue ? r.total : r.balance) + '</b>' +
          (issue ? '<button type="button" class="dd-b sm" data-act="spreview" data-id="' + esc(r.id) + '">Preview</button>' : '') + '</div>' +
          '<div class="dd-sub">' + esc(r.site) + '</div><label class="dd-lbl" style="margin-top:6px">Email to</label><input type="email" inputmode="email" autocomplete="off" data-k="to" data-id="' + esc(r.id) + '" value="' + esc(r.to) + '" placeholder="client@example.com">' +
          '<div id="dd-fl-' + CSS_id(r.id) + '">' + mailNote(r) + '</div>' + wl + '</div>';
      }).join('') +
      '<label class="dd-lbl">Copy to (optional, separate with commas, applies to every invoice here)</label><div class="dd-f"><input type="text" id="dd-cc" value="' + esc(s.cc) + '" placeholder="accounts@yourcompany.example"></div>';
    foot = '<span class="sp" id="dd-sum2">' + reviewSummary(s) + '</span><button type="button" class="dd-b" data-act="close">Cancel</button><button type="button" class="dd-b red" data-act="sgo"' + (ready.length ? '' : ' disabled') + '>Next: confirm \u2192</button>';
  } else if (s.step === 'confirm') {
    const people = new Set(ready.map(r => r.to.trim().toLowerCase())).size;
    const hasWarn = issue && ready.some(r => r.warn.some(w => w.lv === 'amber'));
    body = '<div class="dd-big">' + (issue ? 'Issue and email ' : 'Email ') + plural(ready.length, 'invoice') + ' (' + money(sum) + ') to ' + plural(people, 'address', 'addresses') + '?</div>' +
      ready.map(r => '<div class="dd-sub" style="padding:3px 0;border-bottom:1px solid var(--border)"><b>' + esc(r.no) + '</b> \u00b7 ' + esc(r.name) + ' \u00b7 ' + money(issue ? r.total : r.balance) + ' \u2192 ' + esc(r.to.trim()) + (r.warn.some(w => w.lv === 'amber') ? ' \u26a0' : '') + '</div>').join('') +
      (splitEmails(s.cc).length ? '<div class="dd-sub" style="margin-top:6px">Copy of each email also goes to: ' + esc(splitEmails(s.cc).join(', ')) + '</div>' : '') +
      (skipped ? '<div class="dd-note">' + plural(skipped, 'invoice') + ' left out and not touched.</div>' : '') +
      (issue ? '<div class="dd-tick"><input type="checkbox" id="dd-ack"' + (s.ack ? ' checked' : '') + '><label for="dd-ack">I understand that each invoice is issued and emailed <b>now</b>, and cannot be taken back. A mistake is fixed with a credit note.' + (hasWarn ? ' I have read the warnings (\u26a0) above.' : '') + '</label></div>'
        : '<div class="dd-tick"><input type="checkbox" id="dd-ack"' + (s.ack ? ' checked' : '') + '><label for="dd-ack">I understand these emails go to the clients <b>now</b>.</label></div>');
    foot = '<span class="sp">Nothing has been sent yet.</span><button type="button" class="dd-b" data-act="sback">\u2190 Back</button><button type="button" class="dd-b red" data-act="sfire"' + (s.ack ? '' : ' disabled') + '>' + (issue ? 'Issue and email ' : 'Email ') + plural(ready.length, 'invoice') + '</button>';
  } else {
    const done = s.rows.filter(r => r.result && r.include && emailOK(r.to)).length, total = s.rows.filter(rowReady).length;
    const c = { ok: 0, noemail: 0, bad: 0, skip: 0, check: 0, left: 0 };
    s.rows.forEach(r => { if (!rowReady(r)) return; const k = r.result && r.result.k; if (k === 'ok') c.ok++; else if (k === 'noemail') c.noemail++; else if (k === 'bad') c.bad++; else if (k === 'skip') c.skip++; else if (k === 'check') c.check++; else c.left++; });
    const pct = total ? Math.round(done / total * 100) : 100;
    body = (s.step === 'run' ? '<div class="dd-big">' + (s.stop ? 'Stopping after this one\u2026' : 'Sending ' + Math.min(done + 1, total) + ' of ' + total + '\u2026') + '</div>' : '<div class="dd-big">' + (c.ok === total ? 'All ' + plural(total, 'invoice') + ' sent.' : 'Finished: ' + c.ok + ' sent, ' + (total - c.ok) + ' need a look.') + '</div>') +
      '<div class="dd-prog"><i style="width:' + pct + '%"></i></div>' +
      '<div class="dd-sub" style="margin-bottom:8px">' + [c.ok && c.ok + ' emailed', c.noemail && c.noemail + ' issued but NOT emailed', c.check && c.check + ' check before trying again', c.skip && c.skip + ' skipped', c.bad && c.bad + ' failed', c.left && c.left + ' not sent'].filter(Boolean).join(' \u00b7 ') + '</div>' +
      s.rows.filter(rowReady).map(r => { const x = r.result; return '<div class="dd-r"><div class="dd-rh"><b>' + esc(r.no) + '</b><span>' + esc(r.name) + '</span><span class="sp"></span><b>' + money(issue ? r.total : r.balance) + '</b></div><div class="dd-res ' + (x ? (x.k === 'ok' ? 'ok' : x.k === 'bad' ? 'bad' : 'warn') : 'wait') + '">' + (x ? esc(x.t) : (s.running && s.cur === r.id ? 'Sending now\u2026' : s.step === 'done' ? 'Not sent.' : 'Waiting')) + '</div></div>'; }).join('');
    if (s.step === 'run') foot = '<span class="sp">Do not close this page while it works.</span><button type="button" class="dd-b" data-act="sstop"' + (s.stop ? ' disabled' : '') + '>Stop after this one</button>';
    else foot = '<span class="sp"></span>' + (s.rows.some(r => r.result && (r.result.k === 'bad') && rowReady(r)) || c.left ? '<button type="button" class="dd-b" data-act="sretry">Try the failed ones again</button>' : '') + '<button type="button" class="dd-b red" data-act="close">Close</button>';
  }
  openSheet(head + '<div class="dd-bb">' + body + '</div><div class="dd-bf">' + foot + '</div>');
}
function sendToConfirm() {
  const s = S.send; s.cc = ($('#dd-cc') || { value: s.cc }).value;
  const bad = splitEmails(s.cc).filter(x => !emailOK(x));
  if (bad.length) { toast('The copy-to address looks wrong: ' + bad[0]); return; }
  jset('gb_dd_cc', s.cc);
  if (!s.rows.filter(rowReady).length) return;
  s.step = 'confirm'; s.ack = false; renderSend();
}
// Always look at the invoice again just before sending: it may have been issued by someone else, or changed, while this sheet was open.
async function preflight(r) {
  const g = await q('invoices.get', { invoiceId: r.id });
  if (S.send.mode === 'issue') {
    if (g.status !== 'draft') return { skip: r.no + ' is no longer a draft (it is now "' + g.status + '"), so someone else has already issued it. Nothing was sent from here.' };
  } else if (g.status === 'draft' || g.status === 'void' || g.effectiveStatus === 'void') {
    return { skip: r.no + ' is "' + g.status + '" now, so it cannot be emailed as an issued invoice.' };
  }
  if (Math.abs(Number(g.total) - r.total) > 0.005) return { skip: 'The total of ' + r.no + ' changed from ' + money(r.total) + ' to ' + money(g.total) + ' while you were checking. Open it and look again.' };
  return { ok: true };
}
async function sendOne(r) {
  const s = S.send, issue = s.mode === 'issue';
  const cc = splitEmails(s.cc);
  const to = r.to.trim();
  let pf;
  try { pf = await preflight(r); } catch (e) { return { k: 'bad', t: 'Could not check it first (' + niceError(e) + '). Nothing was sent.' }; }
  if (pf.skip) return { k: 'skip', t: pf.skip };
  let res;
  try {
    const payload = { invoiceId: r.id, to };
    if (cc.length) payload.cc = cc;
    res = await trpcMutate('invoices.send', payload);
  } catch (e) {
    let now = null;
    try { now = await q('invoices.get', { invoiceId: r.id }); } catch (e2) { /* cannot tell */ }
    if (issue && now && now.status !== 'draft') return { k: 'check', t: 'The portal reported a problem (' + niceError(e) + ') but the invoice is now ISSUED. Check the Issued, not emailed list before sending it again.' };
    if (issue && !now) return { k: 'check', t: 'No clear answer (' + niceError(e) + ') and it could not be checked. Look at it in the Issued, not emailed list before trying again.' };
    return { k: 'bad', t: niceError(e).replace(/[.\s]+$/, '') + '.' + (issue ? ' I checked again: it is still a draft.' : '') };
  }
  const user = who(), ts = nowStr();
  const emailed = res && res.emailed;
  if (emailed === false) {
    const why = String(res.emailError || res.emailSkippedReason || 'the email did not go').replace(/[.\s]+$/, '');
    postNote(r, '\u26a0 Invoice ' + r.no + ' issued but NOT emailed (' + why + ') \u2014 ' + user + ' \u2014 ' + ts);
    return { k: 'noemail', t: (issue ? 'Issued, but the email was NOT sent: ' : 'The email was NOT sent: ') + why + '.' };
  }
  try {
    _invEmailLog[r.id] = { time: new Date().toISOString(), user, jobId: r.jobId || '', invNo: r.no, toAddr: to };
    localStorage.setItem('_invEmailLog', JSON.stringify(_invEmailLog));
  } catch (e) { /* only used for the little "last emailed" stamp */ }
  postNote(r, '\ud83d\udce7 Invoice ' + r.no + ' emailed to ' + to + (cc.length ? ' (CC: ' + cc.join(', ') + ')' : '') + ' \u2014 ' + user + ' \u2014 ' + ts);
  return { k: 'ok', t: (issue ? 'Issued and emailed to ' : 'Emailed again to ') + ((res && res.emailTo) || to) + (cc.length ? ' (copy to ' + cc.join(', ') + ')' : '') + '.' + (emailed === undefined ? ' The portal did not say whether the email went.' : '') };
}
function postNote(r, text) {
  if (!r.jobId) return;
  trpcMutate('jobs.addNote', { id: r.jobId, text }).catch(() => { /* the note is only a record: the invoice has already gone */ });
}
async function runBatch() {
  const s = S.send; if (!s || s.running) return;
  s.running = true; s.stop = false; s.step = 'run'; s.startedAt = Date.now();
  const onLeave = e => { e.preventDefault(); e.returnValue = ''; };
  window.addEventListener('beforeunload', onLeave);
  renderSend();
  try {
    for (const r of s.rows.filter(rowReady)) {
      if (r.result && r.result.k !== 'bad') continue;
      if (s.stop) break;
      s.cur = r.id; r.result = null; renderSend();
      r.result = await sendOne(r);
      renderSend();
      await sleep(250);
    }
  } finally {
    window.removeEventListener('beforeunload', onLeave);
    s.running = false; s.cur = null; s.step = 'done'; renderSend();
  }
  afterBatch();
}
function retryFailed() {
  const s = S.send; if (!s) return;
  s.rows.forEach(r => { if (r.result && r.result.k === 'bad') r.result = null; });
  s.ack = true; runBatch();
}
async function afterBatch() {
  S.sel.clear(); S.isel.clear();
  try { await loadAll(true); } catch (e) { /* the list will refresh on the next visit */ }
  try { if (typeof _loadInvoices === 'function' && typeof _invAllItems !== 'undefined' && _invAllItems.length) _loadInvoices(false); } catch (e) { /* the Invoices page refreshes itself when opened */ }
}

/* ---------- edit a draft ---------- */
async function openEdit(id) {
  const d = S.drafts.find(x => x.id === id); if (!d) return;
  openSheet('<div class="dd-bh"><div class="t"><b>Edit ' + esc(d.invoiceNo) + '</b><small>Reading it from the portal\u2026</small></div></div><div class="dd-bb"><div class="dd-load"><span class="m-spin"></span></div></div>');
  try {
    const g = await q('invoices.get', { invoiceId: id });
    if (g.status !== 'draft') { closeSheet(); toast(d.invoiceNo + ' has been issued, so it can no longer be edited.'); loadAll(true); return; }
    const lines = (g.items || []).map(x => ({ description: x.description || '', qty: Number(x.qty), unitPrice: Number(x.unitPrice), vatRate: x.vatRate == null ? null : Number(x.vatRate) }));
    S.edit = { id, no: g.invoiceNo, name: g.contactName, orig: { lines: JSON.parse(JSON.stringify(lines)), notes: g.notes || '', issued: g.issuedAt ? String(g.issuedAt).slice(0, 10) : '', due: g.dueAt ? String(g.dueAt).slice(0, 10) : '', total: Number(g.total), vat: Number(g.vatRate) || 0 },
      lines, notes: g.notes || '', issued: g.issuedAt ? String(g.issuedAt).slice(0, 10) : '', due: g.dueAt ? String(g.dueAt).slice(0, 10) : '', vat: Number(g.vatRate) || 0, step: 'form', err: '' };
    if (!S.edit.lines.length) S.edit.lines.push({ description: '', qty: 1, unitPrice: 0, vatRate: null });
    renderEdit();
  } catch (e) { closeSheet(); toast('Could not open it: ' + niceError(e)); }
}
function editTotals(lines, vat) {
  const sub = lines.reduce((a, l) => a + Math.round(l.qty * l.unitPrice * 100), 0) / 100;
  const v = lines.reduce((a, l) => a + Math.round(l.qty * l.unitPrice * 100 * (l.vatRate == null ? vat : l.vatRate) / 100), 0) / 100;
  return { sub, vat: v, total: Math.round((sub + v) * 100) / 100 };
}
function collectEdit() {
  const e = S.edit; if (!e || e.step !== 'form') return;
  const rows = $$('#dd-sheet .dd-ln[data-k]');
  rows.forEach(r => {
    const k = Number(r.dataset.k), l = e.lines[k]; if (!l) return;
    l.description = $('[data-f="d"]', r).value; l.qty = parseFloat($('[data-f="q"]', r).value); l.unitPrice = parseFloat($('[data-f="p"]', r).value);
  });
  const n = $('#dd-en'); if (n) e.notes = n.value;
  const i = $('#dd-ei'); if (i) e.issued = i.value;
  const u = $('#dd-eu'); if (u) e.due = u.value;
}
function renderEdit() {
  const e = S.edit; if (!e) return;
  const t = editTotals(e.lines.map(l => ({ qty: isFinite(l.qty) ? l.qty : 0, unitPrice: isFinite(l.unitPrice) ? l.unitPrice : 0, vatRate: l.vatRate })), e.vat);
  let body, foot;
  if (e.step === 'form') {
    body = '<p class="dd-note" style="margin-top:0">Only a draft can be changed. Prices are before VAT. Nothing is sent from here.</p>' +
      '<div class="dd-ln dd-ln-h"><span>Work done</span><span>Qty</span><span>Price \u00a3</span><span></span></div>' +
      e.lines.map((l, k) => '<div class="dd-ln dd-f" data-k="' + k + '"><textarea rows="2" data-f="d" placeholder="What was done" aria-label="Work done">' + esc(l.description) + '</textarea><input type="number" data-f="q" step="any" min="0" value="' + (isFinite(l.qty) ? l.qty : '') + '" aria-label="Quantity"><input type="number" data-f="p" step="0.01" min="0" value="' + (isFinite(l.unitPrice) ? l.unitPrice : '') + '" aria-label="Price"><button type="button" class="dd-x" data-act="edel" data-k="' + k + '" aria-label="Remove this line"' + (e.lines.length < 2 ? ' disabled' : '') + '>\u00d7</button></div>').join('') +
      '<button type="button" class="dd-b sm" data-act="eaddline">+ Add a line</button>' +
      '<div class="dd-f"><label class="dd-lbl">Note on the invoice (optional)</label><textarea id="dd-en">' + esc(e.notes) + '</textarea>' +
      '<label class="dd-lbl">Issue date (leave empty: the day it is sent)</label><input type="date" id="dd-ei" value="' + esc(e.issued) + '"><label class="dd-lbl">Due date (leave empty: due the day it is sent)</label><input type="date" id="dd-eu" value="' + esc(e.due) + '"></div>' +
      '<div class="dd-sub" style="margin-top:10px">' + (e.err ? '<span class="dd-fl red">' + esc(e.err) + '</span><br>' : '') + 'Subtotal ' + money(t.sub) + ' \u00b7 VAT ' + money(t.vat) + ' \u00b7 <b>Total ' + money(t.total) + '</b> (was ' + money(e.orig.total) + ')</div>';
    foot = '<span class="sp"></span><button type="button" class="dd-b" data-act="close">Cancel</button><button type="button" class="dd-b red" data-act="esave">Save changes\u2026</button>';
  } else {
    const ch = editChanges();
    body = '<div class="dd-big">Save these changes to ' + esc(e.no) + '?</div><ul style="margin:8px 0 0 18px;padding:0;font-size:13px;line-height:1.5">' + ch.map(c => '<li>' + esc(c) + '</li>').join('') + '</ul><div class="dd-sub" style="margin-top:8px">It stays a draft and is not sent.</div>';
    foot = '<span class="sp"></span><button type="button" class="dd-b" data-act="eback">\u2190 Back</button><button type="button" class="dd-b red" data-act="efire">Yes, save</button>';
  }
  const scroll = $('#dd-sheet .dd-bb') ? $('#dd-sheet .dd-bb').scrollTop : 0;
  openSheet('<div class="dd-bh"><div class="t"><b>Edit ' + esc(e.no) + '</b><small>' + esc(e.name || '') + '</small></div><button type="button" class="dd-x" data-act="close" aria-label="Close">\u00d7</button></div><div class="dd-bb">' + body + '</div><div class="dd-bf">' + foot + '</div>');
  if ($('#dd-sheet .dd-bb')) $('#dd-sheet .dd-bb').scrollTop = scroll;
  if (e.step === 'form') $$('#dd-sheet .dd-ln[data-k] input').forEach(i => i.addEventListener('input', () => { collectEdit(); const x = $('#dd-sheet .dd-sub b'); if (x) { const tt = editTotals(e.lines.map(l => ({ qty: isFinite(l.qty) ? l.qty : 0, unitPrice: isFinite(l.unitPrice) ? l.unitPrice : 0, vatRate: l.vatRate })), e.vat); x.textContent = 'Total ' + money(tt.total); } }));
}
function cleanLines(e) { return e.lines.map(l => ({ description: String(l.description || '').trim(), qty: l.qty, unitPrice: Math.round(l.unitPrice * 100) / 100, vatRate: l.vatRate })); }
function lineProblems(e) {
  const ls = cleanLines(e);
  if (!ls.length) return 'Add at least one line.';
  for (let i = 0; i < ls.length; i++) {
    if (!ls[i].description) return 'Line ' + (i + 1) + ' has no description.';
    if (!(ls[i].qty > 0)) return 'Line ' + (i + 1) + ' needs a quantity above 0.';
    if (!(ls[i].unitPrice >= 0) || !isFinite(ls[i].unitPrice)) return 'Line ' + (i + 1) + ' needs a price (0 or more).';
  }
  return '';
}
function editChanges() {
  const e = S.edit, o = e.orig, out = [];
  const ls = cleanLines(e), same = JSON.stringify(ls.map(l => [l.description, l.qty, l.unitPrice])) === JSON.stringify(o.lines.map(l => [String(l.description).trim(), l.qty, Math.round(l.unitPrice * 100) / 100]));
  if (!same) out.push('Work lines: ' + ls.length + ' line' + (ls.length === 1 ? '' : 's') + ', total ' + money(editTotals(ls, e.vat).total) + ' (was ' + money(o.total) + ')');
  if ((e.notes || '').trim() !== (o.notes || '').trim()) out.push('Note on the invoice: ' + ((e.notes || '').trim() ? '"' + e.notes.trim().slice(0, 80) + '"' : 'removed'));
  if (e.issued !== o.issued) out.push('Issue date: ' + (e.issued ? dmy(e.issued + 'T12:00:00') : 'the day it is sent') + ' (was ' + (o.issued ? dmy(o.issued + 'T12:00:00') : 'the day it is sent') + ')');
  if (e.due !== o.due) out.push('Due date: ' + (e.due ? dmy(e.due + 'T12:00:00') : 'the day it is sent') + ' (was ' + (o.due ? dmy(o.due + 'T12:00:00') : 'the day it is sent') + ')');
  return out;
}
function editToConfirm() {
  collectEdit();
  const e = S.edit, p = lineProblems(e);
  if (p) { e.err = p; renderEdit(); return; }
  if (!editChanges().length) { e.err = 'Nothing has been changed.'; renderEdit(); return; }
  e.err = ''; e.step = 'confirm'; renderEdit();
}
async function saveEdit() {
  const e = S.edit, o = e.orig;
  const ls = cleanLines(e);
  const payload = { invoiceId: e.id };
  const same = JSON.stringify(ls.map(l => [l.description, l.qty, l.unitPrice])) === JSON.stringify(o.lines.map(l => [String(l.description).trim(), l.qty, Math.round(l.unitPrice * 100) / 100]));
  if (!same) payload.items = ls.map(l => Object.assign({ description: l.description, qty: l.qty, unitPrice: l.unitPrice }, l.vatRate == null ? {} : { vatRate: l.vatRate }));
  if ((e.notes || '').trim() !== (o.notes || '').trim()) payload.notes = (e.notes || '').trim();
  if (e.issued !== o.issued) payload.issuedAt = e.issued ? new Date(e.issued + 'T00:00:00.000Z').toISOString() : null;
  if (e.due !== o.due) payload.dueAt = e.due ? new Date(e.due + 'T00:00:00.000Z').toISOString() : null;
  const btn = $('[data-act="efire"]'); if (btn) { btn.disabled = true; btn.textContent = 'Saving\u2026'; }
  try {
    const g0 = await q('invoices.get', { invoiceId: e.id });
    if (g0.status !== 'draft') throw new Error('It has been issued in the meantime, so it can no longer be edited.');
    await mut('invoices.updateDraft', payload, ['issuedAt', 'dueAt']);
    const g = await q('invoices.get', { invoiceId: e.id });
    const problems = [];
    if (payload.items) {
      const got = (g.items || []).map(x => [String(x.description).trim(), Number(x.qty), Number(x.unitPrice)]), want = ls.map(l => [l.description, l.qty, l.unitPrice]);
      if (JSON.stringify(got) !== JSON.stringify(want)) problems.push('the lines the portal kept are not exactly what was sent');
    }
    if ('notes' in payload && (g.notes || '') !== payload.notes) problems.push('the note was not kept');
    if ('dueAt' in payload && String(g.dueAt || '').slice(0, 10) !== (e.due || '')) problems.push('the due date was not kept');
    if ('issuedAt' in payload && String(g.issuedAt || '').slice(0, 10) !== (e.issued || '')) problems.push('the issue date was not kept');
    delete S.det[e.id];
    closeSheet();
    await loadAll(true);
    toast(problems.length ? 'Saved, but check it: ' + problems.join('; ') + '.' : e.no + ' saved. New total ' + money(g.total) + '.');
  } catch (err) {
    S.edit.step = 'form'; S.edit.err = 'Not saved: ' + niceError(err); renderEdit();
  }
}

/* ---------- make drafts from finished jobs ---------- */
function openRaise(ids) {
  const jobs = ids.map(id => S.jobs.find(j => j.id === id)).filter(j => j && !j.hold);
  if (!jobs.length) return;
  S.raise = { jobs, ack: false, running: false, res: {}, done: false };
  renderRaise();
}
function renderRaise() {
  const r = S.raise; if (!r) return;
  const sum = r.jobs.reduce((a, j) => a + Number(j.price), 0);
  let body, foot;
  if (!r.running && !r.done) {
    body = '<div class="dd-big">Make ' + plural(r.jobs.length, 'draft invoice') + ' for ' + money(sum) + ' of work (before VAT)?</div><div class="dd-note">Only drafts are made. Nothing is emailed and the clients do not see them. They appear under "Drafts to send".</div>' +
      r.jobs.map(j => '<div class="dd-sub" style="padding:3px 0;border-bottom:1px solid var(--border)"><b>' + esc(j.jobNo) + '</b> \u00b7 ' + esc(j.contactName || '') + ' \u00b7 ' + esc(j.title || '') + ' \u00b7 ' + money(j.price) + '</div>').join('') +
      '<div class="dd-tick"><input type="checkbox" id="dd-rack"' + (r.ack ? ' checked' : '') + '><label for="dd-rack">Yes, make these drafts.</label></div>';
    foot = '<span class="sp"></span><button type="button" class="dd-b" data-act="close">Cancel</button><button type="button" class="dd-b red" data-act="rgo"' + (r.ack ? '' : ' disabled') + '>Make ' + plural(r.jobs.length, 'draft') + '</button>';
  } else {
    const n = Object.keys(r.res).length, ok = Object.values(r.res).filter(x => x.ok).length;
    body = '<div class="dd-big">' + (r.done ? 'Done: ' + ok + ' of ' + r.jobs.length + ' made.' : 'Working: ' + n + ' of ' + r.jobs.length + '\u2026') + '</div><div class="dd-prog"><i style="width:' + Math.round(n / r.jobs.length * 100) + '%"></i></div>' +
      r.jobs.map(j => { const x = r.res[j.id]; return '<div class="dd-r"><div class="dd-rh"><b>' + esc(j.jobNo) + '</b><span>' + esc(j.contactName || '') + '</span></div><div class="dd-res ' + (x ? (x.ok ? 'ok' : 'bad') : 'wait') + '">' + (x ? esc(x.t) : 'Waiting') + '</div></div>'; }).join('');
    foot = '<span class="sp"></span>' + (r.done ? '<button type="button" class="dd-b red" data-act="close">Close</button>' : '');
  }
  openSheet('<div class="dd-bh"><div class="t"><b>Make draft invoices</b><small>From finished jobs</small></div>' + (r.running ? '' : '<button type="button" class="dd-x" data-act="close" aria-label="Close">\u00d7</button>') + '</div><div class="dd-bb">' + body + '</div><div class="dd-bf">' + foot + '</div>');
}
async function runRaise() {
  const r = S.raise; if (!r || r.running) return;
  r.running = true; renderRaise();
  for (const j of r.jobs) {
    try {
      const inv = await trpcMutate('invoices.raiseFromJob', { jobId: j.id });
      r.res[j.id] = { ok: true, t: 'Draft ' + (inv && inv.invoiceNo ? inv.invoiceNo : '') + ' made' + (inv && inv.total != null ? ' (' + money(inv.total) + ')' : '') + '.' };
    } catch (e) { r.res[j.id] = { ok: false, t: 'Not made: ' + niceError(e) }; }
    renderRaise(); await sleep(200);
  }
  r.running = false; r.done = true; renderRaise();
  S.jsel.clear();
  loadAll(true);
}

/* ---------- PDF uploads ---------- */
const UP_MAX = 20 * 1024 * 1024;
let up = null;
const upBusy = () => !!(up && up.files.some(f => f.state === 'up'));
function fmtSize(n) { if (!n) return '0 KB'; return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
// Looks at the file itself, not only its name: a real PDF starts with "%PDF-".
async function checkFile(file, max) {
  const lim = max || UP_MAX;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return 'This is not a PDF file (' + (file.name.split('.').pop() || 'no ending') + '). Only PDFs can be attached.';
  if (!file.size) return 'This file is empty (0 KB).';
  if (file.size > lim) return 'This file is ' + fmtSize(file.size) + '. The limit is ' + fmtSize(lim) + '. Make the PDF smaller and try again.';
  try {
    const head = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    if (String.fromCharCode.apply(null, head) !== '%PDF-') return 'The file is called .pdf but is not really a PDF (it is damaged or another kind of file).';
  } catch (e) { return 'This file could not be read. Pick it again.'; }
  return '';
}
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => { const s = String(fr.result); resolve(s.slice(s.indexOf(',') + 1)); };
    fr.onerror = () => reject(new Error('The file could not be read.'));
    fr.readAsDataURL(file);
  });
}
// Same call as before (a tRPC post), sent through XMLHttpRequest so the bytes sent can be shown as progress.
function postWithProgress(proc, input, onProg) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', TRPC + '/' + proc); x.withCredentials = true; x.timeout = 180000;
    x.setRequestHeader('Content-Type', 'application/json');
    x.upload.onprogress = e => { if (e.lengthComputable && onProg) onProg(e.loaded / e.total); };
    x.onload = () => {
      let j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* not JSON */ }
      if (x.status >= 200 && x.status < 300) { try { try { _allJobsCache.dirty = true; } catch (e2) { /* hint only */ } return resolve(extractData(j)); } catch (e) { return reject(e); } }
      const row = Array.isArray(j) ? j[0] : j, msg = row && row.error && ((row.error.json && row.error.json.message) || row.error.message);
      const err = new Error(msg || 'HTTP ' + x.status); err.status = x.status; reject(err);
    };
    x.onerror = () => { const e = new Error('No connection to the portal.'); e.status = 0; reject(e); };
    x.ontimeout = () => { const e = new Error('The portal took too long to answer.'); e.status = 0; reject(e); };
    x.send(JSON.stringify({ json: input }));
  });
}
function upError(e) {
  const st = e && e.status, m = String((e && e.message) || '');
  if (st === 401) return 'You are signed out. Sign in again, then press Try again.';
  if (st === 413) return 'The portal says this file is too big.';
  if (st === 0) return m + ' Check the signal, then press Try again.';
  if (st === 403) return 'Your login is not allowed to attach PDFs.';
  return m || 'The upload failed.';
}
function ensureUp() {
  if ($('#dd-up')) return;
  const sh = document.createElement('div'); sh.id = 'dd-up'; sh.innerHTML = '<div class="dd-bk"></div><div class="dd-box" role="dialog" aria-modal="true"></div>';
  document.body.appendChild(sh);
  $('.dd-bk', sh).onclick = () => { if (!upBusy()) closeUpload(); };
  sh.addEventListener('click', onUpClick);
  sh.addEventListener('change', e => { if (e.target.id === 'dd-up-file') { addFiles(Array.from(e.target.files || [])); e.target.value = ''; } });
  ['dragenter', 'dragover'].forEach(t => sh.addEventListener(t, e => { if (e.target.closest('.dd-drop')) { e.preventDefault(); e.target.closest('.dd-drop').classList.add('over'); } }));
  ['dragleave', 'drop'].forEach(t => sh.addEventListener(t, e => { const z = e.target.closest('.dd-drop'); if (z) { e.preventDefault(); z.classList.remove('over'); } if (t === 'drop' && z) addFiles(Array.from(e.dataTransfer.files || [])); }));
}
// opts: { title, subtitle, multiple, replace, upload(file, base64, onProgress) -> Promise, onFinish(allOk) }
function openUpload(opts) {
  ensureUp();
  up = { opts, files: [], note: '' };
  renderUp();
  $('#dd-up').classList.add('on');
}
function closeUpload() {
  if (!up) return;
  const fin = up.opts.onFinish, any = up.files.some(f => f.state === 'done');
  $('#dd-up').classList.remove('on'); $('#dd-up .dd-box').innerHTML = '';
  up.files.forEach(f => { if (f.url) URL.revokeObjectURL(f.url); });
  up = null;
  if (fin && any) { try { fin(true); } catch (e) { /* the caller's own refresh */ } }
}
async function addFiles(list) {
  if (!up || !list.length) return;
  const multi = !!up.opts.multiple;
  up.note = '';
  if (!multi && list.length > 1) up.note = 'Only one PDF can be attached here. Using "' + list[0].name + '" and ignoring ' + (list.length - 1) + ' other' + (list.length > 2 ? 's' : '') + '.';
  const take = multi ? list : list.slice(0, 1);
  if (!multi) { up.files.forEach(f => { if (f.url) URL.revokeObjectURL(f.url); }); up.files = []; }
  for (const file of take) {
    if (up.files.some(f => f.file.name === file.name && f.file.size === file.size)) { up.note = '"' + file.name + '" is already in the list.'; continue; }
    const problem = await checkFile(file, up.opts.maxBytes);
    up.files.push({ file, state: problem ? 'bad' : 'ready', err: problem, pct: 0, url: null });
  }
  renderUp();
}
function renderUp() {
  if (!up) return;
  const o = up.opts, ready = up.files.filter(f => f.state === 'ready' || f.state === 'fail'), busy = upBusy(), done = up.files.filter(f => f.state === 'done').length;
  const list = up.files.map((f, k) => {
    const st = { ready: ['Ready', ''], up: ['Uploading ' + Math.round(f.pct * 100) + '%', 'blu'], done: ['Attached', 'grn'], fail: ['Failed', 'red'], bad: ['Cannot use', 'red'] }[f.state];
    return '<div class="dd-file"><span class="nm">' + esc(f.file.name) + ' <small>' + fmtSize(f.file.size) + '</small></span><span class="dd-pill ' + st[1] + '">' + st[0] + '</span>' +
      (f.state !== 'bad' ? '<button type="button" class="dd-b sm" data-act="upview" data-k="' + k + '">Preview</button>' : '') +
      (f.state === 'fail' ? '<button type="button" class="dd-b sm red" data-act="upretry" data-k="' + k + '">Try again</button>' : '') +
      (f.state !== 'up' && f.state !== 'done' ? '<button type="button" class="dd-b sm" data-act="upremove" data-k="' + k + '" aria-label="Remove">\u00d7</button>' : '') +
      (f.state === 'up' ? '<div class="dd-prog" style="flex:1 0 100%"><i style="width:' + Math.round(f.pct * 100) + '%"></i></div>' : '') +
      (f.err ? '<div class="dd-fl red" style="flex:1 0 100%">' + esc(f.err) + '</div>' : '') + '</div>';
  }).join('');
  $('#dd-up .dd-box').innerHTML = '<div class="dd-bh"><div class="t"><b>' + esc(o.title || 'Attach a PDF') + '</b><small>' + esc(o.subtitle || '') + '</small></div>' + (busy ? '' : '<button type="button" class="dd-x" data-act="upclose" aria-label="Close">\u00d7</button>') + '</div>' +
    '<div class="dd-bb">' + (o.replace ? '<div class="dd-warn">This certificate already has a PDF. Attaching a new one replaces it.</div>' : '') +
    '<div class="dd-drop" data-act="uppick" tabindex="0" role="button">' + (o.multiple ? 'Drop PDFs here, or <b>choose files</b>' : 'Drop the PDF here, or <b>choose a file</b>') + '<br><small>PDF only, up to ' + fmtSize(o.maxBytes || UP_MAX) + '</small></div>' +
    '<input type="file" id="dd-up-file" accept="application/pdf,.pdf" style="display:none"' + (o.multiple ? ' multiple' : '') + '>' +
    (up.note ? '<div class="dd-fl org" style="margin-top:6px">' + esc(up.note) + '</div>' : '') + list + '</div>' +
    '<div class="dd-bf"><span class="sp">' + (done ? done + ' attached' : up.files.length ? plural(up.files.filter(f => f.state === 'ready' || f.state === 'fail').length, 'file') + ' ready' : '') + '</span>' +
    (busy ? '' : '<button type="button" class="dd-b" data-act="upclose">' + (done ? 'Close' : 'Cancel') + '</button>') +
    '<button type="button" class="dd-b red" data-act="upgo"' + (ready.length && !busy ? '' : ' disabled') + '>' + (busy ? 'Uploading\u2026' : o.replace ? 'Replace the PDF' : o.multiple ? 'Upload ' + (ready.length || '') + ' file' + (ready.length === 1 ? '' : 's') : 'Attach the PDF') + '</button></div>';
}
function onUpClick(e) {
  const t = e.target.closest('[data-act]'); if (!t || !up) return;
  const act = t.dataset.act, k = Number(t.dataset.k);
  if (act === 'upclose') return closeUpload();
  if (act === 'uppick') return $('#dd-up-file').click();
  if (act === 'upremove') { const f = up.files[k]; if (f && f.url) URL.revokeObjectURL(f.url); up.files.splice(k, 1); renderUp(); return; }
  if (act === 'upview') { const f = up.files[k]; if (!f) return; if (!f.url) f.url = URL.createObjectURL(f.file); showPdf(f.file.name, fmtSize(f.file.size) + ' - check this is the right one', f.url); return; }
  if (act === 'upretry') { const f = up.files[k]; if (f) { f.state = 'ready'; f.err = ''; } return uploadAll(); }
  if (act === 'upgo') return uploadAll();
}
async function uploadAll() {
  if (!up || upBusy()) return;
  const todo = up.files.filter(f => f.state === 'ready' || f.state === 'fail');
  let next = 0;
  const lane = async () => {
    while (up && next < todo.length) {
      const f = todo[next++];
      f.state = 'up'; f.pct = 0; f.err = ''; renderUp();
      let tries = 0;
      for (;;) {
        try {
          const b64 = await fileToBase64(f.file);
          await up.opts.upload(f.file, b64, p => { f.pct = p; const bar = $$('#dd-up .dd-file')[up.files.indexOf(f)]; if (bar) { const i = $('.dd-prog i', bar); if (i) i.style.width = Math.round(p * 100) + '%'; const pl = $('.dd-pill', bar); if (pl) pl.textContent = 'Uploading ' + Math.round(p * 100) + '%'; } });
          f.state = 'done'; f.pct = 1; f.err = ''; break;
        } catch (e) {
          tries++;
          const flaky = e && (e.status === 0 || e.status === 502 || e.status === 503 || e.status === 504);
          if (flaky && tries < 2) { await sleep(1500); continue; }
          f.state = 'fail'; f.err = upError(e); break;
        }
      }
      if (up) renderUp();
    }
  };
  await Promise.all([lane(), lane()].slice(0, up.opts.multiple ? 2 : 1));
  if (up) { renderUp(); if (up.files.length && up.files.every(f => f.state === 'done') && !up.opts.multiple) setTimeout(() => { if (up && up.files.every(f => f.state === 'done')) closeUpload(); }, 900); }
}
// The one upload the diary has today: attach a PDF to a certificate. Same signature as before, so both places that use it keep working.
function attachCertPdf(certId, certLabel, onDone) {
  // the button just pressed says "Replace PDF" when the certificate already has one
  const ae = document.activeElement, replacing = !!(ae && /Replace PDF/i.test(ae.textContent || ''));
  openUpload({
    title: 'Attach a PDF to ' + (certLabel || 'the certificate'), subtitle: 'The PDF is the document the client receives.', multiple: false,
    replace: replacing,
    upload: (file, b64, prog) => postWithProgress('certs.attachPdf', { id: certId, dataBase64: b64, filename: file.name }, prog),
    onFinish: () => {
      try { _certsData = null; } catch (e) { /* certificate list reloads itself next time */ }
      try { setStatus('PDF attached to ' + (certLabel || certId) + ' \u2713'); } catch (e) { /* status bar only */ }
      if (onDone) onDone();
    },
  });
}
window.__gbUpload = { open: openUpload, check: checkFile, post: postWithProgress, max: UP_MAX };

/* ---------- opening the page ---------- */
async function openDrafts() {
  ensureDom();
  showView('drafts');
  if (!S.loaded) await loadAll(false);
  else { paint(); if (Date.now() - (S.at || 0) > 60000) loadAll(false); }
  S.at = Date.now();
}
function install() {
  ensureDom();
  const orig = window.switchView;
  if (typeof orig === 'function' && !orig._drafts) {
    const wrapped = async function (name) { if (name === 'drafts') return openDrafts(); return orig.apply(this, arguments); };
    wrapped._drafts = true; window.switchView = wrapped;
  }
  const r0 = window._renderInvoicePage;
  if (typeof r0 === 'function' && !r0._drafts) {
    const r1 = function () { const out = r0.apply(this, arguments); try { syncBanner(); } catch (e) { /* banner is optional */ } return out; };
    r1._drafts = true; window._renderInvoicePage = r1;
  }
  const pa = window._attachCertPdf;
  if (typeof pa === 'function' && !pa.__owner) {
    attachCertPdf.__owner = 'drafts-desk';
    window._attachCertPdf = attachCertPdf;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && $('#view-drafts.active') && !S.send && !S.edit && Date.now() - (S.at || 0) > 120000) { S.at = Date.now(); loadAll(false); } });
}
window.__draftsDesk.state = S; window.__draftsDesk.open = openDrafts; window.__draftsDesk.flagsOf = flagsOf; window.__draftsDesk.classify = classify; window.__draftsDesk.load = loadAll;
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install); else install();
})();
