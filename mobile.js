/* GB Diary - phone layout behaviour (bottom bar, + button, menu, "are you sure" box, By engineer screen).
   Loaded after app.js. On a computer-sized screen every part of this stays switched off. */
(function () {
  'use strict';
  var MQ = window.matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)');
  function isPhone() { return MQ.matches; }
  window.mIsPhone = isPhone;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var poolClosed = false, invMore = false;
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function safe(fn, fallback) { try { return fn(); } catch (e) { return fallback; } }

  // ── "Are you sure?" box ─────────────────────────────────────────────────────
  function mConfirm(o) {
    return new Promise(function (resolve) {
      var root = $('#m-confirm');
      if (!root || root.classList.contains('on')) { resolve(false); return; }
      root.innerHTML = '<div class="m-cf-back"></div><div class="m-cf-box" role="dialog" aria-modal="true">' +
        '<div class="m-cf-t">' + esc(o.title || 'Are you sure?') + '</div>' +
        '<div class="m-cf-x">' + (o.html || esc(o.text || '')) + '</div>' +
        '<div class="m-cf-b"><button type="button" class="m-cf-no">' + esc(o.no || 'No, go back') + '</button>' +
        '<button type="button" class="m-cf-yes">' + esc(o.yes || 'Yes, do it') + '</button></div></div>';
      root.classList.add('on');
      function done(v) { root.classList.remove('on'); root.innerHTML = ''; resolve(v); }
      $('.m-cf-yes', root).onclick = function () { done(true); };
      $('.m-cf-no', root).onclick = function () { done(false); };
      $('.m-cf-back', root).onclick = function () { done(false); };
    });
  }
  window.mConfirm = mConfirm;

  // ── Small helpers that read the diary's own data ────────────────────────────
  function engName(id) {
    var n = '';
    safe(function () { Object.keys(cache).forEach(function (k) { var l = cache[k]; if (Array.isArray(l)) l.forEach(function (x) { if (x.engineer && x.engineer.id === id) n = x.engineer.name || n; }); }); });
    return n || 'this engineer';
  }
  function sheetRef() { var e = $('#jd-modal .jd-ref'); return (e && e.textContent.trim()) || 'this job'; }
  function sheetField(label) {
    var items = $$('#jd-modal .jd-info-item'), f = null;
    items.forEach(function (i) { var l = $('.jd-info-label', i); if (l && l.textContent.trim().toLowerCase() === label) f = $('.jd-info-val', i); });
    return f ? f.textContent.trim() : '';
  }
  // Jobs an engineer has on one day, from the week the diary already holds (blank if that week is not loaded)
  function engCount(engId, dateISO) {
    return safe(function () {
      var mon = mondayOf(dateISO), lanes = cache[mon];
      if (!Array.isArray(lanes)) return null;
      var di = weekDays(mon).indexOf(dateISO), n = 0;
      lanes.forEach(function (l) { if (l.engineer && l.engineer.id === engId && l.days[di]) n += (l.days[di].jobs || []).length; });
      return n;
    }, null);
  }
  async function refreshSheet(jobId) {
    var modal = $('#jd-modal');
    if (!modal) return;
    try { var d = await api.getJob(jobId); modal.innerHTML = ''; modal.appendChild(buildJobDetail(d, jobId)); } catch (e) { /* leave the sheet as it is */ }
  }
  // The day an engineer is given a job for = the day on screen, like dragging a job to an engineer on a computer.
  // (On All jobs every job keeps its own date.)
  var assignCtx = null;
  function openSheet(jobId) {
    var onDay = !!$('#view-day.active') && !safe(function () { return _inAllTimeView; }, false);
    assignCtx = onDay ? { jobId: jobId, date: safe(function () { return curDate; }, '') } : null;
    openJobDetail(jobId);
  }
  function shortDay(iso) {
    var t = new Date(iso + 'T12:00:00');
    return isNaN(t.getTime()) ? String(iso) : t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function findJob(jobId) {
    var hit = null;
    safe(function () {
      Object.keys(cache).forEach(function (k) {
        var l = cache[k];
        if (Array.isArray(l)) l.forEach(function (lane) { (lane.days || []).forEach(function (dy) { (dy.jobs || []).forEach(function (j) { if (!hit && j.id === jobId) hit = { job: j, eng: (lane.engineer && lane.engineer.name) || '' }; }); }); });
      });
    });
    return hit;
  }
  async function openAssign(jobId) {
    openSheet(jobId);
    for (var i = 0; i < 80; i++) {
      await sleep(100);
      var b = $$('#jd-modal .jd-btn').filter(function (x) { return /Assign Engineer/.test(x.textContent); })[0];
      if (b) { b.click(); return; }
    }
  }

  // ── Asking before anything is changed ───────────────────────────────────────
  function installConfirms() {
    // Status buttons on the job sheet (In Progress, Send for Review, Complete, Invoiced, Reopen, Failed, Cannot Access)
    if (typeof _jdSetStatus === 'function' && !window._jdSetStatus._m) {
      var origStatus = window._jdSetStatus;
      window._jdSetStatus = async function (jobId, statusKey, label) {
        if (isPhone()) {
          var nice = String(label || statusKey).replace(/^[^A-Za-z]+/, '').trim();
          var ok = await mConfirm({ title: 'Change the status?', html: '<b>' + esc(sheetRef()) + '</b> will be marked <b>' + esc(nice) + '</b>.', yes: 'Yes, change it' });
          if (!ok) { await refreshSheet(jobId); return; }
        }
        return origStatus.apply(this, arguments);
      };
      window._jdSetStatus._m = true;
    }
    // Giving a job to an engineer, taking it off, or moving it to another day
    if (api && !api.reschedule._m) {
      var origResched = api.reschedule;
      api.reschedule = async function (jobId, date, engId) {
        if (isPhone()) {
          if (typeof engId === 'string' && assignCtx && assignCtx.jobId === jobId && assignCtx.date) date = assignCtx.date;
          var hit = findJob(jobId), sheetOn = !!$('#jd-overlay.jd-open') && sheetRef() !== 'this job';
          var ref = (sheetOn ? sheetRef() : hit && hit.job.job_no) || 'this job', text;
          if (engId === undefined) text = 'Move <b>' + esc(ref) + '</b> to <b>' + esc(shortDay(date)) + '</b>?';
          else if (engId === null) text = 'Take <b>' + esc(ref) + '</b> off its engineer and leave it unassigned?';
          else {
            var cur = sheetOn ? sheetField('engineer') : (hit && hit.eng) || '', nm = engName(engId);
            text = (cur && cur !== '—' && cur !== 'Unassigned' ? 'Move <b>' + esc(ref) + '</b> from <b>' + esc(cur) + '</b> to <b>' + esc(nm) + '</b>' : 'Give <b>' + esc(ref) + '</b> to <b>' + esc(nm) + '</b>') +
                   ' on <b>' + esc(shortDay(date)) + '</b>? <b>' + esc(nm) + '</b>\u2019s app will be told.';
          }
          var ok = await mConfirm({ title: 'Are you sure?', html: text, yes: 'Yes, do it' });
          if (!ok) throw new Error('Cancelled - nothing was changed');
        }
        return origResched.call(this, jobId, date, engId);
      };
      api.reschedule._m = true;
    }
  }

  document.addEventListener('click', async function (e) {
    if (!isPhone() || !e.target.closest) return;
    var t = e.target;

    // Add to Portal
    var save = t.closest('#btn-add-save');
    if (save) {
      if (save.dataset.mOk) { delete save.dataset.mOk; return; }
      e.stopImmediatePropagation(); e.preventDefault();
      var v = function (id) { var x = $('#' + id); return x ? String(x.value || '').trim() : ''; };
      var engs = $$('#aj-eng-chips .aj-chip').map(function (c) { return (c.firstChild && c.firstChild.textContent || '').trim(); }).filter(Boolean).join(', ');
      var client = ($('#aj-sel-nm') && $('#aj-sel-nm').textContent.trim()) || v('aj-new-name');
      var rows = [['Job', v('aj-title')], ['Address', [v('aj-addr'), v('aj-pc')].filter(Boolean).join(', ')], ['Date', [v('aj-date'), v('aj-time')].filter(Boolean).join(' ')],
                  ['Engineer', engs || 'Not assigned yet'], ['Client', client], ['Amount', v('aj-amount') ? '\u00a3' + v('aj-amount') : '']].filter(function (r) { return r[1]; });
      var ok = await mConfirm({ title: 'Add this job?', html: rows.map(function (r) { return '<div class="r"><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></div>'; }).join(''), yes: 'Yes, add job', no: 'Not yet' });
      if (ok) { save.dataset.mOk = '1'; save.click(); }
      return;
    }

    // Invoice: WhatsApp chase and Email invoice (both message the client)
    var inv = t.closest('.inv-wa-btn, .inv-email-btn');
    if (inv) {
      if (inv.dataset.mOk) { delete inv.dataset.mOk; return; }
      e.stopImmediatePropagation(); e.preventDefault();
      var tr = inv.closest('tr'), cells = tr ? $$('td', tr) : [];
      var isWa = inv.classList.contains('inv-wa-btn');
      var ok2 = await mConfirm({
        title: isWa ? 'Send a WhatsApp chase?' : 'Email this invoice?',
        html: '<div class="r"><span>Invoice</span><span>' + esc((cells[1] && cells[1].textContent.trim()) || '') + '</span></div>' +
              '<div class="r"><span>Client</span><span>' + esc(((cells[4] && cells[4].textContent) || '').replace(/\ud83d\udcde.*$/, '').trim()) + '</span></div>' +
              '<div class="r"><span>Amount</span><span>' + esc((cells[9] && cells[9].textContent.trim()) || '') + '</span></div>',
        yes: isWa ? 'Yes, send it' : 'Yes, email it'
      });
      if (ok2) { inv.dataset.mOk = '1'; inv.click(); }
      return;
    }

    // Record Payment (money): the form's Save button
    var rp = t.closest('#rp-save');
    if (rp) {
      if (rp.dataset.mOk) { delete rp.dataset.mOk; return; }
      var rpAmt = $('#rp-amount'), rpDate = $('#rp-date'), rpMeth = $('#rp-method');
      if (!rpAmt || !(parseFloat(rpAmt.value) > 0) || !rpDate || !rpDate.value) return;   // the form shows its own message
      e.stopImmediatePropagation(); e.preventDefault();
      var rpInv = (($('.inv-modal h3') || {}).textContent || '').replace(/^Record Payment\s*[\u2014-]\s*/, '');
      var rpRows = [['Invoice', rpInv], ['Amount', '\u00a3' + parseFloat(rpAmt.value).toFixed(2)], ['Method', rpMeth ? rpMeth.options[rpMeth.selectedIndex].text : ''], ['Received', rpDate.value]];
      var rpOk = await mConfirm({ title: 'Record this payment?', html: rpRows.map(function (r) { return '<div class="r"><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></div>'; }).join(''), yes: 'Yes, record it', no: 'Not yet' });
      if (rpOk) { rp.dataset.mOk = '1'; rp.click(); }
      return;
    }

    // Confirmed / Unconfirmed tag on a job
    var tog = t.closest('.stamp-toggle');
    if (tog) {
      if (tog.dataset.mOk) { delete tog.dataset.mOk; return; }
      e.stopImmediatePropagation(); e.preventDefault();
      var row = tog.closest('tr[data-job-id]'), was = tog.dataset.confirmed === 'true';
      var refTxt = row ? ($('.djob-ref', row) || {}).textContent : '';
      var ok3 = await mConfirm({ title: 'Are you sure?', html: (refTxt ? '<b>' + esc(refTxt) + '</b> will be marked ' : 'This job will be marked ') + '<b>' + (was ? 'unconfirmed' : 'confirmed') + '</b>.', yes: 'Yes, do it' });
      if (ok3) { tog.dataset.mOk = '1'; tog.click(); }
      return;
    }

    // Our own buttons
    if (t.closest('.m-inv-more')) { invMore = !invMore; var it2 = $('#inv-top'); if (it2) it2.classList.toggle('m-more', invMore); return; }
    var ph = t.closest('.day-upool-hdr');
    if (ph) {
      poolClosed = !poolClosed;
      var pp = ph.closest('.day-upool'); if (pp) pp.classList.toggle('m-closed', poolClosed);
      return;
    }
    var as = t.closest('.m-assign-btn');
    if (as) {
      e.stopImmediatePropagation(); e.preventDefault();
      var holder = as.closest('[data-job-id]');
      if (holder) openAssign(holder.dataset.jobId);
      return;
    }

    // A tap anywhere on a job card opens the job sheet (the little edit boxes in the table are for a mouse)
    var card = t.closest('tr[data-job-id], .day-upool-card[data-job-id]');
    if (card && !t.closest('a[href], .day-wa-btn, button')) {
      e.stopImmediatePropagation(); e.preventDefault();
      openSheet(card.dataset.jobId);
    }
  }, true);

  // ── Turning table rows into cards: name each cell by its column heading ─────
  var FIELD = { 'engineer': 'eng', 'job / type': 'job', 'date': 'date', 'address': 'addr', 'description': 'desc', 'access': 'acc',
                'time': 'time', 'amount': 'amt', 'client': 'client', 'phone': 'phone', 'status': 'status' };
  function annotate() {
    $$('#view-day table.day-table').forEach(function (table) {
      var head = table.tHead && table.tHead.rows[0];
      if (!head) return;
      var names = $$('th', head).map(function (th) { return th.textContent.trim().toLowerCase(); });
      Array.prototype.forEach.call(table.tBodies[0] ? table.tBodies[0].rows : [], function (tr) {
        if (!tr.dataset.jobId || tr.dataset.mf) return;
        tr.dataset.mf = '1';
        var cells = Array.prototype.slice.call(tr.children), hs = names.slice();
        if (cells.length === hs.length - 1 && hs[0] === '') hs.shift();   // day table: the engineer column is one tall cell on the name bar
        cells.forEach(function (td, i) {
          var k = FIELD[hs[i]];
          if (!k && i === hs.length - 1 && hs[i] === '') k = 'act';
          td.dataset.f = k || '';
          if (/^[\u2014\-\s]*$/.test(td.textContent)) td.dataset.empty = '1';
        });
        var wrap = $('.day-act-wrap', tr);
        if (wrap && !$('.m-assign-btn', wrap)) {
          var b = document.createElement('button'); b.type = 'button'; b.className = 'm-assign-btn'; b.textContent = 'Assign';
          wrap.insertBefore(b, wrap.firstChild);
        }
      });
    });
    $$('.day-upool-card').forEach(function (c) {
      if (!$('.m-assign-btn', c)) { var b = document.createElement('button'); b.type = 'button'; b.className = 'm-assign-btn'; b.textContent = 'Assign'; c.appendChild(b); }
    });
    var pool = $('#view-day .day-upool'), cnt = $('#day-upool-cnt');
    if (pool && cnt) pool.classList.toggle('m-empty', !(parseInt(cnt.textContent, 10) > 0));
    if (pool) pool.classList.toggle('m-closed', poolClosed);
  }

  // The job sheet on a phone: no 3-panel quotation builder (it only works on a big screen)
  function tidySheet() {
    $$('#jd-modal .jd-btn').forEach(function (b) { if (/Build Quotation/.test(b.textContent)) b.style.display = 'none'; });
    annotateAssign();
  }

  // Jobs-per-engineer next to each name in the "Assign Engineer" list
  function annotateAssign() {
    var date = (assignCtx && assignCtx.date) || (sheetField('date/time') || '').slice(0, 10);
    $$('#jd-modal button').forEach(function (b) {
      if (b.dataset.mc || b.className) return;
      var dot = b.firstElementChild;
      if (!dot || dot.tagName !== 'SPAN' || !/border-radius:\s*50%/.test(dot.getAttribute('style') || '')) return;
      b.dataset.mc = '1';
      var name = b.textContent.trim(), id = null;
      safe(function () { Object.keys(cache).forEach(function (k) { var l = cache[k]; if (Array.isArray(l)) l.forEach(function (x) { if (x.engineer && x.engineer.name === name) id = x.engineer.id; }); }); });
      var n = id ? engCount(id, date) : null;
      var s = document.createElement('span');
      s.style.cssText = 'margin-left:auto;font-size:13px;color:var(--text3)';
      s.textContent = n == null ? '' : (n + (n === 1 ? ' job' : ' jobs') + ' that day');
      b.appendChild(s);
      b.style.minHeight = '46px';
      b.style.fontSize = '15px';
    });
  }

  // ── By engineer screen ──────────────────────────────────────────────────────
  var engOpen = {};   // which engineers are opened out
  async function renderEng() {
    var box = $('#m-eng');
    if (!box || !document.body.classList.contains('m-eng-open')) return;
    var date = curDate, mon = mondayOf(date), lanes;
    try { lanes = await getWeek(mon, false); } catch (e) { box.innerHTML = '<div class="m-er-empty">Could not load: ' + esc(e.message) + '</div>'; return; }
    var di = weekDays(mon).indexOf(date), groups = [], un = [];
    lanes.forEach(function (l) {
      var jobs = (l.days && l.days[di] && l.days[di].jobs) || [];
      if (!l.engineer || !l.engineer.id) un = un.concat(jobs); else groups.push({ eng: l.engineer, jobs: jobs });
    });
    groups.sort(function (a, b) { return (b.jobs.length > 0) - (a.jobs.length > 0) || (a.eng.name || '').localeCompare(b.eng.name || ''); });
    var total = un.length + groups.reduce(function (n, g) { return n + g.jobs.length; }, 0);
    function card(key, name, color, jobs, isUn) {
      var open = engOpen[key] != null ? engOpen[key] : (isUn && jobs.length > 0);
      var by = {};
      jobs.forEach(function (j) { var s = jobStatus(j); by[s] = (by[s] || 0) + 1; });
      var sum = Object.keys(by).map(function (s) { return '<span style="color:' + (STATUS_COLORS[s] || '#888') + '">' + by[s] + ' ' + esc(STATUS_LABEL[s] || s) + '</span>'; }).join('');
      var rows = jobs.map(function (j) {
        var st = jobStatus(j), col = STATUS_COLORS[st] || '#888';
        return '<div class="m-ej-row"><button type="button" class="m-ej" data-open="' + esc(j.id) + '"><div class="t">' + esc(String(j.job_no || '').replace('JOB-', '#')) + ' ' + esc(jobTitle(j)) + '</div>' +
          '<div class="s">' + esc(jobAddr(j) || '') + (jobTime(j) ? ' \u00b7 ' + esc(jobTime(j)) : '') + '</div>' +
          '<div class="st" style="color:' + col + '">' + esc(STATUS_LABEL[st] || st) + '</div></button>' +
          '<button type="button" class="m-assign-btn" data-job-id="' + esc(j.id) + '">' + (isUn ? 'Assign' : 'Move') + '</button></div>';
      }).join('');
      return '<div class="m-er' + (isUn ? ' un' : '') + (open ? ' open' : '') + (jobs.length ? '' : ' none') + '" data-k="' + esc(key) + '">' +
        '<button type="button" class="m-er-h"><span class="dot" style="background:' + color + '"></span><span class="nm">' + esc(name) + '</span>' +
        '<span class="cnt">' + (jobs.length ? jobs.length + (jobs.length === 1 ? ' job' : ' jobs') : 'free') + '</span><span class="chev">\u203a</span></button>' +
        (jobs.length ? '<div class="m-er-sum">' + sum + '</div>' : '') +
        '<div class="m-er-b">' + (rows || '<div class="m-er-empty">No jobs</div>') + '</div></div>';
    }
    var html = '<div style="font-size:13px;color:var(--text2);padding:2px 4px 10px">' + esc(fmtDay(date)) + ' \u00b7 ' + total + (total === 1 ? ' job' : ' jobs') + (un.length ? ' \u00b7 <b style="color:var(--red)">' + un.length + ' not assigned</b>' : '') + '</div>';
    if (un.length) html += card('__un', 'Not assigned', '#E1251B', un, true);
    groups.forEach(function (g) { html += card(g.eng.id, g.eng.name || '?', engColor(g.eng.id), g.jobs, false); });
    box.innerHTML = html;
  }
  function openEng() {
    document.body.classList.add('m-eng-open');
    renderEng();
  }
  function closeEng() { document.body.classList.remove('m-eng-open'); }
  document.addEventListener('click', function (e) {
    if (!e.target.closest) return;
    var h = e.target.closest('#m-eng .m-er-h');
    if (h) { var c = h.parentNode; c.classList.toggle('open'); engOpen[c.dataset.k] = c.classList.contains('open'); return; }
    var j = e.target.closest('#m-eng .m-ej');
    if (j) openSheet(j.dataset.open);
  });

  // ── Bottom bar, + button, menu ──────────────────────────────────────────────
  var ICON = {
    day: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    all: '<svg viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
    eng: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17.5 14.5c2.4.2 4 1.7 4.5 4.5"/></svg>',
    inv: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>'
  };
  function build() {
    if ($('#m-bar')) return;
    var bar = document.createElement('div'); bar.id = 'm-bar';
    bar.innerHTML = '<button type="button" data-t="day">' + ICON.day + 'Daily</button><button type="button" data-t="all">' + ICON.all + 'All jobs</button>' +
                    '<button type="button" data-t="eng">' + ICON.eng + 'By engineer</button><button type="button" data-t="inv">' + ICON.inv + 'Invoices</button>';
    document.body.appendChild(bar);
    var fab = document.createElement('button'); fab.id = 'm-fab'; fab.type = 'button'; fab.setAttribute('aria-label', 'Add job'); fab.textContent = '+';
    document.body.appendChild(fab);
    var menu = document.createElement('div'); menu.id = 'm-menu'; document.body.appendChild(menu);
    var cf = document.createElement('div'); cf.id = 'm-confirm'; document.body.appendChild(cf);
    var eng = document.createElement('div'); eng.id = 'm-eng';
    var dayView = $('#view-day'); if (dayView) dayView.insertBefore(eng, $('.status-bar', dayView));

    bar.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      var t = b.dataset.t;
      if (t === 'day') { closeEng(); safe(function () { switchView('day'); }); }
      else if (t === 'all') {
        closeEng();
        Promise.resolve(safe(function () { return switchView('day'); })).then(function () { var a = $('#day-alltime-btn'); if (a) a.click(); });
      }
      else if (t === 'eng') { safe(function () { return switchView('day'); }); openEng(); }
      else if (t === 'inv') { closeEng(); safe(function () { switchView('invoices'); }); }
      update();
    });
    fab.addEventListener('click', function () { safe(function () { openAddJob(); }); });

    // a ☰ button and a title in every screen's top bar
    var titles = { week: 'Week', month: 'Month', invoices: 'Invoices', statements: 'Statements', emails: 'Emails', directory: 'Directory', certs: 'Certificates' };
    $$('.view').forEach(function (v) {
      var h = $('.app-header', v); if (!h || $('.m-menu-btn', h)) return;
      var id = v.id.replace('view-', '');
      if (titles[id] && id !== 'week' && id !== 'month') { var t = document.createElement('span'); t.className = 'm-title'; t.textContent = titles[id]; h.insertBefore(t, $('.hdr-logo', h) ? $('.hdr-logo', h).nextSibling : h.firstChild); }
      var m = document.createElement('button'); m.type = 'button'; m.className = 'm-menu-btn'; m.setAttribute('aria-label', 'Menu'); m.textContent = '\u2630';
      h.appendChild(m);
    });
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.m-menu-btn')) openMenu();
    });
  }

  function openMenu() {
    var menu = $('#m-menu');
    var items = [['Month', function () { switchView('month'); }], ['Week', function () { switchView('week'); }], ['Failed jobs', function () { switchView('day'); setTimeout(function () { var b = $('#day-failed-btn'); if (b) b.click(); }, 600); }],
      ['Statements', function () { switchView('statements'); }], ['Emails', function () { switchView('emails'); }], ['Directory', function () { switchView('directory'); }], ['Certificates', function () { switchView('certs'); }]];
    var items2 = [['Refresh', function () { var r = $('.view.active [id$="refresh"], .view.active .inv-refresh-btn'); if (r) r.click(); }], ['Dark / light', function () { toggleTheme(); }],
      ['Settings', function () { openSettingsModal('api'); }], ['Sign out', async function () { if (await mConfirm({ title: 'Sign out?', text: 'You will need to sign in again.', yes: 'Yes, sign out' })) logout(); }, true]];
    menu.innerHTML = '<div class="m-bk"></div><div class="m-sheet"><h3>Other screens</h3>' +
      items.map(function (it, i) { return '<button type="button" data-i="' + i + '">' + it[0] + '</button>'; }).join('') +
      '<h3>More</h3>' + items2.map(function (it, i) { return '<button type="button"' + (it[2] ? ' class="danger"' : '') + ' data-j="' + i + '">' + it[0] + '</button>'; }).join('') + '</div>';
    document.body.classList.add('m-menu-open');
    function close() { document.body.classList.remove('m-menu-open'); menu.innerHTML = ''; }
    $('.m-bk', menu).onclick = close;
    $$('button', menu).forEach(function (b) {
      b.onclick = function () { var fn = b.dataset.i != null ? items[b.dataset.i][1] : items2[b.dataset.j][1]; close(); closeEng(); safe(fn); setTimeout(update, 300); };
    });
  }

  function update() {
    var body = document.body;
    var login = $('#view-login');
    var inApp = !!$('.view.active') && !(login && login.classList.contains('active'));
    body.classList.toggle('m-in', isPhone() && inApp);
    if (!isPhone()) { body.classList.remove('m-eng-open', 'm-all', 'm-over', 'm-menu-open'); return; }
    var v = $('.view.active'), id = v ? v.id : '';
    if (id !== 'view-day') closeEng();
    var all = safe(function () { return !!_inAllTimeView; }, false);
    body.classList.toggle('m-all', id === 'view-day' && all);
    body.classList.toggle('m-over', !!$('#jd-overlay.jd-open') || ($('#view-add') && $('#view-add').style.display !== 'none' && $('#view-add').style.display !== '') || !!$('#qb-overlay.qb-open'));
    var tab = '';
    if (id === 'view-invoices') tab = 'inv';
    else if (id === 'view-day') tab = body.classList.contains('m-eng-open') ? 'eng' : (all ? 'all' : 'day');
    $$('#m-bar button').forEach(function (b) { b.classList.toggle('on', b.dataset.t === tab); });
    // a short date in the top bar (Wed 23 Dec) so it never gets cut off
    $$('.app-header .date-label').forEach(function (l) {
      var s = $('.m-date', l.parentNode);
      if (!s) { s = document.createElement('span'); s.className = 'm-date'; l.parentNode.insertBefore(s, l.nextSibling); }
      var txt = l.textContent.trim(), m = /^([A-Za-z]+),\s*(\d+)\s+([A-Za-z]+)/.exec(txt);
      var t = m ? m[1].slice(0, 3) + ' ' + m[2] + ' ' + m[3].slice(0, 3) : txt;
      if (s.textContent !== t) s.textContent = t;
    });
    // Invoices: a Filters button keeps the long list of filters out of the way
    var it = $('#inv-top');
    if (it) {
      var main = $('#inv-search') && $('#inv-search').parentNode;
      if (main) {
        main.classList.add('m-inv-main');
        if (!$('.m-inv-more', main)) { var mb = document.createElement('button'); mb.type = 'button'; mb.className = 'm-inv-more'; mb.textContent = 'Filters'; main.insertBefore(mb, $('#inv-search').nextSibling); }
      }
      it.classList.toggle('m-more', invMore);
    }
    var q = $('#dfb-q'); if (q && /^Search all days/.test(q.placeholder)) q.placeholder = 'Search jobs\u2026';
    annotate();
    if ($('#jd-overlay.jd-open')) tidySheet();
  }

  function start() {
    build();
    installConfirms();
    update();
    var dayView = $('#view-day');
    if (dayView) new MutationObserver(function (muts) {
      if (muts.every(function (m) { return m.target.closest && m.target.closest('#m-eng'); })) return;   // our own screen being drawn
      clearTimeout(start._t); start._t = setTimeout(function () { annotate(); if (document.body.classList.contains('m-eng-open')) renderEng(); }, 60); })
      .observe(dayView, { childList: true, subtree: true });
    var jd = $('#jd-modal');
    if (jd) new MutationObserver(function () { if (isPhone()) tidySheet(); }).observe(jd, { childList: true, subtree: true });
    setInterval(update, 500);
    if (MQ.addEventListener) MQ.addEventListener('change', update);
  }
  start();
})();
