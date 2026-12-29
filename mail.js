/* GB Diary - email from the diary through Brevo, and a Conversations page for the replies.
 *
 * What it adds (nothing is removed; with no mail service connected the diary behaves exactly as before):
 *   - window.gbMail.compose(...)  a small "write and send" window. Chase emails and certificate reminders use it, so the email goes out from the
 *     company address (compliance@gbelectricals.co.uk) instead of opening somebody's mail app, and a copy is kept as a conversation.
 *   - Emails > Conversations: every email sent from here and every customer reply, grouped as one conversation per email, with a reply box.
 *   - A count of unread replies on the Emails button.
 * The Brevo key never comes near this file. Everything goes through the small mail service (GB_MAIL_WORKER), which needs the passcode
 * that is typed once per device (Emails > Conversations > Mail service) and is kept on this device only.
 */
(function () {
'use strict';
if (window.gbMail) return;

const CK = 'gb_mail_cfg', TK = 'gb_mail_tab', DEFAULT_URL = 'https://gb-mail.gbmandeep.workers.dev';
const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or blocked */ } };
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cfg = () => Object.assign({ url: DEFAULT_URL, pass: '' }, jget(CK, {}));
const ready = () => !!cfg().pass;
const whoAmI = () => { try { return (typeof user !== 'undefined' && user && (user.name || user.email)) || ''; } catch { return ''; } };
const EMAIL_RE = /^[^\s@<>()"',;:\\]+@[^\s@<>()"',;:\\]+\.[A-Za-z]{2,}$/;

/* ---------- talking to the mail service ---------- */
async function api(path, o) {
  o = o || {};
  const c = cfg(), ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), o.timeout || 25000);
  let r;
  try {
    r = await fetch(String(o.url || c.url).replace(/\/+$/, '') + path, { method: o.method || (o.body ? 'POST' : 'GET'), headers: Object.assign({ 'X-Mail-Pass': o.pass != null ? o.pass : c.pass }, o.body ? { 'Content-Type': 'application/json' } : {}), body: o.body ? JSON.stringify(o.body) : undefined, signal: ctl.signal });
  } catch (e) {
    const err = new Error(e && e.name === 'AbortError' ? 'The mail service took too long to answer.' : 'Could not reach the mail service. Check the internet connection.'); err.net = true; throw err;
  } finally { clearTimeout(timer); }
  let j = null; try { j = await r.json(); } catch { /* not JSON */ }
  if (!r.ok || !j || j.ok === false) { const err = new Error((j && j.error) || ('The mail service answered ' + r.status + '.')); err.status = r.status; throw err; }
  return j;
}

