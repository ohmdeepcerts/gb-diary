/* GB Diary - Certificates page, richer version.
 *
 * Turns the Certificates screen into a working desk: overview tiles and charts, a renewal radar (who needs a new certificate, with a
 * one-tap WhatsApp / email / phone reminder that the person presses Send on), drafts and waiting-for-certificate lists, Cards / Rows /
 * original Table layouts, grouping by client / address / type / month, a better search, saved views, CSV export and a phone layout.
 *
 * Nothing is ever sent by this page by itself: WhatsApp and the mail app open with the message typed in and a person presses Send.
 * The only things written to the portal are the ones the old page already wrote (issue, email, release, PDF upload), each behind a
 * confirmation. Hidden items and saved views are kept on this device only; reminder marks are written as a note on the job, so every device shows them.
 *
 * It builds on the old page instead of replacing it: the old filters, tabs, table, detail pop-up, Release all and Upload PDF stay, and
 * this file wraps a few of their functions. index.html loads it last.
 */
(() => {
'use strict';
if (window.__certsPlus) return;
window.__certsPlus = { ver: '20261224a' };

/* ---------- small helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400000;
const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const pad = n => String(n).padStart(2, '0');
const MQ = window.matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)');
const isPhone = () => MQ.matches;
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const parseISO = s => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : NaN; };
const daysTo = iso => { const t = parseISO(iso); return isNaN(t) ? null : Math.round((t - today0()) / DAY); };
const fmtD = iso => { const t = parseISO(iso); return isNaN(t) ? '-' : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const fmtDS = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const monthKey = iso => String(iso || '').slice(0, 7);
const monthLbl = k => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
const plural = (n, w, ws) => n + ' ' + (n === 1 ? w : (ws || w + 's'));
const cap = s => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);
function ago(t) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 2) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return plural(h, 'hour') + ' ago';
  const d = Math.round((today0() - new Date(t).setHours(0, 0, 0, 0)) / DAY);
  return d <= 1 ? 'yesterday' : d + ' days ago';
}
function ukPhoneClean(p) {
  let s = String(p || '').replace(/[\s\-().]/g, '');
  if (s.indexOf('00') === 0) s = s.slice(2);
  if (s.charAt(0) === '+') s = s.slice(1);
  if (s.indexOf('440') === 0) s = '44' + s.slice(3);
  if (s.charAt(0) === '0') s = '44' + s.slice(1);
  else if (/^[1-35789]\d{9}$/.test(s)) s = '44' + s;   // a UK number saved without its leading 0 (a mobile like 7xxxxxxxxx is common in the real data)
  return /^\d{9,15}$/.test(s) ? s : '';
}
// a phone field sometimes holds a name or two numbers: use the first real number found
function ukPhone(p) {
  const a = ukPhoneClean(p); if (a) return a;
  const m = String(p || '').match(/\+?\d[\d\s().-]{7,}\d/g) || [];
  for (const x of m) { const r = ukPhoneClean(x); if (r) return r; }
  return '';
}
const plain = t => String(t).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

/* ---------- certificate types ---------- */
const TYPES = {
  eicr: ['EICR', '#2563eb'], gas_safety_cp12: ['Gas (CP12)', '#d97706'], fire_alarm: ['Fire alarm', '#e11d48'], emergency_lighting: ['Emergency lighting', '#16a34a'],
  d_eic: ['D.EIC', '#7c3aed'], pat: ['PAT', '#0891b2'], domestic_smoke_alarm: ['Smoke alarm', '#db2777'], epc: ['EPC', '#65a30d'],
  fire_risk_assessment: ['Fire risk', '#ea580c'], eic: ['EIC', '#4f46e5'], minor_works: ['Minor works', '#0d9488'], documents: ['Documents', '#64748b'], fire_extinguisher: ['Extinguisher', '#b91c1c'],
};
const tShort = (id, name) => (TYPES[id] && TYPES[id][0]) || name || id || 'Certificate';
const tCol = id => (TYPES[id] && TYPES[id][1]) || '#64748b';
const tOf = c => ({ id: c.cert_type_id, short: tShort(c.cert_type_id, c.cert_type_name), col: tCol(c.cert_type_id), name: c.cert_type_name || c.cert_type_id || 'Certificate' });

/* ---------- state kept on this device ---------- */
const PK = 'gb_certs_plus', XK = 'gb_certs_x', SK = 'gb_certs_state', RK = 'gb_certs_reminded', HK = 'gb_certs_hidden', VK = 'gb_certs_views';
const P = Object.assign({ layout: 'cards', win: 60, overview: true, group: {}, hideReminded: false, showHidden: false }, jget(PK, {}));
const X0 = { status: '', dmin: null, dmax: null, noexp: false, month: '', rel: '', flag: '' };
const X = Object.assign({}, X0, jget(XK, {}));
const savePrefs = () => { jset(PK, P); jset(XK, X); jset(SK, { tab: _certsTab, type: _certsTypeFilter, client: _certsClientFilter, sort: _certsSort, df: _certsDateFrom, dt: _certsDateTo }); };
const S = { lim: 60, sig: '', loadedAt: 0, relOK: false, busy: false, relFail: new Set(), lastTab: '' };
const groupMode = () => P.group[_certsTab] || (_certsTab === 'expiring' ? 'client' : 'none');

/* ---------- reminders (shared through job notes) and hidden items (this device only) ---------- */
const reminded = () => jget(RK, {});
const markReminded = (ids, how) => { const r = reminded(), t = Date.now(); ids.forEach(id => { r[id] = { t, how }; }); Object.keys(r).forEach(k => { if (t - r[k].t > 400 * DAY) delete r[k]; }); jset(RK, r); };
const remOf = id => reminded()[id] || null;

/* ---------- reminders shared with every device ----------
   A reminder writes ONE note on each job involved, the same way the Chase desk does ("Certificate reminder - CERT-NO TYPE exp 12/03/2027; ... - via WhatsApp - who - when").
   The note is kept on this device until the portal has it. Every device then reads those notes back, so "Reminded 2 days ago by WhatsApp" shows everywhere. */
const NQ = 'gb_certs_noteq', NSYNC = 'gb_certs_notesync';
const nowStr = () => new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const whoAmI = () => { try { return (typeof user !== 'undefined' && user && (user.name || user.email)) || 'Staff'; } catch { return 'Staff'; } };
const dmyOf = iso => { const t = parseISO(iso); return isNaN(t) ? '' : new Date(t).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }); };
function queueReminderNotes(certs, how) {
  const byJob = new Map();
  certs.forEach(c => { const jid = c.job_id || (c.job && c.job.id); if (!jid || !c.cert_no) return; if (!byJob.has(jid)) byJob.set(jid, []); byJob.get(jid).push(c); });
  if (!byJob.size) return 0;
  const q = jget(NQ, []), who = whoAmI(), when = nowStr(), via = how === 'email' ? 'email' : how === 'WhatsApp' ? 'WhatsApp' : how === 'called' ? 'phone' : 'another way';
  byJob.forEach((list, jid) => {
    const items = list.map(c => c.cert_no + ' ' + tShort(c.cert_type_id, c.cert_type_name) + (c.expiry_date && !c.no_expiry ? ' exp ' + dmyOf(c.expiry_date) : '')).join('; ');
    q.push({ k: jid + '|' + Date.now() + '|' + Math.random().toString(36).slice(2, 6), jobId: jid, text: '\ud83d\udcdc Certificate reminder \u2014 ' + items + ' \u2014 via ' + via + ' \u2014 ' + who + ' \u2014 ' + when, tries: 0 });
  });
  jset(NQ, q); flushReminderNotes(); return byJob.size;
}
let nFlushing = false;
async function flushReminderNotes() {
  if (nFlushing) return; nFlushing = true;
  try {
    for (const n of jget(NQ, [])) {
      try { await trpcMutate('jobs.addNote', { id: n.jobId, text: n.text }); jset(NQ, jget(NQ, []).filter(x => x.k !== n.k)); }
      catch (e) { if (/HTTP 401/.test(String(e && e.message))) break; n.tries = (n.tries || 0) + 1; jset(NQ, jget(NQ, []).map(x => x.k === n.k ? n : x).filter(x => x.tries < 6)); }
    }
  } finally { nFlushing = false; }
}
let nSyncing = false, nLast = 0;
async function syncReminded() {
  if (nSyncing || Date.now() - nLast < 90000 || !_certsData || !_certsData.length) return;
  nSyncing = true; nLast = Date.now();
  try {
    const since = jget(NSYNC, ''), from = new Date(since ? Date.parse(since) - 86400000 : Date.now() - 60 * DAY).toISOString().slice(0, 10);
    const byNo = new Map(); _certsData.forEach(c => { if (c.cert_no) byNo.set(String(c.cert_no).toLowerCase(), c.id); });
    const r0 = reminded(); let changed = false;
    for (let page = 1; page <= 8; page++) {
      const r = await trpcQuery('audit.list', { action: 'job.add_note', from, pageSize: 200, page });
      ((r && r.rows) || []).forEach(row => {
        const tx = String((row.after && row.after.text) || ''), m = /Certificate reminder\s*\u2014\s*(.+?)\s*\u2014\s*via\s+(.+?)\s*\u2014/.exec(tx); if (!m) return;
        const t = Date.parse(row.createdAt), v = m[2].trim(), how = /^phone$/i.test(v) ? 'phone' : /another way/i.test(v) ? 'other' : v;
        m[1].split(/;\s*/).forEach(p => { const k = /^(\S+)/.exec(p), id = k && byNo.get(k[1].toLowerCase()); if (id && t && (!r0[id] || r0[id].t < t)) { r0[id] = { t, how, by: row.actorLabel || '' }; changed = true; } });
      });
      if (!r || !r.hasMore) break;
    }
    if (changed) { jset(RK, r0); if (typeof view !== 'undefined' && view === 'certs') renderSoon(); }
    jset(NSYNC, new Date().toISOString());
  } catch (e) { nLast = Date.now() + 10 * 60000; /* try again in a while */ }
  finally { nSyncing = false; }
}
const hiddenSet = () => jget(HK, {});
const isHidden = id => !!hiddenSet()[id];

/* ---------- what is derived from the loaded certificates ---------- */
const M = new Map();                 // cert id -> { days, key, latest, hay }
let dSrc = null, dLen = -1, dDay = 0;
const data = () => _certsData || [];
function derive() {
  const d = data(), day = today0();
  if (dSrc === d && dLen === d.length && dDay === day) return;
  dSrc = d; dLen = d.length; dDay = day; M.clear();
  const best = new Map();
  d.forEach(c => {
    const key = ((c.property && (c.property.id || c.property.address)) || 'none') + '|' + c.cert_type_id;
    const days = (c.status === 'issued' && !c.no_expiry && c.expiry_date) ? daysTo(c.expiry_date) : null;
    M.set(c.id, { days, key, latest: false, hay: null });
    if (c.status === 'issued') {
      const b = best.get(key);
      if (!b || (c.issue_date || '') > (b.issue_date || '') || ((c.issue_date || '') === (b.issue_date || '') && (c.expiry_date || '') > (b.expiry_date || ''))) best.set(key, c);
    }
  });
  best.forEach(c => { M.get(c.id).latest = true; });
}
const info = c => { derive(); return M.get(c.id) || { days: null, key: '', latest: false, hay: null }; };
const byIdMap = () => { const m = new Map(); data().forEach(c => m.set(c.id, c)); return m; };
const addrOf = c => c.property ? [c.property.address, c.property.postcode].filter(Boolean).join(', ') : '';
const contactOf = c => c.contact || {};

// how a certificate is doing, for the little coloured label
function lifeOf(c) {
  const inf = info(c);
  if (c.status === 'draft') return { k: 'draft', t: 'Draft' };
  if (c.status === 'superseded') return { k: 'old', t: 'Replaced' };
  if (c.status !== 'issued') return { k: 'old', t: cap(c.status) };
  if (c.no_expiry || !c.expiry_date) return { k: 'none', t: 'No expiry' };
  const d = inf.days;
  if (d == null) return { k: 'none', t: 'No expiry' };
  if (!inf.latest && d <= 90) return { k: 'old', t: 'Renewed' };
  if (d < 0) return { k: 'bad', t: d === -1 ? 'Expired yesterday' : 'Expired ' + (-d) + ' days ago' };
  if (d === 0) return { k: 'bad', t: 'Expires today' };
  if (d <= 30) return { k: 'hot', t: 'Due in ' + plural(d, 'day') };
  if (d <= 60) return { k: 'warm', t: 'Due in ' + d + ' days' };
  if (d <= 90) return { k: 'cool', t: 'Due in ' + d + ' days' };
  return { k: 'ok', t: 'Valid' };
}
const LIFE_COL = { bad: '#e11d48', hot: '#ea580c', warm: '#d97706', cool: '#2563eb', ok: '#16a34a', draft: '#7c3aed', none: '#64748b', old: '#94a3b8' };
const inWindow = (c, win) => { const i = info(c); return c.status === 'issued' && i.latest && i.days != null && i.days <= win; };

/* ---------- my own extra filters ---------- */
function passX(c) {
  const inf = info(c), d = inf.days;
  if (X.status && c.status !== X.status) return false;
  if (X.noexp && !(c.status === 'issued' && (c.no_expiry || !c.expiry_date))) return false;
  if (X.dmin != null || X.dmax != null) {
    if (!inf.latest || d == null) return false;
    if (X.dmin != null && d < X.dmin) return false;
    if (X.dmax != null && d > X.dmax) return false;
  }
  if (X.month) {
    if (!inf.latest || !c.expiry_date || d == null) return false;
    if (X.month === 'expired') { if (d >= 0) return false; } else if (monthKey(c.expiry_date) !== X.month || d < 0) return false;
  }
  if (X.rel) { if (c.status !== 'issued' || _certReleaseCache[c.id] !== X.rel) return false; }
  if (X.flag === 'problems' && !(c.status === 'issued' && (!c.has_pdf || (c.integrity_issues && c.integrity_issues.length)))) return false;
  if (X.flag === 'nopdf' && !(c.status === 'issued' && !c.has_pdf)) return false;
  if (X.flag === 'issues' && !(c.integrity_issues && c.integrity_issues.length)) return false;
  if (X.flag === 'noemail' && contactOf(c).email) return false;
  return true;
}
const xActive = () => !!(X.status || X.noexp || X.dmin != null || X.dmax != null || X.month || X.rel || X.flag);
function xChips() {
  const out = [];
  if (X.status) out.push(['status', X.status === 'draft' ? 'Drafts only' : X.status === 'issued' ? 'Issued only' : 'Replaced only']);
  if (X.noexp) out.push(['noexp', 'No expiry date']);
  if (X.dmin != null || X.dmax != null) out.push(['dd', X.dmax != null && X.dmax < 0 ? 'Expired' : X.dmin == null ? 'Expired or due within ' + X.dmax + ' days' : 'Due in ' + X.dmin + ' to ' + X.dmax + ' days']);
  if (X.month) out.push(['month', X.month === 'expired' ? 'Expired' : 'Expiring ' + monthLbl(X.month)]);
  if (X.rel) out.push(['rel', 'Release: ' + ({ held: 'held back', automatic: 'payment rule', released: 'released' }[X.rel])]);
  if (X.flag) out.push(['flag', { problems: 'No PDF or issues', nopdf: 'No PDF', issues: 'Has integrity issues', noemail: 'Client has no email' }[X.flag]]);
  return out;
}
const clearX = () => { Object.assign(X, X0); };

