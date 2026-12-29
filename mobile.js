/* GB Diary - phone layout behaviour (bottom bar, + button, menu, "are you sure" box, By engineer screen).
   Loaded after app.js. On a computer-sized screen it stays switched off, except the Invoices screen, which wears the same
   cards on a computer (desk.css), or compact rows, unless the original table is chosen. */
(function () {
  'use strict';
  var MQ = window.matchMedia('(max-width: 700px), (max-height: 500px) and (pointer: coarse)');
  function isPhone() { return MQ.matches; }
  window.mIsPhone = isPhone;
  // Computer screens: the Invoices list wears the same cards as the phone (default), compact rows, or stays as the original table
  function deskLayout() { try { var v = localStorage.getItem('gb_inv_layout'); return v === 'table' || v === 'rows' ? v : 'cards'; } catch (e) { return 'cards'; } }
  function deskOn() { return !isPhone() && deskLayout() !== 'table'; }          // cards or rows (the new look)
  function deskRows() { return !isPhone() && deskLayout() === 'rows'; }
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
    var y = modal.scrollTop;
    try { var d = await api.getJob(jobId); modal.innerHTML = ''; modal.appendChild(buildJobDetail(d, jobId)); modal.scrollTop = y; } catch (e) { /* leave the sheet as it is */ }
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
          if (engId === undefined) {
            var curE = sheetOn ? sheetField('engineer') : (hit && hit.eng) || '';
            text = 'Move <b>' + esc(ref) + '</b> to <b>' + esc(shortDay(date)) + '</b>?' + (curE && curE !== '\u2014' && curE !== 'Unassigned' ? ' <b>' + esc(curE) + '</b>\u2019s app will be told.' : '');
          }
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
    if (wab) {
      e.stopImmediatePropagation(); e.preventDefault();
      var wNo = wab.dataset.waInvno || '', isCr = /^INV-CR/i.test(wNo);
      if (isCr || !(parseFloat(wab.dataset.waBal || 0) > 0)) { toast((wNo || 'This invoice') + (isCr ? ' is a credit note, so there is nothing to chase.' : ' has nothing left to pay, so there is nothing to chase.')); return; }
      chaseSheet(wab); return;
    }

    // Adding a note to a job (it goes on the job's timeline for everyone to read)
    var nb = t.closest('#jd-modal .jd-btn-primary');
    if (nb && /\+ Add Note/.test(nb.textContent)) {
      if (nb.dataset.mOk) { delete nb.dataset.mOk; return; }
      var nta = nb.parentNode && $('textarea', nb.parentNode), ntx = nta ? nta.value.trim() : '';
      if (!ntx) return;                                    // nothing typed: the app ignores the tap anyway
      e.stopImmediatePropagation(); e.preventDefault();
      var nOk = await mConfirm({ title: 'Add this note?', html: rowsHtml([['Job', sheetRef()], ['Note', ntx.length > 200 ? ntx.slice(0, 200) + '\u2026' : ntx]]), yes: 'Yes, add it', no: 'Not yet' });
      if (nOk) { nb.dataset.mOk = '1'; nb.click(); }
      return;
    }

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
  function money(n) { n = Number(n || 0); return (n < 0 ? '-' : '') + '\u00a3' + Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function stampText(iso) { return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', ''); }
  function who() { return safe(function () { return (user && (user.name || user.email)) || 'Staff'; }, 'Staff'); }
  var toastT = null;
  function toast(msg) {
    var t = $('#m-toast');
    if (!t) { t = document.createElement('div'); t.id = 'm-toast'; document.body.appendChild(t); }
    t.style.cssText = (isPhone() ? 'position:fixed;left:12px;right:12px;bottom:calc(76px + env(safe-area-inset-bottom,0px));' : 'position:fixed;left:50%;transform:translateX(-50%);max-width:460px;bottom:28px;') + 'z-index:7000;background:#1e293b;color:#fff;padding:12px 14px;border-radius:12px;font-size:15px;font-weight:600;text-align:center;box-shadow:0 4px 20px rgba(0,0,0,.4)';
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
      if (isPhone()) { safe(function () { addDocs(frag, data || {}, jobId); }); safe(function () { addTools(frag, data || {}, jobId); }); safe(function () { addExtras(frag, data || {}); }); }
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
      if (/^INV-CR/i.test(i.invoiceNo || '') || !(Math.max(0, i.balance || i.total || 0) > 0)) return false;      // a credit note is not something to chase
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
          // an email chase written by the Chase desk on any device ("Email chase - INV-1 £10.00, INV-2 £5.00 - Total ..."): shown as Emailed here too
          else if ((m = /Email chase\s*\u2014\s*(.+?)\s*\u2014\s*Total/.exec(tx))) m[1].split(/,\s*/).forEach(function (p) { var k = /^([A-Za-z0-9-]+)\s/.exec(p); if (k && byId[byNo[k[1]]]) take(_invEmailSeen, byNo[k[1]], row); });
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
    paintStamps(); paintMoneyStamps();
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

  // ── Phone: refresh less often, and not at all while the phone is asleep ────
  // The week is about 170 KB. On a computer it is fetched every 20 s; a phone does it every 45 s and skips it while the screen is off
  // (coming back to the app already refreshes everything at once, see installResume).
  function installPace() {
    var setIv = function () { safe(function () { _refreshInterval = isPhone() ? 45 : 20; }); };
    setIv();
    if (MQ.addEventListener) MQ.addEventListener('change', setIv);
    if (typeof silentRefresh === 'function' && !window.silentRefresh._m) {
      var orig = window.silentRefresh;
      window.silentRefresh = function () { if (isPhone() && document.hidden) return Promise.resolve(); return orig.apply(this, arguments); };
      window.silentRefresh._m = true;
    }
  }

  // ── The job sheet on a phone: the work to be done, call / message / directions, and changing the job ──
  var IOS = /iPhone|iPod|iPad/.test(navigator.userAgent || '') || (/Macintosh/.test(navigator.userAgent || '') && navigator.maxTouchPoints > 1);
  function mapsUrl(addr) { return (IOS ? 'https://maps.apple.com/?q=' : 'https://www.google.com/maps/search/?api=1&query=') + encodeURIComponent(addr); }
  function longDay(iso) { var t = new Date(iso + 'T12:00:00'); return isNaN(t.getTime()) ? String(iso || '') : t.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); }
  function rowsHtml(rows) { return rows.filter(function (r) { return r[1] !== '' && r[1] != null; }).map(function (r) { return '<div class="r"><span>' + esc(r[0]) + '</span><span>' + esc(r[1]) + '</span></div>'; }).join(''); }
  var edited = false;                                     // something was changed from a job sheet, so the lists behind it are out of date
  async function afterEdit(jobId, what) {
    edited = true;
    safe(function () { clearCache(); });
    safe(function () { setStatus(what + ' \u00b7 ' + now()); });
    await refreshSheet(jobId);
  }
  // The lists behind a closed job sheet: bring them up to date once, keeping the place in a long list
  function refreshAfterEdit() {
    safe(function () {
      if (!$('#view-day.active')) { if ($('#view-month.active, #view-week.active')) silentRefresh(); return; }
      var sc = $('#view-day .body'), y = sc ? sc.scrollTop : 0;
      var back = function () { if (sc) sc.scrollTop = y; };
      if (_atMode === 'all') Promise.resolve(loadAllTimeView()).then(back);
      else if (_atMode === 'failed') Promise.resolve(loadFailedJobsView()).then(back);
      else silentRefresh();
    });
  }
  function installSheetClose() {
    if (typeof closeJobDetail !== 'function' || window.closeJobDetail._m) return;
    var orig = window.closeJobDetail;
    window.closeJobDetail = function () { var r = orig.apply(this, arguments); if (edited) { edited = false; refreshAfterEdit(); } return r; };
    window.closeJobDetail._m = true;
  }

  // One small form in the bottom sheet: Save asks "are you sure?" (showing before and after), then saves and refreshes the job sheet
  function formSheet(o) {
    var sh = dsOpen(o.title, (o.sub ? '<div class="m-ds-sub">' + o.sub + '</div>' : '') + o.body +
      '<div class="m-ds-err" id="m-e-err" style="display:none"></div><button type="button" class="m-ds-btn pri" id="m-e-save">' + esc(o.save || 'Save') + '</button>');
    if (!sh) return null;
    var btn = $('#m-e-save', sh.root), err = $('#m-e-err', sh.root);
    sh.fail = function (msg) { err.textContent = msg || ''; err.style.display = msg ? 'block' : 'none'; };
    btn.onclick = async function () {
      sh.fail('');
      var p = o.prepare(sh);
      if (!p) return;
      if (p.error) { sh.fail(p.error); return; }
      if (p.same) { sh.close(); return; }
      if (!p.noConfirm && !(await mConfirm(p.confirm))) return;
      var label = btn.textContent; btn.disabled = true; btn.textContent = 'Saving\u2026';
      try { await p.run(); }
      catch (e) {
        btn.disabled = false; btn.textContent = label;
        var msg = String((e && e.message) || '');
        if (/^Cancelled/.test(msg)) return;                                  // said no to the box that asks before moving a job
        sh.fail('Not saved: ' + (msg || 'the portal did not accept it') + '. Nothing was changed.');
        return;
      }
      sh.close(); await afterEdit(o.jobId, p.done); toast(p.done + ' \u2713');
    };
    return sh;
  }
  var DESC_BAD = /\u00a3|(?:\+\s?44|\b0)\s?\d[\d\s]{8,}/;      // a price, or a phone number
  function editSheet(kind, data, jobId) {
    var job = data.job || {}, ref = job.job_no || sheetRef(), fresh = function () { return $('#m-e-in'); };
    if (kind === 'time') {
      var cur = safe(function () { return jobTime(job); }, '') || '';
      var slots = safe(function () { return _jobOptions.timeslots; }, null) || ['9-11', '11-1', '1-3', '3-5'];
      var cached = findJob(jobId); var jb = cached && cached.job && cached.job.visit_plan ? cached.job : job;     // an extra visit keeps its own time
      var sh = formSheet({ title: 'Change time', jobId: jobId, sub: esc(ref) + ' \u00b7 now ' + (cur ? esc(cur) : 'no time set'), save: 'Save time',
        body: '<div class="m-ds-chips" id="m-e-chips">' + slots.map(function (s) { return '<button type="button" data-v="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') + '</div>' +
              '<div class="m-ds-lbl">Or type a time</div><input type="text" id="m-e-in" maxlength="32" placeholder="e.g. 9-11 or 2pm" value="' + esc(cur) + '">',
        prepare: function () {
          var v = fresh().value.trim();
          if (v === cur) return { same: true };
          return { done: v ? 'Time changed to ' + v : 'Time cleared', confirm: { title: 'Change the time?', html: rowsHtml([['Job', ref], ['Time', (cur || 'none') + ' \u2192 ' + (v || 'none')]]), yes: 'Yes, change it', no: 'Not yet' },
                   run: function () { return api.updateTime(jb, v); } };
        } });
      if (sh) $('#m-e-chips', sh.root).onclick = function (e) { var b = e.target.closest('button'); if (b) { fresh().value = b.dataset.v; } };
    } else if (kind === 'amount') {
      var was = job.price != null && job.price !== '' ? Number(job.price) : null, inv = Number((data.billing && data.billing.invoiced) || 0);
      formSheet({ title: 'Change amount', jobId: jobId, sub: esc(ref) + ' \u00b7 now ' + (was ? money(was) : 'no amount'), save: 'Save amount',
        body: '<div class="m-ds-lbl">Amount (\u00a3)</div><input type="number" id="m-e-in" inputmode="decimal" min="0" step="0.01" placeholder="0.00" value="' + (was != null ? esc(was) : '') + '">' +
              (inv > 0 ? '<div class="m-ds-sub">This job already has invoices (' + money(inv) + '). Changing the amount here changes the job\u2019s price only, not the invoices.</div>' : ''),
        prepare: function () {
          var raw = fresh().value.trim(), v = parseFloat(raw);
          if (raw === '' || isNaN(v) || v < 0) return { error: 'Type an amount of 0 or more.' };
          if (was != null && Math.abs(v - was) < 0.005) return { same: true };
          return { done: 'Amount changed to ' + money(v), confirm: { title: 'Change the amount?', html: rowsHtml([['Job', ref], ['Amount', (was != null ? money(was) : 'none') + ' \u2192 ' + money(v)]]), yes: 'Yes, change it', no: 'Not yet' },
                   run: function () { return api.updateAmount(jobId, v); } };
        } });
    } else if (kind === 'desc') {
      var d0 = String(job.description || '').trim();
      formSheet({ title: 'Change description', jobId: jobId, sub: esc(ref) + ' \u00b7 the work to be done. Engineers read this, so no price, client name or phone number.', save: 'Save description',
        body: '<textarea id="m-e-in" rows="8" placeholder="What needs doing">' + esc(d0) + '</textarea>',
        prepare: function () {
          var v = fresh().value.trim();
          if (v === d0) return { same: true };
          if (DESC_BAD.test(v) && !DESC_BAD.test(d0)) return { error: 'A price or a phone number does not go in the description. Take it out and save again.' };
          return { done: 'Description saved', confirm: { title: 'Change the description?', html: rowsHtml([['Job', ref], ['New', v ? (v.length > 160 ? v.slice(0, 160) + '\u2026' : v) : '(empty)']]), yes: 'Yes, save it', no: 'Not yet' },
                   run: function () { return api.updateNotes(jobId, job, v).then(function () { safe(function () { _jobDescOverride[jobId] = v; }); }); } };
        } });
    } else if (kind === 'day') {
      var d1 = String(job.scheduled_date || '').slice(0, 10), t0 = todayISO();
      var sh2 = formSheet({ title: 'Move to another day', jobId: jobId, sub: esc(ref) + ' \u00b7 now ' + (d1 ? esc(longDay(d1)) : 'no date'), save: 'Move job',
        body: '<div class="m-ds-chips" id="m-e-chips"><button type="button" data-v="' + t0 + '">Today</button><button type="button" data-v="' + addDays(t0, 1) + '">Tomorrow</button><button type="button" data-v="' + addDays(d1 || t0, 7) + '">A week later</button></div>' +
              '<div class="m-ds-lbl">Or pick a day</div><input type="date" id="m-e-in" value="' + esc(d1) + '">',
        prepare: function () {
          var v = fresh().value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return { error: 'Pick a day.' };
          if (v === d1) return { same: true };
          // api.reschedule asks "Move JOB to <day>? <engineer>'s app will be told" itself, so there is no second box here
          return { noConfirm: true, done: 'Moved to ' + shortDay(v), run: function () { return api.reschedule(jobId, v); } };
        } });
      if (sh2) $('#m-e-chips', sh2.root).onclick = function (e) { var b = e.target.closest('button'); if (b) { fresh().value = b.dataset.v; } };
    }
  }
  async function toggleConfirmed(data, jobId) {
    var job = data.job || {}, was = !!job.confirmed, ref = job.job_no || sheetRef();
    if (!(await mConfirm({ title: 'Are you sure?', html: '<b>' + esc(ref) + '</b> will be marked <b>' + (was ? 'unconfirmed' : 'confirmed') + '</b>.', yes: 'Yes, do it' }))) return;
    try { await api.setConfirmed(jobId, !was); await afterEdit(jobId, was ? 'Unconfirmed' : 'Confirmed'); toast(was ? 'Marked unconfirmed \u2713' : 'Marked confirmed \u2713'); }
    catch (e) { toast('Not saved: ' + ((e && e.message) || 'the portal did not accept it')); }
  }

  // A message to the client, ready typed in WhatsApp. Nothing is written to the portal: you press Send in WhatsApp yourself.
  function clientWa(data) {
    var job = data.job || {}, phone = safe(function () { return jobPhone(job); }, '') || '', wa = ukPhone(phone);
    var name = safe(function () { return jobCustomer(job); }, '') || 'there', addr = safe(function () { return jobAddr(job); }, ''), date = String(job.scheduled_date || '').slice(0, 10), time = safe(function () { return jobTime(job); }, '');
    var at = addr ? ' at *' + addr + '*' : '', when = date ? ' on *' + longDay(date) + '*' + (time ? ' between *' + time + '*' : '') : '';
    var hi = 'Hi ' + name + ', this is GB Electrical \ud83d\udc4b\n\n', bye = '\n\nThank you,\nGB Electrical Team';
    var T = [
      ['Confirm visit', hi + 'Just confirming our visit' + at + when + '. Please let us know if that is no longer suitable.' + bye],
      ['On our way', hi + 'Our engineer is on the way' + at + ' and will be with you shortly.' + bye],
      ['Running late', hi + 'Our engineer is running a little late' + at + '. We are sorry for the delay and will be with you as soon as we can.' + bye],
      ['Need access', hi + 'Our engineer needs access' + at + when + '. Could you let us know when someone will be there, or how to get in?' + bye]
    ], pick = 0;
    var sh = dsOpen('Message the client', '');
    if (!sh) return;
    sh.body.innerHTML = '<div class="m-ds-r"><span>Client</span><span>' + esc(name) + '</span></div><div class="m-ds-r"><span>Phone</span><span>' + (phone ? esc(phone) : 'no number on file') + '</span></div>' +
      '<div class="m-ds-lbl">Message</div><div class="m-ds-chips" id="m-w-t">' + T.map(function (t, i) { return '<button type="button" data-i="' + i + '"' + (i === 0 ? ' class="on"' : '') + '>' + esc(t[0]) + '</button>'; }).join('') + '</div>' +
      '<textarea id="m-ch-msg" rows="7"></textarea>' +
      (wa ? '<a class="m-ds-btn wa" id="m-w-go" target="_blank" rel="noopener">Open WhatsApp</a><div class="m-ds-sub">WhatsApp opens with this message already typed. You press Send there.</div>'
          : '<button type="button" class="m-ds-btn wa" id="m-w-go">Copy the message</button><div class="m-ds-sub">There is no usable phone number on this job, so the message is copied for you to paste.</div>');
    var ta = $('#m-ch-msg', sh.root), go = $('#m-w-go', sh.root);
    function link() { if (wa) go.href = 'https://wa.me/' + wa + '?text=' + encodeURIComponent(ta.value); }
    function set(i) { pick = i; ta.value = T[i][1]; $$('#m-w-t button', sh.root).forEach(function (b) { b.classList.toggle('on', Number(b.dataset.i) === i); }); link(); }
    $('#m-w-t', sh.root).onclick = function (e) { var b = e.target.closest('button'); if (b) set(Number(b.dataset.i)); };
    ta.addEventListener('input', link);
    if (!wa) go.onclick = function () {
      var p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(ta.value) : Promise.reject();
      Promise.resolve(p).then(function () { toast('Message copied.'); }, function () { ta.focus(); ta.select(); toast('Press and hold the message, then choose Copy.'); });
    };
    set(0);
  }

  function addTools(frag, data, jobId) {
    var body = frag.querySelector('.jd-body'); if (!body) return;
    var job = data.job || {}, grid = $('.jd-info-grid', body), act = $('.jd-actions', body); if (!grid) return;
    var mk = function (cls, html) { var d = document.createElement('div'); d.className = cls; d.innerHTML = html; return d; };
    var anchor = grid;
    // the work to be done (the sheet's heading only shows the title)
    var desc = String(job.description || '').trim(), title = String(job.title || '').trim();
    if (desc && desc !== title) {
      var d = mk('m-desc', '<div class="m-desc-l">Work to be done</div><div class="m-desc-t"></div>'); $('.m-desc-t', d).textContent = desc;
      anchor.parentNode.insertBefore(d, anchor.nextSibling); anchor = d;
    }
    // call / message / directions
    var phone = safe(function () { return jobPhone(job); }, '') || '', addr = safe(function () { return jobAddr(job); }, '') || '';
    var btns = (phone ? '<a class="m-qa-b" href="tel:' + esc(String(phone).replace(/[^\d+]/g, '')) + '">Call</a>' : '') +
               (phone ? '<button type="button" class="m-qa-b wa" data-q="wa">WhatsApp</button>' : '') +
               (addr ? '<a class="m-qa-b" href="' + esc(mapsUrl(addr)) + '" target="_blank" rel="noopener">Directions</a><button type="button" class="m-qa-b" data-q="copy">Copy address</button>' : '');
    if (btns) {
      var qa = mk('m-qa', btns); anchor.parentNode.insertBefore(qa, anchor.nextSibling);
      qa.onclick = function (e) {
        var b = e.target.closest('button[data-q]'); if (!b) return;
        if (b.dataset.q === 'wa') clientWa(data);
        else { var p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(addr) : Promise.reject(); Promise.resolve(p).then(function () { toast('Address copied.'); }, function () { toast('Could not copy. Press and hold the address instead.'); }); }
      };
    }
    // change this job
    if (act) {
      var ch = mk('m-chg', '<div class="jd-section-title">Change this job</div><div class="m-chg-g">' +
        '<button type="button" data-k="time">Time</button><button type="button" data-k="amount">Amount</button><button type="button" data-k="desc">Description</button><button type="button" data-k="day">Move to another day</button>' +
        '<button type="button" data-k="conf" class="wide">' + (job.confirmed ? 'Mark as unconfirmed' : 'Mark as confirmed') + '</button></div>');
      act.parentNode.insertBefore(ch, act.nextSibling);
      ch.onclick = function (e) { var b = e.target.closest('button[data-k]'); if (!b) return; if (b.dataset.k === 'conf') toggleConfirmed(data, jobId); else editSheet(b.dataset.k, data, jobId); };
    }
  }

  // ── Month and Week as real phone screens ────────────────────────────────────
  var NOT_OPEN = { cancelled: 1, failed: 1, cannot_access: 1, closed: 1, paid: 1, invoiced: 1, completed: 1, engineer_completed: 1 };     // jobs that no longer need arranging
  function paintMonth() {
    var body = $('#month-body'); if (!body) return;
    var grid = $('.month-grid', body); if (!grid) return;
    $$('.m-cal', body).forEach(function (n) { n.remove(); });
    var y = curMonth.year, m = curMonth.month, start = mondayOf(isoOf(new Date(y, m - 1, 1))), orig = $$('.month-cell', grid), today = todayISO();
    var tot = 0, tun = 0, tuc = 0;
    var cells = orig.map(function (c, i) {
      var iso = addDays(start, i), dt = new Date(iso + 'T12:00:00'), inM = dt.getMonth() + 1 === m;
      var js = jobsForDate(iso).filter(function (j) { return jobStatus(j) !== 'cancelled'; });
      var un = js.filter(function (j) { return !(j._eng && j._eng.id) && !NOT_OPEN[jobStatus(j)]; }).length, uc = js.filter(function (j) { return jobConfirmed(j) === false && !NOT_OPEN[jobStatus(j)]; }).length;
      if (inM) { tot += js.length; tun += un; tuc += uc; }
      return '<button type="button" class="m-cc' + (inM ? '' : ' o') + (iso === today ? ' t' : '') + '" data-i="' + i + '"><span class="n">' + dt.getDate() + '</span>' + (js.length ? '<span class="c">' + js.length + '</span>' : '') +
        (un || uc ? '<span class="dd">' + (un ? '<i class="r"></i>' : '') + (uc ? '<i class="a"></i>' : '') + '</span>' : '') + '</button>';
    });
    var w = document.createElement('div'); w.className = 'm-cal';
    w.innerHTML = '<div class="m-cal-h">' + ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div><div class="m-cal-g">' + cells.join('') + '</div>' +
      '<div class="m-cal-s">' + tot + (tot === 1 ? ' job' : ' jobs') + ' this month' + (tun ? ' \u00b7 <b class="r">' + tun + ' not assigned</b>' : '') + (tuc ? ' \u00b7 <b class="a">' + tuc + ' not confirmed</b>' : '') + '</div>' +
      '<div class="m-cal-k"><i class="r"></i> not assigned &nbsp; <i class="a"></i> not confirmed &nbsp; Tap a day to open it</div>';
    w.onclick = function (e) { var b = e.target.closest('.m-cc'); if (b && orig[b.dataset.i]) orig[b.dataset.i].click(); };
    body.appendChild(w); body.classList.add('m-has');
  }
  function slotKey(j) { var m = /\d+/.exec(String(j.timeslot || '')); return m ? Number(m[0]) : 99; }     // "9-11" -> 9, no time -> last
  function paintWeek(lanes) {
    var body = $('#week-body'); if (!body || !$('.diary-grid', body)) return;
    $$('.m-wk', body).forEach(function (n) { n.remove(); });
    var days = weekDays(curWeek), today = todayISO(), hdrs = $$('.day-hdr', body), html = '';
    days.forEach(function (iso, di) {
      var js = [], seen = {};
      (lanes || []).forEach(function (lane) {
        var a = !!(lane.engineer && lane.engineer.id);
        ((lane.days && lane.days[di] && lane.days[di].jobs) || []).forEach(function (j) { if (seen[j.id] || jobStatus(j) === 'cancelled') return; seen[j.id] = 1; js.push({ j: j, a: a, eng: a ? (lane.engineer.name || '') : '' }); });
      });
      js.sort(function (p, q) { return slotKey(p.j) - slotKey(q.j) || String(p.j.job_no).localeCompare(String(q.j.job_no)); });
      var un = js.filter(function (x) { return !x.a && !NOT_OPEN[jobStatus(x.j)]; }).length, uc = js.filter(function (x) { return jobConfirmed(x.j) === false && !NOT_OPEN[jobStatus(x.j)]; }).length;
      var sum = js.reduce(function (s, x) { return s + (Number(x.j.price) || 0); }, 0);
      var lines = js.slice(0, 4).map(function (x) {
        return '<div class="l"><i style="background:' + (STATUS_COLORS[jobStatus(x.j)] || '#888') + '"></i><span>' + esc(String(x.j.job_no || '').replace('JOB-', '#') + ' ' + (String(x.j.title || '').trim() !== '-' && x.j.title ? x.j.title : String(x.j.description || '').split('\n')[0])) + '</span><em>' + esc(x.eng || 'not assigned') + '</em></div>';
      }).join('') + (js.length > 4 ? '<div class="l more">+' + (js.length - 4) + ' more</div>' : '');
      html += '<button type="button" class="m-wc' + (iso === today ? ' t' : '') + (js.length ? '' : ' none') + '" data-i="' + di + '"><div class="h"><b>' + esc(shortDay(iso)) + '</b>' + (iso === today ? '<span class="tg">Today</span>' : '') + '<span class="k">' + (js.length ? js.length + (js.length === 1 ? ' job' : ' jobs') : 'free') + '</span></div>' +
        (js.length ? '<div class="s">' + (un ? '<span class="r">' + un + ' not assigned</span>' : '') + (uc ? '<span class="a">' + uc + ' not confirmed</span>' : '') + (sum ? '<span>' + money(sum) + '</span>' : '') + '</div>' + lines : '') + '</button>';
    });
    var w = document.createElement('div'); w.className = 'm-wk'; w.innerHTML = html;
    w.onclick = function (e) { var b = e.target.closest('.m-wc'); if (b && hdrs[b.dataset.i]) hdrs[b.dataset.i].click(); };
    body.appendChild(w); body.classList.add('m-has');
  }
  function installCalendars() {
    if (typeof renderMonth === 'function' && !window.renderMonth._m) {
      var om = window.renderMonth;
      window.renderMonth = function () { var r = om.apply(this, arguments); if (isPhone()) safe(paintMonth); return r; };
      window.renderMonth._m = true;
    }
    if (typeof renderWeek === 'function' && !window.renderWeek._m) {
      var ow = window.renderWeek;
      window.renderWeek = function (lanes) { var r = ow.apply(this, arguments); if (isPhone()) safe(function () { paintWeek(lanes); }); return r; };
      window.renderWeek._m = true;
    }
  }

  // ── The week strip on the Daily screen, and swiping between days ────────────
  var stripSig = '';
  function paintStrip() {
    var host = $('#m-strip'); if (!host) return;
    var on = isPhone() && !!$('#view-day.active') && !safe(function () { return _inAllTimeView || _atMode; }, false) && !!safe(function () { return user; }, null);
    host.classList.toggle('on', on);
    if (!on) { stripSig = ''; return; }
    var cd = curDate, mon = mondayOf(cd), lanes = cache[mon], days = weekDays(mon), today = todayISO(), html = '', sum = '';
    var info = days.map(function (iso, di) {
      if (!Array.isArray(lanes)) return null;
      var js = [], seen = {};
      lanes.forEach(function (lane) { var a = !!(lane.engineer && lane.engineer.id); ((lane.days && lane.days[di] && lane.days[di].jobs) || []).forEach(function (j) { if (seen[j.id] || jobStatus(j) === 'cancelled') return; seen[j.id] = 1; js.push({ j: j, a: a }); }); });
      return { n: js.length, un: js.filter(function (x) { return !x.a && !NOT_OPEN[jobStatus(x.j)]; }).length, sum: js.reduce(function (s, x) { return s + (Number(x.j.price) || 0); }, 0) };
    });
    var sig = cd + '|' + today + '|' + info.map(function (x) { return x ? x.n + '.' + x.un + '.' + x.sum : '-'; }).join(',');
    if (sig === stripSig) return;
    stripSig = sig;
    days.forEach(function (iso, di) {
      var x = info[di], dt = new Date(iso + 'T12:00:00');
      html += '<button type="button" class="m-sc' + (iso === cd ? ' on' : '') + (iso === today ? ' t' : '') + '" data-iso="' + iso + '"><span class="w">' + dt.toLocaleDateString('en-GB', { weekday: 'short' }).slice(0, 3) + '</span><span class="n">' + dt.getDate() + '</span>' +
        '<span class="c' + (x && x.un ? ' r' : '') + '">' + (x && x.n ? x.n : '') + '</span></button>';
    });
    var cur = info[days.indexOf(cd)];
    if (cur) sum = shortDay(cd) + ' \u00b7 ' + (cur.n ? cur.n + (cur.n === 1 ? ' job' : ' jobs') : 'no jobs') + (cur.sum ? ' \u00b7 ' + money(cur.sum) : '') + (cur.un ? ' \u00b7 <b>' + cur.un + ' not assigned</b>' : '');
    host.innerHTML = '<div class="m-sc-r">' + html + '</div>' + (sum ? '<div class="m-sc-s">' + sum + '</div>' : '');
  }
  function installSwipe() {
    var sx = null, sy = 0, st = 0, tg = null;
    document.addEventListener('touchstart', function (e) { if (e.touches.length !== 1) { sx = null; return; } var t = e.touches[0]; sx = t.clientX; sy = t.clientY; st = Date.now(); tg = e.target; }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (sx == null) return;
      var t = e.changedTouches[0], dx = t.clientX - sx, dy = t.clientY - sy, target = tg; sx = null;
      var b = document.body.classList;
      if (!isPhone() || !$('#view-day.active') || b.contains('m-all') || b.contains('m-over') || b.contains('m-ds-open') || b.contains('m-menu-open') || $('#m-confirm.on') || $('#jd-overlay.jd-open')) return;
      if (safe(function () { return _atMode || _inAllTimeView; }, false)) return;
      if (Math.abs(dx) < 80 || Math.abs(dy) > 45 || Math.abs(dx) < Math.abs(dy) * 2.2 || Date.now() - st > 700) return;
      if (target && target.closest && target.closest('input, textarea, select, #day-status-tabs')) return;
      var btn = $(dx < 0 ? '#day-next' : '#day-prev'); if (btn) btn.click();
    }, { passive: true });
    document.addEventListener('click', function (e) {
      var c = e.target.closest && e.target.closest('#m-strip .m-sc'); if (!c) return;
      daySearch = ''; curDate = c.dataset.iso; curWeek = mondayOf(curDate); loadDay();
    });
  }

  // ── Needs attention: what could be missed, in one list ──────────────────────
  var attCache = null;
  async function openAttention() {
    var sh = dsOpen('Needs attention', '<div class="m-ds-wait"><span class="m-spin"></span>Checking the last month and the next two weeks\u2026</div>');
    if (!sh) return;
    var today = todayISO(), mon0 = mondayOf(today), jobs = [], failed = 0;
    if (attCache && Date.now() - attCache.at < 90000) jobs = attCache.jobs;
    else {
      var mons = []; for (var i = -4; i <= 2; i++) mons.push(addDays(mon0, i * 7));
      var got = await Promise.all(mons.map(function (m) { return getWeek(m, false).then(function (l) { return { m: m, l: l }; }, function () { return null; }); }));
      var seen = {};
      got.forEach(function (g) {
        if (!g) { failed++; return; }
        var days = weekDays(g.m);
        (g.l || []).forEach(function (lane) {
          var a = !!(lane.engineer && lane.engineer.id);
          (lane.days || []).forEach(function (dy, di) {
            (dy.jobs || []).forEach(function (j) { var k = j.id + '|' + days[di]; if (seen[k]) return; seen[k] = 1; jobs.push({ j: j, date: days[di], a: a, eng: a ? (lane.engineer.name || '') : '' }); });
          });
        });
      });
      if (!failed) attCache = { at: Date.now(), jobs: jobs };
    }
    if (sh.closed) return;
    var wk = addDays(today, 7), A = [], B = [], C = [], D = [];
    jobs.forEach(function (x) {
      var st = jobStatus(x.j);
      if (x.date >= today && !x.a && !NOT_OPEN[st]) A.push(x);
      if (x.date >= today && x.date <= wk && jobConfirmed(x.j) === false && !NOT_OPEN[st]) B.push(x);
      if (x.date < today && (st === 'pending' || st === 'in_progress')) C.push(x);
      if (st === 'completed' && !(Array.isArray(x.j.invoices) && x.j.invoices.length) && !x.j.invoice_no) D.push(x);
    });
    var byDate = function (a, b) { return a.date.localeCompare(b.date); };
    [A, B, C, D].forEach(function (l) { l.sort(byDate); });
    // a job that runs over several days is in the week lists once per day: show it once, with how many days it covers
    function once(l) { var m = {}, out = []; l.forEach(function (x) { var k = x.j.id; if (m[k]) { m[k].days++; return; } x.days = 1; m[k] = x; out.push(x); }); return out; }
    A = once(A); B = once(B); C = once(C); D = once(D);
    function row(x) {
      var j = x.j, ttl = (String(j.title || '').trim() && String(j.title).trim() !== '-') ? j.title : String(j.description || '').split('\n')[0];
      return '<button type="button" class="m-att-r" data-id="' + esc(j.id) + '"><div class="t">' + esc(String(j.job_no || '').replace('JOB-', '#') + ' ' + ttl) + '</div><div class="s">' + esc(safe(function () { return jobAddr(j); }, '') || '') + '</div>' +
        '<div class="d">' + esc(shortDay(x.date)) + (x.days > 1 ? ' \u00b7 runs ' + x.days + ' days' : '') + (x.eng ? ' \u00b7 ' + esc(x.eng) : '') + (safe(function () { return jobTime(j); }, '') ? ' \u00b7 ' + esc(jobTime(j)) : '') + '</div></button>';
    }
    function sec(title, hint, list) {
      if (!list.length) return '';
      var shown = list.slice(0, 6).map(row).join(''), rest = list.slice(6).map(row).join('');
      return '<div class="m-att-s"><div class="m-att-h"><b>' + esc(title) + '</b><span>' + list.length + '</span></div><div class="m-ds-sub">' + esc(hint) + '</div>' + shown +
        (rest ? '<div class="m-att-more" hidden>' + rest + '</div><button type="button" class="m-att-show">Show ' + (list.length - 6) + ' more</button>' : '') + '</div>';
    }
    var html = sec('Not given to an engineer', 'Today and the next 2 weeks. Tap a job to assign it.', A) + sec('Not confirmed with the client', 'In the next 7 days.', B) +
      sec('In the past but still open', 'Pending or in progress, in the last 4 weeks. Update or move them.', C) + sec('Completed, no invoice yet', 'Marked completed in the last 4 weeks and not invoiced.', D);
    if (!html) html = '<div class="m-ds-ok">Nothing needs attention right now.</div>';
    html += (failed ? '<div class="m-ds-err">Some weeks could not be loaded, so this list may be incomplete. Try again in a moment.</div>' : '') + '<button type="button" class="m-ds-btn" id="m-att-inv">Open Invoices</button>';
    sh.body.innerHTML = html;
    sh.body.onclick = function (e) {
      var r = e.target.closest('.m-att-r'), more = e.target.closest('.m-att-show');
      if (more) { var h = more.previousElementSibling; if (h) h.hidden = false; more.remove(); return; }
      if (e.target.closest('#m-att-inv')) { sh.close(); closeEng(); safe(function () { switchView('invoices'); }); setTimeout(update, 300); return; }
      if (r) { sh.close(); openSheet(r.dataset.id); }
    };
  }

  // ── Money: the Invoices screen as a proper phone screen ─────────────────────
  // The original invoice list stays underneath as the engine (its tabs, filters, pages, email form and payment form). These
  // cards are a new face on exactly the rows it shows, and every button here presses the matching original button or sheet,
  // so nothing behaves differently - it just looks and reads better.
  var ICN = {
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    chat: '<path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 20.5l1.6-5.1A8.4 8.4 0 1 1 21 11.5z"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    pound: '<path d="M17.5 6.5A4 4 0 0 0 10 8c0 1.6.5 3 .5 4.5S9.5 16 8 17.5h9.5M7 12h8"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 3v4M17 5h4"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    job: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-8 9"/>',
    pen: '<path d="M3 21l4-1 12-12a2.8 2.8 0 0 0-4-4L3 16z"/>',
    pin: '<path d="M12 21s7-5.6 7-11a7 7 0 0 0-14 0c0 5.4 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    left: '<path d="m15 6-6 6 6 6"/>',
    right: '<path d="m9 6 6 6-6 6"/>'
  };
  function ic(n) { return '<svg class="m-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICN[n] || '') + '</svg>'; }
  var HUES = [212, 162, 28, 276, 340, 190, 46, 250];
  function hueOf(s) { var h = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return HUES[h % HUES.length]; }
  function initialsOf(n) { var p = String(n || '?').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/); return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[1].charAt(0) : '')).toUpperCase(); }
  function lateDays(iso) { if (!iso) return null; var d = new Date(iso); if (isNaN(d.getTime())) return null; var a = new Date(); a.setHours(0, 0, 0, 0); d.setHours(0, 0, 0, 0); return Math.round((a - d) / 864e5); }
  function dShort(iso) { var d = new Date(iso); if (isNaN(d.getTime())) return ''; var o = { day: 'numeric', month: 'short' }; if (d.getFullYear() !== new Date().getFullYear()) o.year = '2-digit'; return d.toLocaleDateString('en-GB', o); }
  // One answer to "what state is this invoice in?" used by the cards, the chart and the sheet
  function invInfo(i) {
    var st = i.effectiveStatus || (i.settled ? 'paid' : 'current'), total = Number(i.total || 0);
    var bal = Math.max(0, i.balance != null ? Number(i.balance) : total - Number(i.paidAmount || 0));
    if (i.kind === 'credit_note' || /^INV-CR/i.test(i.invoiceNo || '')) return { k: 'credit', t: 'Credit note', bal: 0, open: false };
    if (st === 'void') return { k: 'void', t: 'Void', bal: 0, open: false };
    if (st === 'paid' || i.settled) return { k: 'paid', t: 'Paid', bal: 0, open: false };
    if (st === 'draft') return { k: 'draft', t: 'Draft', bal: bal || total, open: false };
    var l = lateDays(i.dueAt), open = bal > 0;
    if (l != null && l > 0) return { k: 'late', t: l + (l === 1 ? ' day late' : ' days late'), bal: bal, late: l, sev: l > 60 ? 3 : l > 30 ? 2 : 1, open: open };
    if (l === 0) return { k: 'due', t: 'Due today', bal: bal, late: 0, open: open };
    if (l != null) return { k: 'soon', t: 'Due in ' + (-l) + (l === -1 ? ' day' : ' days'), bal: bal, late: l, open: open };
    return { k: 'open', t: 'Outstanding', bal: bal, open: open };
  }
  var AGES = [{ k: 'nd', t: 'Not due', col: '#22c55e' }, { k: 'a1', t: '1\u201330 days', col: '#f5b400' }, { k: 'a2', t: '31\u201360 days', col: '#f97316' }, { k: 'a3', t: '61\u201390 days', col: '#ef4444' }, { k: 'a4', t: '90+ days', col: '#b91c1c' }];
  function ageKey(l) { return l == null || l <= 0 ? 'nd' : l <= 30 ? 'a1' : l <= 60 ? 'a2' : l <= 90 ? 'a3' : 'a4'; }
  function ageRange(k) { var t = todayISO(); return k === 'nd' ? [t, ''] : k === 'a1' ? [addDays(t, -30), addDays(t, -1)] : k === 'a2' ? [addDays(t, -60), addDays(t, -31)] : k === 'a3' ? [addDays(t, -90), addDays(t, -61)] : ['', addDays(t, -91)]; }
  function curAge() { for (var i = 0; i < AGES.length; i++) { var r = ageRange(AGES[i].k); if (safe(function () { return _invDateFrom; }, '') === r[0] && safe(function () { return _invDateTo; }, '') === r[1]) return AGES[i].k; } return ''; }
  function setInvFilter(o) {
    safe(function () {
      if ('from' in o) { _invDateFrom = o.from; var f = $('#inv-date-from'); if (f) f.value = o.from; }
      if ('to' in o) { _invDateTo = o.to; var t = $('#inv-date-to'); if (t) t.value = o.to; }
      if ('query' in o) { _invQuery = o.query; var q = $('#inv-search'); if (q) q.value = o.query; }
    });
    // a search alone works on the list that is already loaded: no need to ask the portal again
    if (Object.keys(o).every(function (k) { return k === 'query'; }) && safe(function () { return !_invLoading && _invAllItems.length > 0; }, false)) {
      safe(function () { _invPage = 1; _renderInvoicePage({ live: true }); _loadInvDescriptions(_invItems); _loadInvContacts(_invItems); _invAskPortal(_invQuery); });
      return;
    }
    safe(function () { return _loadInvoices(true); });
  }
  var heroShown = null, snap = null, lastPage = null;
  function countUp(el, from, to) {
    if (!el) return;
    if (from == null || from === to || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) { el.textContent = money(to); return; }
    var t0 = performance.now(), dur = 700;
    (function step(t) { var p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3); el.textContent = money(from + (to - from) * e); if (p < 1) requestAnimationFrame(step); })(t0);
  }
  var CHASE_LBL = { '': 'All', 'not-wa': 'Not WhatsApp\u2019d', 'not-email': 'Not emailed', 'not-both': 'Not contacted', 'wa-7d+': 'WhatsApp 7d+ ago' };
  function paintMoney() {
    var view = $('#view-invoices.active'), body = $('#inv-body'), desk = deskOn();
    if (view && body && !isPhone()) { $$('#m-money, #m-ml', body).forEach(function (n) { n.remove(); }); view.classList.remove('m-mon', 'd-mon', 'd-rows', 'd-nosum'); }   // Table view: put the original back
    if (view && isPhone()) view.classList.remove('d-mon', 'd-rows', 'd-nosum');   // a window dragged from computer to phone width drops the computer classes
    if (!view || !body || !(isPhone() || desk) || typeof _invAllItems === 'undefined') return;
    $$('#m-money, #m-ml', body).forEach(function (n) { n.remove(); });
    view.classList.remove('m-mon');
    var rows = $$('tr.inv-row', body);
    if (!rows.length && $('.loading-row', body)) return;
    var all = _invAllItems, tot = _invTotals || {};
    // The chart and the "biggest balances" need every open invoice. When a filter (search, dates, a tab) is on, the list holds only
    // part of them, so the last unfiltered list is kept and used instead; otherwise tapping a bar would make the chart vanish.
    var narrowed = !!(safe(function () { return _invQuery || _invDateFrom || _invDateTo; }, '')) || safe(function () { return _invView; }, 'outstanding') !== 'outstanding';
    if (!narrowed) snap = all.slice();
    // Computer: the top card follows the filters (tab, search, dates, amounts, chase, owner) over every loaded invoice, not just this page.
    // The phone keeps showing the whole business whatever is filtered.
    var cur = curAge(), vw = safe(function () { return _invView; }, 'outstanding');
    var dset = desk ? deskSet(all) : null, dnar = desk && deskNarrowed();
    var src = desk ? dset : (snap || all), open = src.filter(function (i) { return invInfo(i).open; });
    var owed = tot.owedPence != null ? tot.owedPence / 100 : open.reduce(function (s, i) { return s + invInfo(i).bal; }, 0);
    if (dnar) owed = vw === 'draft' ? src.reduce(function (s, i) { return s + (invInfo(i).k === 'draft' ? invInfo(i).bal : 0); }, 0)
      : vw === 'paid' ? src.reduce(function (s, i) { return s + (invInfo(i).k === 'paid' ? Number(i.total || 0) : 0); }, 0)
      : vw === 'void' ? src.reduce(function (s, i) { return s + (invInfo(i).k === 'void' ? Number(i.total || 0) : 0); }, 0)
      : open.reduce(function (s, i) { return s + invInfo(i).bal; }, 0);
    // ageing buckets (money still owed, by how late it is)
    function buckets(list) { var b = {}; AGES.forEach(function (a) { b[a.k] = { n: 0, v: 0 }; }); list.forEach(function (i) { var s = invInfo(i), x = b[ageKey(s.late)]; x.n++; x.v += s.bal; }); return b; }
    var bk = buckets(open), sum = open.reduce(function (s, i) { return s + invInfo(i).bal; }, 0);
    // while one bar is picked, the bar keeps showing every age (from the last full list) so another one can be picked without clearing first
    var bkBar = bk, sumBar = sum;
    if (desk && cur && snap) { var so = snap.filter(function (i) { return invInfo(i).open; }); bkBar = buckets(so); sumBar = so.reduce(function (s, i) { return s + invInfo(i).bal; }, 0); }
    // who owes the most
    var by = {};
    open.forEach(function (i) { var nm = (i.contactName || '').trim(); if (!nm) return; var g = by[nm] || (by[nm] = { nm: nm, v: 0, n: 0 }); g.v += invInfo(i).bal; g.n++; });
    var deb = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return b.v - a.v; }).slice(0, 6);
    // a short plain-English summary worked out from the same numbers
    var lateV = sum - bk.nd.v, lateN = open.length - bk.nd.n, parts = [];
    if (lateN) parts.push('<b>' + money(lateV) + '</b> is overdue across ' + lateN + (lateN === 1 ? ' invoice' : ' invoices') + '.');
    var worst = AGES.slice(1).sort(function (a, b) { return bk[b.k].v - bk[a.k].v; })[0];
    if (worst && bk[worst.k].v > 0 && lateV > 0 && bk[worst.k].v / lateV > 0.45) parts.push('Most of it (' + money(bk[worst.k].v) + ') is ' + worst.t.replace(' days', ' days late').replace('90+ days late', 'over 90 days late') + '.');
    if (deb[0] && deb[0].v > 0) parts.push(esc(deb[0].nm) + ' owes the most: ' + money(deb[0].v) + '.');
    var never = open.filter(function (i) { return !_invWaLog[i.id] && !lastEmail(i.id) && invInfo(i).late > 0; }).length;
    if (never) parts.push('<b>' + never + '</b> overdue ' + (never === 1 ? 'invoice has' : 'invoices have') + ' never been chased.');
    // the app asks for every invoice of the list; when the list is only partial (a page would not load, or the safety stop was reached) say so
    // instead of passing a partial figure off as the full one
    var capNow = !!safe(function () { return typeof _invCapHit === 'boolean' ? _invCapHit : all.length >= 500; }, all.length >= 500);
    var capped = desk && capNow, plus = capped ? '+' : '';
    var basis = capNow ? src.length + ' loaded, not all' : src.length + ' invoices';
    if (desk) basis = capped ? (dnar ? src.length + (src.length === 1 ? ' invoice' : ' invoices') + ' \u00b7 not all loaded' : 'not all loaded') : (dnar ? src.length + (src.length === 1 ? ' invoice' : ' invoices') : 'all of them');
    var money_ = document.createElement('div'); money_.id = 'm-money';
    var seg = AGES.map(function (a) { var b = bkBar[a.k]; return b.v > 0 ? '<button type="button" data-age="' + a.k + '" class="' + (cur === a.k ? 'on' : '') + '" style="flex:' + Math.max(b.v, sumBar * 0.035) + ';background:' + a.col + '" aria-label="' + a.t + '"></button>' : ''; }).join('');
    var leg = AGES.map(function (a) { var b = bkBar[a.k]; return b.n ? '<button type="button" data-age="' + a.k + '" class="' + (cur === a.k ? 'on' : '') + '"><i style="background:' + a.col + '"></i><b>' + money(b.v).replace('.00', '') + '</b><span>' + a.t + '</span></button>' : ''; }).join('');
    // the top card's words and counts: the whole business when nothing is filtered, otherwise what the current view holds (computer only)
    var heroK = 'Owed to you', chipsH = '<button type="button" data-go="overdue"><b>' + (tot.overdue != null ? tot.overdue : '\u2014') + '</b> overdue</button><button type="button" data-go="draft"><b>' + (tot.drafts != null ? tot.drafts : '\u2014') + '</b> drafts</button>';
    if (dnar) {
      var nLate = src.filter(function (i) { return invInfo(i).k === 'late'; }).length, nDraft = src.filter(function (i) { return invInfo(i).k === 'draft'; }).length;
      heroK = vw === 'draft' ? 'Drafts, not sent yet' : vw === 'paid' ? 'Paid' : vw === 'void' ? 'Voided, cancelled' : vw === 'overdue' ? 'Overdue in this view' : vw === 'all' ? 'Still owed in this view' : 'Owed in this view';
      chipsH = vw === 'paid' ? '<button type="button" data-go="paid"><b>' + src.length + plus + '</b> paid</button>'
        : vw === 'draft' ? '<button type="button" data-go="draft"><b>' + src.length + plus + '</b> drafts</button>'
        : vw === 'void' ? '<button type="button" data-go="void"><b>' + src.length + plus + '</b> void</button>'
        : (nLate ? '<button type="button" data-go="overdue"><b>' + nLate + plus + '</b> overdue</button>' : '') + (nDraft ? '<button type="button" data-go="draft"><b>' + nDraft + plus + '</b> drafts</button>' : '');
      if (tot.owedPence != null) heroK += '<em class="m-hero-all">all invoices: ' + money(tot.owedPence / 100).replace('.00', '') + ' owed</em>';
      if (capped) heroK += '<em class="m-hero-all">partial: ' + esc(safe(function () { return _invPartialNote; }, '') || 'not every invoice loaded') + '</em>';
    }
    var fl = $$('#inv-top [data-chasefil]').map(function (c) { var k = c.dataset.chasefil || ''; return '<button type="button" data-chase="' + esc(k) + '" class="' + (c.classList.contains('active') ? 'on' : '') + '">' + esc(CHASE_LBL[k] != null ? CHASE_LBL[k] : c.textContent.trim()) + '</button>'; }).join('');
    var act = [];
    if (cur) act.push('<button type="button" data-clear="age">' + esc(AGES.filter(function (a) { return a.k === cur; })[0].t) + (cur === 'nd' ? '' : ' late') + ic('x') + '</button>');
    if (safe(function () { return _invQuery; }, '')) act.push('<button type="button" data-clear="q">\u201c' + esc(_invQuery) + '\u201d' + ic('x') + '</button>');
    money_.innerHTML =
      '<div class="m-hero' + (dnar && vw === 'paid' ? ' is-paid' : dnar && vw === 'draft' ? ' is-draft' : dnar && vw === 'void' ? ' is-void' : '') + '"><div class="m-hero-k">' + heroK + '</div><div class="m-hero-amt" id="m-hero-amt">' + money(heroShown == null ? 0 : heroShown) + '</div>' +
      '<div class="m-hero-chips">' + chipsH + '</div>' +
      (sumBar > 0 ? '<div class="m-age"><div class="m-age-t"><span>How late is it?</span><em>' + basis + '</em></div><div class="m-age-bar">' + seg + '</div><div class="m-age-leg">' + leg + '</div></div>' : '') + '</div>' +
      (parts.length ? '<div class="m-sum">' + ic('spark') + '<p>' + parts.join(' ') + '</p></div>' : '') +
      (deb.length ? '<div class="m-sec">Biggest balances</div><div class="m-deb">' + deb.map(function (g) { return '<button type="button" class="m-deb-c" data-q="' + esc(g.nm) + '"><span class="m-av" style="--h:' + hueOf(g.nm) + '">' + esc(initialsOf(g.nm)) + '</span><b>' + money(g.v).replace('.00', '') + '</b><span class="n">' + esc(g.nm) + '</span><em>' + g.n + (g.n === 1 ? ' invoice' : ' invoices') + '</em></button>'; }).join('') + '</div>' : '') +
      (fl ? '<div class="m-fl"><span class="m-fl-l">Chasing</span>' + fl + '</div>' : '') + (act.length ? '<div class="m-act">' + act.join('') + '</div>' : '');
    var list = document.createElement('div'); list.id = 'm-ml';
    var asRows = deskRows();
    var cards = rows.map(function (r, n) { var inv = all.filter(function (i) { return i.id === r.dataset.invid; })[0]; return inv ? (asRows ? rowHtml(inv, r, n) : cardHtml(inv, r, n)) : ''; }).join('');
    list.innerHTML = (desk ? (asRows ? deskHeadRows(rows) : deskHead(rows)) : '') + (cards || '<div class="m-empty-i">' + ic('check') + '<b>Nothing here</b><span>No invoices match these filters.</span></div>');
    if (asRows) list.className = 'd-rowlist';
    var first = body.firstChild; body.insertBefore(money_, first); body.insertBefore(list, first);
    view.classList.add('m-mon'); if (desk) view.classList.add('d-mon');
    if (asRows) { view.classList.add('d-rows'); if (deskSummaryOff()) view.classList.add('d-nosum'); }
    // going to another page of invoices starts at the first card, not wherever the last page was scrolled to
    var pg = safe(function () { return _invPage; }, 1);
    if (lastPage != null && pg !== lastPage) body.scrollTop = Math.max(0, list.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8);
    lastPage = pg;
    countUp($('#m-hero-amt', money_), heroShown, owed); heroShown = owed;
    money_.onclick = function (e) {
      var g;
      if ((g = e.target.closest('[data-age]'))) { var k = g.dataset.age, r = ageRange(k); if (curAge() === k) setInvFilter({ from: '', to: '' }); else setInvFilter({ from: r[0], to: r[1], query: '' }); return; }
      if ((g = e.target.closest('[data-q]'))) { setInvFilter({ query: g.dataset.q, from: '', to: '' }); return; }
      if ((g = e.target.closest('[data-chase]'))) { var c = $$('#inv-top [data-chasefil]').filter(function (x) { return (x.dataset.chasefil || '') === g.dataset.chase; })[0]; if (c) c.click(); return; }
      if ((g = e.target.closest('[data-go]'))) { var tb = $('#inv-top [data-invtab="' + g.dataset.go + '"]'); if (tb) tb.click(); return; }
      if ((g = e.target.closest('[data-clear]'))) { if (g.dataset.clear === 'age') setInvFilter({ from: '', to: '' }); else setInvFilter({ query: '' }); return; }
    };
    if (desk) list.onchange = function (e) {
      var t = e.target;
      if (t.id === 'd-selall') {
        rows.forEach(function (r) { var c = $('.inv-row-cb', r); if (c) c.checked = t.checked; });
        $$('input[data-sel]', list).forEach(function (c) { c.checked = t.checked; });
        var f = $('.inv-row-cb', body); if (f) f.dispatchEvent(new Event('change', { bubbles: true }));
        return;
      }
      if (t.matches && t.matches('input[data-sel]')) {
        var c2 = $('.inv-row-cb[data-invid="' + t.dataset.sel + '"]', body);
        if (c2) { c2.checked = t.checked; c2.dispatchEvent(new Event('change', { bubbles: true })); }
        syncSel();
      }
    };
    list.onclick = function (e) {
      var g;
      if (desk && (g = e.target.closest('[data-dsort]'))) {
        var col = g.dataset.dsort;
        safe(function () {       // same eight orders as the Sort box; Issued and Contact only have one direction there
          if (_invSortBy === col) { if (col === 'issuedAt' || col === 'contactName') return; _invSortDir = _invSortDir === 'asc' ? 'desc' : 'asc'; }
          else { _invSortBy = col; _invSortDir = { dueAt: 'asc', total: 'desc', invoiceNo: 'desc', issuedAt: 'desc', contactName: 'asc' }[col] || 'asc'; }
          _loadInvoices(true);
        });
        return;
      }
      if (desk && (g = e.target.closest('[data-dsum]'))) {          // rows: hide / show the summary block above the list
        var off = !deskSummaryOff(); try { localStorage.setItem('gb_inv_sum', off ? 'off' : 'on'); } catch (x) {}
        view.classList.toggle('d-nosum', off); g.textContent = off ? 'Show summary' : 'Hide summary';
        return;
      }
      if (desk && e.target.closest('.d-sel, a')) return;
      var card = e.target.closest('.m-ic-card'); if (!card) return;
      var id = card.dataset.id, row = $('tr.inv-row[data-invid="' + id + '"]', body), inv = _invAllItems.filter(function (i) { return i.id === id; })[0], b = e.target.closest('[data-a]');
      if (!inv) return;
      if (b) { cardAct(b.dataset.a, inv, row); return; }
      invSheet(inv, row);
    };
  }
  function stampsHtml(i) {
    var wa = _invWaLog[i.id], em = lastEmail(i.id), out = '';
    if (wa) out += '<span class="wa">' + ic('chat') + 'Chased ' + stampText(wa.time).split(' ')[0] + '</span>';
    if (em) out += '<span class="em">' + ic('mail') + 'Emailed ' + stampText(em.time).split(' ')[0] + '</span>';
    return out;
  }
  // Computer only: the header above the cards (select all, how many, quick sort)
  function deskHead(rows) {
    var by = safe(function () { return _invSortBy; }, 'dueAt'), dir = safe(function () { return _invSortDir; }, 'asc');
    var cols = [['dueAt', 'Due'], ['total', 'Amount'], ['invoiceNo', 'Invoice #'], ['issuedAt', 'Issued'], ['contactName', 'Contact']];
    var all = rows.length && rows.every(function (r) { var c = $('.inv-row-cb', r); return c && c.checked; });
    return '<div class="d-lh"><label class="d-all"><input type="checkbox" id="d-selall"' + (all ? ' checked' : '') + '> Select all</label>' +
      '<span class="d-cnt">' + rows.length + ' shown \u00b7 ' + deskCount().n + ' in this view \u00b7 total ' + money(deskCount().t) + '</span>' +
      '<span class="d-sort"><em>Sort</em>' + cols.map(function (c) { var on = by === c[0]; return '<button type="button" data-dsort="' + c[0] + '" class="' + (on ? 'on' : '') + '">' + c[1] + (on ? (dir === 'asc' ? ' \u2191' : ' \u2193') : '') + '</button>'; }).join('') + '</span></div>';
  }
  // Computer only: is anything narrowing the list (a tab other than Outstanding, search, contact type, dates, amounts, chase, owner, age chip)?
  function deskNarrowed() { return !!safe(function () { return _invView !== 'outstanding' || _invQuery || _invContactType || _invDateFrom || _invDateTo || _invAmtMin || _invAmtMax || _invChaseFilter || _invOwnerFilter || _invAgingChip; }, false); }
  // Computer only: every loaded invoice that passes the same filters as the list. The list shows 25 at a time, but the top card and the
  // counts speak for all of them. (The tab, search, contact type and due dates were already applied by the server when the list loaded.)
  function deskSet(all) {
    return safe(function () {
      var amtMin = _invAmtMin ? parseFloat(_invAmtMin) : null, amtMax = _invAmtMax ? parseFloat(_invAmtMax) : null;
      var dfrom = _invDateFrom ? new Date(_invDateFrom) : null, dto = _invDateTo ? new Date(_invDateTo + 'T23:59:59') : null;
      return all.filter(function (inv) {
        if (typeof _invAgingFilter === 'function' && !_invAgingFilter(inv)) return false;
        var bal = inv.balance != null ? inv.balance : ((inv.total || 0) - (inv.paidAmount || 0)), amt = bal <= 0 ? (inv.total || 0) : bal;
        if (amtMin !== null && amt < amtMin) return false;
        if (amtMax !== null && amt > amtMax) return false;
        if (dfrom && inv.dueAt && new Date(inv.dueAt) < dfrom) return false;
        if (dto && inv.dueAt && new Date(inv.dueAt) > dto) return false;
        if (_invQuery && typeof _invMatchesQuery === 'function' && !_invMatchesQuery(inv)) return false;   // the search runs on the loaded list
        var ch = _invChaseFilter;
        if (ch === 'not-wa' && _invWaLog[inv.id]) return false;
        if (ch === 'not-email' && (_invEmailLog[inv.id] || _invEmailSeen[inv.id])) return false;
        if (ch === 'not-both' && (_invWaLog[inv.id] || _invEmailLog[inv.id] || _invEmailSeen[inv.id])) return false;
        if (ch === 'wa-7d+') { var wa = _invWaLog[inv.id]; if (wa && (Date.now() - new Date(wa.time).getTime()) < 7 * 86400000) return false; }
        if (_invOwnerFilter === 'unassigned' && _invOwnerMap[inv.id]) return false;
        if (_invOwnerFilter && _invOwnerFilter !== 'unassigned' && _invOwnerMap[inv.id] !== _invOwnerFilter) return false;
        return true;
      });
    }, all);
  }
  function deskCount() { var s = deskSet(safe(function () { return _invAllItems; }, [])); return { n: s.length, t: s.reduce(function (x, i) { return x + Number(i.total || 0); }, 0) }; }
  // Computer only, Rows layout: the summary block (owed, ageing bar, biggest balances) can be hidden to fit more rows
  function deskSummaryOff() { try { return localStorage.getItem('gb_inv_sum') === 'off'; } catch (e) { return false; } }
  // Computer only, Rows layout: the line above the rows (how many, hide summary) and the column heads (the sortable ones sort like the Sort box)
  function deskHeadRows(rows) {
    var by = safe(function () { return _invSortBy; }, 'dueAt'), dir = safe(function () { return _invSortDir; }, 'asc');
    var all = rows.length && rows.every(function (r) { var c = $('.inv-row-cb', r); return c && c.checked; });
    var th = function (col, lbl) { var on = by === col; return '<button type="button" data-dsort="' + col + '" class="' + (on ? 'on' : '') + '">' + lbl + (on ? (dir === 'asc' ? ' \u2191' : ' \u2193') : '') + '</button>'; };
    var dc = deskCount();
    return '<div class="d-lh"><span class="d-cnt">' + rows.length + ' shown \u00b7 ' + dc.n + ' in this view \u00b7 total ' + money(dc.t) + '</span>' +
      '<button type="button" class="d-sumtog" data-dsum="1">' + (deskSummaryOff() ? 'Show summary' : 'Hide summary') + '</button></div>' +
      '<div class="d-rh"><label class="d-all" title="Select all"><input type="checkbox" id="d-selall"' + (all ? ' checked' : '') + '></label>' +
      '<span class="h-no">' + th('invoiceNo', 'Invoice') + '</span><span class="h-who">' + th('contactName', 'Client') + '</span><span class="h-desc">Work</span>' +
      '<span class="h-dates">' + th('dueAt', 'Due') + th('issuedAt', 'Sent') + '</span><span class="h-tel">Phone</span><span class="h-st">Status</span>' +
      '<span class="h-amt">' + th('total', 'Amount') + '</span><span class="h-acts"></span></div>';
  }
  // Computer only, Rows layout: one invoice on one line. Same hooks as a card (data-id, data-a buttons, data-st, d-desc, d-jd, d-pw) so every
  // action, the side panel, the tick boxes and the live stamps work unchanged.
  function rowHtml(i, r, n) {
    var s = invInfo(i), nm = i.contactName || 'No name', addr = i.siteAddress || i.contactAddress || '', total = Number(i.total || 0), paid = Number(i.paidAmount || 0);
    var amt = s.k === 'credit' ? total : (s.bal > 0 ? s.bal : total), prog = paid > 0 && s.bal > 0 && total > 0;
    var canChase = s.open && s.k !== 'draft', owner = _invOwnerMap[i.id];
    var btn = function (a, icn, lbl, off) { return '<button type="button" data-a="' + a + '" title="' + lbl + '" aria-label="' + lbl + '"' + (off ? ' class="off"' : '') + '>' + ic(icn) + '</button>'; };
    var acts = '';
    if (canChase) acts = btn('chase', 'chat', 'Chase on WhatsApp', !$('.inv-wa-btn', r)) + btn('email', 'mail', 'Email', !$('.inv-email-btn', r)) + btn('pdf', 'file', 'PDF') + btn('pay', 'pound', 'Record payment') + btn('owner', 'user', owner ? 'Chasing: ' + owner : 'Who is chasing this?');
    else if (s.k === 'draft') acts = btn('email', 'mail', 'Send', !$('.inv-email-btn', r)) + btn('pdf', 'file', 'PDF') + btn('job', 'job', 'Open the job', !i.jobId);
    else acts = btn('pdf', 'file', 'PDF') + btn('job', 'job', 'Open the job', !i.jobId);
    var tick = '<label class="d-sel" title="Tick to download several PDFs"><input type="checkbox" data-sel="' + esc(i.id) + '"' + ((($('.inv-row-cb', r) || {}).checked) ? ' checked' : '') + '></label>';
    var jdate = i.jobId ? '<span class="d-jd" data-jd="' + esc(i.jobId) + '">' + ((_invJobDateCache[i.jobId] && _invJobDateCache[i.jobId] !== '\u2014') ? 'Job ' + esc(_invJobDateCache[i.jobId]) : '') + '</span>' : '';
    return '<div class="m-ic-card d-row k-' + s.k + (s.sev ? ' s' + s.sev : '') + '" data-id="' + esc(i.id) + '" style="--n:' + Math.min(n, 8) + '">' + tick +
      '<div class="r-no"><b>' + esc(i.invoiceNo || '') + '</b>' + (i.jobNo ? '<span>' + esc(i.jobNo) + '</span>' : '') + '</div>' +
      '<div class="m-ic-top r-who" role="button" tabindex="0" aria-label="Open ' + esc(i.invoiceNo || 'invoice') + ', ' + esc(nm) + '"><span class="m-av" style="--h:' + hueOf(nm) + '">' + esc(initialsOf(nm)) + '</span>' +
      '<div class="m-ic-who"><b title="' + esc(nm) + '">' + esc(nm) + '</b><span title="' + esc(addr) + '">' + (addr ? ic('pin') + esc(addr) : '') + '</span></div></div>' +
      '<div class="d-desc r-desc" data-dd="' + esc(i.id) + '">' + esc((_invDescCache[i.id] && _invDescCache[i.id].desc) || i.notes || '') + '</div>' +
      '<div class="r-dates">' + (i.dueAt ? '<span>Due ' + dShort(i.dueAt) + '</span>' : '') + jdate + (i.issuedAt ? '<span>Sent ' + dShort(i.issuedAt) + '</span>' : '') + '</div>' +
      '<div class="r-tel"><span class="d-pw" data-pi="' + esc(i.id) + '">' + deskPhone(i) + '</span><div class="m-ic-st" data-st>' + stampsHtml(i) + '</div></div>' +
      '<div class="r-st"><span class="m-pill k-' + s.k + (s.sev ? ' s' + s.sev : '') + '">' + esc(s.t) + '</span>' + (owner ? '<span class="own">' + ic('user') + esc(owner) + '</span>' : '') + '</div>' +
      '<div class="r-amt"><b>' + money(amt) + '</b>' + (prog ? '<small>' + money(paid) + ' paid of ' + money(total) + '</small>' : '') + '</div>' +
      '<div class="m-ic-acts r-acts">' + acts + '</div></div>';
  }
  // Keeps the card tick boxes (and "Select all") in step with the original tick boxes the bulk bar counts
  function syncSel() {
    var n = 0, tot = 0;
    $$('#m-ml input[data-sel]').forEach(function (c) { var e = $('.inv-row-cb[data-invid="' + c.dataset.sel + '"]'); if (e) c.checked = e.checked; tot++; if (c.checked) n++; });
    var a = $('#d-selall'); if (a) { a.checked = tot > 0 && n === tot; a.indeterminate = n > 0 && n < tot; }
  }
  // Computer only: the phone number on a card. Like the original table, once the job's own contact has loaded it shows that
  // person (name and number) instead of the invoice's.
  function deskPhone(i) {
    var lc = safe(function () { return i.jobId && _invContactCache[i.jobId]; }, null) || {}, ph = lc.phone || i.contactPhone || '';
    if (!ph) return '';
    var who = lc.name && lc.name !== i.contactName ? esc(lc.name) + ' \u00b7 ' : '';
    return '<a class="d-ph" href="tel:' + esc(String(ph).replace(/[^\d+]/g, '')) + '">' + ic('phone') + who + esc(ph) + '</a>';
  }
  function cardHtml(i, r, n) {
    var desk = deskOn();
    var s = invInfo(i), nm = i.contactName || 'No name', addr = i.siteAddress || i.contactAddress || '', total = Number(i.total || 0), paid = Number(i.paidAmount || 0);
    var amt = s.k === 'credit' ? total : (s.bal > 0 ? s.bal : total), prog = paid > 0 && s.bal > 0 && total > 0 ? Math.min(100, Math.round(paid / total * 100)) : 0;
    var canChase = s.open && s.k !== 'draft', owner = _invOwnerMap[i.id];
    var btn = function (a, icn, lbl, off) { return '<button type="button" data-a="' + a + '"' + (off ? ' class="off"' : '') + '>' + ic(icn) + '<span>' + lbl + '</span></button>'; };
    var acts = '';
    if (canChase) acts = btn('chase', 'chat', 'Chase', !$('.inv-wa-btn', r)) + btn('email', 'mail', 'Email', !$('.inv-email-btn', r)) + btn('pdf', 'file', 'PDF') + btn('pay', 'pound', 'Payment') + (desk ? btn('owner', 'user', owner ? 'Owner' : 'Assign') : '');
    else if (s.k === 'draft') acts = btn('email', 'mail', 'Send', !$('.inv-email-btn', r)) + btn('pdf', 'file', 'PDF') + btn('job', 'job', 'Job', !i.jobId);
    else acts = btn('pdf', 'file', 'PDF') + btn('job', 'job', 'Job', !i.jobId);
    var selBox = desk ? '<label class="d-sel" title="Tick to download several PDFs"><input type="checkbox" data-sel="' + esc(i.id) + '"' + ((($('.inv-row-cb', r) || {}).checked) ? ' checked' : '') + '></label>' : '';
    var dsc = desk ? '<div class="d-desc" data-dd="' + esc(i.id) + '">' + esc((_invDescCache[i.id] && _invDescCache[i.id].desc) || i.notes || '') + '</div>' : '';
    var jdate = desk && i.jobId ? '<span class="d-jd" data-jd="' + esc(i.jobId) + '">' + ((_invJobDateCache[i.jobId] && _invJobDateCache[i.jobId] !== '\u2014') ? 'Job ' + esc(_invJobDateCache[i.jobId]) : '') + '</span>' : '';
    var sent = desk && i.issuedAt ? '<span>Sent ' + dShort(i.issuedAt) + '</span>' : '';
    var tel = desk ? '<span class="d-pw" data-pi="' + esc(i.id) + '">' + deskPhone(i) + '</span>' : '';
    return '<div class="m-ic-card k-' + s.k + (s.sev ? ' s' + s.sev : '') + '" data-id="' + esc(i.id) + '" style="--n:' + Math.min(n, 12) + '">' + selBox +
      '<div class="m-ic-top" role="button" tabindex="0" aria-label="Open ' + esc(i.invoiceNo || 'invoice') + ', ' + esc(nm) + '"><span class="m-av" style="--h:' + hueOf(nm) + '">' + esc(initialsOf(nm)) + '</span>' +
      '<div class="m-ic-who"><b>' + esc(nm) + '</b><span>' + (addr ? ic('pin') + esc(addr) : esc(i.invoiceNo || '')) + '</span></div>' +
      '<div class="m-ic-amt"><b>' + money(amt) + '</b><span class="m-pill k-' + s.k + (s.sev ? ' s' + s.sev : '') + '">' + esc(s.t) + '</span></div></div>' +
      dsc +
      (prog ? '<div class="m-prog"><i style="width:' + prog + '%"></i></div><div class="m-prog-t">' + money(paid) + ' paid of ' + money(total) + '</div>' : '') +
      '<div class="m-ic-meta"><span>' + esc(i.invoiceNo || '') + '</span>' + (i.jobNo ? '<span>' + esc(i.jobNo) + '</span>' : '') + jdate + (i.dueAt ? '<span>Due ' + dShort(i.dueAt) + '</span>' : '') + sent + (owner ? '<span class="own">' + ic('user') + esc(owner) + '</span>' : '') + tel + '</div>' +
      '<div class="m-ic-st" data-st>' + stampsHtml(i) + '</div>' +
      '<div class="m-ic-acts">' + acts + '</div></div>';
  }
  function cardAct(a, inv, row, ctx) {
    var press = function (sel, miss) { var b = row && $(sel, row); if (b) b.click(); else toast(miss); };
    if (ctx === 'stmt' && (a === 'chase' || a === 'email')) { goInvoices(inv); return; }
    if (ctx === 'stmt' && a === 'pay') { if (typeof _openRecordPayment === 'function') { _openRecordPayment(inv.id, invInfo(inv).bal, inv.invoiceNo || ''); watchPayment(); } else toast('This invoice cannot take a payment.'); return; }
    if (a === 'chase') press('.inv-wa-btn', 'There is no phone number on this invoice.');
    else if (a === 'email') press('.inv-email-btn', 'There is no email address on this invoice.');
    else if (a === 'pdf') pdfSheet('inv', inv.id, 'Invoice ' + (inv.invoiceNo || ''), inv.invoiceNo || 'Invoice');
    else if (a === 'pay') { var p = $('[data-rpay="' + inv.id + '"]'); if (p) p.click(); else toast('This invoice cannot take a payment.'); }
    else if (a === 'job') { if (inv.jobId) openSheet(inv.jobId); }
    else if (a === 'owner') ownerSheet(inv);
    else if (a === 'vpdf' || a === 'dlpdf' || a === 'copypdf' || a === 'issue') {
      var key = { vpdf: 'data-vpdf', dlpdf: 'data-dlpdf', copypdf: 'data-copypdf', issue: 'data-issue' }[a], b2 = $('[' + key + '="' + inv.id + '"]');
      if (b2) b2.click(); else toast('That is not available for this invoice.');
    }
  }
  // Keeps the "Chased / Emailed" stamps on the cards in step with the log (runs with the 2 s chase tick)
  function paintMoneyStamps() {
    $$('#m-ml .m-ic-card').forEach(function (c) {
      var i = _invAllItems.filter(function (x) { return x.id === c.dataset.id; })[0], el = $('[data-st]', c); if (!i || !el) return;
      var h = stampsHtml(i); if (el.innerHTML !== h) el.innerHTML = h;
    });
    if (deskOn()) {
      $$('#m-ml .d-desc').forEach(function (e) { if (e.textContent) return; var c = _invDescCache[e.dataset.dd]; if (c && c.desc) e.textContent = c.desc; });
      $$('#m-ml .d-jd').forEach(function (e) { if (e.textContent) return; var d = _invJobDateCache[e.dataset.jd]; if (d && d !== '\u2014') e.textContent = 'Job ' + d; });
      $$('#m-ml .d-pw').forEach(function (e) {
        var inv = _invAllItems.find(function (x) { return x.id === e.dataset.pi; }); if (!inv) return;
        var h = deskPhone(inv); if (e.innerHTML !== h) e.innerHTML = h;
      });
    }
  }
  // Computer only: a button in the filter bar to swap between the cards and the original table
  function deskToolbar() {
    var view = $('#view-invoices.active'), bar = $('#inv-top .inv-filter-bar');
    if (!view || !bar || isPhone()) return;
    var old = $('#d-layout', bar); if (old) old.remove();
    var stale = $('#d-acts'); if (stale) stale.remove();                      // last time's box in the page header (the buttons inside it were rebuilt since)
    var cur = deskLayout(), b = document.createElement('span'); b.id = 'd-layout'; b.className = 'd-seg'; b.setAttribute('role', 'group'); b.setAttribute('aria-label', 'How to show the invoices');
    [['cards', 'Cards', 'Show the invoices as cards'], ['rows', 'Rows', 'Show the invoices as compact rows, one per line'], ['table', 'Table', 'Show the original table with every column']].forEach(function (o) {
      var x = document.createElement('button'); x.type = 'button'; x.dataset.lay = o[0]; x.textContent = o[1]; x.title = o[2]; x.setAttribute('aria-pressed', cur === o[0] ? 'true' : 'false'); if (cur === o[0]) x.className = 'on'; b.appendChild(x);
    });
    b.onclick = function (e) {
      var x = e.target.closest('[data-lay]'); if (!x || x.dataset.lay === deskLayout()) return;
      try { localStorage.setItem('gb_inv_layout', x.dataset.lay); } catch (er) {}
      safe(function () { _renderInvoicePage(); });
    };
    var st = $('#inv-stmt-btn', bar);
    if (cur === 'table') { bar.insertBefore(b, st ? st.nextSibling : null); return; }      // the original table keeps its own filter bar as it was
    // cards and rows: CSV, Statement and the switch move up into the empty space of the page header (beside the title), which frees a whole line
    var csv = $('#inv-csv-btn', bar), w = document.createElement('div'); w.id = 'd-acts';
    [csv, st, b].forEach(function (x) { if (x) w.appendChild(x); });
    var hd = $('#view-invoices > .app-header'), rf = hd && $('#inv-refresh-btn', hd);
    if (hd) hd.insertBefore(w, rf || null); else bar.appendChild(w);
  }
  function installMoney() {
    if (typeof _renderInvoicePage !== 'function' || window._renderInvoicePage._m) return;
    var orig = window._renderInvoicePage;
    window._renderInvoicePage = function (opts) {
      // live = only the list below the filter bar is redrawn (typing in the search or amount boxes): the filter bar, and with it the
      // CSV / Statement buttons that sit up in the page header, stay exactly as they are
      var live = !!(opts && opts.live);
      // last render's CSV / Statement buttons sit up in the page header: take them out BEFORE the page rebuilds, otherwise the page
      // finds those old buttons by their id when it wires the new ones (and the new buttons are left dead)
      if (!live) safe(function () { var a = $('#d-acts'); if (a) a.remove(); });
      var r = orig.apply(this, arguments);
      if (live) { safe(paintMoney); }
      else if (isPhone()) { safe(function () { var a = $('#d-acts'); if (a) a.remove(); }); safe(paintMoney); } else { safe(deskToolbar); safe(paintMoney); }       // on a computer paintMoney also puts the table back when "Table view" is chosen
      return r;
    };
    window._renderInvoicePage._m = true;
    // the bulk bar's Clear button unticks the original boxes without telling the cards
    document.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('#inv-bulk-clear')) setTimeout(syncSel, 0); });
    // Esc closes the side panel on a computer
    document.addEventListener('keydown', function (e) {
      if (isPhone()) return;
      if (e.key === 'Escape') { var x = $('#m-ds.on .m-ds-x'); if (x) x.click(); }
      else if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('m-ic-top')) { e.preventDefault(); e.target.click(); }   // open a card from the keyboard
    });
    // a window dragged across the phone / computer line gets the other face straight away
    if (MQ.addEventListener) MQ.addEventListener('change', function () { if ($('#view-invoices.active')) safe(function () { _renderInvoicePage(); }); });
  }

  // One invoice in full: ring, who, timeline, lines and the big buttons
  function ownerSheet(i) {
    var map = _invOwnerMap, cur = map[i.id] || '', names = Object.keys(map).map(function (k) { return map[k]; }).concat(['Mandeep', 'Afzal']).filter(function (n, x, a) { return n && a.indexOf(n) === x; }).sort();
    var sh = dsOpen('Who is chasing this?', '<div class="m-ds-sub">' + esc(i.contactName || 'This client') + ' \u00b7 this applies to all of their invoices. It is a label kept on this device.</div><div class="m-ds-chips" id="m-ow">' +
      names.map(function (n) { return '<button type="button" data-n="' + esc(n) + '"' + (n === cur ? ' class="on"' : '') + '>' + esc(n) + '</button>'; }).join('') + '</div>' +
      '<div class="m-ds-lbl">Or add a name</div><input type="text" id="m-ow-in" maxlength="30" placeholder="Name"><button type="button" class="m-ds-btn pri" id="m-ow-add">Use this name</button>' + (cur ? '<button type="button" class="m-ds-btn" id="m-ow-no">Remove the label</button>' : ''));
    if (!sh) return;
    var phone = String(i.contactPhone || '').replace(/[\s\-().]/g, '');
    function apply(name) {
      _invAllItems.filter(function (x) { return x.id === i.id || (phone && String(x.contactPhone || '').replace(/[\s\-().]/g, '') === phone) || (i.contactId && x.contactId === i.contactId); })
        .forEach(function (x) { if (name) _invOwnerMap[x.id] = name; else delete _invOwnerMap[x.id]; });
      try { localStorage.setItem('_invOwnerMap', JSON.stringify(_invOwnerMap)); } catch (e) {}
      sh.close(); safe(function () { _renderInvoicePage(); }); toast(name ? 'Label set to ' + name : 'Label removed');
    }
    $('#m-ow', sh.root).onclick = function (e) { var b = e.target.closest('button'); if (b) apply(b.dataset.n); };
    $('#m-ow-add', sh.root).onclick = function () { var v = $('#m-ow-in', sh.root).value.trim(); if (v) apply(v); };
    var no = $('#m-ow-no', sh.root); if (no) no.onclick = function () { apply(''); };
  }
  function when(iso, withTime) { var d = new Date(iso); if (isNaN(d.getTime())) return ''; return d.toLocaleDateString('en-GB', d.getFullYear() !== new Date().getFullYear() ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' }) + (withTime ? ', ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''); }
  function timelineHtml(i, s, pays) {
    var ev = [], total = Number(i.total || 0);
    if (i.issuedAt) ev.push({ t: i.issuedAt, i: 'file', h: 'Invoice issued', s: money(total), tm: 1 });
    var em = lastEmail(i.id); if (em) ev.push({ t: em.time, i: 'mail', h: 'Emailed to the client', s: em.user, tm: 1 });
    var wa = _invWaLog[i.id]; if (wa) ev.push({ t: wa.time, i: 'chat', h: 'WhatsApp chase sent', s: wa.user, tm: 1 });
    (pays || []).forEach(function (p) { var t = p.receivedAt || p.paidAt || p.date || p.createdAt; if (t) ev.push({ t: t, i: 'pound', h: 'Payment ' + money(p.amount || 0), s: [(p.method || p.paymentMethod || ''), p.reference || ''].filter(Boolean).join(' \u00b7 '), ok: 1 }); });
    if (s.k === 'paid' && i.paidAt && !(pays || []).length) ev.push({ t: i.paidAt, i: 'check', h: 'Paid in full', ok: 1 });
    if (i.dueAt && s.k !== 'credit') ev.push({ t: i.dueAt, i: 'clock', h: s.k === 'paid' ? 'Was due' : s.late > 0 ? 'Was due \u2014 ' + s.t : s.late === 0 ? 'Due today' : 'Due', s: '', due: s.late > 0 && s.open ? 2 : 1 });
    ev.sort(function (a, b) { return new Date(a.t) - new Date(b.t); });
    var none = s.open && s.k !== 'draft' && !wa && !em ? '<div class="m-tl-i warn"><i>' + ic('spark') + '</i><div><b>Not chased yet</b><span>No WhatsApp or email has been sent for this invoice.</span></div></div>' : '';
    return ev.map(function (e) { return '<div class="m-tl-i' + (e.ok ? ' ok' : '') + (e.due === 2 ? ' bad' : '') + '"><i>' + ic(e.i) + '</i><div><b>' + esc(e.h) + '</b>' + (e.s ? '<span>' + esc(e.s) + '</span>' : '') + '</div><time>' + when(e.t, e.tm) + '</time></div>'; }).join('') + none;
  }
  function payHtml(ps) { return ps && ps.length && typeof _buildPaymentHTML === 'function' ? '<div class="m-sec">Payments</div>' + _buildPaymentHTML(ps) : ''; }
  async function invSheet(i, row, ctx) {
    var desk = !isPhone();
    var s = invInfo(i), nm = i.contactName || 'No name', total = Number(i.total || 0), paid = Number(i.paidAmount || 0), pct = total > 0 ? Math.max(0, Math.min(100, paid / total * 100)) : 0, C = 2 * Math.PI * 44;
    var left = s.k === 'credit' ? total : (s.bal > 0 ? s.bal : total), cap = s.k === 'credit' ? 'credit' : s.k === 'paid' ? 'paid in full' : s.k === 'draft' ? 'draft' : 'left to pay';
    var phone = String(i.contactPhone || '').trim(), mail = String(i.contactEmail || '').trim(), canChase = s.open && s.k !== 'draft';
    var big = function (a, icn, lbl, off) { return '<button type="button" data-a="' + a + '"' + (off ? ' class="off"' : '') + '>' + ic(icn) + '<span>' + lbl + '</span></button>'; };
    var pdfBtns = desk && i.pdfPath ? big('vpdf', 'file', 'View PDF') + big('dlpdf', 'file', 'Download PDF') + big('copypdf', 'file', 'Copy PDF') : big('pdf', 'file', 'PDF');
    var grid = (canChase ? big('chase', 'chat', 'Chase on WhatsApp', !(ctx || (row && $('.inv-wa-btn', row)))) : '') + big('email', 'mail', s.k === 'draft' ? 'Send invoice' : 'Email invoice', !(ctx || (row && $('.inv-email-btn', row)))) + pdfBtns + (canChase ? big('pay', 'pound', 'Record payment') : '') + (desk && s.k === 'draft' ? big('issue', 'mail', 'Issue & email', !$('[data-issue="' + i.id + '"]')) : '') + big('job', 'job', 'Open job', !i.jobId) + (s.open ? big('owner', 'user', _invOwnerMap[i.id] ? 'Owner: ' + esc(_invOwnerMap[i.id]) : 'Set owner') : '');
    var wa = desk ? ukPhone(phone) : '';
    var cache = _invDescCache[i.id] || {}, pays = i.payments && i.payments.length ? i.payments : (cache.payments || []), lines = cache.lineItems || [];
    var lineHtml = function (ls) { return ls.length ? '<div class="m-sec">What it is for</div><div class="m-li">' + ls.map(function (l) { return '<div><span>' + esc(l.description || '') + (l.qty && l.qty !== 1 ? ' <em>\u00d7' + l.qty + '</em>' : '') + '</span><b>' + money(l.lineTotal != null ? l.lineTotal : (l.qty || 1) * (l.unitPrice || 0)) + '</b></div>'; }).join('') + '</div>' : ''; };
    var sh = dsOpen(i.invoiceNo || 'Invoice',
      '<div class="m-is"><span class="m-av lg" style="--h:' + hueOf(nm) + '">' + esc(initialsOf(nm)) + '</span><div class="m-is-w"><b>' + esc(nm) + '</b><span>' + esc(i.siteAddress || i.contactAddress || '') + '</span><span class="m-pill k-' + s.k + (s.sev ? ' s' + s.sev : '') + '">' + esc(s.t) + '</span></div></div>' +
      '<div class="m-ring k-' + s.k + (s.sev ? ' s' + s.sev : '') + '"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" class="bg"/>' + (pct > 0 || s.k === 'paid' || s.k === 'credit' ? '<circle cx="50" cy="50" r="44" class="fg" stroke-dasharray="' + (C * (s.k === 'paid' || s.k === 'credit' ? 100 : pct) / 100).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 50 50)"/>' : '') + '</svg><div><b>' + money(left) + '</b><span>' + cap + '</span></div></div>' +
      '<div class="m-facts">' + (i.issuedAt ? '<div><span>Issued</span><b>' + when(i.issuedAt) + '</b></div>' : '') + (i.dueAt ? '<div><span>Due</span><b>' + when(i.dueAt) + '</b></div>' : '') + '<div><span>Total</span><b>' + money(total) + '</b></div>' + (paid ? '<div><span>Paid</span><b>' + money(paid) + '</b></div>' : '') + (i.jobNo ? '<div><span>Job</span><b>' + esc(i.jobNo) + '</b></div>' : '') + (desk && i.subtotal != null ? '<div><span>Subtotal</span><b>' + money(i.subtotal) + '</b></div>' : '') + (desk && i.vatAmount != null ? '<div><span>VAT' + (i.vatRate ? ' (' + esc(i.vatRate) + '%)' : '') + '</span><b>' + money(i.vatAmount) + '</b></div>' : '') + '</div>' +
      ((phone || mail) ? '<div class="m-qa">' + (phone ? '<a class="m-qa-b" href="tel:' + esc(phone.replace(/[^\d+]/g, '')) + '">' + ic('phone') + 'Call</a>' : '') + (wa ? '<a class="m-qa-b" href="https://wa.me/' + wa + '" target="_blank" rel="noopener">' + ic('chat') + 'WhatsApp</a>' : '') + (mail ? '<a class="m-qa-b" href="mailto:' + esc(mail) + '">' + ic('mail') + 'Mail</a>' : '') + '</div>' : '') +
      (desk ? '<div class="m-sec">Do something</div><div class="m-big" id="m-big">' + grid + '</div>' : '') +
      (desk && i.siteAddress ? '<div class="m-sec">Site</div><div class="d-note">' + esc(i.siteAddress) + '</div>' : '') +
      (desk && i.notes ? '<div class="m-sec">Notes</div><div class="d-note">' + esc(i.notes) + '</div>' : '') +
      '<div class="m-sec">What happened</div><div class="m-tl" id="m-tl">' + timelineHtml(i, s, pays) + '</div><div id="m-li">' + lineHtml(lines) + '</div>' +
      (desk ? '<div id="d-pay">' + payHtml(pays) + '</div><div id="d-notes"></div>' : '<div class="m-sec">Do something</div><div class="m-big" id="m-big">' + grid + '</div>'));
    if (!sh) return;
    if (desk && i.jobId && row) {       // the portal's own chase notes box, moved in here (its buttons keep working) and put back on close
      var det = row.nextElementSibling, sec = det && $('.inv-chase-section', det), slot = $('#d-notes', sh.root);
      if (sec && slot) {
        slot.appendChild(sec);
        var th = $('[data-chasejob]', sec); if (th && typeof _loadChaseNotes === 'function') safe(function () { _loadChaseNotes(i.jobId, th); });
        var home = $('.inv-detail-cell', det);
        sh.onClose = function () { if (home && home.isConnected) home.appendChild(sec); };
      }
    }
    $('#m-big', sh.root).onclick = function (e) {
      var b = e.target.closest('button[data-a]'); if (!b) return;
      sh.close();
      if (b.dataset.a === 'owner') { ownerSheet(i); return; }
      cardAct(b.dataset.a, i, row, ctx);
    };
    if (!(cache.lineItems && cache.lineItems.length) || !pays.length) {      // not loaded yet: ask the portal (read only)
      try {
        var d = await trpcQuery('invoices.get', { invoiceId: i.id });
        if (sh.closed) return;
        var ls = d.items || [], ps = d.payments || [];
        _invDescCache[i.id] = Object.assign({}, cache, { lineItems: ls, payments: ps, desc: cache.desc || '' });
        var tl = $('#m-tl', sh.root), li = $('#m-li', sh.root), pe = $('#d-pay', sh.root);
        if (tl) tl.innerHTML = timelineHtml(i, s, ps);
        if (li) li.innerHTML = lineHtml(ls);
        if (pe) pe.innerHTML = payHtml(ps);
      } catch (e) { /* the timeline above is still right */ }
    }
  }

  // ── The job sheet: engineer visit times, photos and signatures (so you do not need the portal for these) ──
  function visitHtml(d) {
    var st = (d.visit_stamps || []).filter(function (x) { return x.checkin_at; });
    if (!st.length) return '';
    return '<div class="jd-section-title">Engineer on site</div><div class="m-vis">' + st.map(function (x) {
      var a = new Date(x.checkin_at), b = x.checkout_at ? new Date(x.checkout_at) : null, hm = function (t) { return t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); };
      var mins = b ? Math.round((b - a) / 60000) : null, dur = mins == null ? 'still on site' : (mins >= 60 ? Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm' : mins + ' min');
      return '<div class="m-vis-i"><span class="m-av" style="--h:' + hueOf(x.engineer_name) + '">' + esc(initialsOf(x.engineer_name)) + '</span><div><b>' + esc(x.engineer_name || 'Engineer') + '</b><span>' + a.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' \u00b7 arrived ' + hm(a) + (b ? ' \u00b7 left ' + hm(b) : '') + '</span></div><em>' + dur + '</em></div>';
    }).join('') + '</div>';
  }
  // A full-screen viewer for the job's photos: swipe or use the arrows, "Open original" opens the file itself
  var lb = null;
  function lightbox(list, n) {
    if (!lb) {
      lb = document.createElement('div'); lb.id = 'm-lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true');
      lb.innerHTML = '<div class="m-lb-top"><span id="m-lb-n"></span><button type="button" data-x aria-label="Close">' + ic('x') + '</button></div><div class="m-lb-img"><img id="m-lb-i" alt=""></div><div class="m-lb-bot"><button type="button" data-p aria-label="Previous photo">' + ic('left') + '</button><div><b id="m-lb-k"></b><span id="m-lb-w"></span><a id="m-lb-o" target="_blank" rel="noopener">Open original</a></div><button type="button" data-n aria-label="Next photo">' + ic('right') + '</button></div>';
      document.body.appendChild(lb);
      var sx = null;
      lb.addEventListener('touchstart', function (e) { sx = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
      lb.addEventListener('touchend', function (e) { if (sx == null) return; var dx = e.changedTouches[0].clientX - sx; sx = null; if (Math.abs(dx) > 60) lb._go(dx < 0 ? 1 : -1); }, { passive: true });
      lb.addEventListener('click', function (e) { if (e.target.closest('[data-x]')) lb.classList.remove('on'); else if (e.target.closest('[data-n]')) lb._go(1); else if (e.target.closest('[data-p]')) lb._go(-1); });
    }
    lb._list = list; lb._n = n;
    lb._go = function (d) { lb._n = (lb._n + d + lb._list.length) % lb._list.length; show(); };
    function show() {
      var a = lb._list[lb._n], img = $('#m-lb-i', lb); img.style.opacity = '.25'; img.onload = function () { img.style.opacity = '1'; }; img.src = a.url;
      $('#m-lb-n', lb).textContent = (lb._n + 1) + ' of ' + lb._list.length; $('#m-lb-k', lb).textContent = a.label || 'Photo';
      $('#m-lb-w', lb).textContent = a.who || ''; $('#m-lb-o', lb).href = a.url;
    }
    show(); lb.classList.add('on');
  }
  // The job sheet already lists the photos; on a phone, tapping one now opens the viewer instead of a new browser tab
  function addExtras(frag, data) {
    var chg = frag.querySelector('.m-chg'), v = visitHtml(data);
    if (chg && v) {
      var box = document.createElement('div'); box.className = 'm-extra'; box.innerHTML = v;
      chg.parentNode.insertBefore(box, chg.nextSibling);
    }
    var grid = frag.querySelector('.jd-photos-grid');
    if (grid) grid.addEventListener('click', function (e) {
      var tile = e.target.closest('.jd-photo'); if (!tile || !$('img', tile)) return;
      var tiles = $$('.jd-photo', grid).filter(function (t) { return $('img', t); }), n = tiles.indexOf(tile); if (n < 0) return;
      e.stopPropagation(); e.preventDefault();
      lightbox(tiles.map(function (t) { var im = $('img', t), lab = $('.jd-photo-label', t); return { url: im.src, label: im.alt || 'Photo', who: lab ? lab.textContent.split(' \u00b7 ').slice(1).join(' \u00b7 ') : '' }; }), n);
    }, true);
  }

  // ── Statements: one client's account as a card screen ──
  var lastStmt = null, lastLoad = null, stmtAge = '';
  // Chase and Email need the invoice's own row on the Invoices screen, so from a Statement they take you there with the invoice found
  function goInvoices(inv) {
    safe(function () { _invQuery = inv.invoiceNo || ''; _invDateFrom = ''; _invDateTo = ''; _invView = 'all'; });
    toast('Opening ' + (inv.invoiceNo || 'the invoice') + ' in Invoices \u2014 tap Chase or Email there.');
    safe(function () { return switchView('invoices'); });
  }
  // After a payment form closes, load the account again so the numbers are right
  function watchPayment() {
    var n = 0, t = setInterval(function () {
      n++; if (n > 1200) { clearInterval(t); return; }
      if (n < 3 || $('.inv-modal-backdrop')) return;
      clearInterval(t);
      if ($('#view-statements.active') && lastLoad) safe(function () { return _loadStatement(lastLoad[0], lastLoad[1]); });
    }, 500);
  }
  function stCard(i, s, n) {
    var addr = i.siteAddress || i.contactAddress || '', total = Number(i.total || 0), paid = Number(i.paidAmount || 0);
    var amt = s.k === 'credit' ? total : (s.bal > 0 ? s.bal : total), prog = paid > 0 && s.bal > 0 && total > 0 ? Math.min(100, Math.round(paid / total * 100)) : 0;
    return '<div class="m-ic-card k-' + s.k + (s.sev ? ' s' + s.sev : '') + '" data-sid="' + esc(i.id) + '" style="--n:' + Math.min(n, 12) + '">' +
      '<div class="m-ic-top" role="button" tabindex="0" aria-label="Open ' + esc(i.invoiceNo || 'invoice') + '"><div class="m-ic-who"><b>' + esc(addr || i.invoiceNo || 'Invoice') + '</b><span>' + esc(i.invoiceNo || '') + (i.jobNo ? ' \u00b7 ' + esc(i.jobNo) : '') + '</span></div>' +
      '<div class="m-ic-amt"><b>' + money(amt) + '</b><span class="m-pill k-' + s.k + (s.sev ? ' s' + s.sev : '') + '">' + esc(s.t) + '</span></div></div>' +
      (prog ? '<div class="m-prog"><i style="width:' + prog + '%"></i></div><div class="m-prog-t">' + money(paid) + ' paid of ' + money(total) + '</div>' : '') +
      '<div class="m-ic-meta">' + (i.issuedAt ? '<span>Issued ' + dShort(i.issuedAt) + '</span>' : '') + (i.dueAt ? '<span>Due ' + dShort(i.dueAt) + '</span>' : '') + '</div>' +
      '<div class="m-ic-st" data-st>' + stampsHtml(i) + '</div></div>';
  }
  function stmtPaint() {
    var view = $('#view-statements'), box = $('#stmt-content');
    if (!view || !box || !isPhone() || !lastStmt) return;
    $$('#m-st', box).forEach(function (n) { n.remove(); });
    view.classList.remove('m-stm');
    var d = lastStmt, inv = d.invoices || [], pays = (d.payments || []).slice();
    if (!inv.length && !pays.length) return;                       // nothing to show: the original "No transactions found" stays
    var every = inv.map(function (i) { return { i: i, s: invInfo(i) }; }), info = every.filter(function (x) { return x.s.k !== 'void'; }), voided = every.filter(function (x) { return x.s.k === 'void'; });
    var open = info.filter(function (x) { return x.s.open; }).sort(function (a, b) { return (a.i.dueAt ? Date.parse(a.i.dueAt) : 9e15) - (b.i.dueAt ? Date.parse(b.i.dueAt) : 9e15); });
    var credits = info.filter(function (x) { return x.s.k === 'credit'; }), paidInv = info.filter(function (x) { return x.s.k === 'paid'; });
    var late = open.filter(function (x) { return x.s.late > 0; });
    var owed = open.reduce(function (s, x) { return s + x.s.bal; }, 0) + credits.reduce(function (s, x) { return s + Number(x.i.balance != null ? x.i.balance : x.i.total || 0); }, 0);
    var invoiced = info.reduce(function (s, x) { return s + (x.s.k === 'draft' ? 0 : Number(x.i.total || 0)); }, 0), paidSum = info.reduce(function (s, x) { return s + Number(x.i.paidAmount || 0); }, 0);
    var bk = {}; AGES.forEach(function (a) { bk[a.k] = { n: 0, v: 0 }; });
    open.forEach(function (x) { var b = bk[ageKey(x.s.late)]; b.n++; b.v += x.s.bal; });
    var sum = open.reduce(function (s, x) { return s + x.s.bal; }, 0);
    var seg = AGES.map(function (a) { var b = bk[a.k]; return b.v > 0 ? '<button type="button" data-sage="' + a.k + '" class="' + (stmtAge === a.k ? 'on' : '') + '" style="flex:' + Math.max(b.v, sum * 0.035) + ';background:' + a.col + '" aria-label="' + a.t + '"></button>' : ''; }).join('');
    var leg = AGES.map(function (a) { var b = bk[a.k]; return b.n ? '<button type="button" data-sage="' + a.k + '" class="' + (stmtAge === a.k ? 'on' : '') + '"><i style="background:' + a.col + '"></i><b>' + money(b.v).replace('.00', '') + '</b><span>' + a.t + '</span></button>' : ''; }).join('');
    // what to say in one short paragraph
    var parts = [];
    if (late.length) { var old = late.reduce(function (m, x) { return x.s.late > m.s.late ? x : m; }, late[0]); parts.push('<b>' + late.length + '</b> of ' + open.length + ' open ' + (open.length === 1 ? 'invoice is' : 'invoices are') + ' overdue. The oldest (' + esc(old.i.invoiceNo || '') + ') is ' + old.s.late + ' days late.'); }
    else if (open.length) parts.push('Nothing is overdue yet.');
    else parts.push('Nothing is owed. This account is paid up.');
    pays.sort(function (a, b) { return Date.parse(b.receivedAt || 0) - Date.parse(a.receivedAt || 0); });
    if (pays[0] && pays[0].receivedAt) parts.push('Last payment: ' + money(pays[0].amount || 0) + ' on ' + dShort(pays[0].receivedAt) + '.'); else if (paidSum > 0.005) parts.push(money(paidSum) + ' has been paid so far.'); else if (open.length) parts.push('No payment has been recorded yet.');
    var never = late.filter(function (x) { return !_invWaLog[x.i.id] && !lastEmail(x.i.id); }).length;
    if (never) parts.push('<b>' + never + '</b> overdue ' + (never === 1 ? 'invoice has' : 'invoices have') + ' never been chased.');
    // who to remind: the first overdue invoice's contact, and every overdue invoice that goes to the same number
    var who1 = late[0] && late[0].i, ph = who1 ? ukPhone(who1.contactPhone) : '', grp = who1 ? late.filter(function (x) { return !ph || ukPhone(x.i.contactPhone) === ph; }) : [];
    var anyPhone = (inv.filter(function (i) { return i.contactPhone; })[0] || {}).contactPhone || '', anyMail = (inv.filter(function (i) { return i.contactEmail; })[0] || {}).contactEmail || '';
    var acts = (grp.length ? '<button type="button" class="wa" data-chase="1">' + ic('chat') + 'Remind on WhatsApp \u00b7 ' + (grp.length === late.length ? grp.length + ' overdue' : grp.length + ' of ' + late.length + ' overdue') + '</button>' : '') +
      (anyPhone ? '<a href="tel:' + esc(String(anyPhone).replace(/[^\d+]/g, '')) + '">' + ic('phone') + 'Call</a>' : '') + (anyMail ? '<a href="mailto:' + esc(anyMail) + '">' + ic('mail') + 'Email</a>' : '');
    var shown = stmtAge ? open.filter(function (x) { return ageKey(x.s.late) === stmtAge; }) : open, k = 0;
    var pay = pays.map(function (p, n) { return '<div class="m-pay-i' + (n > 4 ? ' m-hid' : '') + '"><i>' + ic('pound') + '</i><div><b>' + money(p.amount || 0) + '</b><span>' + esc([p.method ? String(p.method).replace(/_/g, ' ') : '', p.reversesPaymentId ? 'reversal' : p.reversedByPaymentId ? 'reversed' : '', p.ref || p.reference || (p.invoiceNo ? 'for ' + p.invoiceNo : '')].filter(Boolean).join(' \u00b7 ')) + '</span></div><em>' + (p.receivedAt ? dShort(p.receivedAt) : '') + '</em></div>'; }).join('');
    var st = document.createElement('div'); st.id = 'm-st';
    st.innerHTML =
      '<div class="m-hero"><div class="m-hero-k">Statement</div><div class="m-st-nm">' + esc(d.name || 'Client') + '</div><div class="m-hero-amt">' + money(Math.abs(owed)) + '</div><div class="m-st-cap">' + (owed > 0.005 ? 'owed to you' : owed < -0.005 ? 'in credit' : 'nothing owed') + '</div>' +
      '<div class="m-hero-chips"><span><b>' + late.length + '</b> overdue</span><span><b>' + money(paidSum).replace('.00', '') + '</b> paid</span><span><b>' + info.filter(function (x) { return x.s.k !== 'draft'; }).length + '</b> invoices</span></div>' +
      (sum > 0 ? '<div class="m-age"><div class="m-age-t"><span>How late is it?</span><em>' + (stmtAge ? 'tap again to clear' : 'tap a colour to filter') + '</em></div><div class="m-age-bar">' + seg + '</div><div class="m-age-leg">' + leg + '</div></div>' : '') + '</div>' +
      '<div class="m-sum">' + ic('spark') + '<p>' + parts.join(' ') + '</p></div>' +
      (acts ? '<div class="m-st-act">' + acts + '</div>' : '') +
      (open.length ? '<div class="m-sec">To pay \u00b7 ' + shown.length + (stmtAge ? ' of ' + open.length : '') + '</div><div class="m-st-list">' + shown.map(function (x) { return stCard(x.i, x.s, k++); }).join('') + '</div>' : '') +
      (credits.length ? '<div class="m-sec">Credit notes \u00b7 ' + credits.length + '</div><div class="m-st-list">' + credits.map(function (x) { return stCard(x.i, x.s, k++); }).join('') + '</div>' : '') +
      (pays.length ? '<div class="m-sec">Payments received \u00b7 ' + pays.length + '</div><div class="m-pay" id="m-st-pay">' + pay + '</div>' + (pays.length > 5 ? '<button type="button" class="m-more" data-more="m-st-pay">Show all ' + pays.length + ' payments</button>' : '') : '') +
      (paidInv.length ? '<button type="button" class="m-more" data-more="m-st-paid" data-lbl="Show ' + paidInv.length + ' paid ' + (paidInv.length === 1 ? 'invoice' : 'invoices') + '">Show ' + paidInv.length + ' paid ' + (paidInv.length === 1 ? 'invoice' : 'invoices') + '</button><div class="m-st-list m-hid" id="m-st-paid">' + paidInv.map(function (x) { return stCard(x.i, x.s, 0); }).join('') + '</div>' : '') +
      (voided.length ? '<button type="button" class="m-more" data-more="m-st-void" data-lbl="Show ' + voided.length + ' voided ' + (voided.length === 1 ? 'invoice' : 'invoices') + '">Show ' + voided.length + ' voided ' + (voided.length === 1 ? 'invoice' : 'invoices') + '</button><div class="m-st-list m-hid" id="m-st-void">' + voided.map(function (x) { return stCard(x.i, x.s, 0); }).join('') + '</div>' : '') +
      '<div class="m-st-foot">Worked out from this client\u2019s invoices in the portal: ' + money(invoiced) + ' invoiced, ' + money(paidSum) + ' paid. Voided invoices and drafts are not counted as owed.</div>';
    box.insertBefore(st, box.firstChild); view.classList.add('m-stm');
    st.onclick = function (e) {
      var g;
      if ((g = e.target.closest('[data-sage]'))) { var kk = g.dataset.sage; stmtAge = stmtAge === kk ? '' : kk; stmtPaint(); return; }
      if ((g = e.target.closest('[data-more]'))) {
        var tgt = $('#' + g.dataset.more, st); if (!tgt) return;
        if (tgt.classList.contains('m-hid')) { tgt.classList.remove('m-hid'); g.textContent = 'Hide'; } else if (g.dataset.lbl) { tgt.classList.add('m-hid'); g.textContent = g.dataset.lbl; }
        else { $$('.m-pay-i', tgt).forEach(function (r, n) { if (n > 4) r.classList.remove('m-hid'); }); g.remove(); }
        return;
      }
      if (e.target.closest('[data-chase]')) { stmtChaseSheet(grp.map(function (x) { return x.i; }), (who1 && who1.contactName) || d.name || 'there', who1 && who1.contactPhone); return; }
      var card = e.target.closest('.m-ic-card[data-sid]'); if (!card) return;
      var one = inv.filter(function (i) { return i.id === card.dataset.sid; })[0]; if (one) invSheet(one, null, 'stmt');
    };
  }
  // A reminder for every overdue invoice of this client: same message and the same "chase noted" as the Chase button on Invoices
  function stmtChaseSheet(list, cname, phone) {
    var wa = ukPhone(phone), all = list.map(chaseItem).sort(function (a, b) { return (a.invNo || '').localeCompare(b.invNo || '', undefined, { numeric: true }); });
    if (!all.length) { toast('Nothing is overdue.'); return; }
    var sh = dsOpen('WhatsApp reminder', ''); if (!sh) return;
    var total = all.reduce(function (s, i) { return s + i.bal; }, 0);
    sh.body.innerHTML =
      '<div class="m-ds-r"><span>Client</span><span>' + esc(cname) + '</span></div><div class="m-ds-r"><span>Overdue invoices</span><span>' + all.length + '</span></div><div class="m-ds-r"><span>Total</span><span>' + money(total) + '</span></div>' +
      '<div class="m-ds-lbl">Message (you can change it)</div><textarea id="m-ch-msg" rows="10"></textarea>' +
      (wa ? '<a class="m-ds-btn wa" id="m-ch-go" target="_blank" rel="noopener">Open WhatsApp</a><div class="m-ds-sub">WhatsApp opens with this message already typed. Tapping this also notes the chase on ' + (all.length === 1 ? 'the job' : 'each job') + '.</div>'
          : '<button type="button" class="m-ds-btn wa" id="m-ch-go">Copy the message</button><div class="m-ds-sub">There is no usable phone number for this client, so the message is copied for you to paste.</div>') +
      '<div class="m-ds-ok" id="m-ch-done" style="display:none"></div>';
    var ta = $('#m-ch-msg', sh.root), go = $('#m-ch-go', sh.root);
    ta.value = all.length === 1 ? chaseMsgOne(all[0], cname) : chaseMsgAll(all, cname);
    function setLink() { if (wa && go) go.href = 'https://wa.me/' + wa + '?text=' + encodeURIComponent(ta.value); }
    setLink(); ta.addEventListener('input', setLink);
    function done(msg) { var m = $('#m-ch-done', sh.root); if (m) { m.textContent = msg; m.style.display = 'block'; } }
    if (wa) go.addEventListener('click', function () { recordChase(all, all.length > 1); setTimeout(stmtPaint, 400); done('Chase noted on ' + (all.length > 1 ? 'all ' + all.length + ' invoices' : all[0].invNo) + ' \u2713'); });
    else go.addEventListener('click', function () {
      var p = navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(ta.value) : Promise.reject();
      Promise.resolve(p).then(function () { recordChase(all, all.length > 1); setTimeout(stmtPaint, 400); done('Message copied, and the chase is noted \u2713'); }, function () { ta.focus(); ta.select(); toast('Press and hold the message, then choose Copy.'); });
    });
  }
  function installStmt() {
    if (typeof _renderStatement !== 'function' || window._renderStatement._m) return;
    var orig = window._renderStatement, origLoad = window._loadStatement;
    window._renderStatement = function (contactId, contactName, invoices, payments, totals) {
      lastStmt = { id: contactId, name: contactName, invoices: invoices || [], payments: payments || [], totals: totals }; stmtAge = '';
      var r = orig.apply(this, arguments); if (isPhone()) safe(stmtPaint); return r;
    };
    window._renderStatement._m = true;
    if (typeof origLoad === 'function') window._loadStatement = function (ids, name) { lastLoad = [ids, name]; return origLoad.apply(this, arguments); };
  }

  // ── Directory: a Call and a Mail button next to the number and the address (the boxes themselves are the portal's own) ──
  function dirDecorate() {
    $$('#dir-body tbody tr').forEach(function (tr) {
      if (tr._m) return; tr._m = 1;
      var pi = $('.dir-phone-inp', tr), ei = $('.dir-email-inp', tr);
      function link(inp, cls, scheme, icn, lbl, clean) {
        var a = document.createElement('a'); a.className = 'm-dir-go ' + cls; a.innerHTML = ic(icn); a.setAttribute('aria-label', lbl);
        inp.parentNode.appendChild(a);
        function upd() { var v = clean(inp.value.trim()); if (v) { a.href = scheme + v; a.style.display = ''; } else { a.removeAttribute('href'); a.style.display = 'none'; } }
        inp.addEventListener('input', upd); upd();
      }
      if (pi) link(pi, 'call', 'tel:', 'phone', 'Call', function (v) { return v.replace(/[^\d+]/g, ''); });
      if (ei) link(ei, 'mail', 'mailto:', 'mail', 'Email', function (v) { return /^[^\s@]+@[^\s@]+$/.test(v) ? v : ''; });
    });
  }
  function installDir() {
    if (typeof _renderDirTable !== 'function' || window._renderDirTable._m) return;
    var orig = window._renderDirTable;
    window._renderDirTable = function () { var r = orig.apply(this, arguments); if (isPhone()) safe(dirDecorate); return r; };
    window._renderDirTable._m = true;
  }

  // ── Emails: this phone address has no route to the email log, so an empty log must say so instead of showing "0 sent" ──
  function installEmails() {
    if (typeof _renderEmailLog !== 'function' || window._renderEmailLog._m) return;
    var orig = window._renderEmailLog;
    window._renderEmailLog = function (body, messages) {
      if (isPhone() && !(messages && messages.length) && body) {
        body.innerHTML = '<div class="m-nolog"><div class="m-nolog-i">' + ic('mail') + '</div><b>The email log is not shown on this address</b>' +
          '<p>Emails you send from the diary still go out as normal. Only this list of delivery results cannot be read from here.</p>' +
          '<p>To see who got an email, open the diary at the computer address (ohmdeepcerts.github.io/gb-diary) in your phone\u2019s browser.</p></div>';
        return;
      }
      return orig.apply(this, arguments);
    };
    window._renderEmailLog._m = true;
  }

  // ── Bottom bar, + button, menu ──────────────────────────────────────────────
  var ICON = {
    day: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    all: '<svg viewBox="0 0 24 24"><path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>',
    eng: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M17.5 14.5c2.4.2 4 1.7 4.5 4.5"/></svg>',
    inv: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
    chase: '<svg viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>'
  };
  function build() {
    if ($('#m-bar')) return;
    var bar = document.createElement('div'); bar.id = 'm-bar';
    bar.innerHTML = '<button type="button" data-t="day">' + ICON.day + 'Daily</button><button type="button" data-t="all">' + ICON.all + 'All jobs</button>' +
                    '<button type="button" data-t="eng">' + ICON.eng + 'By engineer</button><button type="button" data-t="inv">' + ICON.inv + 'Invoices</button><button type="button" data-t="chase">' + ICON.chase + 'Chase</button>';
    document.body.appendChild(bar);
    var fab = document.createElement('button'); fab.id = 'm-fab'; fab.type = 'button'; fab.setAttribute('aria-label', 'Add job'); fab.textContent = '+';
    document.body.appendChild(fab);
    var menu = document.createElement('div'); menu.id = 'm-menu'; document.body.appendChild(menu);
    var cf = document.createElement('div'); cf.id = 'm-confirm'; document.body.appendChild(cf);
    var dsb = document.createElement('div'); dsb.id = 'm-ds'; document.body.appendChild(dsb);
    var eng = document.createElement('div'); eng.id = 'm-eng';
    var dayView = $('#view-day'); if (dayView) dayView.insertBefore(eng, $('.status-bar', dayView));
    var strip = document.createElement('div'); strip.id = 'm-strip';                 // the week strip: tap a day, or swipe the list
    if (dayView) dayView.insertBefore(strip, $('#day-filter-bar', dayView) || eng);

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
      else if (t === 'chase') { closeEng(); safe(function () { switchView('chase'); }); }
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
    var items = [['Needs attention', function () { openAttention(); }], ['Month', function () { switchView('month'); }], ['Week', function () { switchView('week'); }], ['Failed jobs', function () { switchView('day'); setTimeout(function () { var b = $('#day-failed-btn'); if (b) b.click(); }, 600); }],
      ['Statements', function () { switchView('statements'); }], ['Emails', function () { switchView('emails'); }], ['Directory', function () { switchView('directory'); }], ['Certificates', function () { switchView('certs'); }], ['Drafts desk', function () { switchView('drafts'); }]];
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
    if (id === 'view-invoices' || id === 'view-drafts') tab = 'inv';
    else if (id === 'view-chase') tab = 'chase';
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
    paintStrip();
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
    installSheetClose();
    installCalendars();
    installSwipe();
    installPace();
    installMoney();
    installStmt();
    installDir();
    installEmails();
    installResume();
    setInterval(chaseTick, 2000);
    setInterval(update, 500);
    if (MQ.addEventListener) MQ.addEventListener('change', update);
  }
  start();
})();