/* ---------- looks ---------- */
function css() {
  if ($('#gm-css')) return;
  const s = document.createElement('style'); s.id = 'gm-css';
  s.textContent = `
.gm-ov{position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:100050;display:flex;align-items:center;justify-content:center;padding:12px}
.gm-box{background:var(--bg2,#fff);color:var(--text,#111);border:1px solid var(--border,#ddd);border-radius:12px;width:min(640px,100%);max-height:94vh;overflow:auto;box-shadow:0 12px 40px rgba(0,0,0,.4);font-size:13px}
.gm-box h3{margin:0;font-size:15px}.gm-hd{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid var(--border,#ddd)}.gm-hd .sp{flex:1}
.gm-x{background:none;border:0;color:var(--text2,#555);font-size:22px;line-height:1;cursor:pointer;padding:2px 8px}
.gm-bd{padding:12px 14px;display:flex;flex-direction:column;gap:8px}.gm-ft{padding:10px 14px;border-top:1px solid var(--border,#ddd);display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.gm-lbl{font-size:11px;font-weight:700;color:var(--text2,#555);text-transform:uppercase;letter-spacing:.03em}
.gm-in,.gm-ta{width:100%;box-sizing:border-box;background:var(--bg,#f0f2f5);color:var(--text,#111);border:1px solid var(--border,#ddd);border-radius:8px;padding:8px 10px;font:inherit;font-size:14px}
.gm-ta{min-height:210px;resize:vertical;line-height:1.45}.gm-in:focus,.gm-ta:focus{outline:2px solid #60a5fa;outline-offset:0}
.gm-b{border:1px solid var(--border,#ddd);background:var(--bg3,#f5f5f5);color:var(--text,#111);border-radius:8px;padding:8px 14px;font-size:13px;font-weight:700;cursor:pointer}
.gm-b.pri{background:#2563eb;border-color:#2563eb;color:#fff}.gm-b.red{background:#e1251b;border-color:#e1251b;color:#fff}.gm-b:disabled{opacity:.55;cursor:default}
.gm-note{font-size:12px;color:var(--text2,#555);line-height:1.45}.gm-err{font-size:12.5px;color:#e1251b;font-weight:600;line-height:1.4}.gm-ok{font-size:12.5px;color:#16a34a;font-weight:600}
.gm-from{font-size:12px;color:var(--text2,#555);background:var(--bg,#f0f2f5);border-radius:8px;padding:6px 10px}
.gm-toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#111;color:#fff;border-radius:10px;padding:10px 16px;z-index:100060;font-size:13px;max-width:92vw;box-shadow:0 6px 24px rgba(0,0,0,.4);cursor:pointer}
.gm-badge{display:inline-block;min-width:16px;padding:0 5px;margin-left:5px;border-radius:9px;background:#e1251b;color:#fff;font-size:10px;font-weight:800;line-height:16px;text-align:center;vertical-align:middle}
#gm-tabs{display:flex;gap:6px;align-items:center;padding:8px 14px;border-bottom:1px solid var(--border,#ddd);flex-shrink:0;flex-wrap:wrap}
#gm-tabs .gm-t{border:1px solid var(--border,#ddd);background:var(--bg2,#fff);color:var(--text2,#555);border-radius:8px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer}
#gm-tabs .gm-t.on{background:#2563eb;border-color:#2563eb;color:#fff}#gm-tabs .sp{flex:1}#gm-tabs .st{font-size:11.5px;color:var(--text2,#555)}
#gm-conv{flex:1;min-height:0;display:none;overflow:hidden}#gm-conv.on{display:flex}
.gm-list{width:340px;flex-shrink:0;border-right:1px solid var(--border,#ddd);display:flex;flex-direction:column;min-height:0}
.gm-lt{padding:8px 10px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;border-bottom:1px solid var(--border,#ddd)}.gm-lt .gm-in{padding:6px 9px;font-size:13px;flex:1;min-width:120px}
.gm-chip{border:1px solid var(--border,#ddd);background:transparent;color:var(--text2,#555);border-radius:14px;padding:3px 10px;font-size:11.5px;font-weight:700;cursor:pointer}.gm-chip.on{background:var(--bg4,#e8e8e8);color:var(--text,#111)}
.gm-rows{flex:1;overflow:auto}.gm-row{display:flex;gap:9px;padding:10px 12px;border-bottom:1px solid var(--border,#ddd);cursor:pointer}.gm-row:hover{background:var(--bg3,#f5f5f5)}.gm-row.sel{background:var(--bg4,#e8e8e8)}
.gm-av{width:34px;height:34px;border-radius:50%;background:#2563eb;color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:14px}
.gm-rb{flex:1;min-width:0}.gm-r1{display:flex;gap:6px;align-items:baseline}.gm-r1 b{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}.gm-r1 small{color:var(--text3,#999);font-size:11px;white-space:nowrap}
.gm-r2,.gm-r3{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--text2,#555)}.gm-r3{color:var(--text3,#999)}.gm-row.un .gm-r1 b,.gm-row.un .gm-r2{color:var(--text,#111);font-weight:800}
.gm-dot{width:9px;height:9px;border-radius:50%;background:#2563eb;flex-shrink:0;align-self:center}
.gm-ref{display:inline-block;background:var(--bg4,#e8e8e8);color:var(--text2,#555);border-radius:6px;padding:0 6px;font-size:10.5px;font-weight:700;margin-right:4px}
.gm-pane{flex:1;min-width:0;display:flex;flex-direction:column;min-height:0}.gm-ph{padding:10px 14px;border-bottom:1px solid var(--border,#ddd);display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.gm-ph .t{flex:1;min-width:160px}.gm-ph .t b{display:block;font-size:14px}.gm-ph .t span{font-size:12px;color:var(--text2,#555)}
.gm-msgs{flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:10px}
.gm-m{max-width:78%;border-radius:12px;padding:8px 12px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word;font-size:13.5px}
.gm-m.in{align-self:flex-start;background:var(--bg3,#f5f5f5);border:1px solid var(--border,#ddd)}.gm-m.out{align-self:flex-end;background:#1d4ed8;color:#fff}
.gm-mm{font-size:11px;opacity:.78;margin-top:4px;display:flex;gap:8px;flex-wrap:wrap}.gm-m.in .gm-mm{color:var(--text2,#555);opacity:1}
.gm-st{font-weight:800}.gm-st.bounced{color:#fecaca;background:#991b1b;border-radius:4px;padding:0 5px}.gm-st.delivered,.gm-st.opened,.gm-st.clicked{color:#bbf7d0}.gm-st.deferred{color:#fde68a}
.gm-rp{border-top:1px solid var(--border,#ddd);padding:10px 14px;display:flex;flex-direction:column;gap:8px}.gm-rp .gm-ta{min-height:86px}
.gm-empty{margin:auto;text-align:center;color:var(--text2,#555);padding:30px;max-width:420px;line-height:1.55}
.gm-back{display:none}body:has(#view-emails.active) #m-fab{display:none!important}
@media (max-width:760px){.gm-list{width:100%;border-right:0}#gm-conv .gm-pane{display:none}#gm-conv.open .gm-list{display:none}#gm-conv.open .gm-pane{display:flex}.gm-back{display:inline-block}.gm-m{max-width:92%}.gm-box{max-height:100vh}.gm-ov{padding:0;align-items:stretch}.gm-box{border-radius:0;width:100%}}
`;
  document.head.appendChild(s);
}
let toastEl = null, toastT = 0;
function toast(msg, onClick) {
  css(); if (toastEl) toastEl.remove(); toastEl = document.createElement('div'); toastEl.className = 'gm-toast'; toastEl.textContent = msg;
  toastEl.onclick = () => { if (onClick) onClick(); toastEl && toastEl.remove(); }; document.body.appendChild(toastEl);
  clearTimeout(toastT); toastT = setTimeout(() => { toastEl && toastEl.remove(); }, 6500);
}
function overlay(html, onClose) {
  css(); const ov = document.createElement('div'); ov.className = 'gm-ov'; ov.innerHTML = '<div class="gm-box" role="dialog" aria-modal="true">' + html + '</div>';
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); if (onClose) onClose(); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
  document.body.appendChild(ov); return { ov, close };
}