// search: words in any order; every word has to be found. Postcodes with or without the space, job numbers as #2648 / JOB-2648 / 2648.
function hayOf(c) {
  const inf = info(c);
  if (inf.hay == null) {
    const ct = contactOf(c), p = c.property || {}, j = c.job || {};
    const jn = String(j.job_no || '');
    inf.hay = [c.cert_no, c.cert_type_name, c.cert_type_id, tShort(c.cert_type_id), p.address, p.postcode, String(p.postcode || '').replace(/\s+/g, ''), ct.name, ct.email,
      String(ct.phone || '').replace(/[^\d]/g, ''), ukPhone(ct.phone), jn, jn.replace(/\D/g, ''), c.engineer_name, c.status, c.outcome].filter(Boolean).join(' ').toLowerCase();
  }
  return inf.hay;
}
function matchesQ(c, q) {
  const h = hayOf(c);
  return q.split(/\s+/).filter(Boolean).every(w => {
    w = w.replace(/^#/, '');
    if (!w) return true;
    return w.length <= 2 ? (' ' + h).indexOf(' ' + w) >= 0 : h.indexOf(w) >= 0;
  });
}

/* ---------- wrapping the old page's functions ---------- */
const O = {};
['_certIsExpiring', '_expiryStyle', '_certStatusBadge', '_filterCerts', '_renderCerts', '_updateCertTabCounts', '_loadCerts', '_loadWaitingCertJobs', '_loadReleaseBatch', 'openCerts', '_openCertDetail', 'getEmailSent'].forEach(n => { O[n] = window[n]; });
const certsReady = () => typeof O._renderCerts === 'function' && typeof O._filterCerts === 'function' && Array.isArray(CERT_TABS);

// an issued certificate that is out of date or due within 60 days (the old code looked for a bucket name the portal no longer sends)
function installFixes() {
  window._certIsExpiring = c => c.status === 'issued' && inWindow(c, 60);
  window._expiryStyle = c => { const l = lifeOf(c); return l.k === 'bad' ? 'color:#ef4444;font-weight:700' : (l.k === 'hot' || l.k === 'warm') ? 'color:#f59e0b;font-weight:700' : ''; };
  window._certStatusBadge = c => {
    const iss = [];
    const bd = (bg, col, t) => '<span style="background:' + bg + ';color:' + col + ';border-radius:4px;padding:1px 6px;font-size:10px;font-weight:700">' + t + '</span>';
    if (c.status !== 'issued') iss.push(bd('rgba(239,68,68,.15)', '#ef4444', esc(c.status)));
    if (!c.has_pdf) iss.push(bd('rgba(245,158,11,.15)', '#f59e0b', 'No PDF'));
    if (c.locked) iss.push(bd('rgba(239,68,68,.1)', '#ef4444', 'Locked'));
    if (c.integrity_issues && c.integrity_issues.length) iss.push(bd('rgba(245,158,11,.15)', '#f59e0b', plural(c.integrity_issues.length, 'issue')));
    if (!iss.length) { const l = lifeOf(c); return bd('rgba(22,163,74,.12)', LIFE_COL[l.k] || '#16a34a', esc(l.t)); }
    return iss.join(' ');
  };
  // the old "Last sent" lookup asked the diary's own web address instead of the portal, so it never found anything
  window.getEmailSent = async function (certId) {
    if (!certId) return null;
    try {
      const r = await trpcQuery('audit.list', { entityId: certId, pageSize: 50 });
      const sent = ((r && r.rows) || []).find(row => row.action === 'cert.email_sent');
      return sent ? { sent_at: sent.createdAt, to_email: sent.after && sent.after.to } : null;
    } catch { return null; }
  };
}

function installFilter() {
  window._filterCerts = function () {
    derive();
    const q = _certsSearch, tab = _certsTab;
    let list;
    try {
      _certsSearch = '';
      if (tab === 'drafts' || tab === 'expiring') _certsTab = 'all';
      list = O._filterCerts();
    } finally { _certsSearch = q; _certsTab = tab; }
    if (tab === 'drafts') list = list.filter(c => c.status === 'draft');
    else if (tab === 'expiring') list = list.filter(c => inWindow(c, P.win) && (P.showHidden || !isHidden(c.id)) && !(P.hideReminded && remOf(c.id) && Date.now() - remOf(c.id).t < 14 * DAY));
    list = list.filter(passX);
    if (q) list = list.filter(c => matchesQ(c, q));
    const so = _certsSort;
    if (so === 'draft_age') list = list.slice().sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
    else if (so === 'urgent' || (tab === 'expiring' && so === 'newest')) {          // the radar always starts with the most urgent
      const k = c => { const i = info(c); return c.status === 'issued' && i.latest ? i.days : null; };
      list = list.slice().sort((a, b) => { const x = k(a), y = k(b); return (x == null) - (y == null) || (x - y) || 0; });
    }
    return list;
  };
  window._updateCertTabCounts = function () {
    derive();
    const d = data(), counts = {};
    if (_certsData) {
      counts.all = d.length;
      counts.drafts = d.filter(c => c.status === 'draft').length;
      counts.done = d.filter(c => c.status === 'issued' && !_certIsExpiring(c) && !_certHasIssue(c)).length;
      counts.expiring = d.filter(c => inWindow(c, P.win) && (P.showHidden || !isHidden(c.id))).length;
      counts.missing = d.filter(c => _certHasIssue(c)).length;
    }
    if (_waitingCertJobs) counts.waiting = _waitingCertJobs.length;
    Object.keys(counts).forEach(k => { const el = document.getElementById('ctab-cnt-' + k); if (el) el.textContent = counts[k]; });
  };
}

/* ---------- loading: whole list in parallel pages, release states 50 at a time ---------- */
function installLoaders() {
  window._loadCerts = async function (force) {
    if (_certsData && !force) return;
    const stxt = $('#stxt-certs'), body = $('#certs-body');
    if (body && !_certsData) body.innerHTML = '<div class="loading-row"><div class="spinner"></div>Loading certificates\u2026</div>';
    if (stxt) stxt.textContent = 'Loading\u2026';
    try {
      const all = await fetchAllCerts();                           // throws when the paging moved while loading: then the old careful loader runs
      _certsData = all; S.loadedAt = Date.now(); S.relFail.clear();
      if (stxt) stxt.textContent = all.length + ' certificates loaded';
      _updateCertTabCounts(); _renderCerts(); _arAutoRelease(all); syncReminded(); flushReminderNotes();
      loadRelease(all.filter(c => c.status === 'issued').map(c => c.id));
    } catch (e) {
      try { await O._loadCerts(true); S.loadedAt = Date.now(); loadRelease(data().filter(c => c.status === 'issued').map(c => c.id)); } catch (e2) { /* the old loader shows its own error */ }
    }
  };
  // jobs that are waiting for a certificate: from the shared copy of every job (de-duplicated, one parallel load)
  window._loadWaitingCertJobs = async function (force) {
    if (_waitingCertJobs && !force) return;
    try {
      const recs = await loadAllJobsCache(!!force);
      _waitingCertJobs = recs.map(r => r.job).filter(j => j && j.waiting_certificate === true);
      setWcBadge(_waitingCertJobs.length); _updateCertTabCounts();
    } catch (e) { return O._loadWaitingCertJobs(force); }
  };
  window._loadReleaseBatch = async function (ids) { return loadRelease(ids); };
}
let relBusy = null;
async function loadRelease(ids) {
  const cache = _certReleaseCache;
  const todo = Array.from(new Set(ids)).filter(id => cache[id] === undefined && !S.relFail.has(id));
  if (!todo.length) { S.relOK = true; return; }
  if (relBusy) { await relBusy; return loadRelease(ids); }
  relBusy = (async () => {
    const chunks = []; for (let i = 0; i < todo.length; i += 50) chunks.push(todo.slice(i, i + 50));
    for (let i = 0; i < chunks.length; i += 3) {
      await Promise.all(chunks.slice(i, i + 3).map(async ch => {
        try {
          const r = await trpcQuery('certs.releaseStates', { ids: ch });
          ((r && r.states) || []).forEach(s => { if (s && s.cert_id && s.release_state) cache[s.cert_id] = s.release_state; });
        } catch (e) { try { await O._loadReleaseBatch(ch); } catch {} }
        ch.forEach(id => { if (cache[id] === undefined) S.relFail.add(id); document.querySelectorAll('[data-relcertid="' + id + '"]').forEach(el => { if (cache[id] !== undefined) renderReleaseRow(el, cache[id], id); }); });
      }));
    }
    S.relOK = true;
  })();
  try { await relBusy; } finally { relBusy = null; }
  if (view === 'certs') { paintOverview(); if (X.rel) render(); }
}

/* ---------- styles ---------- */
const CSS = `
#view-certs .cp-wrap{padding:12px 16px 24px}
.cp-over{padding:12px 16px 0}
.cp-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px}
.cp-tiles.compact{gap:8px;grid-template-columns:repeat(auto-fit,minmax(104px,1fr))}
.cp-tiles.compact .cp-tile{padding:6px 10px}.cp-tiles.compact .cp-tile b{font-size:19px;display:inline;margin-right:6px}.cp-tiles.compact .cp-tile span{display:inline;font-size:11px}.cp-tiles.compact .cp-tile small{display:none}
#certs-top.cp-fold .cp-row2,#certs-top.cp-fold #cp-bar{display:none}
.cp-tile{position:relative;text-align:left;background:var(--bg2);border:1px solid var(--border);border-left:4px solid var(--tc,var(--border));border-radius:12px;padding:9px 12px;cursor:pointer;color:var(--text);box-shadow:var(--shadow);font:inherit}
.cp-tile:hover{background:var(--bg3)}
.cp-tile.on{outline:2px solid var(--tc,var(--red));outline-offset:-1px}
.cp-tile b{display:block;font-size:24px;line-height:1.15;font-weight:800;color:var(--tc,var(--text))}
.cp-tile span{display:block;font-size:12px;font-weight:700}
.cp-tile small{display:block;font-size:11px;color:var(--text2);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cp-charts{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:10px;margin-top:10px}
.cp-chart{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;box-shadow:var(--shadow);min-width:0}
.cp-chart h4{font-size:12px;font-weight:800;margin-bottom:8px;display:flex;justify-content:space-between;gap:8px}
.cp-chart h4 em{font-style:normal;font-weight:500;color:var(--text2)}
.cp-months{display:flex;align-items:flex-end;gap:5px;height:118px}
.cp-mcol{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;cursor:pointer;min-width:0;border-radius:6px}
.cp-mcol:hover{background:var(--bg3)}
.cp-mbar{width:100%;max-width:40px;border-radius:5px 5px 0 0;background:#2563eb;min-height:2px}
.cp-mcol.exp .cp-mbar{background:#e11d48}.cp-mcol.soon .cp-mbar{background:#ea580c}
.cp-mn{font-size:10.5px;font-weight:700;margin-bottom:2px}
.cp-ml{font-size:10px;color:var(--text2);margin-top:3px;white-space:nowrap}
.cp-mcol.on .cp-ml{color:var(--red);font-weight:800}.cp-mcol.on .cp-mbar{outline:2px solid var(--red)}
.cp-tb{display:grid;grid-template-columns:104px minmax(0,1fr) 34px;align-items:center;gap:8px;margin:5px 0;font-size:12px;cursor:pointer;border-radius:6px;padding:1px 3px}
.cp-tb:hover{background:var(--bg3)}.cp-tb.on{outline:2px solid var(--red)}
.cp-tb i{display:block;height:11px;border-radius:4px;min-width:3px}
.cp-tb b{text-align:right}
.cp-bar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-bottom:8px}
.cp-bar label{font-size:11px;color:var(--text3);display:flex;align-items:center;gap:5px;white-space:nowrap}
.cp-bar select,#cp-psearch{height:30px;padding:0 8px;font-size:12px;border:1px solid var(--border);border-radius:6px;background:var(--bg2);color:var(--text)}
.cp-btn{height:30px;padding:0 11px;font-size:12px;font-weight:600;border-radius:6px;border:1px solid var(--border);background:var(--bg2);color:var(--text);cursor:pointer;white-space:nowrap;font-family:inherit}
.cp-btn:hover{background:var(--bg3)}.cp-btn.on{background:var(--red);border-color:var(--red);color:#fff}
.cp-seg{display:inline-flex;border:1px solid var(--border);border-radius:6px;overflow:hidden}
.cp-seg button{height:28px;padding:0 11px;border:0;background:var(--bg2);color:var(--text2);font-size:12px;font-weight:600;cursor:pointer;font-family:inherit}
.cp-seg button+button{border-left:1px solid var(--border)}.cp-seg button.on{background:var(--red);color:#fff}
.cp-sum{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:2px 0 10px;font-size:12.5px;color:var(--text2)}
.cp-sum b{color:var(--text);font-size:14px}
.cp-chip{display:inline-flex;align-items:center;gap:6px;background:var(--bg3);border:1px solid var(--border);border-radius:999px;padding:3px 6px 3px 10px;font-size:12px;color:var(--text)}
.cp-chip button{border:0;background:var(--bg4);color:var(--text);border-radius:50%;width:18px;height:18px;line-height:16px;font-size:11px;cursor:pointer;padding:0}
.cp-radar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:9px 12px;margin-bottom:10px}
.cp-radar label{font-size:12px;color:var(--text2);display:flex;align-items:center;gap:5px;cursor:pointer}
.cp-note{font-size:12px;color:var(--text2);flex-basis:100%;line-height:1.4}
.cp-note summary{cursor:pointer;font-weight:700;color:var(--text)}
.cp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(318px,1fr));gap:10px}
.cp-card{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:5px;cursor:pointer;box-shadow:var(--shadow);border-top:3px solid var(--tc,var(--border));min-width:0}
.cp-card:hover{background:var(--bg3)}
.cp-card.sel{outline:2px solid #7c3aed;outline-offset:-1px}
.cp-ch{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.cp-type{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.3px;color:#fff;background:var(--tc);border-radius:5px;padding:2px 7px;white-space:nowrap}
.cp-no{font-family:Consolas,monospace;font-size:12px;font-weight:700;color:var(--text2)}
.cp-st{margin-left:auto;font-size:11px;font-weight:800;border-radius:999px;padding:2px 9px;white-space:nowrap;background:var(--bg3);color:var(--lc)}
.cp-st.bad,.cp-st.hot,.cp-st.warm,.cp-st.cool,.cp-st.ok,.cp-st.draft{background:color-mix(in srgb,var(--lc) 14%,transparent)}
.cp-addr{font-size:14px;font-weight:700;line-height:1.25;overflow-wrap:anywhere}
.cp-cl{font-size:12.5px;color:var(--text2);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.cp-link{border:0;background:none;color:var(--text);font:inherit;font-weight:700;padding:0;cursor:pointer;text-decoration:underline;text-decoration-color:var(--border);text-underline-offset:3px;text-align:left}
.cp-link:hover{text-decoration-color:var(--red);color:var(--red)}
.cp-jb{font-family:Consolas,monospace;font-size:11px;color:var(--text3)}
.cp-dt{font-size:12px;color:var(--text2)}
.cp-vb{height:5px;border-radius:3px;background:var(--bg4);overflow:hidden}.cp-vb i{display:block;height:100%;border-radius:3px}
.cp-pills{display:flex;flex-wrap:wrap;gap:5px;align-items:center;min-height:0}
.cp-pill{font-size:10.5px;font-weight:700;border-radius:999px;padding:1px 8px;background:var(--bg3);color:var(--text2);white-space:nowrap}
.cp-pill.red{background:rgba(225,37,27,.14);color:var(--red)}.cp-pill.amb{background:rgba(245,158,11,.18);color:#b45309}.cp-pill.grn{background:rgba(22,163,74,.15);color:#15803d}.cp-pill.blu{background:rgba(37,99,235,.14);color:#2563eb}.cp-pill.pur{background:rgba(124,58,237,.15);color:#7c3aed}
.cp-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px}
.cp-b{border:1px solid var(--border);background:var(--bg3);color:var(--text);border-radius:8px;padding:5px 10px;font-weight:700;font-size:12px;cursor:pointer;text-decoration:none;display:inline-block;font-family:inherit;white-space:nowrap}
.cp-b:hover{background:var(--bg4)}.cp-b.pri{background:var(--red);border-color:var(--red);color:#fff}.cp-b.wa{background:#1ebe5d;border-color:#1ebe5d;color:#fff}.cp-b.blu{border-color:#2563eb;color:#2563eb;background:transparent}.cp-b.sm{padding:3px 8px;font-size:11px}.cp-b[disabled]{opacity:.5;cursor:not-allowed}
.cp-gh{display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:var(--bg3);border:1px solid var(--border);border-radius:10px;padding:7px 11px;margin:12px 0 8px;cursor:pointer}
.cp-gh:first-child{margin-top:0}
.cp-gh h3{font-size:14px;font-weight:800;margin:0}
.cp-gh .sp{flex:1}
.cp-gh .car{font-size:10px;color:var(--text2);transition:transform .15s}.cp-gh.shut .car{transform:rotate(-90deg)}
.cp-more{display:block;margin:14px auto 4px;padding:9px 22px;font-size:13px}
.cp-empty{text-align:center;color:var(--text2);padding:44px 12px}
.cp-empty b{display:block;font-size:15px;color:var(--text);margin-bottom:4px}
.cp-rows{border:1px solid var(--border);border-radius:12px;background:var(--bg2);overflow:hidden;box-shadow:var(--shadow)}
.cp-row,.cp-rh{display:grid;grid-template-columns:var(--cols);gap:10px;align-items:center;padding:8px 12px;border-bottom:1px solid var(--border)}
.cp-rows{--cols:22px 108px minmax(0,2.4fr) 94px 150px 138px 214px 176px}
.cp-rows.nosel{--cols:0px 108px minmax(0,2.4fr) 94px 150px 138px 214px 176px}
.cp-rh{position:sticky;top:0;z-index:2;background:var(--bg3);font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text2)}
.cp-rh span.s{cursor:pointer;user-select:none}.cp-rh span.s:hover{color:var(--text)}
.cp-row{cursor:pointer;font-size:12.5px}.cp-row:last-child{border-bottom:0}.cp-row:hover{background:var(--today-bg)}.cp-row.sel{background:var(--today-bg)}
.cp-row .a{min-width:0}.cp-row .a b{display:block;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.cp-row .a small{display:block;color:var(--text2);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cp-row .t small{display:block;font-family:Consolas,monospace;color:var(--text3);font-size:10.5px;margin-top:2px;overflow:hidden;text-overflow:ellipsis}
.cp-row .x{white-space:nowrap}.cp-row .x small{display:block;color:var(--text2);font-size:11px}
.cp-row .btn{display:flex;gap:5px;flex-wrap:wrap}
.cp-row .rl{display:flex;gap:3px;flex-wrap:nowrap}
.cp-rows .cp-gh{margin:0;border-radius:0;border-width:0 0 1px}
.cp-bulk{display:flex;flex-wrap:wrap;gap:10px;align-items:center;background:var(--bg2);border:1px solid var(--border);border-left:4px solid #7c3aed;border-radius:12px;padding:9px 12px;margin-bottom:10px}
.cp-bulk .sp{flex:1}
.cp-ck{width:18px;height:18px;accent-color:#7c3aed;cursor:pointer}
#cp-sheet{position:fixed;inset:0;z-index:7500;display:none}
#cp-sheet.on{display:block}
#cp-sheet .bk{position:absolute;inset:0;background:rgba(0,0,0,.55)}
#cp-sheet .box{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(760px,96vw);max-height:92vh;display:flex;flex-direction:column;background:var(--bg2);color:var(--text);border:1px solid var(--border);border-radius:14px;overflow:hidden;box-shadow:0 12px 40px rgba(0,0,0,.4)}
#cp-sheet .bh{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-bottom:1px solid var(--border)}
#cp-sheet .bh .t{flex:1;min-width:0}#cp-sheet .bh b{font-size:16px}#cp-sheet .bh small{display:block;color:var(--text2);font-size:12px;margin-top:2px}
#cp-sheet .bb{padding:12px 14px;overflow:auto}
.cp-x{border:0;background:var(--bg3);color:var(--text);border-radius:8px;width:34px;height:34px;font-size:18px;cursor:pointer;flex-shrink:0}
.cp-sec{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text2);margin:12px 0 6px}
.cp-pick{display:flex;gap:9px;align-items:flex-start;padding:7px 9px;border:1px solid var(--border);border-radius:9px;margin-bottom:6px;background:var(--bg);cursor:pointer}
.cp-pick input{margin-top:3px;width:17px;height:17px;accent-color:var(--red);flex-shrink:0}
.cp-pick .m{flex:1;min-width:0;font-size:12.5px}.cp-pick .m b{display:block;font-size:13px}
.cp-pick .m small{display:block;color:var(--text2)}
#cp-msg{width:100%;min-height:230px;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:10px;padding:10px;font-size:13px;line-height:1.4;resize:vertical;font-family:inherit}
.cp-actrow{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.cp-actrow .cp-b{padding:9px 14px;font-size:13px}
.cp-actrow.foot{position:sticky;bottom:-12px;background:var(--bg2);padding:10px 0 12px;margin:12px 0 0;border-top:1px solid var(--border);z-index:2}
#cp-msg{min-height:170px}
.cp-info{font-size:12px;color:var(--text2);margin:4px 0}
.cp-hist{font-size:12px;color:var(--text2)}.cp-hist div{padding:4px 0;border-bottom:1px solid var(--border)}
.cp-prop{border:1px solid var(--border);border-radius:10px;margin-bottom:8px;overflow:hidden;background:var(--bg)}
.cp-prop h5{font-size:13px;margin:0;padding:7px 10px;background:var(--bg3)}
.cp-prow{display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:7px 10px;border-top:1px solid var(--border);cursor:pointer;font-size:12.5px}
.cp-prow:hover{background:var(--today-bg)}.cp-prow .sp{flex:1}
.cp-toast{position:fixed;left:50%;transform:translateX(-50%);bottom:90px;z-index:8000;background:#1e293b;color:#fff;padding:10px 16px;border-radius:10px;font-size:13px;max-width:92vw;display:none}
.cp-menu{position:absolute;z-index:7400;background:var(--bg2);border:1px solid var(--border);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.35);padding:6px;min-width:250px;max-width:340px}
.cp-menu h6{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text2);margin:6px 8px 3px}
.cp-menu button{display:flex;width:100%;text-align:left;gap:8px;align-items:center;border:0;background:none;color:var(--text);padding:7px 8px;border-radius:7px;font-size:13px;cursor:pointer;font-family:inherit}
.cp-menu button:hover{background:var(--bg3)}.cp-menu .sp{flex:1}
.cp-menu .row{display:flex;gap:6px;padding:6px 8px}.cp-menu input{flex:1;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:7px;padding:6px 8px;font-size:13px}
.cp-ex{margin-top:14px;padding:12px 14px;background:rgba(37,99,235,.06);border:1px solid rgba(37,99,235,.22);border-radius:8px}
.cp-ex .cp-sec{margin-top:0}
.cp-pbar{display:none}
.cp-fbk{display:none}
.cp-upd{font-size:11px;color:var(--text3);margin-left:10px;white-space:nowrap}
.rl{display:flex;gap:3px;flex-wrap:nowrap;align-items:center}
.cp-pills .rl{flex-wrap:wrap}
.cp-rows.w{--cols:96px minmax(0,2.4fr) 150px minmax(0,1fr) minmax(0,1fr) 190px}
.cp-rows.w .cp-row .t .cp-no{font-size:13px}
.cp-fdone,.cp-fhead{display:none}
body:has(#view-certs.active) #m-fab{display:none!important}
.cp-card .cp-btns .cp-b,.cp-row .btn .cp-b{line-height:1.3}
.cp-row .cp-pills{min-width:0}
.cp-ex .cp-b{padding:7px 12px}
@media (max-width:1180px){
  .cp-rows,.cp-rows.nosel{--cols:22px 96px minmax(0,2fr) 88px 140px 126px 0 150px}
  .cp-rows .rl,.cp-rows .rh-rl{display:none}
}
@media (max-width:1000px){.cp-charts{grid-template-columns:1fr}}
@media (max-width:700px),(max-height:500px) and (pointer:coarse){
  .cp-over{padding:8px 10px 0}
  .cp-tiles{display:flex;overflow-x:auto;gap:8px;padding-bottom:4px;scrollbar-width:none;margin:0 -10px;padding-left:10px;padding-right:10px}
  .cp-tiles::-webkit-scrollbar{display:none}
  .cp-tile{flex:0 0 132px;padding:8px 10px}
  .cp-tile b{font-size:21px}
  .cp-charts{display:none}
  #certs-body{padding-bottom:calc(20px + env(safe-area-inset-bottom,0px))!important}
  #cp-main{padding:10px}
  #certs-top{display:none}
  .cp-pbar{display:block;flex-shrink:0;background:var(--bg);border-bottom:1px solid var(--border);padding:8px 10px 0}
  .cp-pbar .r1{display:flex;gap:8px;margin-bottom:6px}
  #cp-psearch{flex:1;min-width:0;height:44px;font-size:16px;padding:0 12px;border-radius:10px}
  .cp-pbar .cp-btn{height:44px;padding:0 13px;font-size:14px;border-radius:10px}
  .cp-pbar #certs-tabs{overflow-x:auto;flex-wrap:nowrap!important;padding-bottom:7px;scrollbar-width:none}
  .cp-pbar #certs-tabs::-webkit-scrollbar{display:none}
  .cp-pbar #certs-tabs .dst{font-size:13px;padding:7px 12px}
  body.cp-fopen #certs-top{display:block!important;position:fixed;left:0;right:0;bottom:0;z-index:7600;max-height:86vh;overflow:auto;background:var(--bg2);border-radius:16px 16px 0 0;padding:14px 14px calc(18px + env(safe-area-inset-bottom,0px))!important;border-top:1px solid var(--border);box-shadow:0 -10px 40px rgba(0,0,0,.45)}
  body.cp-fopen .cp-fbk{display:block;position:fixed;inset:0;z-index:7550;background:rgba(0,0,0,.55)}
  body.cp-fopen .cp-fdone{display:block;width:100%;height:46px!important;background:var(--red);color:#fff;border-color:var(--red);margin-top:12px;font-size:15px!important;position:sticky;bottom:0}
  body.cp-fopen .cp-fhead{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;font-size:17px;font-weight:800}
  #cp-fold{display:none!important}
  #certs-top .cp-x{min-height:34px!important;width:34px;height:34px!important}
  #certs-top > div{gap:10px!important}
  #certs-top #certs-tabs{display:none!important}
  #certs-top input,#certs-top select,#certs-top button{min-height:42px;font-size:15px!important;height:auto!important}
  #certs-top #certs-search{display:none}
  #certs-top .cp-bar{flex-direction:column;align-items:stretch}
  #certs-top .cp-bar label{justify-content:space-between;font-size:13px}
  #certs-top .cp-bar select{min-width:55%}
  #certs-top .cp-seg,#certs-top [data-a="overview"]{display:none}
  .cp-sum{font-size:12px}
  .cp-grid{grid-template-columns:1fr}
  .cp-card{padding:11px 12px}
  .cp-addr{font-size:15px}
  .cp-b{padding:9px 12px;font-size:13px;flex:1;text-align:center}
  .cp-b.sm{padding:7px 10px;font-size:12px}
  .cp-gh{padding:9px 11px}
  .cp-radar{padding:8px 10px}
  .cp-bulk{position:sticky;top:0;z-index:5}
  #cp-sheet .box{left:0;right:0;top:auto;bottom:0;transform:none;width:100%;max-height:94vh;border-radius:16px 16px 0 0}
  #cp-sheet .bb{padding-bottom:calc(14px + env(safe-area-inset-bottom,0px))}
  #cp-msg,.cp-menu input{font-size:16px}
  .cp-menu{position:fixed;left:10px;right:10px;bottom:10px;max-width:none;max-height:75vh;overflow:auto}
  .cp-upd{display:none}
  #cert-detail-overlay{align-items:flex-end!important;padding:0!important}
  #cert-detail-overlay > div{border-radius:16px 16px 0 0!important;max-height:94vh;overflow:auto;max-width:none!important}
  #cert-detail-overlay button{min-height:42px}
}`;

/* ---------- toast and tiny dialogs ---------- */
let toastT = null;
function toast(msg) { const t = $('#cp-toast'); if (!t) return; t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(() => { t.style.display = 'none'; }, 4800); }
const sheetOpen = html => { const s = $('#cp-sheet'); $('.box', s).innerHTML = html; s.classList.add('on'); };
const sheetClose = () => { const s = $('#cp-sheet'); if (s) { s.classList.remove('on'); $('.box', s).innerHTML = ''; } RS.open = null; };
const RS = { open: null };

/* ---------- screen furniture ---------- */
function ensureDom() {
  const v = $('#view-certs'); if (!v) return false;
  if (!$('#cp-style')) { const s = document.createElement('style'); s.id = 'cp-style'; s.textContent = CSS; document.head.appendChild(s); }
  if (!$('#cp-bar')) {
    const top = $('#certs-top'); if (!top) return false;
    const bar = document.createElement('div'); bar.id = 'cp-bar'; bar.className = 'cp-bar';
    bar.innerHTML =
      '<button type="button" class="cp-btn" data-a="views">\u2605 Views \u25be</button>' +
      '<span class="cp-seg" data-k="layout"><button type="button" data-v="cards">Cards</button><button type="button" data-v="rows">Rows</button><button type="button" data-v="table">Table</button></span>' +
      '<label>Group <select id="cp-group"><option value="none">No grouping</option><option value="client">By client</option><option value="property">By address</option><option value="type">By type</option><option value="month">By expiry month</option></select></label>' +
      '<label>Status <select id="cp-xstatus"><option value="">All</option><option value="issued">Issued</option><option value="draft">Drafts</option><option value="superseded">Replaced</option></select></label>' +
      '<label>Expiry <select id="cp-xdue"><option value="">Any</option><option value="expired">Expired</option><option value="w30">Expired + next 30 days</option><option value="w60">Expired + next 60 days</option><option value="w90">Expired + next 90 days</option><option value="w180">Expired + next 6 months</option><option value="w365">Expired + next 12 months</option><option value="none">No expiry date</option><option value="custom" hidden>Custom range</option></select></label>' +
      '<label>Release <select id="cp-xrel"><option value="">Any</option><option value="held">Held back</option><option value="automatic">Payment rule</option><option value="released">Released</option></select></label>' +
      '<label>Show <select id="cp-xflag"><option value="">Everything</option><option value="problems">Problems (no PDF or issues)</option><option value="nopdf">No PDF</option><option value="issues">Integrity issues</option><option value="noemail">Client has no email</option></select></label>' +
      '<button type="button" class="cp-btn" data-a="csv" title="Download the list you are looking at as a spreadsheet file">\u2b07 CSV</button>' +
      '<button type="button" class="cp-btn" data-a="overview" title="Show or hide the tiles and charts">\u25a3 Overview</button>';
    top.appendChild(bar);
    const cf = $('#certs-client-filter'); if (cf && cf.parentNode) cf.parentNode.classList.add('cp-row2');
    const cnt = $('#certs-count');
    if (cnt) { const fb2 = document.createElement('button'); fb2.type = 'button'; fb2.className = 'cp-btn'; fb2.id = 'cp-fold'; fb2.dataset.a = 'fold'; fb2.style.marginLeft = 'auto'; cnt.style.marginLeft = '8px'; cnt.before(fb2); }
    const pb = document.createElement('div'); pb.id = 'cp-pbar'; pb.className = 'cp-pbar';
    pb.innerHTML = '<div class="r1"><input id="cp-psearch" type="search" placeholder="Search address, client, cert no\u2026" autocomplete="off"><button type="button" class="cp-btn" data-a="filters">Filters</button><button type="button" class="cp-btn" data-a="refresh" aria-label="Refresh">\u21bb</button></div>';
    top.parentNode.insertBefore(pb, top);
    const fb = document.createElement('div'); fb.className = 'cp-fbk'; document.body.appendChild(fb); fb.addEventListener('click', () => document.body.classList.remove('cp-fopen'));
    const fh = document.createElement('div'); fh.className = 'cp-fhead'; fh.innerHTML = '<span>Filters</span><button type="button" class="cp-x" data-a="filtersx" aria-label="Close">\u00d7</button>'; top.insertBefore(fh, top.firstChild);
    const fd = document.createElement('button'); fd.type = 'button'; fd.className = 'cp-btn cp-fdone'; fd.dataset.a = 'filtersx'; fd.textContent = 'Show results'; top.appendChild(fd);
    const hd = $('.app-header', v); const ttl = hd && $$('span', hd).find(x => /^Certificates$/.test(x.textContent.trim()));
    if (ttl) { const u = document.createElement('span'); u.id = 'cp-upd'; u.className = 'cp-upd'; ttl.after(u); }
    // the old type box used a wrong code for Gas and left most types out: it is rebuilt from the data (see paintBar)
    const so = $('#certs-sort');
    if (so && !$('option[value="urgent"]', so)) { so.insertAdjacentHTML('beforeend', '<option value="urgent">\u26a0 Most urgent first</option><option value="draft_age">Oldest draft first</option>'); }
    const clr = $('#certs-clear-filters'); if (clr && !clr._cp) { clr._cp = 1; clr.addEventListener('click', () => { clearX(); savePrefs(); }, true); }
    v.addEventListener('click', onClick); v.addEventListener('change', onChange); v.addEventListener('input', onInput);
    const sh = document.createElement('div'); sh.id = 'cp-sheet'; sh.innerHTML = '<div class="bk"></div><div class="box" role="dialog" aria-modal="true"></div>'; document.body.appendChild(sh);
    $('.bk', sh).onclick = sheetClose; sh.addEventListener('click', onSheetClick); sh.addEventListener('input', onSheetInput); sh.addEventListener('change', onSheetChange);
    const t = document.createElement('div'); t.id = 'cp-toast'; t.className = 'cp-toast'; document.body.appendChild(t);
    document.addEventListener('click', e => { const m = $('.cp-menu'); if (m && !e.target.closest('.cp-menu') && !e.target.closest('[data-a="views"]')) m.remove(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') { if ($('#cp-sheet.on')) sheetClose(); else if ($('.cp-menu')) $('.cp-menu').remove(); else document.body.classList.remove('cp-fopen'); } });
  }
  // the tabs live in the phone bar on a phone and in the old filter box on a computer
  const tabs = $('#certs-tabs'), pb = $('#cp-pbar');
  if (tabs && pb) {
    if (isPhone() && tabs.parentNode !== pb) pb.appendChild(tabs);
    else if (!isPhone() && tabs.parentNode === pb) { const r1 = $('#certs-top > div'); if (r1) r1.insertBefore(tabs, r1.firstChild); }
  }
  return true;
}

// type box: every type in the data, with counts (the old one had a wrong Gas code and no D.EIC, smoke alarm, EPC or fire risk)
function fillTypeBox() {
  const sel = $('#certs-type-filter'); if (!sel) return;
  const counts = {}; data().forEach(c => { counts[c.cert_type_id] = counts[c.cert_type_id] || { n: 0, name: c.cert_type_name }; counts[c.cert_type_id].n++; });
  const ids = Object.keys(counts).sort((a, b) => counts[b].n - counts[a].n);
  const sig = ids.map(i => i + counts[i].n).join(',');
  if (sel._sig === sig) { if (sel.value !== _certsTypeFilter) sel.value = _certsTypeFilter; return; }
  sel._sig = sig;
  sel.innerHTML = '<option value="">All types</option>' + ids.map(i => '<option value="' + esc(i) + '">' + esc(counts[i].name || i) + ' (' + counts[i].n + ')</option>').join('');
  sel.value = _certsTypeFilter || '';
}

function dueValue() {
  if (X.noexp) return 'none';
  if (X.dmin == null && X.dmax == null) return '';
  if (X.dmin == null && X.dmax === -1) return 'expired';
  if (X.dmin == null && [30, 60, 90, 180, 365].indexOf(X.dmax) >= 0) return 'w' + X.dmax;
  return 'custom';
}
const foldOn = () => !isPhone() && (P.fold == null ? innerHeight < 820 : !!P.fold);     // small laptop screens start with the filters tucked away
function paintBar() {
  fillTypeBox();
  const set = (id, v) => { const e = document.getElementById(id); if (e && e.value !== v) e.value = v; };
  set('cp-group', groupMode()); set('cp-xstatus', X.status); set('cp-xdue', dueValue()); set('cp-xrel', X.rel); set('cp-xflag', X.flag);
  $$('#cp-bar .cp-seg [data-v]').forEach(b => b.classList.toggle('on', b.dataset.v === P.layout));
  const ov = $('#cp-bar [data-a="overview"]'); if (ov) ov.classList.toggle('on', !!P.overview);
  const g = $('#cp-group'); if (g) g.disabled = _certsTab === 'waiting';
  const fold = foldOn(), top = $('#certs-top'); if (top) top.classList.toggle('cp-fold', fold);
  const fb = $('#cp-fold'); if (fb) fb.textContent = fold ? 'Show filters \u25be' : 'Hide filters \u25b4';
  const ps = $('#cp-psearch'); if (ps && ps !== document.activeElement && ps.value !== (_certsSearch || '')) ps.value = _certsSearch || '';
  const u = $('#cp-upd'); if (u) u.textContent = S.loadedAt ? 'Updated ' + new Date(S.loadedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '';
}

/* ---------- the overview: tiles and charts ---------- */
function tileSpecs() {
  derive();
  const d = data(), issued = d.filter(c => c.status === 'issued'), latest = issued.filter(c => info(c).latest);
  const dd = c => info(c).days;
  const n = f => latest.filter(c => dd(c) != null && f(dd(c))).length;
  const drafts = d.filter(c => c.status === 'draft');
  const oldest = drafts.length ? Math.max(0, ...drafts.map(c => Math.round((Date.now() - Date.parse(c.created_at)) / DAY) || 0)) : 0;
  const wj = _waitingCertJobs;
  const withDraft = wj ? wj.filter(j => drafts.some(c => c.job && c.job.id === j.id)).length : 0;
  const problems = issued.filter(c => !c.has_pdf || (c.integrity_issues && c.integrity_issues.length)).length;
  const cache = _certReleaseCache;
  const held = issued.filter(c => cache[c.id] === 'held').length;
  const clients = new Set(issued.map(c => contactOf(c).id).filter(Boolean)).size;
  return [
    { id: 'all', label: 'All issued', n: issued.length, sub: plural(clients, 'client') + ' with certificates', col: '#2563eb', tab: 'all', x: { status: 'issued' } },
    { id: 'exp', label: 'Expired', n: n(x => x < 0), sub: 'needs renewing now', col: '#e11d48', tab: 'expiring', x: { dmax: -1 }, win: 60 },
    { id: 'd30', label: 'Due in 30 days', n: n(x => x >= 0 && x <= 30), sub: 'start the renewal', col: '#ea580c', tab: 'expiring', x: { dmin: 0, dmax: 30 }, win: 60 },
    { id: 'd60', label: 'Due in 31-60 days', n: n(x => x >= 31 && x <= 60), sub: 'ask about a date', col: '#d97706', tab: 'expiring', x: { dmin: 31, dmax: 60 }, win: 60 },
    { id: 'dr', label: 'Drafts to issue', n: drafts.length, sub: drafts.length ? 'oldest ' + plural(oldest, 'day') : 'none waiting', col: '#7c3aed', tab: 'drafts', x: {} },
    { id: 'wt', label: 'Jobs waiting', n: wj ? wj.length : '\u2026', sub: wj ? withDraft + ' have a draft ready' : 'checking jobs', col: '#0d9488', tab: 'waiting', x: {} },
    { id: 'pb', label: 'Needs attention', n: problems, sub: 'no PDF or issues', col: '#b45309', tab: 'all', x: { flag: 'problems' } },
    { id: 'hd', label: 'Held back', n: S.relOK || held ? held : '\u2026', sub: 'client cannot get it', col: '#64748b', tab: 'all', x: { rel: 'held' } },
  ];
}
function tileOn(t) {
  if (_certsTab !== t.tab) return false;
  const a = Object.assign({}, X0, t.x), keys = Object.keys(X0);
  return keys.every(k => (a[k] == null ? null : a[k]) === (X[k] == null ? null : X[k])) && !_certsSearch && !_certsTypeFilter && !_certsClientFilter;
}
function monthsData() {
  derive();
  const now = new Date(), out = [], map = {};
  for (let i = 0; i < 12; i++) { const d = new Date(now.getFullYear(), now.getMonth() + i, 1); const k = d.getFullYear() + '-' + pad(d.getMonth() + 1); map[k] = { k, n: 0, types: {} }; out.push(map[k]); }
  let exp = 0;
  data().forEach(c => {
    const inf = info(c); if (c.status !== 'issued' || !inf.latest || inf.days == null) return;
    if (inf.days < 0) { exp++; return; }
    const m = map[monthKey(c.expiry_date)]; if (m) { m.n++; m.types[c.cert_type_id] = (m.types[c.cert_type_id] || 0) + 1; }
  });
  return { exp, months: out };
}
function paintOverview() {
  const el = $('#cp-over'); if (!el) return;
  if (!P.overview || !_certsData) { el.innerHTML = ''; el.style.display = 'none'; return; }
  el.style.display = '';
  const tiles = tileSpecs();
  const full = _certsTab === 'all';                       // charts only on the All tab: the working tabs want the list near the top
  let h = '<div class="cp-tiles' + (full ? '' : ' compact') + '">' + tiles.map(t => '<button type="button" class="cp-tile' + (tileOn(t) ? ' on' : '') + '" style="--tc:' + t.col + '" data-tile="' + t.id + '"><b>' + t.n + '</b><span>' + esc(t.label) + '</span><small>' + esc(t.sub) + '</small></button>').join('') + '</div>';
  const md = monthsData(), mx = Math.max(1, md.exp, ...md.months.map(m => m.n));
  const bar = (n, cls, key, lbl, tip) => '<div class="cp-mcol ' + cls + (X.month === key ? ' on' : '') + '" data-month="' + key + '" title="' + esc(tip) + '"><div class="cp-mn">' + n + '</div><div class="cp-mbar" style="height:' + Math.round(n / mx * 86) + 'px"></div><div class="cp-ml">' + esc(lbl) + '</div></div>';
  const typeCounts = {}; data().forEach(c => { if (c.status === 'issued' && info(c).latest) typeCounts[c.cert_type_id] = (typeCounts[c.cert_type_id] || { n: 0, name: tShort(c.cert_type_id, c.cert_type_name) }); if (c.status === 'issued' && info(c).latest) typeCounts[c.cert_type_id].n++; });
  const tids = Object.keys(typeCounts).sort((a, b) => typeCounts[b].n - typeCounts[a].n), tmax = Math.max(1, ...tids.map(i => typeCounts[i].n));
  if (full) h += '<div class="cp-charts"><div class="cp-chart"><h4>Expiring in the next 12 months <em>click a bar to list them</em></h4><div class="cp-months">' +
    bar(md.exp, 'exp', 'expired', 'Expired', plural(md.exp, 'certificate') + ' already out of date') +
    md.months.map((m, i) => bar(m.n, i < 2 ? 'soon' : '', m.k, monthLbl(m.k).replace(/ 20(\d\d)$/, " '$1"), plural(m.n, 'certificate') + ' expiring in ' + monthLbl(m.k) + (m.n ? ': ' + Object.keys(m.types).map(t => m.types[t] + ' ' + tShort(t)).join(', ') : ''))).join('') +
    '</div></div><div class="cp-chart"><h4>Current certificates by type <em>click to filter</em></h4>' +
    tids.map(i => '<div class="cp-tb' + (_certsTypeFilter === i ? ' on' : '') + '" data-type="' + esc(i) + '" title="' + esc(typeCounts[i].name) + '"><span>' + esc(typeCounts[i].name) + '</span><i style="width:' + Math.max(2, Math.round(typeCounts[i].n / tmax * 100)) + '%;background:' + tCol(i) + '"></i><b>' + typeCounts[i].n + '</b></div>').join('') +
    '</div></div>';
  if (el._h !== h) { el._h = h; el.innerHTML = h; }
}

/* ---------- jobs (for drafts and waiting jobs) ---------- */
S.sel = new Set(); S.shut = new Set(); S.pendingIssue = null;
let jmSrc = null, jmMap = null;
function jobsMap() { const r = _allJobsCache.records; if (!r) return null; if (jmSrc !== r) { jmSrc = r; jmMap = new Map(r.map(x => [x.id, x.job])); } return jmMap; }
// the full job (with invoice facts) when the shared copy of every job is loaded; until then the short job that comes with each certificate (number and status)
const jobOfCert = c => { if (!c.job) return null; const m = jobsMap(); return (m && m.get(c.job.id)) || (m ? null : c.job); };
let jobsTry = 0, jobsLoading = false;
function ensureJobs() {
  if (jobsMap() || jobsLoading || Date.now() - jobsTry < 30000) return;
  jobsTry = Date.now(); jobsLoading = true;
  loadAllJobsCache(false).then(() => { jobsLoading = false; if (jobsMap() && $('#view-certs.active')) render(); }, () => { jobsLoading = false; });
}
const JOB_DONE = /^(invoiced|closed|completed|engineer completed)$/i;
const ageDays = iso => { const t = Date.parse(iso); return isNaN(t) ? null : Math.max(0, Math.round((Date.now() - t) / DAY)); };
const jobClient = j => j.contact_name || (j.contact && j.contact.name) || '';
const jobAddr = j => j.property ? [j.property.address, j.property.postcode].filter(Boolean).join(', ') : '';
const jobEng = j => (j.engineer && (j.engineer.name || j.engineer.first_name)) || (j.assignedEngineer && (j.assignedEngineer.name || j.assignedEngineer.first_name)) || '';
const pill = (cls, t, title) => '<span class="cp-pill ' + cls + '"' + (title ? ' title="' + esc(title) + '"' : '') + '>' + esc(t) + '</span>';

/* ---------- pieces of a certificate ---------- */
function lifeBar(c) {
  const a = parseISO(c.issue_date), b = parseISO(c.expiry_date);
  if (c.status !== 'issued' || c.no_expiry || isNaN(a) || isNaN(b) || b <= a) return '';
  const pct = Math.max(0, Math.min(100, Math.round((today0() - a) / (b - a) * 100))), l = lifeOf(c);
  return '<div class="cp-vb" title="' + pct + '% of its time used"><i style="width:' + pct + '%;background:' + LIFE_COL[l.k] + '"></i></div>';
}
function flagPills(c, o) {
  const p = [], ct = contactOf(c), inf = info(c);
  if (c.status === 'issued') {
    if (!c.has_pdf) p.push(pill('red', 'No PDF'));
    if (c.integrity_issues && c.integrity_issues.length) p.push(pill('amb', plural(c.integrity_issues.length, 'issue'), c.integrity_issues.map(x => typeof x === 'string' ? x : (x.message || '')).join('; ')));
    if (inf.latest && inf.days != null && inf.days <= 90 && !ct.email) p.push(pill('', 'No email on file', 'The portal cannot email this client a renewal reminder'));
  }
  if (c.not_responding) p.push(pill('amb', 'Not responding'));
  const r = remOf(c.id); if (r) p.push(pill('blu', 'Reminded ' + ago(r.t) + (r.how ? ' by ' + r.how : '')));
  if (isHidden(c.id)) p.push(pill('', 'Hidden'));
  return p.join('');
}
function draftPills(c) {
  const j = jobOfCert(c), p = [], a = ageDays(c.created_at);
  if (a != null) p.push(pill('pur', 'Started ' + (a === 0 ? 'today' : plural(a, 'day') + ' ago')));
  if (!j) { if (c.job) p.push(pill('amb', 'Job not found')); }
  else {
    p.push(pill(JOB_DONE.test(j.status || '') ? 'grn' : 'amb', 'Job: ' + (j.status || 'unknown')));
    if (j.invoice_paid === true) p.push(pill('grn', 'Invoice paid'));
    else if (j.has_live_invoice) p.push(pill('amb', 'Invoice not paid', 'The portal may hold the email back until the invoice is paid'));
  }
  if (!contactOf(c).email) p.push(pill('amb', 'No client email', 'The certificate can be issued but nobody is emailed'));
  return p.join('');
}
const canRemind = c => { const i = info(c), ct = contactOf(c); return c.status === 'issued' && i.latest && i.days != null && i.days <= 365 && ct.id && (ukPhone(ct.phone) || ct.email); };
function cardBtns(c, o) {
  const id = esc(c.id), b = [];
  b.push('<button type="button" class="cp-b pri" data-a="open" data-id="' + id + '">' + (c.status === 'draft' ? 'Open draft' : 'Details') + '</button>');
  if (c.has_pdf) b.push('<button type="button" class="cp-b" data-a="pdf" data-id="' + id + '">PDF</button>');
  if (c.status === 'issued') b.push('<button type="button" class="cp-b" data-a="email" data-id="' + id + '">Email</button>');
  if (canRemind(c)) b.push('<button type="button" class="cp-b wa" data-a="remind" data-id="' + id + '" data-cid="' + esc(contactOf(c).id) + '">Remind</button>');
  if (o.radar) b.push('<button type="button" class="cp-b" data-a="' + (isHidden(c.id) ? 'unhide' : 'hide') + '" data-id="' + id + '">' + (isHidden(c.id) ? 'Unhide' : 'Hide') + '</button>');
  return b.join('');
}
const relHolder = c => c.status === 'issued' ? '<div class="rl" data-relcertid="' + esc(c.id) + '"></div>' : '';
const certAddr = c => (c.property && c.property.address) || 'No address';

function cardHtml(c, o) {
  const t = tOf(c), l = lifeOf(c), ct = contactOf(c), j = c.job || {};
  const dates = c.status === 'draft' ? 'Not issued yet' : 'Issued ' + fmtD(c.issue_date) + (c.no_expiry || !c.expiry_date ? '' : ' \u00b7 Expires ' + fmtD(c.expiry_date));
  return '<div class="cp-card' + (S.sel.has(c.id) ? ' sel' : '') + '" data-c="' + esc(c.id) + '" style="--tc:' + t.col + ';--lc:' + LIFE_COL[l.k] + '">' +
    '<div class="cp-ch">' + (o.check ? '<input type="checkbox" class="cp-ck" data-sel="' + esc(c.id) + '"' + (S.sel.has(c.id) ? ' checked' : '') + ' aria-label="Select">' : '') +
    '<span class="cp-type">' + esc(t.short) + '</span><span class="cp-no">' + esc(c.cert_no || 'No number yet') + '</span><span class="cp-st ' + l.k + '">' + esc(l.t) + '</span></div>' +
    '<div class="cp-addr">' + esc(certAddr(c)) + (c.property && c.property.postcode ? ', ' + esc(c.property.postcode) : '') + '</div>' +
    '<div class="cp-cl">' + (ct.id ? '<button type="button" class="cp-link" data-a="hist" data-cid="' + esc(ct.id) + '" title="Everything we hold for this client">' + esc(ct.name || 'Client') + '</button>' : '<span>No client</span>') +
    (j.job_no ? '<span class="cp-jb">Job ' + esc(j.job_no) + '</span>' : '') + '</div>' +
    '<div class="cp-dt">' + esc(dates) + '</div>' + lifeBar(c) +
    '<div class="cp-pills">' + (c.status === 'draft' ? draftPills(c) : flagPills(c, o)) + relHolder(c) + '</div>' +
    '<div class="cp-btns">' + cardBtns(c, o) + '</div></div>';
}
function rowHtml(c, o) {
  const t = tOf(c), l = lifeOf(c), ct = contactOf(c), j = c.job || {};
  const exp = c.status === 'draft' ? 'Draft' : (c.no_expiry || !c.expiry_date) ? 'No expiry' : fmtD(c.expiry_date);
  return '<div class="cp-row' + (S.sel.has(c.id) ? ' sel' : '') + '" data-c="' + esc(c.id) + '" style="--tc:' + t.col + '">' +
    '<div>' + (o.check ? '<input type="checkbox" class="cp-ck" data-sel="' + esc(c.id) + '"' + (S.sel.has(c.id) ? ' checked' : '') + ' aria-label="Select">' : '') + '</div>' +
    '<div class="t"><span class="cp-type">' + esc(t.short) + '</span><small>' + esc(c.cert_no || 'No number yet') + '</small></div>' +
    '<div class="a"><b>' + esc(certAddr(c)) + (c.property && c.property.postcode ? ', ' + esc(c.property.postcode) : '') + '</b><small>' + esc(ct.name || 'No client') + (j.job_no ? ' \u00b7 Job ' + esc(j.job_no) : '') + '</small></div>' +
    '<div class="x">' + (c.issue_date ? fmtD(c.issue_date) : '-') + '</div>' +
    '<div class="x">' + esc(exp) + '<small style="color:' + LIFE_COL[l.k] + ';font-weight:700">' + esc(l.t) + '</small></div>' +
    '<div class="cp-pills">' + (c.status === 'draft' ? draftPills(c) : flagPills(c, o)) + '</div>' +
    '<div class="rlc">' + relHolder(c) + '</div>' +
    '<div class="btn">' + cardBtns(c, o).replace(/class="cp-b/g, 'class="cp-b sm') + '</div></div>';
}
const ROWS_HEAD = '<div class="cp-rh"><span></span><span class="s" data-sa="type_az" data-sd="type_az">Type</span><span class="s" data-sa="client_az" data-sd="client_za">Address / client</span><span class="s" data-sa="oldest" data-sd="newest">Issued</span><span class="s" data-sa="expiry_asc" data-sd="expiry_desc">Expiry</span><span>Flags</span><span><i class="rh-rl" style="font-style:normal">Release</i></span><span>Actions</span></div>';

/* ---------- groups ---------- */
function groupList(list, mode) {
  const g = new Map();
  list.forEach(c => {
    let k, title, contact = null;
    if (mode === 'client') { const ct = contactOf(c); k = ct.id || 'none'; title = ct.name || 'No client'; contact = ct.id ? ct : null; }
    else if (mode === 'property') { const p = c.property || {}; k = p.id || p.address || 'none'; title = addrOf(c) || 'No address'; }
    else if (mode === 'type') { k = c.cert_type_id || 'none'; title = tOf(c).name; }
    else {
      const i = info(c), has = c.status === 'issued' && c.expiry_date && !c.no_expiry;
      k = !has ? '9-none' : (i.latest && i.days != null && i.days < 0) ? '0-expired' : monthKey(c.expiry_date);
      title = k === '9-none' ? 'No expiry date' : k === '0-expired' ? 'Already expired' : monthLbl(k);
    }
    if (!g.has(k)) g.set(k, { key: String(k), title, items: [], contact });
    g.get(k).items.push(c);
  });
  const arr = Array.from(g.values());
  if (mode === 'month') arr.sort((a, b) => a.key.localeCompare(b.key));
  return arr;
}
function groupHead(g, mode, tab) {
  const shut = S.shut.has(tab + '|' + mode + '|' + g.key), n = g.items.length;
  let bad = 0, soon = 0;
  g.items.forEach(c => { const i = info(c); if (c.status === 'issued' && i.latest && i.days != null) { if (i.days < 0) bad++; else if (i.days <= P.win) soon++; } });
  const ct = g.contact, ph = ct && ukPhone(ct.phone);
  return '<div class="cp-gh' + (shut ? ' shut' : '') + '" data-g="' + esc(g.key) + '" data-gm="' + mode + '"><span class="car">\u25bc</span><h3>' + esc(g.title) + '</h3>' + pill('', plural(n, 'certificate')) +
    (bad ? pill('red', bad + ' expired') : '') + (soon ? pill('amb', soon + ' due soon') : '') + '<span class="sp"></span>' +
    (ct ? '<button type="button" class="cp-b sm" data-a="hist" data-cid="' + esc(ct.id) + '">History</button>' +
      (ph ? '<a class="cp-b sm" href="tel:+' + ph + '" data-a="call" data-cid="' + esc(ct.id) + '">Call</a>' : '') +
      (g.items.some(canRemind) ? '<button type="button" class="cp-b sm wa" data-a="remind" data-cid="' + esc(ct.id) + '">Remind</button>' : '') : '') + '</div>';
}

/* ---------- the list of certificates (cards / rows) ---------- */
function drawList(main, list, tab) {
  const o = { check: tab === 'drafts', radar: tab === 'expiring' };
  const mode = groupMode(), layout = P.layout;
  const rows = layout === 'rows';
  let left = S.lim, shown = 0, html = '';
  const item = c => rows ? rowHtml(c, o) : cardHtml(c, o);
  const wrapOpen = rows ? '<div class="cp-rows' + (o.check ? '' : ' nosel') + '">' + ROWS_HEAD : '', wrapClose = rows ? '</div>' : '';
  if (mode === 'none') {
    const part = list.slice(0, left); shown = part.length;
    html = rows ? wrapOpen + part.map(item).join('') + wrapClose : '<div class="cp-grid">' + part.map(item).join('') + '</div>';
  } else {
    const groups = groupList(list, mode);
    if (rows) html += wrapOpen;
    for (const g of groups) {
      if (left <= 0) break;
      html += groupHead(g, mode, tab);
      if (S.shut.has(tab + '|' + mode + '|' + g.key)) continue;
      const part = g.items.slice(0, left); left -= part.length; shown += part.length;
      html += rows ? part.map(item).join('') : '<div class="cp-grid">' + part.map(item).join('') + '</div>';
      if (part.length < g.items.length) { html += '<div class="cp-info" style="padding:6px 12px">+ ' + (g.items.length - part.length) + ' more for this one, use Show more below</div>'; break; }
    }
    if (rows) html += wrapClose;
  }
  if (shown < list.length) html += '<button type="button" class="cp-btn cp-more" data-a="more">Show more (' + Math.min(60, list.length - shown) + ' of ' + (list.length - shown) + ' left)</button>';
  main.insertAdjacentHTML('beforeend', html);
  S.shownCount = shown;
}

/* ---------- jobs waiting for a certificate ---------- */
function waitItems() {
  const jobs = _waitingCertJobs || [], issued = new Map(), drafts = new Map();
  data().forEach(c => {
    const jid = c.job && c.job.id; if (!jid) return;
    if (c.status === 'issued') { if (!issued.has(jid)) issued.set(jid, new Set()); issued.get(jid).add(c.cert_type_id); }
    else if (c.status === 'draft') { if (!drafts.has(jid)) drafts.set(jid, []); drafts.get(jid).push(c); }
  });
  let L = jobs.map(j => {
    const have = issued.get(j.id) || new Set(), need = (j.cert_type_ids || []).filter(t => !have.has(t));
    const dt = parseISO(String(j.checkout_at || j.scheduled_date || '').slice(0, 10));
    const hay = [j.job_no, j.title, jobAddr(j), jobClient(j), String(j.property && j.property.postcode || '').replace(/\s+/g, ''), need.map(t => tShort(t)).join(' '), jobEng(j)].join(' ').toLowerCase();
    return { j, need, dr: drafts.get(j.id) || [], days: isNaN(dt) ? null : Math.max(0, Math.round((today0() - dt) / DAY)), hay };
  });
  const tf = _certsTypeFilter;
  if (tf) L = L.filter(w => w.need.indexOf(tf) >= 0 || (!w.need.length && (w.j.title || '').toLowerCase().indexOf(tShort(tf).toLowerCase().split(' ')[0]) >= 0));
  const q = _certsSearch;
  if (q) L = L.filter(w => q.split(/\s+/).filter(Boolean).every(x => w.hay.indexOf(x.replace(/^#/, '')) >= 0));
  const so = _certsSort;
  if (so === 'client_az') L.sort((a, b) => jobClient(a.j).localeCompare(jobClient(b.j)));
  else if (so === 'client_za') L.sort((a, b) => jobClient(b.j).localeCompare(jobClient(a.j)));
  else L.sort((a, b) => (b.days == null ? -1 : b.days) - (a.days == null ? -1 : a.days));
  return L;
}
function waitCard(w, rows) {
  const j = w.j, k = w.days == null ? 'none' : w.days > 14 ? 'bad' : w.days > 7 ? 'hot' : w.days > 3 ? 'warm' : 'cool';
  const chips = w.need.length ? w.need.map(t => '<span class="cp-type" style="background:' + tCol(t) + '">' + esc(tShort(t)) + '</span>').join(' ') : '<span class="cp-pill">Certificate type not recorded on the job</span>';
  const st = w.dr.length ? pill('pur', w.dr.length > 1 ? w.dr.length + ' drafts ready to issue' : 'Draft ready to issue') : pill('amb', 'Not started');
  const inv = j.invoice_paid === true ? pill('grn', 'Invoice paid') : j.has_live_invoice ? pill('amb', 'Invoice not paid') : '';
  const btns = '<button type="button" class="cp-b pri" data-a="job" data-id="' + esc(j.id) + '">Open job</button>' +
    (w.dr.length ? '<button type="button" class="cp-b" data-a="open" data-id="' + esc(w.dr[0].id) + '">Open draft</button>' : '') +
    '<a class="cp-b" target="_blank" rel="noopener" href="' + esc(BASE + '/office/jobs/' + j.id) + '" data-a="portal">Portal</a>';
  const when = w.days == null ? 'Date not recorded' : w.days === 0 ? 'Finished today' : 'Waiting ' + plural(w.days, 'day');
  if (rows) return '<div class="cp-row" data-j="' + esc(j.id) + '"><div class="t"><span class="cp-no">' + esc(j.job_no || '-') + '</span></div><div class="a"><b>' + esc(jobAddr(j) || 'No address') + '</b><small>' + esc(jobClient(j) || 'No client') + (jobEng(j) ? ' \u00b7 ' + esc(jobEng(j)) : '') + '</small></div>' +
    '<div class="x"><span class="cp-st ' + k + '" style="--lc:' + LIFE_COL[k] + '">' + esc(when) + '</span><small>' + esc(j.status || '') + '</small></div><div class="cp-pills">' + chips + '</div><div class="cp-pills">' + st + inv + '</div><div class="btn">' + btns.replace(/class="cp-b/g, 'class="cp-b sm') + '</div></div>';
  return '<div class="cp-card" data-j="' + esc(j.id) + '" style="--tc:#0d9488;--lc:' + LIFE_COL[k] + '"><div class="cp-ch"><span class="cp-type">Job</span><span class="cp-no">' + esc(j.job_no || '-') + '</span><span class="cp-st ' + k + '">' + esc(when) + '</span></div>' +
    '<div class="cp-addr">' + esc(jobAddr(j) || 'No address') + '</div><div class="cp-cl"><span>' + esc(jobClient(j) || 'No client') + '</span>' + (jobEng(j) ? '<span>' + esc(jobEng(j)) + '</span>' : '') + '<span>' + esc(j.status || '') + '</span></div>' +
    '<div class="cp-dt">' + esc(j.title || '') + '</div><div class="cp-pills">' + chips + '</div><div class="cp-pills">' + st + inv + '</div><div class="cp-btns">' + btns + '</div></div>';
}
function drawWaiting(main) {
  const countEl = $('#certs-count');
  if (!_waitingCertJobs) { main.innerHTML = '<div class="loading-row"><div class="spinner"></div>Loading waiting jobs\u2026</div>'; _loadWaitingCertJobs().then(() => { if (_certsTab === 'waiting') render(); }).catch(() => {}); return; }
  if (P.layout === 'table') { const h = document.createElement('div'); main.appendChild(h); origWaiting(h, countEl); return; }
  const L = waitItems();
  if (countEl) countEl.textContent = L.length + ' job' + (L.length !== 1 ? 's' : '');
  const rb = $('#certs-release-all-btn'); if (rb) rb.style.display = 'none';
  main.insertAdjacentHTML('beforeend', '<div class="cp-sum"><span><b>' + L.length + '</b> ' + (L.length === 1 ? 'job has' : 'jobs have') + ' no certificate yet. ' + L.filter(w => w.dr.length).length + ' of them already ' + (L.filter(w => w.dr.length).length === 1 ? 'has' : 'have') + ' a draft you can issue. Oldest first.</span></div>');
  if (!L.length) { main.insertAdjacentHTML('beforeend', emptyHtml('No jobs are waiting', 'Every finished job that needs a certificate has one.')); return; }
  const part = L.slice(0, S.lim), rows = P.layout === 'rows';
  main.insertAdjacentHTML('beforeend', rows ? '<div class="cp-rows w"><div class="cp-rh"><span>Job</span><span>Address / client</span><span>Waiting</span><span>Needs</span><span>State</span><span>Actions</span></div>' + part.map(w => waitCard(w, true)).join('') + '</div>' : '<div class="cp-grid">' + part.map(w => waitCard(w, false)).join('') + '</div>');
  if (part.length < L.length) main.insertAdjacentHTML('beforeend', '<button type="button" class="cp-btn cp-more" data-a="more">Show more (' + (L.length - part.length) + ' left)</button>');
}
const origWaiting = (body, countEl) => O._renderWaitingCerts(body, countEl);

/* ---------- summary lines above the list ---------- */
const anyOld = () => !!(_certsSearch || _certsTypeFilter || _certsClientFilter || _certsDateFrom || _certsDateTo);
function emptyHtml(t, s) { return '<div class="cp-empty"><b>' + esc(t) + '</b>' + esc(s || '') + (xActive() || anyOld() ? '<div style="margin-top:12px"><button type="button" class="cp-btn" data-a="clearall">Clear every filter</button></div>' : '') + '</div>'; }
function sumHtml(list, tab) {
  const clients = new Set(list.map(c => contactOf(c).id).filter(Boolean)).size;
  const chips = xChips().map(x => '<span class="cp-chip">' + esc(x[1]) + '<button type="button" data-a="xchip" data-k="' + x[0] + '" aria-label="Remove">\u00d7</button></span>').join('');
  return '<div class="cp-sum"><span><b>' + list.length + '</b> ' + (list.length === 1 ? 'certificate' : 'certificates') + (clients ? ' \u00b7 ' + plural(clients, 'client') : '') + '</span>' + chips +
    ((xActive() || anyOld()) ? '<button type="button" class="cp-btn" data-a="clearall" style="height:24px">Clear all</button>' : '') + '</div>';
}
function radarHtml(list) {
  const wins = [[30, '30 days'], [60, '60 days'], [90, '90 days'], [180, '6 months'], [365, '12 months']];
  const hiddenN = data().filter(c => inWindow(c, P.win) && isHidden(c.id)).length;
  const todo = new Set(list.filter(c => canRemind(c) && !(remOf(c.id) && Date.now() - remOf(c.id).t < 14 * DAY)).map(c => contactOf(c).id)).size;
  return '<div class="cp-radar"><b style="font-size:13px">Renewal radar</b><span class="cp-seg" data-k="win">' + wins.map(w => '<button type="button" data-v="' + w[0] + '" class="' + (P.win === w[0] ? 'on' : '') + '">' + w[1] + '</button>').join('') + '</span>' +
    '<label><input type="checkbox" data-k="hideRem"' + (P.hideReminded ? ' checked' : '') + '> Hide ones I reminded in the last 14 days</label>' +
    '<label><input type="checkbox" data-k="showHid"' + (P.showHidden ? ' checked' : '') + '> Show hidden' + (hiddenN ? ' (' + hiddenN + ')' : '') + '</label>' +
    (todo ? '<button type="button" class="cp-b wa" data-a="remindnext">Start reminding (' + plural(todo, 'client') + ' to do)</button>' : '') +
    '<details class="cp-note"><summary>How this list works</summary>Each property\u2019s newest certificate that has run out or runs out inside the window. The portal also emails renewal reminders to clients itself, so use this list for a WhatsApp or a phone call, and for clients with no email. Nothing is sent from this page: WhatsApp or your mail app opens with the words ready and you press Send. Reminder marks and hidden items are kept on this device only.</details></div>';
}
function bulkHtml(list) {
  const n = list.filter(c => S.sel.has(c.id)).length;
  const ready = list.filter(c => { const j = jobOfCert(c); return j && JOB_DONE.test(j.status || ''); }).length;
  return '<div class="cp-bulk"><b>' + plural(list.length, 'draft') + ' not issued yet</b><button type="button" class="cp-b" data-a="selready">Select the ' + ready + ' whose job is finished</button><button type="button" class="cp-b" data-a="selall">Select all</button><button type="button" class="cp-b" data-a="selnone">Clear</button><span class="sp"></span>' +
    '<button type="button" class="cp-b pri" data-a="issuesel"' + (n ? '' : ' disabled') + '>Issue ' + (n ? plural(n, 'selected certificate') : 'selected') + '\u2026</button>' +
    '<div class="cp-note" style="flex-basis:100%">The portal sets the issue and expiry dates itself when a certificate is issued, so dates cannot be chosen here. Issuing gives the certificate its number, locks it, and the portal emails the client if there is an email on file and its payment rule allows it. You are asked to confirm first.</div></div>';
}

/* ---------- release all button (same rule as the old table) ---------- */
function updateRelAll(list) {
  const btn = $('#certs-release-all-btn'); if (!btn) return;
  const iss = list.filter(c => c.status === 'issued');
  if (iss.length) { btn.style.display = ''; btn.textContent = '\u2705 Release all (' + iss.length + ')'; btn._certList = iss; } else btn.style.display = 'none';
}

/* ---------- the main draw ---------- */
let rAF = 0;
function renderSoon() { if (rAF) return; rAF = requestAnimationFrame(() => { rAF = 0; render(); }); }
function ensureBody() {
  const body = $('#certs-body'); if (!body) return null;
  if (!$('#cp-main', body)) body.innerHTML = '<div id="cp-over" class="cp-over"></div><div id="cp-main" class="cp-wrap"></div>';
  return body;
}
function render() {
  if (!certsReady() || !ensureDom()) { try { return O._renderCerts(); } catch (e) { return; } }
  const body = ensureBody(); if (!body) return;
  const main = $('#cp-main', body), tab = _certsTab;
  const scrollTop = body.scrollTop;
  const sig = [tab, _certsSearch, _certsTypeFilter, _certsClientFilter, _certsDateFrom, _certsDateTo, _certsSort, JSON.stringify(X), groupMode(), P.layout, P.win, P.hideReminded, P.showHidden].join('|');
  if (sig !== S.sig) { S.sig = sig; S.lim = isPhone() ? 30 : 60; }
  paintBar(); savePrefs();
  document.body.classList.toggle('cp-phone', isPhone());
  const TIPS = { all: 'Every certificate and draft', waiting: 'Finished jobs that still have no certificate', drafts: 'Drafts waiting to be issued', done: 'Issued, not due for renewal soon, and nothing wrong with them', expiring: 'Issued certificates that have run out or run out within 60 days', missing: 'Certificates with no PDF or with a problem the portal found' };
  $$('#certs-tabs .dst').forEach(b => { b.classList.toggle('dst-active', b.dataset.tab === tab); if (TIPS[b.dataset.tab]) b.title = TIPS[b.dataset.tab]; });
  if (tab === 'drafts') ensureJobs();
  if (S.lastTab !== tab) {
    if (S.lastTab === 'drafts') S.sel.clear();
    S.lastTab = tab;
    const act = $('#certs-tabs .dst-active'); if (act && isPhone() && act.parentNode) act.parentNode.scrollLeft = Math.max(0, act.offsetLeft - 24);   // keep the chosen tab in view on a phone
  }
  if (!_certsData && tab !== 'waiting') { main.innerHTML = '<div class="loading-row"><div class="spinner"></div>Loading certificates\u2026</div>'; paintOverview(); return; }
  main.innerHTML = '';
  paintOverview();
  if (tab === 'waiting') { drawWaiting(main); body.scrollTop = scrollTop; return; }
  derive();
  const list = _filterCerts(), countEl = $('#certs-count');
  if (countEl) countEl.textContent = list.length + ' cert' + (list.length !== 1 ? 's' : '');
  if (tab === 'expiring') main.insertAdjacentHTML('beforeend', radarHtml(list));
  if (tab === 'drafts') main.insertAdjacentHTML('beforeend', bulkHtml(list));
  if (P.layout === 'table') {
    main.insertAdjacentHTML('beforeend', sumHtml(list, tab));
    const holder = document.createElement('div'); main.appendChild(holder);
    const b = $('#certs-body'); b.id = 'certs-body-hold'; holder.id = 'certs-body';
    try { O._renderCerts(); } finally { holder.id = ''; b.id = 'certs-body'; }
  } else {
    updateRelAll(list);
    main.insertAdjacentHTML('beforeend', sumHtml(list, tab));
    if (!list.length) main.insertAdjacentHTML('beforeend', emptyHtml(tab === 'expiring' ? 'Nothing needs renewing in this window' : tab === 'drafts' ? 'No drafts waiting' : 'No certificates match', tab === 'expiring' ? 'Try a wider window, or switch off \u201cHide ones I reminded\u201d.' : 'Try removing a filter.'));
    else drawList(main, list, tab);
    // release pills: from the saved answers now, the rest arrive in a moment
    const cache = _certReleaseCache, need = [];
    $$('[data-relcertid]', main).forEach(el => { const id = el.dataset.relcertid; renderReleaseRow(el, cache[id] !== undefined ? cache[id] : null, id); if (cache[id] === undefined) need.push(id); });
    if (need.length) loadRelease(need);
  }
  body.scrollTop = scrollTop;
}

/* ---------- opening links without leaving the page, and the real PDF / email actions ---------- */
function openLink(url, blank) {
  const a = document.createElement('a'); a.href = url; if (blank) { a.target = '_blank'; a.rel = 'noopener'; }
  a.style.display = 'none'; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 500);
}
const certById = id => data().find(c => c.id === id) || null;
async function downloadPdf(c, btn) {
  const old = btn.textContent; btn.disabled = true; btn.textContent = '...';
  try {
    const r = await trpcQuery('certs.pdf', { id: c.id });
    if (!r || !r.url) throw new Error('No PDF link came back');
    const res = await fetch(PROXY + r.url, { credentials: 'include' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob(), url = URL.createObjectURL(blob);
    const name = ((c.cert_type_name || c.cert_type_id || 'Certificate') + ' - ' + (addrOf(c) || 'property')).replace(/[/\\?%*:|"<>]/g, '') + '.pdf';
    const a = document.createElement('a'); a.href = url; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) { toast('Could not download the PDF: ' + (e.message || e)); }
  btn.disabled = false; btn.textContent = old;
}
async function emailCert(c, btn) {
  const old = btn.textContent; btn.disabled = true; btn.textContent = '...';
  let last = null; try { last = await getEmailSent(c.id); } catch {}
  btn.disabled = false; btn.textContent = old;
  let msg = 'Send ' + (c.cert_no || 'this certificate') + ' to the client by email?';
  if (last && last.sent_at) msg += '\n\nLast sent: ' + new Date(last.sent_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + (last.to_email ? ' to ' + last.to_email : '');
  else msg += '\n\n(No earlier email found)';
  if (!confirm(msg)) return;
  btn.disabled = true; btn.textContent = 'Sending...';
  try { await trpcMutate('certs.resendEmail', { id: c.id, force: false }); btn.textContent = 'Sent'; toast('Email sent for ' + (c.cert_no || 'the certificate')); setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 3500); }
  catch (e) { btn.disabled = false; btn.textContent = old; toast('Could not send: ' + (e.message || e)); }
}

/* ---------- the reminder sheet ---------- */
const signGet = () => { try { return localStorage.getItem('gb_certs_sign') || 'GB Electrical Team'; } catch { return 'GB Electrical Team'; } };
const signSet = v => { try { localStorage.setItem('gb_certs_sign', v); } catch {} };
const COMPANY_WORDS = /\b(ltd|limited|lettings|letting|estates?|properties|property|homes?|management|agency|agents?|group|llp|services|housing|association|trust|council|holdings|developments?|construction|builders?|co|company|plc|partners?)\b/i;
// names are often saved in capitals (SAMPLE): say "Sample" in the message
const properCase = s => s.toLowerCase().replace(/(^|[-'])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const capsOnly = s => (/^[A-Z][A-Z'\-]{2,}$/.test(s) ? properCase(s) : s);                     // IVY -> Ivy, leaves "of" and "McDonald" alone
const softCase = s => (/^[a-z][a-z'\-]*$/.test(s) || /^(MR|MRS|MS|DR|MX)\.?$/.test(s) ? properCase(s) : capsOnly(s));
function greetName(n) {
  n = String(n || '').trim(); if (!n) return 'there';
  if (COMPANY_WORDS.test(n)) return n.split(/\s+/).map(capsOnly).join(' ');
  const w = n.split(/\s+/);
  if (/^(mr|mrs|ms|miss|dr|mx)\.?$/i.test(w[0]) && w[1]) return softCase(w[0]) + ' ' + softCase(w[1]);
  return softCase(w[0]);
}
function certLine(c) {
  const d = info(c).days, when = d < 0 ? 'ran out on ' : d === 0 ? 'runs out today, ' : 'runs out on ';
  return '- ' + tOf(c).name + ' at ' + (addrOf(c) || 'the property') + ': ' + when + fmtD(c.expiry_date);
}
function buildMsg(ct, certs, sign) {
  const intro = certs.length === 1
    ? 'This is GB Electrical. Your ' + tOf(certs[0]).name + ' certificate at ' + (addrOf(certs[0]) || 'the property') + ' ' + (info(certs[0]).days < 0 ? 'ran out on ' : info(certs[0]).days === 0 ? 'runs out today, ' : 'runs out on ') + fmtD(certs[0].expiry_date) + '.'
    : 'This is GB Electrical. These certificates are due for renewal:\n' + certs.map(certLine).join('\n');
  return 'Hi ' + greetName(ct.name) + ',\n\n' + (certs.length ? intro : 'This is GB Electrical.') + '\n\nWhen would suit you for us to come and renew ' + (certs.length === 1 ? 'it' : 'them') + '? Just reply here and we will book a date.\n\nThank you,\n' + sign;
}
function clientCerts(cid) {
  return data().filter(c => contactOf(c).id === cid && c.status === 'issued' && info(c).latest && info(c).days != null && info(c).days <= 365 && !isHidden(c.id)).sort((a, b) => info(a).days - info(b).days);
}
function nextClientId(cur, done) {
  const seen = new Set();
  for (const c of _filterCerts()) {
    const id = contactOf(c).id; if (!id || seen.has(id)) continue; seen.add(id);
    if (id === cur || (done && done.has(id)) || !canRemind(c)) continue;
    if (clientCerts(id).some(x => remOf(x.id) && Date.now() - remOf(x.id).t < 14 * DAY)) continue;
    return id;
  }
  return null;
}
function openRemind(cid, preId, done) {
  const certs = clientCerts(cid), all = data().find(c => contactOf(c).id === cid);
  const ct = all ? contactOf(all) : {};
  if (!ct.id) { toast('That client could not be found'); return; }
  const sel = new Set(certs.filter(c => (preId ? c.id === preId : info(c).days <= P.win)).map(c => c.id));
  if (!sel.size && certs.length) sel.add(certs[0].id);
  RS.open = { type: 'remind', cid, sel, edited: false, done: done || new Set([cid]) };
  paintRemind();
}
function remindMsg() { const s = RS.open, ct = contactOfId(s.cid); return buildMsg(ct, clientCerts(s.cid).filter(c => s.sel.has(c.id)), $('#cp-sign') ? $('#cp-sign').value.trim() || signGet() : signGet()); }
const contactOfId = cid => { const c = data().find(x => contactOf(x).id === cid); return c ? contactOf(c) : {}; };
function paintRemind() {
  const s = RS.open, ct = contactOfId(s.cid), certs = clientCerts(s.cid), ph = ukPhone(ct.phone);
  const hidden = data().filter(c => contactOf(c).id === s.cid && isHidden(c.id)).length;
  sheetOpen('<div class="bh"><div class="t"><b>Remind ' + esc(ct.name || 'client') + '</b><small>' + esc([ct.phone, ct.email].filter(Boolean).join(' \u00b7 ') || 'No phone or email on file') + '</small></div><button type="button" class="cp-x" data-s="close" aria-label="Close">\u00d7</button></div>' +
    '<div class="bb"><div class="cp-sec">Which certificates to mention</div>' +
    (certs.length ? certs.map(c => { const l = lifeOf(c), r = remOf(c.id); return '<label class="cp-pick"><input type="checkbox" data-s="pick" data-id="' + esc(c.id) + '"' + (s.sel.has(c.id) ? ' checked' : '') + '><span class="m"><b>' + esc(tOf(c).name) + ' \u00b7 ' + esc(addrOf(c) || 'No address') + '</b><small style="color:' + LIFE_COL[l.k] + ';font-weight:700">' + esc(l.t) + '</small><small>Expiry ' + esc(fmtD(c.expiry_date)) + (r ? ' \u00b7 you marked a reminder ' + esc(ago(r.t)) + (r.how ? ' (' + esc(r.how) + ')' : '') : '') + '</small></span></label>'; }).join('') : '<div class="cp-info">Nothing for this client is due within a year.</div>') +
    (hidden ? '<div class="cp-info">' + plural(hidden, 'hidden certificate') + ' not shown.</div>' : '') +
    '<div class="cp-sec">Message (you can change the words)</div><textarea id="cp-msg" spellcheck="true">' + esc(remindMsg()) + '</textarea>' +
    '<div class="cp-info">Sign off as <input id="cp-sign" value="' + esc(signGet()) + '" style="background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:4px 8px;font-size:13px;width:200px"> (kept on this device)</div>' +
    '<div class="cp-actrow foot"><button type="button" class="cp-b wa" data-s="wa"' + (ph ? '' : ' disabled title="No phone number on file"') + '>WhatsApp</button>' +
    '<button type="button" class="cp-b blu" data-s="mail"' + (ct.email ? '' : ' disabled title="No email on file"') + '>Email</button>' +
    '<button type="button" class="cp-b" data-s="copy">Copy words</button>' +
    '<button type="button" class="cp-b" data-s="called">I phoned them</button>' +
    '<button type="button" class="cp-b" data-s="other">Done another way</button>' +
    (nextClientId(s.cid, s.done) ? '<button type="button" class="cp-b pri" data-s="next">Next client \u2192</button>' : '') + '</div>' +
    '<div class="cp-info">WhatsApp and your mail app open with these words ready. Nothing is sent until you press Send there. This page cannot tell whether you did, so it marks the reminder as soon as you tap, and writes a short note on the job so every device shows it.</div></div>');
}
function doRemind(how) {
  const s = RS.open; if (!s || s.type !== 'remind') return;
  const ids = Array.from(s.sel); if (!ids.length) { toast('Tick at least one certificate'); return; }
  const ct = contactOfId(s.cid), msg = ($('#cp-msg') || {}).value || remindMsg();
  signSet(($('#cp-sign') || {}).value || signGet());
  if (how === 'WhatsApp') { const ph = ukPhone(ct.phone); if (!ph) return; openLink('https://wa.me/' + ph + '?text=' + encodeURIComponent(msg), true); }
  else if (how === 'email' && ct.email && window.gbMail && window.gbMail.ready()) {
    // sent from the company address by GB Diary itself (Brevo); the reminder is marked only once it has really gone
    const certsPicked = ids.map(certById).filter(Boolean);
    window.gbMail.compose({ title: 'Email ' + (ct.name || 'client'), to: ct.email, name: ct.name, subject: 'Certificate renewal - GB Electrical', text: msg, kind: 'certificate', refs: certsPicked.map(c => c.cert_no).filter(Boolean) }).then(r => {
      if (r && r.sent) finishRemind(ids, 'email', how);
      else if (r && r.mailApp) { openLink('mailto:' + encodeURIComponent(ct.email).replace(/%40/g, '@') + '?subject=' + encodeURIComponent('Certificate renewal - GB Electrical') + '&body=' + encodeURIComponent(msg)); finishRemind(ids, 'email', how); }
    });
    return;
  }
  else if (how === 'email') { if (!ct.email) return; openLink('mailto:' + encodeURIComponent(ct.email).replace(/%40/g, '@') + '?subject=' + encodeURIComponent('Certificate renewal - GB Electrical') + '&body=' + encodeURIComponent(msg)); }
  else if (how === 'copy') { copyText(msg); toast('Words copied'); return; }
  finishRemind(ids, how === 'email' ? 'email' : how === 'WhatsApp' ? 'WhatsApp' : how === 'called' ? 'phone' : 'other', how);
}
function finishRemind(ids, mark, how) {
  markReminded(ids, mark);
  const shared = queueReminderNotes(ids.map(certById).filter(Boolean), how === 'other' ? 'other' : how);
  toast('Marked as reminded (' + (how === 'called' ? 'phone' : how === 'other' ? 'another way' : how) + ')' + (shared ? ' and saved on the job so everyone sees it' : ' on this device only (no job to write a note on)'));
  renderSoon(); if (RS.open && RS.open.type === 'remind') paintRemind();
}
function copyText(t) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t); return; } } catch {}
  const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch {} ta.remove();
}

/* ---------- client history ---------- */
function openHistory(cid) {
  const ct = contactOfId(cid); if (!ct.id) { toast('That client could not be found'); return; }
  const mine = data().filter(c => contactOf(c).id === cid), props = new Map();
  mine.forEach(c => { const k = (c.property && (c.property.id || c.property.address)) || 'none'; if (!props.has(k)) props.set(k, { name: addrOf(c) || 'No address', items: [] }); props.get(k).items.push(c); });
  props.forEach(p => p.items.sort((a, b) => (b.issue_date || b.created_at || '').localeCompare(a.issue_date || a.created_at || '')));
  const wj = (_waitingCertJobs || []).filter(j => (j.contact_id && j.contact_id === cid) || (jobClient(j) && jobClient(j) === ct.name));
  const ph = ukPhone(ct.phone), due = clientCerts(cid);
  RS.open = { type: 'history', cid };
  sheetOpen('<div class="bh"><div class="t"><b>' + esc(ct.name || 'Client') + '</b><small>' + esc([ct.phone, ct.email].filter(Boolean).join(' \u00b7 ') || 'No phone or email on file') + ' \u00b7 ' + plural(mine.length, 'certificate') + ' in ' + plural(props.size, 'property', 'properties') + '</small></div><button type="button" class="cp-x" data-s="close" aria-label="Close">\u00d7</button></div><div class="bb">' +
    '<div class="cp-actrow" style="margin:0 0 6px">' + (ph ? '<a class="cp-b" href="tel:+' + ph + '">Call</a><a class="cp-b wa" href="https://wa.me/' + ph + '" target="_blank" rel="noopener">WhatsApp</a>' : '') +
    (ct.email ? '<a class="cp-b blu" href="mailto:' + esc(ct.email) + '">Email</a>' : '') + (due.length ? '<button type="button" class="cp-b pri" data-s="hremind" data-cid="' + esc(cid) + '">Remind about ' + plural(due.length, 'certificate') + '</button>' : '') +
    '<button type="button" class="cp-b" data-s="hfilter" data-cid="' + esc(cid) + '">Show only this client in the list</button></div>' +
    (wj.length ? '<div class="cp-sec">Jobs waiting for a certificate (' + wj.length + ')</div>' + wj.map(j => '<div class="cp-prow" data-s="hjob" data-id="' + esc(j.id) + '"><b>Job ' + esc(j.job_no || '') + '</b><span>' + esc(jobAddr(j)) + '</span><span class="sp"></span><span class="cp-pill amb">' + esc(j.status || '') + '</span></div>').join('') : '') +
    '<div class="cp-sec">Certificates by property</div>' +
    Array.from(props.values()).map(p => '<div class="cp-prop"><h5>' + esc(p.name) + '</h5>' + p.items.map(c => { const l = lifeOf(c); return '<div class="cp-prow" data-s="hopen" data-id="' + esc(c.id) + '"><span class="cp-type" style="background:' + tCol(c.cert_type_id) + '">' + esc(tShort(c.cert_type_id, c.cert_type_name)) + '</span><span class="cp-no">' + esc(c.cert_no || 'No number') + '</span><span class="sp"></span><span class="cp-dt">' + (c.status === 'draft' ? 'not issued' : esc(fmtD(c.issue_date)) + ' \u2192 ' + esc(c.no_expiry ? 'no expiry' : fmtD(c.expiry_date))) + '</span><span class="cp-pill" style="color:' + LIFE_COL[l.k] + '">' + esc(l.t) + '</span></div>'; }).join('') + '</div>').join('') + '</div>');
}

/* ---------- issuing drafts in bulk ---------- */
async function openIssue() {
  const list = _filterCerts().filter(c => S.sel.has(c.id) && c.status === 'draft');
  if (!list.length) { toast('Tick at least one draft first'); return; }
  if (!jobsMap()) { toast('Checking the jobs and invoices\u2026'); try { await loadAllJobsCache(false); } catch (e) { /* the sheet still opens, just without the invoice warnings */ } }
  const unpaid = list.filter(c => { const j = jobOfCert(c); return j && j.has_live_invoice && j.invoice_paid !== true; }).length;
  const noEmail = list.filter(c => !contactOf(c).email).length;
  const notDone = list.filter(c => { const j = jobOfCert(c); return j && !JOB_DONE.test(j.status || ''); }).length;
  RS.open = { type: 'issue', ids: list.map(c => c.id), running: false };
  sheetOpen('<div class="bh"><div class="t"><b>Issue ' + plural(list.length, 'certificate') + '</b><small>Read this, then confirm</small></div><button type="button" class="cp-x" data-s="close" aria-label="Close">\u00d7</button></div><div class="bb">' +
    '<div class="cp-info" style="font-size:13px;color:var(--text)">Each one gets its certificate number, its PDF, and is locked so it cannot be edited. The portal sets the dates itself. If the client has an email on file and the portal\u2019s payment rule allows it, the portal also emails the client. This cannot be undone from here.</div>' +
    (notDone ? '<div class="cp-pill amb" style="margin:6px 0;display:block;white-space:normal;font-size:12.5px;padding:5px 10px;border-radius:8px">' + plural(notDone, 'job') + ' not finished yet</div>' : '') +
    (unpaid ? '<div class="cp-pill amb" style="margin:6px 0;display:block;white-space:normal;font-size:12.5px;padding:5px 10px;border-radius:8px">' + plural(unpaid, 'invoice') + ' not paid: the portal may hold the email back until it is</div>' : '') +
    (noEmail ? '<div class="cp-pill amb" style="margin:6px 0;display:block;white-space:normal;font-size:12.5px;padding:5px 10px;border-radius:8px">' + plural(noEmail, 'client') + ' with no email, so nobody is emailed</div>' : '') +
    '<div class="cp-sec">The certificates</div>' + list.map(c => '<div class="cp-prow" style="cursor:default;border:1px solid var(--border);border-radius:8px;margin-bottom:5px"><span class="cp-type" style="background:' + tCol(c.cert_type_id) + '">' + esc(tShort(c.cert_type_id, c.cert_type_name)) + '</span><b>' + esc(certAddr(c)) + '</b><span class="cp-dt">' + esc(contactOf(c).name || 'No client') + '</span><span class="sp"></span><span data-st="' + esc(c.id) + '" class="cp-pill">Waiting</span></div>').join('') +
    '<div class="cp-actrow" id="cp-issue-acts"><button type="button" class="cp-b pri" data-s="doissue">Issue ' + plural(list.length, 'certificate') + '</button><button type="button" class="cp-b" data-s="close">Cancel</button></div><div id="cp-issue-sum" class="cp-info" style="font-size:13px"></div></div>');
}
async function runIssue(ids) {
  const st = RS.open; if (!st || st.type !== 'issue' || st.running) return;
  st.running = true;
  const acts = $('#cp-issue-acts'); if (acts) acts.innerHTML = '<span class="cp-info">Issuing, please keep this open\u2026</span>';
  let ok = 0, bad = 0; const failed = []; let firstErr = '';
  for (const id of ids) {
    const cell = $('[data-st="' + id + '"]'); if (cell) { cell.textContent = 'Issuing\u2026'; cell.className = 'cp-pill pur'; }
    try { await trpcMutate('certs.issue', { id }); ok++; S.sel.delete(id); if (cell) { cell.textContent = 'Issued'; cell.className = 'cp-pill grn'; } }
    catch (e) { bad++; failed.push(id); if (!firstErr) firstErr = e.message || String(e); if (cell) { cell.textContent = 'Not issued: ' + (e.message || 'error'); cell.className = 'cp-pill red'; cell.style.whiteSpace = 'normal'; } }
  }
  st.running = false; st.ids = failed;
  const sum = $('#cp-issue-sum'); if (sum) sum.textContent = ok + ' issued' + (bad ? ', ' + bad + ' not issued (' + firstErr + ')' : '') + '. The list below refreshes when you close this.';
  if (acts) acts.innerHTML = (bad ? '<button type="button" class="cp-b pri" data-s="retryissue">Try the ' + bad + ' that failed again</button>' : '') + '<button type="button" class="cp-b" data-s="doneissue">Done</button>';
}

/* ---------- reloading ---------- */
async function fetchAllCerts() {
  const PS = 100, first = await trpcQuery('certs.list', { pageSize: PS, page: 1 });
  let all = (first && first.certs) || [];
  const total = (first && first.total) || all.length, pages = Math.ceil(total / PS);
  if (pages > 1) { const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => trpcQuery('certs.list', { pageSize: PS, page: i + 2 }))); rest.forEach(r => { all = all.concat((r && r.certs) || []); }); }
  const seen = new Set(); all = all.filter(c => c && c.id != null && !seen.has(c.id) && seen.add(c.id));
  if (all.length < total) throw new Error('short');
  return all;
}
// after something was issued or a PDF added: drop the copy, load the certificates again, then the waiting jobs (they change too)
async function reloadAll() {
  _certsData = null;
  try { await _loadCerts(true); await _loadWaitingCertJobs(true); _updateCertTabCounts(); if (view === 'certs') render(); } catch (e) { /* the loaders show their own errors */ }
}
let soft = null;
async function softReload() {
  if (soft) return soft;
  soft = (async () => {
    try {
      const all = await fetchAllCerts();
      _certsData = all; S.loadedAt = Date.now(); S.relFail.clear(); derive();
      _updateCertTabCounts(); render(); _arAutoRelease(all); syncReminded();
      loadRelease(all.filter(c => c.status === 'issued').map(c => c.id));
      _loadWaitingCertJobs(true).then(() => { _updateCertTabCounts(); if (view === 'certs') render(); }).catch(() => {});
    } catch (e) { /* keep what is on screen */ }
  })();
  try { await soft; } finally { soft = null; }
}

/* ---------- CSV of the list on screen ---------- */
function csvCell(v) {
  if (typeof v === 'number') return String(v);
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
const csvPhone = p => String(p || '').replace(/^\s*\+/, '00');
function exportCsv() {
  let head, rows, name;
  if (_certsTab === 'waiting') {
    const L = waitItems();
    head = ['Job no', 'Address', 'Client', 'Engineer', 'Job status', 'Days waiting', 'Certificates needed', 'Draft ready', 'Invoice paid'];
    rows = L.map(w => [w.j.job_no, jobAddr(w.j), jobClient(w.j), jobEng(w.j), w.j.status, w.days == null ? '' : w.days, w.need.map(t => tShort(t)).join(' + '), w.dr.length ? 'Yes' : 'No', w.j.invoice_paid === true ? 'Yes' : w.j.has_live_invoice ? 'No' : '']);
    name = 'jobs-waiting-for-certificate';
  } else {
    const list = _filterCerts(), cache = _certReleaseCache;
    head = ['Certificate no', 'Type', 'Status', 'Address', 'Postcode', 'Client', 'Phone', 'Email', 'Job no', 'Issue date', 'Expiry date', 'Days to expiry', 'How it is doing', 'Release', 'PDF', 'Problems', 'Reminder marked on this device'];
    rows = list.map(c => { const ct = contactOf(c), p = c.property || {}, i = info(c), r = remOf(c.id); return [c.cert_no, tOf(c).name, c.status, p.address, p.postcode, ct.name, csvPhone(ct.phone), ct.email, c.job && c.job.job_no, c.issue_date, c.no_expiry ? '' : c.expiry_date, i.days == null ? '' : i.days, lifeOf(c).t, cache[c.id] || '', c.has_pdf ? 'Yes' : 'No', (c.integrity_issues || []).map(x => typeof x === 'string' ? x : (x.message || '')).join('; '), r ? new Date(r.t).toISOString().slice(0, 10) + (r.how ? ' ' + r.how : '') : '']; });
    name = 'certificates-' + _certsTab;
  }
  const text = '\ufeff' + [head].concat(rows).map(r => r.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name + '-' + new Date().toISOString().slice(0, 10) + '.csv'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  toast(plural(rows.length, 'row') + ' saved to a CSV file');
}

/* ---------- views: filters in one tap ---------- */
const BUILTIN = [
  ['Renewal radar: next 60 days', { tab: 'expiring', win: 60 }],
  ['Already expired', { tab: 'expiring', win: 60, x: { dmax: -1 } }],
  ['Clients with no email, due within a year', { tab: 'all', x: { dmax: 365, flag: 'noemail' } }],
  ['Drafts to issue', { tab: 'drafts' }],
  ['Jobs waiting for a certificate', { tab: 'waiting' }],
  ['Needs attention (no PDF or issues)', { tab: 'all', x: { flag: 'problems' } }],
  ['Held back from clients', { tab: 'all', x: { rel: 'held' } }],
];
const savedViews = () => jget(VK, []);
const capture = () => ({ tab: _certsTab, type: _certsTypeFilter, client: _certsClientFilter, sort: _certsSort, df: _certsDateFrom, dt: _certsDateTo, q: _certsSearch, x: Object.assign({}, X), layout: P.layout, group: groupMode(), win: P.win });
function resetFilters() { _certsSearch = ''; _certsTypeFilter = ''; _certsClientFilter = ''; _certsContactIds = null; _certsDateFrom = ''; _certsDateTo = ''; clearX(); S.sel.clear(); }
function syncInputs() {
  const set = (id, v) => { const e = document.getElementById(id); if (e && e.value !== v) e.value = v; };
  set('certs-search', _certsSearch); set('certs-type-filter', _certsTypeFilter); set('certs-client-filter', _certsClientFilter); set('certs-date-from', _certsDateFrom); set('certs-date-to', _certsDateTo); set('certs-sort', _certsSort);
  const tt = $('#certs-till-today');
  if (tt) { const on = _certsDateTo === new Date().toISOString().slice(0, 10); tt.style.background = on ? '#d10023' : 'var(--bg2)'; tt.style.color = on ? '#fff' : 'var(--text3)'; tt.style.borderColor = on ? '#d10023' : 'var(--border)'; }
  $$('#certs-tabs .dst').forEach(b => b.classList.toggle('dst-active', b.dataset.tab === _certsTab));
  const ps = $('#cp-psearch'); if (ps && ps.value !== _certsSearch) ps.value = _certsSearch;
}
async function applyState(st) {
  resetFilters();
  if (st.tab) _certsTab = st.tab;
  _certsTypeFilter = st.type || ''; _certsClientFilter = st.client || ''; _certsDateFrom = st.df || ''; _certsDateTo = st.dt || ''; _certsSort = st.sort || 'newest'; _certsSearch = st.q || '';
  Object.assign(X, X0, st.x || {});
  if (st.layout) P.layout = st.layout;
  if (st.win) P.win = st.win;
  if (st.group) P.group[_certsTab] = st.group;
  syncInputs();
  if (_certsClientFilter) { try { await _loadCertsContactFilter(_certsClientFilter); } catch {} }
  render();
}
function applyTile(id) {
  const t = tileSpecs().find(x => x.id === id); if (!t) return;
  const on = tileOn(t);
  resetFilters();
  if (on) { _certsTab = 'all'; } else { _certsTab = t.tab; Object.assign(X, t.x); if (t.win && P.win < t.win) P.win = t.win; }
  syncInputs(); render();
  const b = $('#certs-body'); if (b) b.scrollTop = 0;
}
function showViews(btn) {
  $$('.cp-menu').forEach(m => m.remove());
  const m = document.createElement('div'); m.className = 'cp-menu';
  const sv = savedViews();
  m.innerHTML = '<h6>Quick views</h6>' + BUILTIN.map((b, i) => '<button type="button" data-v="b' + i + '">' + esc(b[0]) + '</button>').join('') +
    (sv.length ? '<h6>My saved views</h6>' + sv.map((v, i) => '<div style="display:flex"><button type="button" data-v="s' + i + '" style="flex:1">' + esc(v.name) + '</button><button type="button" data-v="d' + i + '" title="Remove this saved view" style="width:36px;justify-content:center">\u00d7</button></div>').join('') : '') +
    '<h6>Save what is on screen</h6><div class="row"><input id="cp-vname" placeholder="Name this view" maxlength="40"><button type="button" class="cp-b pri" data-v="save">Save</button></div>';
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  if (!isPhone()) { m.style.position = 'fixed'; m.style.left = Math.min(r.left, innerWidth - 350) + 'px'; m.style.top = (r.bottom + 4) + 'px'; }
  m.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if (!b) return; const v = b.dataset.v;
    if (v === 'save') { const n = ($('#cp-vname', m).value || '').trim(); if (!n) { $('#cp-vname', m).focus(); return; } const arr = savedViews().filter(x => x.name !== n); arr.push({ name: n, st: capture() }); jset(VK, arr); m.remove(); toast('View saved on this device: ' + n); return; }
    m.remove();
    if (v[0] === 'b') applyState(BUILTIN[+v.slice(1)][1]);
    else if (v[0] === 's') applyState(savedViews()[+v.slice(1)].st);
    else if (v[0] === 'd') { const arr = savedViews(); arr.splice(+v.slice(1), 1); jset(VK, arr); toast('Saved view removed'); }
  });
}

/* ---------- clicks ---------- */
function handleAction(b, e) {
  const a = b.dataset.a, id = b.dataset.id, cid = b.dataset.cid;
  if (a === 'views') return showViews(b);
  if (a === 'csv') return exportCsv();
  if (a === 'fold') { P.fold = !foldOn(); savePrefs(); paintBar(); return; }
  if (a === 'overview') { P.overview = !P.overview; savePrefs(); paintBar(); paintOverview(); return; }
  if (a === 'filters') { document.body.classList.add('cp-fopen'); return; }
  if (a === 'filtersx') { document.body.classList.remove('cp-fopen'); return; }
  if (a === 'refresh') { toast('Refreshing\u2026'); return softReload(); }
  if (a === 'clearall') { resetFilters(); _certsSort = 'newest'; syncInputs(); render(); return; }
  if (a === 'xchip') { const k = b.dataset.k; if (k === 'status') X.status = ''; else if (k === 'noexp') X.noexp = false; else if (k === 'dd') { X.dmin = null; X.dmax = null; } else if (k === 'month') X.month = ''; else if (k === 'rel') X.rel = ''; else if (k === 'flag') X.flag = ''; return render(); }
  if (a === 'more') { S.lim += isPhone() ? 30 : 60; return render(); }
  if (a === 'open') { const c = certById(id); if (c) { sheetClose(); _openCertDetail(c); } return; }
  if (a === 'pdf') { const c = certById(id); if (c) downloadPdf(c, b); return; }
  if (a === 'email') { const c = certById(id); if (c) emailCert(c, b); return; }
  if (a === 'remind') { openRemind(cid || contactOf(certById(id) || {}).id, id && !cid ? id : null); return; }
  if (a === 'remindnext') { const n = nextClientId(null, null); if (n) openRemind(n, null, new Set()); else toast('Everyone in this list has been reminded'); return; }
  if (a === 'hist') { openHistory(cid); return; }
  if (a === 'hide') { const h = hiddenSet(); h[id] = Date.now(); jset(HK, h); toast('Hidden from the radar. Tick \u201cShow hidden\u201d to see it again.'); _updateCertTabCounts(); return render(); }
  if (a === 'unhide') { const h = hiddenSet(); delete h[id]; jset(HK, h); _updateCertTabCounts(); return render(); }
  if (a === 'job') { openJobDetail(id); return; }
  if (a === 'selall') { _filterCerts().forEach(c => { if (c.status === 'draft') S.sel.add(c.id); }); return render(); }
  if (a === 'selnone') { S.sel.clear(); return render(); }
  if (a === 'selready') { S.sel.clear(); _filterCerts().forEach(c => { const j = jobOfCert(c); if (c.status === 'draft' && j && JOB_DONE.test(j.status || '')) S.sel.add(c.id); }); return render(); }
  if (a === 'issuesel') { openIssue(); return; }
}
function onClick(e) {
  if (e.target.closest('a[href]')) return;                       // phone, WhatsApp, mail and portal links just open
  const b = e.target.closest('[data-a]');
  if (b && b.closest('#view-certs')) { if (b.tagName === 'BUTTON' || b.tagName === 'A') e.preventDefault(); handleAction(b, e); return; }
  const ck = e.target.closest('[data-sel]');
  if (ck) { if (ck.checked) S.sel.add(ck.dataset.sel); else S.sel.delete(ck.dataset.sel); const card = ck.closest('.cp-card,.cp-row'); if (card) card.classList.toggle('sel', ck.checked); const ib = $('[data-a="issuesel"]'); if (ib) { const n = S.sel.size; ib.disabled = !n; ib.textContent = 'Issue ' + (n ? plural(n, 'selected certificate') : 'selected') + '\u2026'; } return; }
  const tile = e.target.closest('[data-tile]'); if (tile) return applyTile(tile.dataset.tile);
  const mo = e.target.closest('[data-month]');
  if (mo) { const k = mo.dataset.month; const on = X.month === k; resetFilters(); _certsTab = 'all'; if (!on) X.month = k; syncInputs(); return render(); }
  const ty = e.target.closest('[data-type]');
  if (ty) { _certsTypeFilter = _certsTypeFilter === ty.dataset.type ? '' : ty.dataset.type; syncInputs(); return render(); }
  const lay = e.target.closest('.cp-seg[data-k="layout"] [data-v]'); if (lay) { P.layout = lay.dataset.v; return render(); }
  const win = e.target.closest('.cp-seg[data-k="win"] [data-v]'); if (win) { P.win = +win.dataset.v; _updateCertTabCounts(); return render(); }
  const so = e.target.closest('.cp-rh .s'); if (so) { const asc = so.dataset.sa, desc = so.dataset.sd; _certsSort = (_certsSort === asc && asc !== desc) ? desc : asc; syncInputs(); return render(); }
  const gh = e.target.closest('.cp-gh');
  if (gh) { const k = _certsTab + '|' + gh.dataset.gm + '|' + gh.dataset.g; if (S.shut.has(k)) S.shut.delete(k); else S.shut.add(k); return render(); }
  if (e.target.closest('button,input,select,textarea,label')) return;
  const card = e.target.closest('.cp-card,.cp-row');
  if (card) { if (card.dataset.c) { const c = certById(card.dataset.c); if (c) _openCertDetail(c); } else if (card.dataset.j) openJobDetail(card.dataset.j); }
}
function onChange(e) {
  const t = e.target;
  if (t.id === 'cp-group') { P.group[_certsTab] = t.value; return render(); }
  if (t.id === 'cp-xstatus') { X.status = t.value; return render(); }
  if (t.id === 'cp-xdue') { const v = t.value; X.noexp = false; X.dmin = null; X.dmax = null; if (v === 'none') X.noexp = true; else if (v === 'expired') X.dmax = -1; else if (v[0] === 'w') X.dmax = +v.slice(1); return render(); }
  if (t.id === 'cp-xrel') { X.rel = t.value; return render(); }
  if (t.id === 'cp-xflag') { X.flag = t.value; return render(); }
  if (t.dataset && t.dataset.k === 'hideRem') { P.hideReminded = t.checked; _updateCertTabCounts(); return render(); }
  if (t.dataset && t.dataset.k === 'showHid') { P.showHidden = t.checked; _updateCertTabCounts(); return render(); }
  if (t.id === 'certs-type-filter' || t.id === 'certs-client-filter' || t.id === 'certs-date-from' || t.id === 'certs-date-to' || t.id === 'certs-sort') setTimeout(renderSoon, 0);   // the old page redraws too; this keeps the saved state in step
}
let qT = 0;
function onInput(e) {
  if (e.target.id === 'cp-psearch') { clearTimeout(qT); const v = e.target.value; qT = setTimeout(() => { _certsSearch = v.trim().toLowerCase(); const s = $('#certs-search'); if (s) s.value = v; render(); }, 140); }
}
function onSheetClick(e) {
  const b = e.target.closest('[data-s]'); if (!b) return;
  const s = b.dataset.s, st = RS.open;
  if (e.target.closest('a[href]') && s !== 'hremind') return;
  if (s === 'close') { if (st && st.running) return; return sheetClose(); }
  if (s === 'pick') return;
  if (s === 'wa') return doRemind('WhatsApp');
  if (s === 'mail') return doRemind('email');
  if (s === 'copy') return doRemind('copy');
  if (s === 'called') return doRemind('called');
  if (s === 'other') return doRemind('other');
  if (s === 'next') { const n = nextClientId(st.cid, st.done); if (n) { st.done.add(n); openRemind(n, null, st.done); } return; }
  if (s === 'hremind') return openRemind(b.dataset.cid);
  if (s === 'hfilter') { const cid = b.dataset.cid, ct = contactOfId(cid); sheetClose(); resetFilters(); _certsTab = 'all'; _certsSearch = (ct.name || '').toLowerCase(); syncInputs(); return render(); }
  if (s === 'hopen') { const c = certById(b.dataset.id); sheetClose(); if (c) _openCertDetail(c); return; }
  if (s === 'hjob') { sheetClose(); return openJobDetail(b.dataset.id); }
  if (s === 'doissue') return runIssue(st.ids);
  if (s === 'retryissue') { st.running = false; const ids = st.ids.slice(); return runIssue(ids); }
  if (s === 'doneissue') { sheetClose(); S.sel.clear(); return reloadAll(); }
}
function onSheetChange(e) {
  const t = e.target, st = RS.open;
  if (t.dataset.s === 'pick' && st && st.type === 'remind') {
    if (t.checked) st.sel.add(t.dataset.id); else st.sel.delete(t.dataset.id);
    const ta = $('#cp-msg'); if (ta && !st.edited) ta.value = remindMsg();
  }
}
function onSheetInput(e) {
  const t = e.target, st = RS.open; if (!st) return;
  if (t.id === 'cp-msg') st.edited = true;
  if (t.id === 'cp-sign') { signSet(t.value); const ta = $('#cp-msg'); if (ta && !st.edited) ta.value = remindMsg(); }
}

/* ---------- the detail pop-up gets the renewal story ---------- */
function enrichDetail(c) {
  const ov = $('#cert-detail-overlay'); if (!ov) return;
  const modal = ov.firstElementChild, bdy = modal && modal.children[1]; if (!bdy || $('.cp-ex', bdy)) return;
  const btnRow = bdy.lastElementChild, l = lifeOf(c), ct = contactOf(c), j = jobOfCert(c);
  const same = data().filter(x => x.id !== c.id && x.property && c.property && x.property.id === c.property.id && x.status !== 'draft').sort((a, b) => (b.issue_date || '').localeCompare(a.issue_date || ''));
  const el = document.createElement('div'); el.className = 'cp-ex';
  el.innerHTML = '<div class="cp-sec">Where it stands</div><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="cp-pill" style="font-size:12px;padding:3px 10px;color:' + LIFE_COL[l.k] + '">' + esc(l.t) + '</span>' + (c.status === 'draft' ? draftPills(c) : flagPills(c, {})) + '</div>' + lifeBar(c) +
    (c.status === 'issued' ? '<div class="cp-sec" style="margin-top:12px">Release to the client</div><div class="rl" data-relcertid="' + esc(c.id) + '" style="display:flex;gap:4px"></div>' : '') +
    '<div class="cp-sec" style="margin-top:12px">Last email sent</div><div class="cp-info" data-last>' + (c.status === 'issued' ? 'Checking\u2026' : 'Not issued yet') + '</div>' +
    (same.length ? '<div class="cp-sec" style="margin-top:12px">Other certificates at this address</div>' + same.slice(0, 8).map(x => { const lx = lifeOf(x); return '<div class="cp-prow" data-s="hopen" data-id="' + esc(x.id) + '" style="border:1px solid var(--border);border-radius:8px;margin-bottom:4px"><span class="cp-type" style="background:' + tCol(x.cert_type_id) + '">' + esc(tShort(x.cert_type_id, x.cert_type_name)) + '</span><span class="cp-no">' + esc(x.cert_no || '') + '</span><span class="sp"></span><span class="cp-dt">' + esc(fmtD(x.issue_date)) + '</span><span class="cp-pill" style="color:' + LIFE_COL[lx.k] + '">' + esc(lx.t) + '</span></div>'; }).join('') : '') +
    '<div class="cp-actrow">' + (ct.id ? '<button type="button" class="cp-b" data-a="hist" data-cid="' + esc(ct.id) + '">Client history</button>' : '') + (canRemind(c) ? '<button type="button" class="cp-b wa" data-a="remind" data-id="' + esc(c.id) + '" data-cid="' + esc(ct.id) + '">Remind client</button>' : '') +
    (c.status === 'issued' ? '<button type="button" class="cp-b blu" data-a="email" data-id="' + esc(c.id) + '">Email certificate</button>' : '') + '</div>';
  bdy.insertBefore(el, btnRow);
  // the old pop-up said "looks good" even when the certificate has run out or is about to (it looked for a bucket name the portal no longer sends)
  const okBox = Array.from(bdy.children).find(x => /No issues found/.test(x.textContent || ''));
  if (okBox && (l.k === 'bad' || l.k === 'hot' || l.k === 'warm')) {
    okBox.textContent = '\u26a0 ' + l.t + ': this one needs renewing';
    okBox.style.background = l.k === 'bad' ? 'rgba(239,68,68,.08)' : 'rgba(245,158,11,.1)'; okBox.style.borderColor = l.k === 'bad' ? 'rgba(239,68,68,.3)' : 'rgba(245,158,11,.3)'; okBox.style.color = l.k === 'bad' ? '#ef4444' : '#b45309';
  }
  const rl = $('[data-relcertid]', el);
  if (rl) { const cache = _certReleaseCache; renderReleaseRow(rl, cache[c.id] !== undefined ? cache[c.id] : null, c.id); if (cache[c.id] === undefined) loadRelease([c.id]).then(() => renderReleaseRow(rl, cache[c.id] !== undefined ? cache[c.id] : null, c.id)); }
  if (c.status === 'issued') getEmailSent(c.id).then(r => { const t = $('[data-last]', el); if (t) t.textContent = r && r.sent_at ? new Date(r.sent_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + (r.to_email ? ' to ' + r.to_email : '') : 'No email on record'; }).catch(() => { const t = $('[data-last]', el); if (t) t.textContent = 'Could not check'; });
}

/* ---------- restoring what the person had last time ---------- */
function restore() {
  const st = jget(SK, null); if (!st) return;
  const keys = (CERT_TABS || []).map(t => t.key);
  if (st.tab && keys.indexOf(st.tab) >= 0) _certsTab = st.tab;
  _certsTypeFilter = st.type || ''; _certsClientFilter = st.client || ''; _certsSort = st.sort || 'newest'; _certsDateFrom = st.df || ''; _certsDateTo = st.dt || '';
  if (_certsClientFilter) _loadCertsContactFilter(_certsClientFilter).then(() => { if (view === 'certs') render(); }).catch(() => {});
}

/* ---------- putting it all in place ---------- */
function install() {
  if (!certsReady()) return false;
  const tabs = CERT_TABS;
  if (!tabs.some(t => t.key === 'drafts')) { const i = tabs.findIndex(t => t.key === 'waiting'); tabs.splice(i < 0 ? 1 : i + 1, 0, { key: 'drafts', label: '\ud83d\udcdd Drafts' }); }
  installFixes(); installFilter(); installLoaders();
  window._renderCerts = render;
  window._openCertDetail = function (c) { O._openCertDetail.apply(this, arguments); try { enrichDetail(c); } catch (e) { /* the old pop-up still works */ } };
  window.openCerts = async function () {
    if (!S.restored) { S.restored = true; restore(); }
    const r = O.openCerts.apply(this, arguments);
    ensureDom(); syncInputs(); paintBar();
    try { await r; } finally { syncInputs(); }
    if (_certsData && S.loadedAt && Date.now() - S.loadedAt > 5 * 60000) softReload();
  };
  // after the pop-up closes, a changed certificate (issued, PDF added) makes the old page drop its copy: load it again
  let hadOv = false;
  new MutationObserver(() => {
    const has = !!document.getElementById('cert-detail-overlay');
    if (has) hadOv = true;
    else if (hadOv) { hadOv = false; if (view === 'certs' && !_certsData) reloadAll(); }
  }).observe(document.body, { childList: true });
  document.addEventListener('click', e => {
    const b = e.target.closest('#cert-detail-overlay .cp-ex [data-a]'); if (b) { e.preventDefault(); handleAction(b, e); return; }
    const r = e.target.closest('#cert-detail-overlay .cp-ex [data-s="hopen"]'); if (r) { const c = certById(r.dataset.id); if (c) _openCertDetail(c); }
  });
  setInterval(() => { if (view === 'certs' && !document.hidden && _certsData && S.loadedAt && Date.now() - S.loadedAt > 5 * 60000) softReload(); }, 60000);
  setInterval(() => { if (view === 'certs' && !document.hidden) { syncReminded(); if (jget(NQ, []).length) flushReminderNotes(); } }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && view === 'certs' && _certsData && S.loadedAt && Date.now() - S.loadedAt > 5 * 60000) softReload(); });
  const mqc = () => { if (view === 'certs') { ensureDom(); render(); } };
  if (MQ.addEventListener) MQ.addEventListener('change', mqc); else MQ.addListener(mqc);
  window.__certsPlus.api = { render, softReload, applyState, capture, info, lifeOf, groupList, waitItems, buildMsg, exportCsv, X, P, S, RS, derive, tileSpecs };
  return true;
}
if (!install()) { window.__certsPlus.failed = true; console.warn('Certificates page extras: the old page was not found, nothing changed.'); }
})();
