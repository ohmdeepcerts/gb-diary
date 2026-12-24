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

    // Invoice PDF buttons: get the file first, then Open / Share / Download (a PDF opened after a wait is blocked on an iPhone)
    var dl = t.closest('.inv-dl-btn, [data-dlpdf], [data-vpdf], [data-copypdf]');
    if (dl) {
      e.stopImmediatePropagation(); e.preventDefault();
      var dtr = dl.closest('tr.inv-row') || (dl.closest('tr.inv-detail-row') && dl.closest('tr.inv-detail-row').previousElementSibling);
      var dId = dl.dataset.dlinvid || dl.dataset.dlpdf || dl.dataset.vpdf || dl.dataset.copypdf;
      var dNo = (dtr && dtr.dataset.invno) || dl.dataset.dlinvno || dl.dataset.dlno || 'Invoice';
      pdfSheet('inv', dId, 'Invoice ' + dNo, dNo);
      return;
    }
    // A PDF button in the job sheet's Documents list
    var dbt = t.closest('.m-doc-b');
    if (dbt) { e.stopImmediatePropagation(); e.preventDefault(); pdfSheet(dbt.dataset.kind, dbt.dataset.id, dbt.dataset.label, dbt.dataset.fname); return; }
    // Quotation PDF on the Failed jobs screen
    var qd = t.closest('[data-quote-dl]');
    if (qd) { e.stopImmediatePropagation(); e.preventDefault(); quoteForJob(qd.dataset.quoteDl); return; }
    // WhatsApp chase: its own sheet (the message is typed into WhatsApp for you, and the chase is noted on the job)
    var wab = t.closest('.inv-wa-btn');
    if (wab) { e.stopImmediatePropagation(); e.preventDefault(); chaseSheet(wab); return; }

    // Invoice: Email invoice (messages the client)
    var inv = t.closest('.inv-email-btn');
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

  // ── Small helpers for the documents / chase code below ──────────────────────
  var NOTEQ = 'm_notes_q', SYNCKEY = 'm_chase_sync';
  function jget(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function money(n) { return '\u00a3' + Number(n || 0).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function stampText(iso) { return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ''); }
  function who() { return safe(function () { return (user && (user.name || user.email)) || 'Staff'; }, 'Staff'); }
  var toastT = null;
  function toast(msg) {
    var t = $('#m-toast');
    if (!t) { t = document.createElement('div'); t.id = 'm-toast'; t.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom,0px));z-index:7000;background:#1e293b;color:#fff;padding:12px 14px;border-radius:12px;font-size:15px;font-weight:600;text-align:center;box-shadow:0 4px 20px rgba(0,0,0,.4)'; document.body.appendChild(t); }
    t.textContent = msg; t.style.display = 'block'; clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, 4200);
  }

  // ── A bottom sheet for documents and chasing ────────────────────────────────
  function dsOpen(title, html) {
    var root = $('#m-ds'); if (!root) return null;
    root.innerHTML = '<div class="m-ds-back"></div><div class="m-ds-box" role="dialog" aria-modal="true"><div class="m-ds-h"><div class="m-ds-t"></div>' +
      '<button type="button" class="m-ds-x" aria-label="Close">\u2715</button></div><div class="m-ds-c"></div></div>';
    $('.m-ds-t', root).textContent = title;
    $('.m-ds-c', root).innerHTML = html || '';
    root.classList.add('on'); document.body.classList.add('m-ds-open');
    var h = { root: root, body: $('.m-ds-c', root), onClose: null, closed: false };
    h.close = function () { if (h.closed) return; h.closed = true; root.classList.remove('on'); document.body.classList.remove('m-ds-open'); root.innerHTML = ''; if (h.onClose) h.onClose(); };
    $('.m-ds-x', root).onclick = h.close; $('.m-ds-back', root).onclick = h.close;
    return h;
  }

  // ── PDFs: get the file first, then offer Open / Share or save / Download (each a real tap, so iPhone allows it) ──
  function fileName(s) { return String(s || 'document').replace(/[\\\/:*?"<>|]+/g, '-').trim() || 'document'; }
  async function pdfSheet(kind, id, label, fname) {
    var sh = dsOpen(label, '<div class="m-ds-wait"><span class="m-spin"></span>Getting the PDF\u2026</div>');
    if (!sh) return;
    var blobUrl = null;
    sh.onClose = function () { if (blobUrl) { var u = blobUrl; setTimeout(function () { URL.revokeObjectURL(u); }, 60000); } };
    function fail(msg) {
      if (sh.closed) return;
      sh.body.innerHTML = '<div class="m-ds-err">' + esc(msg) + '</div><button type="button" class="m-ds-btn pri" id="m-pdf-retry">Try again</button>';
      $('#m-pdf-retry', sh.root).onclick = function () { sh.close(); pdfSheet(kind, id, label, fname); };
    }
    try {
      var fetchUrl;
      if (kind === 'inv') fetchUrl = (await _invGetPdfUrl(id)).fetchUrl;
      else {
        var q = await trpcQuery('quotations.pdf', { id: id });
        if (!q || !q.url) throw new Error('The portal has no PDF for this quotation yet.');
        fetchUrl = PROXY + q.url;
      }
      var r = await fetch(fetchUrl, { credentials: 'include' });
      if (!r.ok) throw new Error('The portal answered ' + r.status + ' when asked for the PDF.');
      var raw = await r.blob();
      if (raw.size < 200) throw new Error('The PDF came back empty.');
      if (sh.closed) return;
      var blob = new Blob([raw], { type: 'application/pdf' });
      blobUrl = URL.createObjectURL(blob);
      var nm = fileName(fname) + '.pdf', file = null;
      try { file = new File([blob], nm, { type: 'application/pdf' }); } catch (e) { file = null; }
      var canShare = !!(file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
      sh.body.innerHTML = '<div class="m-ds-ok">PDF ready \u00b7 ' + Math.max(1, Math.round(blob.size / 1024)) + ' KB</div>' +
        '<a class="m-ds-btn pri" id="m-pdf-open" href="' + blobUrl + '" target="_blank" rel="noopener">Open PDF</a>' +
        (canShare ? '<button type="button" class="m-ds-btn" id="m-pdf-share">Share, or save to Files</button>' : '') +
        '<a class="m-ds-btn" id="m-pdf-dl" href="' + blobUrl + '" download="' + esc(nm) + '">Download</a>';
      var sb = $('#m-pdf-share', sh.root);
      if (sb) sb.onclick = async function () {
        try { await navigator.share({ files: [file], title: label }); }
        catch (e) { if (!e || e.name !== 'AbortError') toast('Could not open the share sheet. Use Open PDF or Download.'); }
      };
    } catch (e) { fail((e && e.message) || 'Could not get the PDF.'); }
  }

  // ── The Documents list on the job sheet: this job's quotations and invoices, each with a PDF button ──
  var quoteCache = {};
  function docRow(kind, id, no, state, sub, canPdf, fname) {
    var d = document.createElement('div'); d.className = 'm-doc';
    d.innerHTML = '<div class="m-doc-i"><div class="m-doc-t">' + esc(no) + (state ? '<em>' + esc(state) + '</em>' : '') + '</div><div class="m-doc-s">' + esc(sub || '') + '</div></div>' +
      (canPdf ? '<button type="button" class="m-doc-b" data-kind="' + kind + '" data-id="' + esc(id) + '" data-label="' + esc((kind === 'inv' ? 'Invoice ' : 'Quotation ') + no) + '" data-fname="' + esc(fname || no) + '">PDF</button>' : '');
    return d;
  }
  function addDocs(frag, data, jobId) {
    var body = frag.querySelector('.jd-body'); if (!body) return;
    var act = $('.jd-actions', body);
    var sec = document.createElement('div'); sec.className = 'm-docs';
    sec.innerHTML = '<div class="jd-section-title">Documents</div><div class="m-docs-l"></div><div class="m-docs-n">Looking for quotations\u2026</div>';
    var list = $('.m-docs-l', sec), note = $('.m-docs-n', sec), n = 0;
    ((data.billing && data.billing.invoices) || []).forEach(function (i) {
      n++;
      list.appendChild(docRow('inv', i.id, i.invoice_no || 'Invoice', i.cancelled ? 'cancelled' : (i.status || ''),
        money(i.total) + (i.balance > 0 && i.balance !== i.total ? ' \u00b7 ' + money(i.balance) + ' still due' : ''), !i.cancelled, i.invoice_no));
    });
    if (act && act.nextSibling) body.insertBefore(sec, act.nextSibling); else body.appendChild(sec);
    var addr = safe(function () { return jobAddr(data.job || {}); }, '');
    function fill(arr) {
      var qs = (arr || []).slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
      qs.forEach(function (q) {
        n++;
        var no = q.quote_no || q.quotation_no || 'Quotation';
        list.insertBefore(docRow('quo', q.id, no, q.status || '', money(q.total) + (q.booked_job_no ? ' \u00b7 booked as ' + q.booked_job_no : ''), true, no + (addr ? ' ' + addr : '')), list.firstChild);
      });
      if (!n) sec.style.display = 'none'; else note.style.display = 'none';
    }
    var hit = quoteCache[jobId];
    if (hit && Date.now() - hit.at < 60000) { fill(hit.arr); return; }
    trpcQuery('quotations.listForJob', { jobId: jobId }).then(function (raw) {
      var arr = Array.isArray(raw) ? raw : ((raw && (raw.quotations || raw.items)) || []);
      quoteCache[jobId] = { at: Date.now(), arr: arr }; fill(arr);
    }).catch(function () { note.textContent = n ? '' : 'Could not check for quotations.'; if (n) note.style.display = 'none'; });
  }
  function installSheetDocs() {
    if (typeof buildJobDetail !== 'function' || window.buildJobDetail._m) return;
    var orig = window.buildJobDetail;
    window.buildJobDetail = function (data, jobId) {
      var frag = orig.apply(this, arguments);
      if (isPhone()) safe(function () { addDocs(frag, data || {}, jobId); });
      return frag;
    };
    window.buildJobDetail._m = true;
  }
  // The Failed jobs screen has a quotation download button: pick the quotation that matters and show its PDF
  async function quoteForJob(jobId) {
    var sh = dsOpen('Quotation', '<div class="m-ds-wait"><span class="m-spin"></span>Looking for the quotation\u2026</div>');
    if (!sh) return;
    try {
      var raw = await trpcQuery('quotations.listForJob', { jobId: jobId });
      var arr = Array.isArray(raw) ? raw : ((raw && (raw.quotations || raw.items)) || []);
      if (!arr.length) { sh.body.innerHTML = '<div class="m-ds-err">There is no quotation for this job yet.</div>'; return; }
      var rank = function (q) { var s = String(q.status || '').toLowerCase(); return (q.booked_job_no || /accepted|approved/.test(s)) ? 0 : (q.sent_at || /sent|viewed|pending/.test(s)) ? 1 : 2; };
      arr.sort(function (a, b) { return rank(a) - rank(b) || String(b.created_at || '').localeCompare(String(a.created_at || '')); });
      var q = arr[0]; sh.close();
      pdfSheet('quo', q.id, 'Quotation ' + (q.quote_no || ''), q.quote_no || 'Quotation');
    } catch (e) { if (!sh.closed) sh.body.innerHTML = '<div class="m-ds-err">' + esc((e && e.message) || 'Could not load the quotation.') + '</div>'; }
  }

  // ── WhatsApp chase: opens WhatsApp with the message already typed, and notes the chase on the job ──
  function ukPhone(p) {
    var s = String(p || '').replace(/[\s\-().]/g, '');
    if (s.indexOf('00') === 0) s = s.slice(2);
    if (s.charAt(0) === '+') s = s.slice(1);
    if (s.indexOf('440') === 0) s = '44' + s.slice(3);     // +44 (0)7... typed with the extra 0
    if (s.charAt(0) === '0') s = '44' + s.slice(1);
    return /^\d{9,15}$/.test(s) ? s : '';
  }
  function chaseMsgOne(i, cname) {
    var desc = (_invDescCache[i.id] || {}).desc || '', jobDate = (i.jobId && _invJobDateCache[i.jobId]) || '';
    var age = typeof _daysAgoLine === 'function' ? safe(function () { return _daysAgoLine(jobDate); }, '') : '';
    return ['Hi ' + cname + ', this is GB Electrical \ud83d\udc4b', '',
      'We recently carried out' + (desc ? ' *' + desc + '*' : ' works') + (i.addr ? ' at *' + i.addr + '*' : '') + (jobDate ? ' on *' + jobDate + '*' : '') + '.', '',
      'We hope you are happy with the works! \ud83d\udee0\ufe0f', '',
      'This is a friendly reminder regarding invoice *' + i.invNo + '* for *\u00a3' + i.bal.toFixed(2) + '* which is currently outstanding.', ''].concat(age ? [age, ''] : []).concat([
      'Could you please arrange payment at your earliest convenience and send us a screenshot so we can mark it as paid. \ud83d\ude4f', '', 'Thank you!', 'GB Electrical Team']).join('\n');
  }
  function chaseMsgAll(list, cname) {
    var total = list.reduce(function (s, i) { return s + i.bal; }, 0);
    var ages = list.map(function (i) { return typeof _daysAgoLine === 'function' ? safe(function () { return _daysAgoLine(i.jobDate); }, '') : ''; }).filter(Boolean)
      .sort(function (a, b) { return (parseInt((b.match(/(\d+) days ago/) || [0, 0])[1], 10) || 0) - (parseInt((a.match(/(\d+) days ago/) || [0, 0])[1], 10) || 0); });
    return ['Hi ' + cname + ', this is GB Electrical \ud83d\udc4b', '', 'We have the following outstanding invoices on your account:', ''].concat(list.map(function (i) {
      var p = ['\ud83d\udccb *' + i.invNo + '*']; if (i.desc) p.push(i.desc); if (i.addr) p.push('at ' + i.addr); if (i.jobDate) p.push('on ' + i.jobDate);
      return p.join(' ') + ' \u2014 *\u00a3' + i.bal.toFixed(2) + '*';
    })).concat(['', '*Total outstanding: \u00a3' + total.toFixed(2) + '*', '', 'We hope you are happy with all the works! \ud83d\udee0\ufe0f', ''], ages[0] ? [ages[0], ''] : [],
      ['Could you please arrange payment at your earliest convenience and send us a screenshot so we can mark them as paid. \ud83d\ude4f', '', 'Thank you!', 'GB Electrical Team']).join('\n');
  }
  function chaseItem(inv) {
    return { id: inv.id, invNo: inv.invoiceNo || inv.invNo || '', bal: Math.max(0, inv.balance || inv.total || 0), jobId: inv.jobId || '', addr: inv.siteAddress || '',
             desc: (_invDescCache[inv.id] || {}).desc || '', jobDate: (inv.jobId && _invJobDateCache[inv.jobId]) || '' };
  }

  // Notes to save are kept on the phone until the portal has them, so a chase is never lost if the phone goes to sleep
  function postNote(n) {
    var proc = n.jobId ? 'jobs.addNote' : 'invoices.addNote', input = n.jobId ? { id: n.jobId, text: n.text } : { invoiceId: n.invoiceId, text: n.text };
    return fetch(TRPC + '/' + proc, { method: 'POST', credentials: 'include', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ json: input }) });
  }
  function queueDrop(k) { jset(NOTEQ, jget(NOTEQ, []).filter(function (x) { return x.k !== k; })); }
  function sendNoteNow(n) {
    try { _allJobsCache.dirty = true; } catch (e) {}
    return postNote(n).then(function (r) { if (r && r.ok) queueDrop(n.k); return r; }).catch(function () {});
  }
  var flushing = false;
  async function flushNotes() {
    if (flushing) return;
    var q = jget(NOTEQ, []); if (!q.length) return;
    flushing = true;
    try {
      for (var i = 0; i < q.length; i++) {
        var n = q[i];
        if (Date.now() - n.at < 20000) continue;                    // its first try may still be on the way
        var saved = false;
        if (n.jobId) {
          try { var a = await trpcQuery('audit.list', { entityId: n.jobId, action: 'job.add_note', pageSize: 50 }); saved = ((a && a.rows) || []).some(function (r) { return r.after && r.after.text === n.text; }); }
          catch (e) { continue; }
        }
        if (!saved) {
          try { await trpcMutate(n.jobId ? 'jobs.addNote' : 'invoices.addNote', n.jobId ? { id: n.jobId, text: n.text } : { invoiceId: n.invoiceId, text: n.text }); }
          catch (e) {
            if (!/HTTP 401/.test(String((e && e.message) || ''))) {            // not a sign-in problem: give up on a note the portal keeps refusing
              n.tries = (n.tries || 0) + 1;
              if (n.tries >= 5) queueDrop(n.k); else jset(NOTEQ, jget(NOTEQ, []).map(function (x) { return x.k === n.k ? n : x; }));
            }
            continue;
          }
        }
        queueDrop(n.k);
      }
    } finally { flushing = false; }
  }

  function recordChase(list, consolidated) {
    var name = who(), ts = new Date().toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    var total = list.reduce(function (s, i) { return s + i.bal; }, 0), now = new Date().toISOString();
    var text = consolidated
      ? '\ud83d\udcf1 Consolidated WhatsApp chase \u2014 ' + list.map(function (i) { return i.invNo + ' \u00a3' + i.bal.toFixed(2); }).join(', ') + ' \u2014 Total \u00a3' + total.toFixed(2) + ' \u2014 ' + name + ' \u2014 ' + ts
      : '\ud83d\udcf1 WhatsApp chase sent \u2014 Invoice ' + list[0].invNo + ' \u00a3' + list[0].bal.toFixed(2) + ' \u2014 ' + name + ' \u2014 ' + ts;
    var seen = {}, q = jget(NOTEQ, []);
    list.forEach(function (i) {
      var key = i.jobId || ('inv:' + i.id); if (seen[key]) return; seen[key] = 1;
      var n = { k: now + ':' + key, jobId: i.jobId || '', invoiceId: i.jobId ? '' : i.id, text: text, at: Date.now() };
      q.push(n); sendNoteNow(n);
    });
    jset(NOTEQ, q);
    list.forEach(function (i) { _invWaLog[i.id] = { time: now, user: name }; });
    jset('_invWaLog', _invWaLog);
    paintStamps();
  }

  function chaseSheet(btn) {
    var d = btn.dataset, cname = d.waCname || 'there', wa = ukPhone(d.waPhone);
    var main = chaseItem({ id: d.waInvid, invoiceNo: d.waInvno, balance: parseFloat(d.waBal || 0) || 0, jobId: d.waJobid, siteAddress: d.waAddr });
    var sibs = !wa ? [] : _invAllItems.filter(function (i) {
      if (i.id === main.id) return false;
      var st = i.effectiveStatus || (i.settled ? 'paid' : 'current'); if (st === 'paid' || st === 'draft') return false;
      var live = i.jobId ? ((_invContactCache[i.jobId] || {}).phone || '') : '';
      return ukPhone(live || i.contactPhone) === wa;
    }).map(chaseItem);
    var all = [main].concat(sibs).sort(function (a, b) { return (a.invNo || '').localeCompare(b.invNo || '', undefined, { numeric: true }); });
    var scope = 'one';
    var sh = dsOpen('WhatsApp chase', '');
    if (!sh) return;
    var allTotal = all.reduce(function (s, i) { return s + i.bal; }, 0);
    sh.body.innerHTML =
      '<div class="m-ds-r"><span>Client</span><span>' + esc(cname) + '</span></div>' +
      '<div class="m-ds-r"><span>Invoice</span><span>' + esc(main.invNo) + '</span></div>' +
      '<div class="m-ds-r"><span>Amount</span><span>' + money(main.bal) + '</span></div>' +
      (sibs.length ? '<div class="m-ds-lbl">Chase</div><div class="m-ds-seg"><button type="button" data-s="one" class="on">This invoice</button><button type="button" data-s="all">All ' + all.length + ' \u00b7 ' + money(allTotal) + '</button></div>' : '') +
      '<div class="m-ds-lbl">Message (you can change it)</div><textarea id="m-ch-msg" rows="8"></textarea>' +
      (wa ? '<a class="m-ds-btn wa" id="m-ch-go" target="_blank" rel="noopener">Open WhatsApp</a><div class="m-ds-sub">WhatsApp opens with this message already typed. Tapping this also notes the chase on the job.</div>'
          : '<button type="button" class="m-ds-btn wa" id="m-ch-go">Copy the message</button><div class="m-ds-sub">There is no usable phone number for this client, so the message is copied for you to paste.</div>') +
      '<div class="m-ds-lbl">Invoice PDF to attach</div><div class="m-ds-chips" id="m-ch-pdf"></div><div class="m-ds-ok" id="m-ch-done" style="display:none"></div>';
    var ta = $('#m-ch-msg', sh.root), go = $('#m-ch-go', sh.root), chips = $('#m-ch-pdf', sh.root);
    function scoped() { return scope === 'all' ? all : [main]; }
    function setMsg() { ta.value = scope === 'all' ? chaseMsgAll(all, cname) : chaseMsgOne(main, cname); setLink(); chips.innerHTML = scoped().filter(function (i) { return i.id; }).map(function (i) { return '<button type="button" data-id="' + esc(i.id) + '" data-no="' + esc(i.invNo) + '">' + esc(i.invNo || 'Invoice') + ' PDF</button>'; }).join(''); }
    function setLink() { if (wa && go) go.href = 'https://wa.me/' + wa + '?text=' + encodeURIComponent(ta.value); }
    ta.addEventListener('input', setLink);
    $$('.m-ds-seg button', sh.root).forEach(function (b) { b.onclick = function () { scope = b.dataset.s; $$('.m-ds-seg button', sh.root).forEach(function (x) { x.classList.toggle('on', x === b); }); setMsg(); }; });
    chips.onclick = function (e) { var c = e.target.closest('button'); if (c) pdfSheet('inv', c.dataset.id, 'Invoice ' + c.dataset.no, c.dataset.no); };
    function done(msg) { var m = $('#m-ch-done', sh.root); if (m) { m.textContent = msg; m.style.display = 'block'; } }
    if (wa) go.addEventListener('click', function () { recordChase(scoped(), scope === 'all'); done('Chase noted on ' + (scope === 'all' ? 'all ' + all.length + ' invoices' : main.invNo) + ' \u2713'); });
    else go.addEventListener('click', function () {
      var t = ta.value; var p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : Promise.reject();
      Promise.resolve(p).then(function () { recordChase(scoped(), scope === 'all'); done('Message copied, and the chase is noted \u2713'); }, function () { ta.focus(); ta.select(); toast('Press and hold the message, then choose Copy.'); });
    });
    setMsg();
  }

  // ── Chase history shared between the phone and the computer ──
  // The portal already keeps a note for every chase and every invoice email. Read them back so each device shows the same "last sent".
  var syncing = false, lastSyncTry = 0;
  async function syncChase() {
    if (syncing || typeof _invAllItems === 'undefined' || !_invAllItems.length) return;
    syncing = true; lastSyncTry = Date.now();
    try {
      var since = jget(SYNCKEY, ''), from = new Date(since ? Date.parse(since) - 86400000 : Date.now() - 45 * 86400000).toISOString().slice(0, 10);
      var byNo = {}, byId = {}; _invAllItems.forEach(function (i) { if (i.invoiceNo) byNo[i.invoiceNo] = i.id; byId[i.id] = 1; });
      var changed = false;
      function take(log, id, row) {
        var t = row.createdAt, cur = log[id];
        if (id && (!cur || Date.parse(cur.time) < Date.parse(t))) { log[id] = { time: t, user: row.actorLabel || (cur && cur.user) || 'Staff' }; changed = true; }
      }
      for (var page = 1; page <= 8; page++) {
        var r = await trpcQuery('audit.list', { action: 'job.add_note', from: from, pageSize: 200, page: page });
        ((r && r.rows) || []).forEach(function (row) {
          var tx = String((row.after && row.after.text) || ''), m;
          if ((m = /WhatsApp chase sent\s*\u2014\s*Invoice\s+([A-Za-z0-9-]+)/.exec(tx))) take(_invWaLog, byNo[m[1]], row);
          else if ((m = /Consolidated WhatsApp chase\s*\u2014\s*(.+?)\s*\u2014\s*Total/.exec(tx))) m[1].split(/,\s*/).forEach(function (p) { var k = /^([A-Za-z0-9-]+)\s/.exec(p); if (k) take(_invWaLog, byNo[k[1]], row); });
        });
        if (!r || !r.hasMore) break;
      }
      for (var p2 = 1; p2 <= 4; p2++) {
        var e2 = await trpcQuery('audit.list', { action: 'invoice.send', from: from, pageSize: 200, page: p2 });
        // Emails go to their own list (_invEmailSeen), never into _invEmailLog: that one makes the app post a delivery-status note
        // to the job for every entry, and must only ever hold emails sent from this device.
        ((e2 && e2.rows) || []).forEach(function (row) { if (byId[row.entityId]) take(_invEmailSeen, row.entityId, row); });
        if (!e2 || !e2.hasMore) break;
      }
      if (changed) { jset('_invWaLog', _invWaLog); jset('m_email_seen', _invEmailSeen); }
      jset(SYNCKEY, new Date().toISOString());
      paintStamps();
    } catch (e) { lastSyncTry = Date.now() + 10 * 60000; /* try again in a while */ }
    finally { syncing = false; }
  }
  function lastEmail(id) {       // the newer of "sent from this device" and "read back from the portal"
    var a = _invEmailLog[id], b = _invEmailSeen[id];
    return a && b ? (Date.parse(a.time) >= Date.parse(b.time) ? a : b) : (a || b);
  }
  // Runs every 2 s while the invoice list is open. It only touches a stamp whose text is wrong, so it is cheap, and it also
  // puts the stamps back whenever the list redraws itself.
  function paintStamps() {
    $$('.inv-wa-btn').forEach(function (b) {
      var e = _invWaLog[b.dataset.waInvid]; if (!e) return;
      var ts = $('.inv-wa-ts', b.closest('td')), tx = stampText(e.time);
      if (ts && ts.textContent !== tx) { ts.textContent = tx; ts.style.color = '#1ebe5d'; }
      b.title = 'Last sent ' + tx + ' by ' + e.user;
    });
    $$('.inv-email-btn').forEach(function (b) {
      var e = lastEmail(b.dataset.emInvid); if (!e) return;
      var ts = $('.inv-em-ts', b.closest('td')), tx = stampText(e.time);
      if (ts && ts.textContent !== tx) { ts.textContent = tx; ts.style.color = '#60a5fa'; }
      b.title = 'Last emailed ' + tx + ' by ' + e.user;
    });
  }
  function chaseTick() {
    if (!$('#view-invoices.active') || typeof _invAllItems === 'undefined' || !_invAllItems.length) return;
    if (!syncing && Date.now() - lastSyncTry > 90000) syncChase();
    paintStamps();
  }

  // ── Staying signed in ───────────────────────────────────────────────────────
  // The portal ends every sign-in after about a day and does not renew it while the app is used. If "Keep me signed in on this
  // device" was ticked at sign-in, the password is kept on THIS device (encrypted with a key the browser will not hand out, and
  // wiped on Sign out or when the portal refuses it) and used to sign in again by itself when the portal says the sign-in ran out.
  var KEEP = 'm_keep';
  function keepOk() { return !!(window.crypto && crypto.subtle && window.indexedDB && window.TextEncoder); }
  function idbOpen() { return new Promise(function (res, rej) { var r = indexedDB.open('gbd-keep', 1); r.onupgradeneeded = function () { r.result.createObjectStore('k'); }; r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function idbReq(db, mode, fn) { return new Promise(function (res, rej) { var tx = db.transaction('k', mode), rq = fn(tx.objectStore('k')); tx.oncomplete = function () { res(rq && rq.result); }; tx.onerror = tx.onabort = function () { rej(tx.error); }; }); }
  async function keepKey(create) {
    var db = await idbOpen(), key = await idbReq(db, 'readonly', function (s) { return s.get('ck'); });
    if (!key && create) { key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); await idbReq(db, 'readwrite', function (s) { return s.put(key, 'ck'); }); }
    return key || null;
  }
  function b64(buf) { var u = new Uint8Array(buf), s = ''; for (var i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); }
  function unb64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  async function keepSave(email, pass) {
    var key = await keepKey(true), iv = crypto.getRandomValues(new Uint8Array(12));
    var ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify({ e: email, p: pass })));
    localStorage.setItem(KEEP, JSON.stringify({ iv: b64(iv), ct: b64(ct) }));
  }
  async function keepLoad() {
    var raw = jget(KEEP, null); if (!raw || !keepOk()) return null;
    try { var key = await keepKey(false); if (!key) return null; var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(raw.iv) }, key, unb64(raw.ct)); return JSON.parse(new TextDecoder().decode(pt)); } catch (e) { return null; }
  }
  function keepClear() { try { localStorage.removeItem(KEEP); } catch (e) {} }
  var origLogin = null, origMe = null, relogging = null;
  function relogin() {
    if (relogging) return relogging;
    relogging = keepLoad().then(function (c) {
      if (!c) return false;
      return origLogin(c.e, c.p).then(function () { return true; }, function (e) {
        if (/HTTP (400|401)/.test(String((e && e.message) || ''))) keepClear();      // the portal refuses this password now: forget it
        return false;
      });
    }).then(function (ok) { setTimeout(function () { relogging = null; }, 2000); return ok; }, function () { relogging = null; return false; });
    return relogging;
  }
  function is401(e) { return /HTTP 401/.test(String((e && e.message) || '')); }
  function installKeep() {
    if (!keepOk() || typeof api === 'undefined' || api.login._k) return;
    // the tick box on the sign-in screen (it shows on every screen size)
    var form = $('#login-form'), btn = $('#btn-login');
    if (form && btn && !$('#m-keep-cb')) {
      var lab = document.createElement('label'); lab.className = 'm-keep';
      lab.innerHTML = '<input type="checkbox" id="m-keep-cb"><span>Keep me signed in on this device</span>';
      var note = document.createElement('div'); note.className = 'm-keep-n';
      note.textContent = 'Your password is saved on this device, encrypted, so the diary signs in again by itself when the portal ends your sign-in each day. Only tick this on your own phone or computer. Signing out removes it.';
      form.insertBefore(lab, btn); form.insertBefore(note, btn);
      $('#m-keep-cb').checked = !!jget(KEEP, null);
    }
    origLogin = api.login; origMe = api.me;
    api.login = async function (email, pass) {
      var res = await origLogin.apply(this, arguments);              // a wrong password throws here, so nothing is saved
      var cb = $('#m-keep-cb');
      if (cb && cb.checked) { try { await keepSave(email, pass); } catch (e) {} } else keepClear();
      return res;
    };
    api.login._k = 1;
    api.me = async function () {
      try { return await origMe.apply(this, arguments); }
      catch (e) { if (is401(e) && await relogin()) return await origMe.apply(this, arguments); throw e; }
    };
    var origOut = api.logout;
    api.logout = function () { keepClear(); var cb = $('#m-keep-cb'); if (cb) cb.checked = false; return origOut.apply(this, arguments); };       // every Sign out button ends up here
    // anything that is refused because the sign-in ran out is signed in again and tried once more
    ['trpcQuery', 'trpcMutate'].forEach(function (nm) {
      var orig = window[nm]; if (typeof orig !== 'function' || orig._k) return;
      var wrapped = async function (proc) {
        try { return await orig.apply(this, arguments); }
        catch (e) {
          if (/^auth\./.test(String(proc)) || !is401(e) || !(await relogin())) throw e;
          return await orig.apply(this, arguments);
        }
      };
      wrapped._k = 1; window[nm] = wrapped;
    });
    // The app may already have asked the portal "am I signed in?" before this file loaded. Ask again, and if the answer is
    // "no" while a saved password exists, sign in and start over once.
    if (jget(KEEP, null) && !sessionStorage.getItem('m_rl')) {
      origMe().then(null, function (e) {
        if (!is401(e)) return;
        relogin().then(function (ok) { if (ok) { try { sessionStorage.setItem('m_rl', String(Date.now())); } catch (x) {} location.reload(); } });
      });
    } else { try { sessionStorage.removeItem('m_rl'); } catch (x) {} }
  }

  // After a sign-in the app leaves its Sign In button stuck on "Signing in..." and disabled, so after Sign out it was dead until the
  // page was reloaded. Whenever the sign-in screen is shown, give the button back.
  function installLoginFix() {
    if (typeof showView !== 'function' || window.showView._m) return;
    var orig = window.showView;
    window.showView = function (name) {
      if (name === 'login') { var b = $('#btn-login'); if (b) { b.disabled = false; b.textContent = 'Sign In'; } }
      return orig.apply(this, arguments);
    };
    window.showView._m = true;
  }

  // ── Coming back to the app: check the sign-in is still good, then bring everything up to date at once ──
  var hiddenAt = 0;
  function sessionEnded() {
    safe(function () { stopAutoRefresh(); user = null; clearCache(); showView('login'); });
    var er = $('#login-err'); if (er) { er.textContent = 'Your sign-in ran out. Please sign in again.'; er.style.display = 'block'; }
  }
  async function onResume() {
    var login = $('#view-login'); if (!$('.view.active') || (login && login.classList.contains('active'))) return;
    try { await api.me(); } catch (e) { if (/HTTP 401/.test(String((e && e.message) || ''))) { sessionEnded(); return; } }
    flushNotes();
    if ($('#view-invoices.active')) safe(function () { return _loadInvoices(false); }); else safe(function () { return silentRefresh(); });
    setTimeout(syncChase, 1500);
  }
  function installResume() {
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > 8000) onResume();
      hiddenAt = 0;
    });
    window.addEventListener('pageshow', function (e) { if (e.persisted) onResume(); });
    window.addEventListener('online', function () { flushNotes(); });
    setTimeout(flushNotes, 4000);
  }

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
    var dsb = document.createElement('div'); dsb.id = 'm-ds'; document.body.appendChild(dsb);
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
    installLoginFix();
    installKeep();
    installSheetDocs();
    installResume();
    setInterval(chaseTick, 2000);
    setInterval(update, 500);
    if (MQ.addEventListener) MQ.addEventListener('change', update);
  }
  start();
})();