/* ---------- connect (once per device) ---------- */
function connect() {
  return new Promise(resolve => {
    const c = cfg();
    const { ov, close } = overlay('<div class="gm-hd"><h3>Mail service</h3><span class="sp"></span><button type="button" class="gm-x" data-a="x" aria-label="Close">\u00d7</button></div>' +
      '<div class="gm-bd"><div class="gm-note">Emails from GB Diary are sent through Brevo from the company address, and customer replies come back here. This needs the passcode of the mail service. It is kept on this device only.</div>' +
      '<label class="gm-lbl" for="gm-url">Mail service address</label><input class="gm-in" id="gm-url" value="' + esc(c.url) + '" autocomplete="off" spellcheck="false">' +
      '<label class="gm-lbl" for="gm-pass">Passcode</label><input class="gm-in" id="gm-pass" type="password" value="' + esc(c.pass) + '" autocomplete="off" spellcheck="false" placeholder="the passcode you chose when you set the service up">' +
      '<div id="gm-cmsg" class="gm-note"></div></div>' +
      '<div class="gm-ft"><button type="button" class="gm-b pri" data-a="save">Test and save</button>' + (c.pass ? '<button type="button" class="gm-b" data-a="hooks" title="Tells Brevo to report delivery and to pass customer replies to the mail service. Safe to press again.">Switch on delivery ticks and replies</button><button type="button" class="gm-b" data-a="off">Disconnect this device</button>' : '') + '<span class="sp" style="flex:1"></span><button type="button" class="gm-b" data-a="x">Close</button></div>', () => resolve(ready()));
    const msg = (t, cls) => { const m = $('#gm-cmsg', ov); m.className = cls || 'gm-note'; m.textContent = t; };
    ov.addEventListener('click', async e => {
      const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
      if (a === 'x') return close();
      if (a === 'hooks') {
        b.disabled = true; msg('Asking Brevo\u2026');
        try { const r = await api('/admin/register', { body: {}, timeout: 40000 }); msg(r.results.map(x => x.label + ': ' + x.done).join('. ') + '.', r.results.some(x => /Brevo said|skipped/.test(x.done)) ? 'gm-err' : 'gm-ok'); }
        catch (x) { msg(x.message, 'gm-err'); }
        b.disabled = false; return;
      }
      if (a === 'off') { jset(CK, { url: cfg().url, pass: '' }); paintAll(); return close(); }
      if (a === 'save') {
        const url = $('#gm-url', ov).value.trim().replace(/\/+$/, ''), pass = $('#gm-pass', ov).value;
        if (!/^https?:\/\//i.test(url)) return msg('The address should start with https://', 'gm-err');
        if (!pass) return msg('Type the passcode.', 'gm-err');
        b.disabled = true; msg('Testing\u2026');
        try {
          const s = await api('/status', { url, pass });
          jset(CK, { url, pass }); S.status = s; paintAll(); poll(true);
          msg('Connected. Emails go out from ' + s.sender + '. ' + (s.hasKey ? '' : 'The Brevo key is NOT set on the service yet, so sending will fail until it is. ') + (s.replies ? 'Customer replies come back here.' : 'Customer replies still go to the normal mailbox (reply tracking is not switched on).') + ' Sent today: ' + s.sentToday + ' of ' + s.limit + '.', s.hasKey ? 'gm-ok' : 'gm-err');
        } catch (x) { msg(x.status === 401 ? 'The passcode is not right.' : x.message, 'gm-err'); }
        b.disabled = false;
      }
    });
    setTimeout(() => { const f = c.pass ? $('#gm-pass', ov) : $('#gm-pass', ov); if (f) f.focus(); }, 30);
  });
}

/* ---------- write and send ---------- */
// compose({ to, name, subject, text, threadId, kind, refs[], title }) -> { sent, threadId } | { mailApp: true } | { cancelled: true }
function compose(o) {
  o = o || {};
  return new Promise(resolve => {
    let done = false; const fin = v => { if (!done) { done = true; resolve(v); } };
    const to = Array.isArray(o.to) ? o.to.join(', ') : String(o.to || '');
    const { ov, close } = overlay('<div class="gm-hd"><h3>' + esc(o.title || (o.threadId ? 'Reply' : 'New email')) + '</h3><span class="sp"></span><button type="button" class="gm-x" data-a="x" aria-label="Close">\u00d7</button></div>' +
      '<div class="gm-bd"><div class="gm-from" id="gm-from">From the company address \u00b7 replies come back to Emails \u203a Conversations</div>' +
      '<label class="gm-lbl" for="gm-to">To</label><input class="gm-in" id="gm-to" value="' + esc(to) + '" autocomplete="off" spellcheck="false" placeholder="name@example.com">' +
      '<label class="gm-lbl" for="gm-cc">Copy to (optional)</label><input class="gm-in" id="gm-cc" autocomplete="off" spellcheck="false" placeholder="name@example.com">' +
      '<label class="gm-lbl" for="gm-sub">Subject</label><input class="gm-in" id="gm-sub" value="' + esc(o.subject || '') + '" autocomplete="off">' +
      '<label class="gm-lbl" for="gm-txt">Message</label><textarea class="gm-ta" id="gm-txt" spellcheck="true">' + esc(String(o.text || '').replace(/\r\n/g, '\n')) + '</textarea>' +
      '<div id="gm-emsg" class="gm-err" style="display:none"></div></div>' +
      '<div class="gm-ft"><button type="button" class="gm-b pri" data-a="send">Send email</button>' + (o.allowMailApp === false ? '' : '<button type="button" class="gm-b" data-a="app">Open in my mail app instead</button>') + '<span style="flex:1"></span><button type="button" class="gm-b" data-a="x">Cancel</button></div>', () => fin({ cancelled: true }));
    const val = id => $('#' + id, ov).value;
    const err = t => { const m = $('#gm-emsg', ov); m.style.display = t ? 'block' : 'none'; m.textContent = t || ''; };
    api('/status').then(s => { S.status = s; const f = $('#gm-from', ov); if (f) f.textContent = 'From ' + s.sender + ' \u00b7 ' + (s.replies ? 'replies come back to Emails \u203a Conversations' : 'replies go to the normal mailbox') + ' \u00b7 sent today ' + s.sentToday + ' of ' + s.limit; }).catch(() => {});
    let sending = false;
    const send = async b => {
      if (sending) return; err('');
      const addrs = val('gm-to').split(/[,;\s]+/).filter(Boolean), cc = val('gm-cc').split(/[,;\s]+/).filter(Boolean);
      if (!addrs.length) return err('Add the email address to send to.');
      const bad = addrs.concat(cc).find(x => !EMAIL_RE.test(x)); if (bad) return err('"' + bad + '" does not look like an email address.');
      if (!val('gm-sub').trim()) return err('Add a subject.'); if (!val('gm-txt').trim()) return err('The message is empty.');
      sending = true; b.disabled = true; b.textContent = 'Sending\u2026';
      try {
        const r = await api('/send', { body: { to: addrs, cc, name: o.name || '', subject: val('gm-sub').trim(), text: val('gm-txt'), threadId: o.threadId || '', kind: o.kind || '', ref: { kind: o.kind || '', nos: o.refs || [] }, who: whoAmI() }, timeout: 45000 });
        done = true; close(); S.lastSent = r.threadId; toast('Email sent' + (r.sentToday ? ' (' + r.sentToday + ' of ' + (r.limit || 250) + ' today)' : '') + '.'); resolve({ sent: true, threadId: r.threadId, messageId: r.messageId }); poll(true);
      } catch (x) {
        sending = false; b.disabled = false; b.textContent = 'Send email';
        err(x.net ? x.message + ' It may or may not have been sent: look in Emails \u203a Conversations before you send it again.' : x.status === 401 ? 'The passcode is not right any more. Close this and open Emails \u203a Conversations \u203a Mail service to enter it again.' : x.message);
      }
    };
    ov.addEventListener('click', e => {
      const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
      if (a === 'x') return close();
      if (a === 'app') { done = true; close(); return resolve({ mailApp: true, to: val('gm-to'), subject: val('gm-sub'), text: val('gm-txt') }); }
      if (a === 'send') send(b);
    });
    ov.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { const b = $('[data-a="send"]', ov); if (b) send(b); } });
    setTimeout(() => { const f = $(to ? '#gm-txt' : '#gm-to', ov); if (f) f.focus(); }, 30);
  });
}

