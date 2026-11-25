"use strict";

/* ---------- Bild-Marken: each Bild's moment in the song ----------
   On the Musik page (#2275, js/beats.js draws it) the open Abschnitt lists its Bilder and shows them as
   flags over its beats; the dock's timeline and the Bilder list (js/formations.js) move them too. */

  var markerBackdrop = document.getElementById('musikView'); // the Musik page; other files ask whether it is open
  var markerTimelineFlags = document.getElementById('markerTimelineFlags');
  var markerListEl = document.getElementById('markerList');
  var markerOrderWarning = document.getElementById('markerOrderWarning');
  var scrubTicksEl = document.getElementById('scrubTicks');

  // m:ss.s — with digits = 2 to the hundredth, as the marks are kept (#2091).
  function formatTime(sec, digits){
    if(sec === null || sec === undefined || !isFinite(sec)) return '';
    digits = digits || 1;
    var unit = Math.pow(10, digits), tot = Math.round(Math.max(0, sec) * unit) / unit;
    var m = Math.floor(tot/60);
    var s = tot - m*60;
    return m + ':' + (s < 10 ? '0' : '') + s.toFixed(digits);
  }

  function parseTimeInput(str){
    str = (str||'').trim();
    if(!str) return null;
    var m = str.match(/^(\d+):(\d+(?:[.,]\d+)?)$/);
    if(m) return parseInt(m[1],10)*60 + parseFloat(m[2].replace(',','.'));
    var f = parseFloat(str.replace(',','.'));
    return isFinite(f) ? f : null;
  }

  function snapTime(t){
    return Math.round(t*100)/100;
  }

  var dockZoomBtns = [document.getElementById('dockZoomOutBtn'), document.getElementById('dockZoomInBtn')];
  function updateSyncBadge(){
    var sync = isSyncActive();
    document.getElementById('playScrub').classList.toggle('synced', sync); // room for sections, bars and waveform
    // Every Bild as a numbered mark on the dock's timeline: in sync where it is in the song (#2054),
    // unmarked ones outlined where playback spreads them; without the song one equal stretch per move.
    scrubTicksEl.innerHTML = '';
    var dur = songAudioEl.duration, n = state.formations.length, times = sync ? syncTimes() : null;
    if(!sync || isFinite(dur) && dur > 0) state.formations.forEach(function(f, i){
      var pct = times ? (times[i] === null ? null : dockPct(times[i])) : n > 1 ? i / (n - 1) * 100 : 0; // js/playback.js — zoomed in, only those in view
      if(pct === null || pct < -0.5 || pct > 100.5) return;
      var tick = document.createElement('span');
      tick.textContent = i + 1;
      tick.dataset.idx = i;
      tick.dataset.name = f.name; // shows on hover (css: .scrub-ticks span::after)
      if(times && formationTime(f) === null) tick.className = 'spread';
      tick.style.left = Math.min(100, pct) + '%';
      if(pct < 1 || pct > 99) tick.style.transform = pct < 1 ? 'none' : 'translateX(-100%)'; // keep the end marks inside the dock
      if(pct < 15 || pct > 85) tick.classList.add(pct < 15 ? 'tip-start' : 'tip-end'); // and the name beside them
      scrubTicksEl.appendChild(tick);
    });
    // Each Zwischenposition as a small green number above them, where it is reached; dragged like
    // the Bilder (#2265).
    if(sync && isFinite(dur) && dur > 0) state.formations.forEach(function(f, i){
      if(i + 1 < n) betweenTimes(i).forEach(function(share, k){ // js/state.js
        var pct = dockPct(times[i] + share * (times[i + 1] - times[i]));
        if(pct < -0.5 || pct > 100.5) return;
        var tick = scrubTicksEl.appendChild(document.createElement('span'));
        tick.className = 'between';
        tick.textContent = k + 1;
        tick.dataset.f = i; tick.dataset.b = k;
        tick.dataset.name = f.betweens[k].name || 'Zwischenposition ' + (k + 1);
        tick.style.left = pct + '%';
      });
    });
    if(sync) loadWavePeaks();
    dockZoomBtns.forEach(function(b){ b.hidden = !sync; });
    if(typeof drawDockTimeline === 'function') drawDockTimeline(); // js/beats.js
    updateBildBar();
    updateFilmMarks(); // js/formations.js
    if(typeof renderDancerView === 'function') renderDancerView(); // js/dancerview.js
  }
  songAudioEl.addEventListener('durationchange', updateSyncBadge);

  // The Bild shown is marked — or the Zwischenposition being posed, alone, as in the list (#2078).
  function updateBildBar(){
    var eb = editingBetween; // js/state.js
    Array.prototype.forEach.call(scrubTicksEl.children, function(el){
      el.classList.toggle('active', el.dataset.b === undefined ? !eb && +el.dataset.idx === state.activeIndex : !!eb && +el.dataset.f === eb.fIdx && +el.dataset.b === eb.bIdx);
    });
  }

  /* Moving a Bild's mark by dragging: its number on the dock's timeline, its flag over the Bild-Marken
     waveform, or its card onto a bar line in the Bilder list (js/formations.js). In the list it stays
     strictly between the marks of the marked Bilder around it; on a timeline it may go anywhere in the
     song and moves into the order there (moveBildTo), so the order never scrambles. */
  function bildMarkMovable(idx){
    var f = state.formations[idx];
    return !!f && !(typeof isShareReadOnly === 'function' && isShareReadOnly()) && !(typeof bildLockHolder === 'function' && bildLockHolder(f.id)); // js/share.js (#2076)
  }
  function bildMarkFits(idx, t){
    var lo = -1, hi = songDur() || Infinity, i, u;
    for(i = idx - 1; i >= 0; i--) if((u = formationTime(state.formations[i])) !== null){ lo = u; break; }
    for(i = idx + 1; i < state.formations.length; i++) if((u = formationTime(state.formations[i])) !== null){ hi = u; break; }
    return t > lo && t < hi;
  }
  function setBildMark(idx, t){
    state.formations[idx].time = snapTime(t);
    selectFormation(idx); // js/formations.js — saves, and list and stage show it there
    updateSyncBadge();
    refreshMarks();
  }
  // On a timeline a Bild may go anywhere in the song, just not onto the spot of another one.
  function bildMarkFree(idx, t, shown){
    return t >= 0 && t <= (songDur() || Infinity) && !shown.some(function(u, i){ return i !== idx && u !== null && Math.abs(u - t) < 0.01; });
  }
  // A Bild dragged along a timeline to t moves into the order where t falls, and every other Bild
  // stays where it showed: the unmarked ones that would shift (they are spread between the marks,
  // syncTimes) get that spot as their own mark.
  function moveBildTo(idx, t){
    var before = syncTimes(), f = state.formations[idx], shown = [];
    state.formations.forEach(function(g, i){ if(i !== idx) shown.push({f: g, t: before[i]}); });
    var pos = shown.findIndex(function(s){ return s.t !== null && s.t > t; });
    if(pos < 0) pos = shown.length;
    shown.splice(pos, 0, {f: f, t: t});
    state.formations = shown.map(function(s){ return s.f; });
    f.time = snapTime(t);
    for(var round = 0; round < shown.length; round++){
      var now = syncTimes(), pinned = false;
      shown.forEach(function(s, i){
        if(s.f !== f && s.t !== null && formationTime(s.f) === null && !(Math.abs(now[i] - s.t) < 0.01)){ s.f.time = snapTime(s.t); pinned = true; }
      });
      if(!pinned) break;
    }
    selectFormation(pos); // js/formations.js — saves, and list and stage show it there
    revealFilmCard(pos); // js/formations.js — its new place in the list
    updateSyncBadge();
    refreshMarks();
  }
  // The Musik page and the warnings after a mark changed.
  function refreshMarks(){
    updateMarkerWarnings();
    renderMusikView(); // js/beats.js
  }
  // The move (index of the Bild it leaves) that song time t falls in, or -1.
  function moveAtTime(times, t){
    for(var k = 0; k + 1 < times.length; k++) if(times[k] !== null && times[k + 1] !== null && times[k] < t && t < times[k + 1]) return k;
    return -1;
  }
  // Where Zwischenposition bw ({f, b}) may go at song time t: inside a move, both moves not held by
  // someone else, and not onto the spot of another Zwischenposition (as a Bild not onto a Bild's).
  function betweenFits(bw, t, times){
    var k = moveAtTime(times, t);
    if(k < 0 || !bildMarkMovable(bw.f) || !bildMarkMovable(k)) return false;
    return !state.formations.some(function(f, i){
      return i + 1 < times.length && betweenTimes(i).some(function(share, j){
        return (i !== bw.f || j !== bw.b) && Math.abs(times[i] + share * (times[i + 1] - times[i]) - t) < 0.05;
      });
    });
  }
  // A Zwischenposition dragged onto the dock's timeline or a bar line in the list lands at t, in whichever move that falls in;
  // the other Zwischenpositionen of the moves involved keep their place (the spread ones get it as `at`).
  function moveBetweenTo(fromF, fromB, t){
    var times = syncTimes(), k = moveAtTime(times, t), b = (state.formations[fromF].betweens || [])[fromB];
    var at = k < 0 ? null : sanitizeBetweenAt((t - times[k]) / (times[k + 1] - times[k]));
    if(!b || at === null) return;
    [fromF, k].forEach(function(m){
      var shares = betweenTimes(m); // js/state.js
      (state.formations[m].betweens || []).forEach(function(x, n){
        if(x !== b && sanitizeBetweenAt(x.at) === null && sanitizeBetweenAt(shares[n]) !== null) x.at = sanitizeBetweenAt(shares[n]);
      });
    });
    var src = state.formations[fromF].betweens;
    src.splice(src.indexOf(b), 1);
    b.at = at;
    var dst = state.formations[k].betweens || (state.formations[k].betweens = []);
    var pos = dst.filter(function(x){ var a = sanitizeBetweenAt(x.at); return a !== null && a < at; }).length;
    dst.splice(pos, 0, b);
    enterBetweenEdit(k, pos); // js/formations.js — saves, and list and stage show it there
    revealFilmCard(k, pos);
    refreshMarks();
  }
  // Pointer drag of el (a number at pctOf(time) % across) — onto the bar line or beat nearest the
  // pointer (bildSnap, js/beats.js). A press that doesn't move 4 px stays a click. bw: instead of
  // Bild idx a Zwischenposition {f, b} (#2265), which may go into any move.
  function dragBildMark(e, el, idx, timeAt, pctOf, click, bw){
    if(!bildMarkMovable(bw ? bw.f : idx)){ click(); return; }
    var x0 = e.clientX, t = null, label = bw ? el.dataset.name : el.textContent, shown = syncTimes();
    el.setPointerCapture(e.pointerId);
    function move(ev){
      if(t === null && Math.abs(ev.clientX - x0) < 4) return;
      var at = bildSnap(timeAt(ev.clientX));
      if(bw ? !betweenFits(bw, at, shown) : !bildMarkFree(idx, at, shown)) return;
      t = at;
      el.classList.add('dragging');
      el.style.left = pctOf(t) + '%';
      el.textContent = label + ' · ' + (barLineLabel(t) || formatTime(t, 2));
    }
    function end(ev){
      el.classList.remove('dragging'); // the flags are drawn again right after
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      if(t === null){ if(ev.type === 'pointerup') click(); }
      else if(ev.type === 'pointerup'){ if(bw) moveBetweenTo(bw.f, bw.b, t); else moveBildTo(idx, t); }
      else{ updateSyncBadge(); renderMarkerFlags(); }
    }
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  // A Bild's number on the dock's timeline (js/playback.js): a click jumps onto the Bild, in the Bilder
  // list too (#2264); with the song in sync, dragging moves its mark. A Zwischenposition's the same (#2265).
  function pressScrubTick(e, tick){
    var idx = +tick.dataset.idx, dur = songDur(), bw = tick.dataset.b === undefined ? null : {f: +tick.dataset.f, b: +tick.dataset.b};
    function select(){
      if(bw) enterBetweenEdit(bw.f, bw.b); else selectFormation(idx); // js/formations.js
      revealFilmCard(bw ? bw.f : idx, bw ? bw.b : undefined);
    }
    if(!isSyncActive() || !dur){ select(); return; }
    dragBildMark(e, tick, idx, function(x){
      var r = scrubTicksEl.getBoundingClientRect();
      return dockTimeAt((x - r.left) / r.width); // js/playback.js
    }, dockPct, select, bw);
  }

  // Time markers should climb in Bild order. When they don't — hand-entered out of sequence, or a
  // filmstrip reorder scrambled them — sync playback jumps around between Bilder (syncWaypoints()
  // sorts by time, not by Bild index). We don't block it, just flag it: a banner and red rows on the
  // Musik page, and a dot on its tab (css/app.css) so it shows from every page.
  function updateMarkerWarnings(){
    var issues = markerOrderIssues(), f = issues[0];
    markerOrderWarning.hidden = !f;
    if(f) markerOrderWarning.textContent = 'Zeitmarken sind nicht in Bild-Reihenfolge — die Wiedergabe springt dann zwischen den Bildern. Bild '
      + (f.idx + 1) + ' hat keinen späteren Zeitpunkt als Bild ' + (f.prevIdx + 1) + '.';
    if(!markerBackdrop.hidden) renderMarkerList();
    updateSyncBadge();
  }

  /* The open Abschnitt's Bilder (mtOpenSec, js/beats.js): those whose moment lies in it — their own
     mark, or in grey where playback spreads them (syncTimes) — each followed by its Zwischenpositionen.
     Pressing a row opens its controls (time, − / +, Jetzt, remove) and moves the play position there;
     ▶ plays the song from it. */
  var markerSel = null; // the open row: 'b3' for Bild index 3, 'z3.0' for its first Zwischenposition
  function renderMarkerList(){
    var sec = typeof mtOpenSec === 'function' ? mtOpenSec() : null, times = syncTimes(), bad = {}, count = 0;
    markerListEl.innerHTML = '';
    markerCurrent = -1;
    if(!sec) return;
    var cuts = music().secs.map(function(s){ return {t: s.start}; });
    markerOrderIssues().forEach(function(is){ bad[is.idx] = true; });
    state.formations.forEach(function(f, idx){
      if(times[idx] === null || sectionIndexAt(cuts, times[idx]) !== sec.k) return; // js/state.js — one reached at a cut starts the next
      count++;
      markerListEl.appendChild(buildMarkerRow(idx, times[idx], !!bad[idx]));
      if(idx < state.formations.length - 1) (f.betweens || []).forEach(function(b, bIdx){
        markerListEl.appendChild(buildBetweenMarkerRow(idx, bIdx, b));
      });
    });
    if(!count) markerListEl.appendChild(document.createElement('p')).textContent = 'Kein Bild in diesem Abschnitt.';
  }

  // A row's head — badge, name, bar line and time — is one button that opens the row; edit: the box
  // for its controls, only while open and editable.
  function markRow(key, cls, badge, name, t, spread, editable){
    var row = document.createElement('div'), open = markerSel === key;
    row.className = 'marker-row' + cls + (open ? ' is-open' : '');
    row.dataset.key = key;
    var head = row.appendChild(document.createElement('button'));
    head.type = 'button';
    head.className = 'mk-bl-head';
    head.setAttribute('aria-expanded', open ? 'true' : 'false');
    [['marker-badge', badge], ['marker-name', name], ['marker-time marker-bar', spread ? '' : barLineLabel(t)], ['marker-time mk-bl-time' + (spread ? ' is-spread' : ''), formatTime(t)]].forEach(function(c){
      var el = head.appendChild(document.createElement('span'));
      el.className = c[0];
      el.textContent = c[1];
    });
    if(spread) head.title = 'Ohne eigene Marke – die Wiedergabe verteilt es hierhin';
    head.addEventListener('click', function(){
      markerSel = open ? null : key;
      if(!open && t !== null && songAudioEl.paused) songAudioEl.currentTime = t; // ▶ and Jetzt act from there
      renderMarkerList();
      var again = markerListEl.querySelector('[data-key="' + key + '"] .mk-bl-head');
      if(again) again.focus({preventScroll: true});
    });
    var edit = null;
    if(open && editable){
      edit = row.appendChild(document.createElement('div'));
      edit.className = 'mk-bl-edit';
    }
    return {row: row, head: head, edit: edit};
  }

  function buildMarkerRow(idx, shownAt, warn){
    var f = state.formations[idx], own = formationTime(f), r = markRow('b' + idx, warn ? ' marker-row--warn' : '', String(idx + 1), f.name, shownAt, own === null, bildMarkMovable(idx));
    var play = r.row.insertBefore(document.createElement('button'), r.edit);
    play.type = 'button';
    play.className = 'btn-icon mk-bl-play';
    play.appendChild(svgIcon('play', 12));
    play.setAttribute('aria-label', 'Ab Bild ' + (idx + 1) + ' abspielen');
    play.title = 'Ab hier abspielen';
    play.addEventListener('click', function(){ playMusicFrom(Math.max(0, shownAt - prerollSec()), shownAt); }); // js/music.js — with the Vorlauf
    if(!r.edit) return r.row;

    function setTime(sec){
      if(sec === null) f.time = undefined;
      else f.time = Math.max(0, snapTime(sec));
      saveState();
      refreshMarks();
    }
    var input = markTimeInput(f.name, own, shownAt);
    input.addEventListener('change', function(){
      var sec = parseTimeInput(input.value);
      setTime(sec === null ? null : bildSnap(sec)); // js/beats.js — on a bar line or beat, as far as there are any (#2187)
    });
    r.edit.appendChild(input);
    appendNudgeButtons(r.edit, function(){ var t = formationTime(f); return t !== null ? t : shownAt; }, setTime, true);
    markNowButton(r.edit, function(){ setTime(bildSnap(heardSongTime())); }); // js/playback.js — minus the Bluetooth delay (#2059); js/beats.js — on a bar line (#2180)
    if(own !== null){
      var clear = markClearButton(r.edit, 'Marke entfernen');
      clear.addEventListener('click', function(){
        confirmDelete('Zeitmarke von „' + f.name + '“ entfernen?', function(){ setTime(null); }, clear, 'Entfernen');
      });
    }
    return r.row;
  }

  // A Zwischenposition of the move out of Bild fIdx, timed as a share of that move (#2068), so it
  // follows its Bilder; without both of their marks only the share is shown.
  function buildBetweenMarkerRow(fIdx, bIdx, b){
    var span = betweenTimeSpan(fIdx), at = sanitizeBetweenAt(b.at), shown = betweenTimes(fIdx)[bIdx], name = b.name || 'Zwischenposition ' + (bIdx + 1);
    var holder = typeof bildLockHolder === 'function' ? bildLockHolder(state.formations[fIdx].id) : null; // js/share.js (#2076)
    var t = span ? span.t0 + (span.t1 - span.t0) * (at !== null ? at : shown) : null;
    var r = markRow('z' + fIdx + '.' + bIdx, ' marker-row--between', (fIdx + 1) + '.' + (bIdx + 1), name, t, at === null, !!span && !holder && bildMarkMovable(fIdx));
    if(t === null) r.head.lastChild.textContent = formatBetweenAt(fIdx, at !== null ? at : shown);
    if(holder || !span) r.head.title = holder ? (holder.author || 'Jemand') + ' bearbeitet gerade dieses Bild' : 'Erst den beiden Bildern drumherum eine Zeitmarke geben';
    if(!r.edit) return r.row;
    function setTime(sec){
      setBetweenAt(fIdx, bIdx, sec === null ? null : (sec - span.t0) / (span.t1 - span.t0)); // js/formations.js — saves
      refreshMarks();
    }
    var input = markTimeInput(name, at === null ? null : t, t);
    input.addEventListener('change', function(){ setTime(parseTimeInput(input.value)); });
    r.edit.appendChild(input);
    appendNudgeButtons(r.edit, function(){ return t; }, setTime);
    markNowButton(r.edit, function(){ setTime(beatSnap(heardSongTime())); });
    if(at !== null) markClearButton(r.edit, 'Marke entfernen (dann gleichmäßig verteilt)').addEventListener('click', function(){ setTime(null); });
    return r.row;
  }

  function markTimeInput(name, own, shown){
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'marker-time-input';
    input.inputMode = 'decimal';
    input.value = formatTime(own, 2);
    input.placeholder = formatTime(shown, 2) || 'mm:ss';
    input.setAttribute('aria-label', 'Zeitpunkt für ' + name);
    return input;
  }
  function markNowButton(parent, set){
    var btn = parent.appendChild(document.createElement('button'));
    btn.type = 'button';
    btn.className = 'btn-ghost marker-now-btn';
    btn.textContent = 'Jetzt';
    btn.title = 'Auf die Abspielposition setzen';
    btn.addEventListener('click', set);
  }
  function markClearButton(parent, label){
    var btn = parent.appendChild(document.createElement('button'));
    btn.type = 'button';
    btn.className = 'btn-ghost danger marker-clear-btn';
    btn.appendChild(svgIcon('x', 14));
    btn.setAttribute('aria-label', label);
    btn.title = label;
    return btn;
  }

  // ±0,01 s next to a mark's field (#2091), from its time or where playback spreads it to; a Bild
  // (bild) inside the bars a whole bar, from bar line to bar line (#2180). The play position
  // follows, so the beats show the mark and play starts right there.
  function appendNudgeButtons(row, getTime, setTime, bild){
    [[-0.01, '−', 'früher'], [0.01, '+', 'später']].forEach(function(n){
      var btn = document.createElement('button');
      btn.className = 'btn-ghost marker-nudge-btn';
      btn.type = 'button';
      btn.textContent = n[1];
      btn.title = (bild ? 'Einen Takt (ohne Takte einen Schlag, ohne Schläge 0,01 s) ' : '0,01 s ') + n[2];
      btn.setAttribute('aria-label', btn.title);
      btn.addEventListener('click', function(){
        var t = getTime();
        if(t === null || t === undefined) return;
        var line = bild ? stepBildMark(t, n[0] > 0 ? 1 : -1) : null;
        t = Math.max(0, snapTime(line !== null ? line : t + n[0]));
        if(songAudioEl.paused){ songAudioEl.currentTime = t; waveShow(t); } // js/beats.js
        setTime(t);
      });
      row.appendChild(btn);
    });
  }

  // While the song plays, the row of the Bild being heard is marked (js/beats.js calls this).
  var markerCurrent = -1;
  function markCurrentBild(t){
    var times = syncTimes(), idx = -1;
    times.forEach(function(u, i){ if(u !== null && u <= t + 0.05 && (idx < 0 || u >= times[idx])) idx = i; });
    if(idx === markerCurrent) return;
    markerCurrent = idx;
    Array.prototype.forEach.call(markerListEl.children, function(row){ row.classList.toggle('music-row--current', row.dataset.key === 'b' + idx); });
  }

  // The open Abschnitt's Bilder as flags over its beats (waveView, js/beats.js): dragging one moves its
  // mark onto the nearest bar line (dragBildMark); dashed where playback only spreads the Bild.
  function renderMarkerFlags(){
    if(markerTimelineFlags.querySelector('.dragging')) return; // not from under a finger
    markerTimelineFlags.innerHTML = '';
    var v = typeof waveView === 'function' ? waveView() : null, times = syncTimes();
    if(!v) return;
    state.formations.forEach(function(f, idx){
      var t = times[idx];
      if(t === null || t < v.t0 || t > v.t1) return;
      var flag = markerTimelineFlags.appendChild(document.createElement('div'));
      flag.className = 'timeline-flag' + (formationTime(f) === null ? ' spread' : '');
      flag.style.left = wavePct(t) + '%';
      flag.textContent = String(idx + 1);
      flag.title = f.name + ' — ' + formatTime(t, 2) + (bildMarkMovable(idx) ? ' · ziehen verschiebt die Marke' : '');
      flag.addEventListener('pointerdown', function(e){
        if(e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation(); // not also a press on the beats below
        dragBildMark(e, flag, idx, waveTimeAt, wavePct, function(){
          markerSel = 'b' + idx;
          if(songAudioEl.paused) songAudioEl.currentTime = t;
          renderMarkerList();
        });
      });
    });
  }

  function songDur(){ return (isFinite(songAudioEl.duration) && songAudioEl.duration > 0) ? songAudioEl.duration : 0; }

  // Waveform behind the beats and the dock's timeline: the loudest sample per 1/200 s, from a copy
  // decoded at 8 kHz — enough to see where the music hits, without keeping the decoded song in memory.
  var WAVE_RATE = 200;
  var wavePeaks = null, wavePeaksFor = null;
  function loadWavePeaks(){
    var song = state.song;
    if(!song || !song.blob || wavePeaksFor === song.blob) return;
    wavePeaksFor = song.blob;
    wavePeaks = null;
    song.blob.arrayBuffer().then(function(buf){
      return new OfflineAudioContext(1, 1, 8000).decodeAudioData(buf);
    }).then(function(audio){
      if(wavePeaksFor !== song.blob) return;
      var step = audio.sampleRate / WAVE_RATE, data = new Float32Array(Math.ceil(audio.length / step)), max = 0;
      for(var c = 0; c < audio.numberOfChannels; c++){
        var ch = audio.getChannelData(c);
        for(var i = 0; i < ch.length; i++){
          var k = (i / step) | 0, a = Math.abs(ch[i]);
          if(a > data[k]){ data[k] = a; if(a > max) max = a; }
        }
      }
      wavePeaks = {data: data, max: max || 1}; // the Musik page draws it in its next frame (js/beats.js)
      if(typeof drawDockTimeline === 'function') drawDockTimeline(); // js/beats.js
    }).catch(function(err){ console.warn('Wellenform nicht verfügbar', err); });
  }

  songAudioEl.addEventListener('durationchange', function(){
    updateMarkerWarnings(); // the song length places the Bilder after the last marker
    renderMusikView(); // js/beats.js
  });