/* ---------- the Conversations page ---------- */
const S = { tab: jget(TK, 'conv'), filter: 'all', q: '', list: [], unread: 0, openId: '', thread: null, err: '', loading: false, status: null, lastUnread: -1, lastSent: '' };
const when = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const t = new Date(), same = d.toDateString() === t.toDateString(); return same ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + (d.getFullYear() !== t.getFullYear() ? ' ' + d.getFullYear() : ''); };
const whenFull = iso => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const initial = t => String((t.name || t.email || '?').trim()[0] || '?').toUpperCase();

function ensureUI() {
  const v = $('#view-emails'); if (!v) return false; css();
  if ($('#gm-tabs')) return true;
  const hdr = $('.app-header', v), body = $('#email-body', v); if (!hdr || !body) return false;
  const t = hdr.querySelector('span[style*="font-weight:800"]'); if (t) t.textContent = 'Emails';
  const tabs = document.createElement('div'); tabs.id = 'gm-tabs';
  tabs.innerHTML = '<button type="button" class="gm-t" data-t="conv">\u2709 Conversations <span id="gm-tb"></span></button><button type="button" class="gm-t" data-t="log">Delivery log (portal emails)</button><span class="sp"></span><span class="st" id="gm-st"></span><button type="button" class="gm-t" data-t="cfg" title="Connect this device to the mail service">\u2699 Mail service</button>';
  const conv = document.createElement('div'); conv.id = 'gm-conv';
  conv.innerHTML = '<div class="gm-list"><div class="gm-lt"><input class="gm-in" id="gm-q" type="search" placeholder="Search name, email, subject, invoice\u2026" autocomplete="off"><button type="button" class="gm-b pri" data-c="new" style="padding:6px 10px">New email</button><button type="button" class="gm-b" data-c="reload" style="padding:6px 10px" title="Check for new replies">\u21bb</button>' +
    '<span style="flex-basis:100%;display:flex;gap:5px"><button type="button" class="gm-chip" data-f="all">All</button><button type="button" class="gm-chip" data-f="unread">Unread</button><button type="button" class="gm-chip" data-f="archived">Archived</button></span></div><div class="gm-rows" id="gm-rows"></div></div><div class="gm-pane" id="gm-pane"></div>';
  hdr.after(tabs); tabs.after(conv);
  tabs.addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; if (b.dataset.t === 'cfg') { connect(); return; } setTab(b.dataset.t); });
  conv.addEventListener('click', onConvClick);
  $('#gm-q', conv).addEventListener('input', e => { S.q = e.target.value; paintList(); });
  conv.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && e.target.id === 'gm-rt') sendReply(); });
  return true;
}
function setTab(t) {
  S.tab = t === 'log' ? 'log' : 'conv'; if (ready()) jset(TK, S.tab);
  const body = $('#email-body'), conv = $('#gm-conv'); if (!body || !conv) return;
  body.style.display = S.tab === 'log' ? '' : 'none'; conv.classList.toggle('on', S.tab === 'conv');
  $$('#gm-tabs [data-t="conv"],#gm-tabs [data-t="log"]').forEach(b => b.classList.toggle('on', b.dataset.t === S.tab));
  if (S.tab === 'conv') { paintAll(); poll(true); }
}
function paintBadge() {
  const n = S.unread || 0;
  $$('[data-view="emails"]').forEach(b => { let s = $('.gm-badge', b); if (n > 0) { if (!s) { s = document.createElement('span'); s.className = 'gm-badge'; b.appendChild(s); } s.textContent = n > 99 ? '99+' : String(n); } else if (s) s.remove(); });
  const tb = $('#gm-tb'); if (tb) tb.innerHTML = n > 0 ? '<span class="gm-badge" style="margin-left:2px">' + (n > 99 ? '99+' : n) + '</span>' : '';
}
function paintAll() { paintBadge(); paintList(); paintPane(); const st = $('#gm-st'); if (st) st.textContent = !ready() ? 'Not connected' : S.err ? S.err : (S.status ? 'Sent today ' + S.status.sentToday + ' of ' + S.status.limit : ''); }
function visibleList() {
  const q = S.q.trim().toLowerCase();
  return S.list.filter(t => (S.filter === 'archived' ? t.archived : !t.archived) && (S.filter !== 'unread' || t.unread > 0) && (!q || [t.name, t.email, t.subject, t.snippet, (t.refs || []).join(' ')].join(' ').toLowerCase().includes(q)));
}
function paintList() {
  const rows = $('#gm-rows'); if (!rows) return;
  $$('#gm-conv [data-f]').forEach(b => b.classList.toggle('on', b.dataset.f === S.filter));
  if (!ready()) { rows.innerHTML = '<div class="gm-empty">This device is not connected to the mail service yet.<br><br><button type="button" class="gm-b pri" data-c="connect">Connect</button></div>'; return; }
  const l = visibleList();
  if (!l.length) { rows.innerHTML = '<div class="gm-empty">' + (S.loading ? 'Loading\u2026' : S.list.length ? 'Nothing matches.' : 'No conversations yet. An email you send from GB Diary, and every reply to it, will appear here.') + '</div>'; return; }
  rows.innerHTML = l.map(t => '<div class="gm-row' + (t.unread ? ' un' : '') + (t.id === S.openId ? ' sel' : '') + '" data-id="' + esc(t.id) + '"><div class="gm-av">' + esc(initial(t)) + '</div><div class="gm-rb"><div class="gm-r1"><b>' + esc(t.name || t.email) + '</b><small>' + esc(when(t.updatedAt)) + '</small></div><div class="gm-r2">' + esc(t.subject) + '</div><div class="gm-r3">' + (t.lastDir === 'out' ? 'You: ' : '') + esc(t.snippet) + '</div>' + ((t.refs || []).length ? '<div style="margin-top:3px">' + t.refs.slice(0, 4).map(r => '<span class="gm-ref">' + esc(r) + '</span>').join('') + (t.refs.length > 4 ? '<span class="gm-ref">+' + (t.refs.length - 4) + '</span>' : '') + '</div>' : '') + '</div>' + (t.unread ? '<span class="gm-dot" title="' + t.unread + ' unread"></span>' : '') + '</div>').join('');
}
const stLabel = m => m.dir !== 'out' ? '' : ({ sent: 'Sent', delivered: 'Delivered', opened: 'Opened', clicked: 'Clicked', deferred: 'Delayed', bounced: 'Not delivered' + (m.reason ? ': ' + m.reason : ''), spam: 'Marked as spam' }[m.status] || 'Sent');
function paintPane() {
  const pane = $('#gm-pane'), conv = $('#gm-conv'); if (!pane || !conv) return;
  conv.classList.toggle('open', !!S.openId);
  const t = S.thread;
  if (!S.openId || !t) { pane.innerHTML = '<div class="gm-empty">' + (ready() ? 'Choose a conversation on the left, or press <b>New email</b>.' : '') + '</div>'; return; }
  const hold = $('#gm-rt'), keep = hold ? hold.value : '';
  const noReplies = S.status && S.status.replies === false;
  pane.innerHTML = '<div class="gm-ph"><button type="button" class="gm-b gm-back" data-c="back">\u2039 Back</button><div class="t"><b>' + esc(t.name || t.email) + '</b><span>' + esc(t.email) + ' \u00b7 ' + esc(t.subject) + '</span>' + ((t.refs || []).length ? '<div style="margin-top:3px">' + t.refs.map(r => '<span class="gm-ref">' + esc(r) + '</span>').join('') + '</div>' : '') + '</div><button type="button" class="gm-b" data-c="unread">Mark unread</button><button type="button" class="gm-b" data-c="archive">' + (t.archived ? 'Move back to inbox' : 'Archive') + '</button></div>' +
    '<div class="gm-msgs" id="gm-msgs">' + t.messages.map(m => '<div class="gm-m ' + (m.dir === 'out' ? 'out' : 'in') + '">' + esc(m.text) + ((m.attachments || []).length ? '<div class="gm-mm">\ud83d\udcce ' + m.attachments.map(a => esc(a.name)).join(', ') + ' (open it in the mailbox)</div>' : '') + '<div class="gm-mm"><span>' + esc(m.dir === 'out' ? (m.who ? 'Sent by ' + m.who : 'Sent') : (m.name || m.from) + (m.auto ? ' (automatic reply)' : '')) + '</span><span>' + esc(whenFull(m.at)) + '</span>' + (m.dir === 'out' ? '<span class="gm-st ' + esc(m.status) + '">' + esc(stLabel(m)) + '</span>' : '') + '</div></div>').join('') + '</div>' +
    '<div class="gm-rp">' + (noReplies ? '<div class="gm-note">Reply tracking is not switched on yet, so a customer\u2019s answer to this email goes to the normal mailbox, not here.</div>' : '') + '<textarea class="gm-ta" id="gm-rt" placeholder="Write a reply to ' + esc(t.name || t.email) + '\u2026 (Ctrl+Enter sends)"></textarea><div id="gm-rerr" class="gm-err" style="display:none"></div><div style="display:flex;gap:8px;align-items:center"><button type="button" class="gm-b pri" data-c="reply">Send reply</button><span class="gm-note">to ' + esc(t.email) + '</span></div></div>';
  const rt = $('#gm-rt'); if (rt && keep) rt.value = keep;
  const ms = $('#gm-msgs'); if (ms) ms.scrollTop = ms.scrollHeight;
}
async function loadList(quiet) {
  if (!ready()) { S.list = []; S.unread = 0; paintAll(); return; }
  if (!quiet) { S.loading = true; paintList(); }
  try {
    const r = await api('/threads?archived=1', { timeout: 20000 });
    S.list = r.threads || []; S.unread = S.list.reduce((n, t) => n + (t.archived ? 0 : t.unread || 0), 0); S.err = ''; S.loading = false;
    if (S.lastUnread >= 0 && S.unread > S.lastUnread) { const n = S.list.filter(t => t.unread && !t.archived).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0]; if (!(S.tab === 'conv' && $('#view-emails.active') && n && n.id === S.openId)) toast('New reply' + (n ? ' from ' + (n.name || n.email) : ''), () => { openConversation(n && n.id); }); }
    S.lastUnread = S.unread;
    if (S.openId) { const cur = S.list.find(t => t.id === S.openId); if (cur && S.thread && String(cur.updatedAt) !== String(S.thread.updatedAt)) await loadThread(S.openId, true); }
  } catch (e) { S.loading = false; S.err = e.status === 401 ? 'Passcode not accepted' : 'Mail service not reachable'; }
  paintAll();
}
async function loadThread(id, keepRead) {
  try { const r = await api('/thread/' + encodeURIComponent(id)); if (S.openId !== id) return; S.thread = r.thread; paintPane(); const row = S.list.find(t => t.id === id); if (!keepRead && row && row.unread) { row.unread = 0; S.unread = S.list.reduce((n, t) => n + (t.archived ? 0 : t.unread || 0), 0); S.lastUnread = S.unread; paintAll(); api('/thread/' + encodeURIComponent(id) + '/read', { method: 'POST', body: {} }).catch(() => {}); } else if (keepRead && r.thread.unread && $('#view-emails.active') && S.tab === 'conv') { api('/thread/' + encodeURIComponent(id) + '/read', { method: 'POST', body: {} }).catch(() => {}); } }
  catch (e) { const pane = $('#gm-pane'); if (pane) pane.innerHTML = '<div class="gm-empty gm-err">' + esc(e.message) + '</div>'; }
}
async function openConversation(id) {
  if (!id) return; if ($('#view-emails') && !$('#view-emails.active')) { try { await switchView('emails'); } catch { /* the page may not be ready */ } }
  ensureUI(); setTab('conv'); S.openId = id; S.thread = null; paintAll(); await loadThread(id);
}
async function sendReply() {
  const t = S.thread, rt = $('#gm-rt'), eb = $('#gm-rerr'), btn = $('[data-c="reply"]'); if (!t || !rt || !btn || btn.disabled) return;
  const text = rt.value.trim(); const err = x => { eb.style.display = x ? 'block' : 'none'; eb.textContent = x || ''; }; err('');
  if (!text) return err('Write the reply first.');
  const subj = /^re:/i.test(t.subject) ? t.subject : 'Re: ' + t.subject; btn.disabled = true; btn.textContent = 'Sending\u2026';
  try { await api('/send', { body: { threadId: t.id, to: [t.email], name: t.name || '', subject: subj, text, who: whoAmI() }, timeout: 45000 }); rt.value = ''; await loadThread(t.id, true); await loadList(true); }
  catch (e) { err(e.net ? e.message + ' It may or may not have been sent: check the conversation before you send it again.' : e.message); }
  const b2 = $('[data-c="reply"]'); if (b2) { b2.disabled = false; b2.textContent = 'Send reply'; }
}
async function onConvClick(e) {
  const row = e.target.closest('.gm-row'); if (row) { S.openId = row.dataset.id; S.thread = null; paintAll(); return loadThread(row.dataset.id); }
  const f = e.target.closest('[data-f]'); if (f) { S.filter = f.dataset.f; return paintList(); }
  const c = e.target.closest('[data-c]'); if (!c) return; const a = c.dataset.c;
  if (a === 'connect') return connect();
  if (a === 'reload') return loadList();
  if (a === 'back') { S.openId = ''; S.thread = null; return paintAll(); }
  if (a === 'new') { const r = await compose({ title: 'New email', kind: 'email', allowMailApp: false }); if (r && r.sent) { await loadList(true); openConversation(r.threadId); } return; }
  if (a === 'reply') return sendReply();
  const t = S.thread; if (!t) return;
  if (a === 'unread') { await api('/thread/' + encodeURIComponent(t.id) + '/unread', { method: 'POST', body: {} }).catch(() => {}); S.openId = ''; S.thread = null; await loadList(true); return; }
  if (a === 'archive') { await api('/thread/' + encodeURIComponent(t.id) + '/archive', { method: 'POST', body: { on: !t.archived } }).catch(() => {}); S.openId = ''; S.thread = null; await loadList(true); }
}

/* ---------- checking for replies in the background ---------- */
let polling = false, lastPoll = 0;
async function poll(force) {
  if (polling || !ready()) return; if (!force && (document.hidden || Date.now() - lastPoll < 40000)) return;
  try { if (typeof user === 'undefined' || !user) return; } catch { return; }
  polling = true; lastPoll = Date.now();
  try { await loadList(true); if (!S.status || force) api('/status').then(s => { S.status = s; paintAll(); }).catch(() => {}); } finally { polling = false; }
}

/* ---------- hooking into the diary ---------- */
function install() {
  if (typeof window.openEmails !== 'function') return false;
  const O = window.openEmails;
  window.openEmails = async function () {
    ensureUI(); const t = $('#gm-tabs'); if (t) t.style.display = '';
    const r = await O.apply(this, arguments);
    ensureUI(); setTab(ready() ? S.tab : 'log'); return r;   // until a device is connected the Emails page opens on the old delivery log, as before
  };
  ensureUI(); paintBadge();
  const rb = $('#email-refresh-btn'); if (rb) rb.addEventListener('click', () => { if (S.tab === 'conv') loadList(); });
  setInterval(() => poll(false), 45000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(false); });
  setTimeout(() => poll(true), 4000);
  return true;
}
window.gbMail = { ready, compose, connect, openConversation, refresh: () => poll(true), unread: () => S.unread, _S: S };
if (!install()) { window.gbMail.failed = true; console.warn('Mail: the Emails page was not found, nothing changed.'); }
})();
