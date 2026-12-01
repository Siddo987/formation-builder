"use strict";

/* ---------- the phone layout (css/app.css, „Handy / Tablet hoch“) ----------
   Header: the choreo's name, Rückgängig, Wiederholen and „Werkzeuge“, a sheet with the stage's tools
   as tiles (they switch or click the stage toolbar's own controls, which the phone hides) and below
   them Verlauf, Choreos, Konto. The pages are a tab bar at the very bottom (the workspace tabs).
   Dock: a slim strip of the whole choreo over the buttons — swiping scrubs, a tap jumps (#2202).
   Tempo: one „1,00×“ button in the dock opens − Wert + (and the slider on desktop) — on every screen (#2273).
   Selection: the bar under the stage keeps the name and Drehen; „⋯“ opens all of it as a sheet.
   Ablauf: the Bilder list under the stage is the timeline. A fixed Jetzt line marks what is heard;
   playing, the list steps under it bar by bar (the bar's top edge on the line); paused, scrolling the
   list scrubs the stage, and once the finger lets go the bar under the line settles onto it. Each
   Abschnitt gets a header that stays on top while its bars pass. */

  var phoneMq = matchMedia('(max-width:899.98px) and (orientation:portrait),(max-width:599.98px)');

  /* ----- menus ----- */
  (function(){
    var menus = [
      {btn: document.getElementById('tempoChipBtn'), panel: document.getElementById('tempoControl'), cls: 'open', stay: true}
    ];
    function isOpen(m){ return m.btn.getAttribute('aria-expanded') === 'true'; }
    function setOpen(m, open, focusBack){
      m.btn.setAttribute('aria-expanded', String(open));
      if(m.cls) m.panel.classList.toggle(m.cls, open); else m.panel.hidden = !open;
      if(open){ var first = m.panel.querySelector('button:not([hidden]):not(:disabled)'); if(first) first.focus(); }
      else if(focusBack) m.btn.focus();
    }
    menus.forEach(function(m){
      m.btn.addEventListener('click', function(){
        var open = !isOpen(m);
        menus.forEach(function(o){ if(o !== m && isOpen(o)) setOpen(o, false); });
        setOpen(m, open);
      });
      m.panel.addEventListener('click', function(e){
        var b = e.target.closest('button');
        if(!b || !isOpen(m) || m.stay) return;
        setOpen(m, false);
        if(b.dataset.proxy) document.getElementById(b.dataset.proxy).click();
      });
    });
    document.addEventListener('pointerdown', function(e){
      menus.forEach(function(m){ if(isOpen(m) && !m.panel.contains(e.target) && !m.btn.contains(e.target)) setOpen(m, false); });
    });
    document.addEventListener('keydown', function(e){
      if(e.key === 'Escape') menus.forEach(function(m){ if(isOpen(m)) setOpen(m, false, true); });
    });
    phoneMq.addEventListener('change', function(){ menus.forEach(function(m){ if(isOpen(m)) setOpen(m, false); }); });
    // Tempo set on the Musik page shows on the chip once Choreo is back (js/main.js sets body[data-ws]).
    new MutationObserver(function(){ showTempo(); }).observe(document.body, {attributes: true, attributeFilter: ['data-ws']});
  })();

  /* ----- Werkzeuge: the stage's tools as a sheet ----- */
  (function(){
    var btn = document.getElementById('toolsBtn'), backdrop = document.getElementById('toolsBackdrop'), badge = document.getElementById('toolsBadge');
    var tiles = [].slice.call(backdrop.querySelectorAll('[data-toggle]'));
    var layoutTile = document.getElementById('toolsLayoutTile'), layoutPick = document.getElementById('toolsLayoutSelect'), layoutSel = document.getElementById('layoutSelect');
    var layoutOn = document.getElementById('layoutRotateField'); // shown while a Vorlage is laid on the stage (js/stage.js)
    function target(el){ return document.getElementById(el.dataset.toggle || el.dataset.proxy); }
    // The tiles wear the icons of the controls they stand for.
    [].forEach.call(backdrop.querySelectorAll('[data-toggle],[data-proxy]'), function(el){
      var t = target(el), svg = !el.querySelector('svg') && (t.type === 'checkbox' ? t.parentNode : t).querySelector('svg');
      if(svg) el.insertBefore(svg.cloneNode(true), el.firstChild);
    });

    function sync(){
      tiles.forEach(function(t){ t.setAttribute('aria-pressed', String(target(t).checked)); });
      layoutTile.classList.toggle('on', !layoutOn.hidden);
      backdrop.querySelector('[data-proxy="noteBtn"]').classList.toggle('has-note', document.getElementById('noteBtn').classList.contains('active'));
      document.getElementById('toolsDancerCount').textContent = document.getElementById('rosterToggleCount').textContent;
      [].forEach.call(backdrop.querySelectorAll('[data-proxy]'), function(el){ el.disabled = target(el).disabled; });
      // The button counts what is switched on and shown (a view-only link hides some tools).
      var n = tiles.concat(layoutTile).filter(function(t){ return (t === layoutTile ? t.classList.contains('on') : t.getAttribute('aria-pressed') === 'true') && getComputedStyle(t).display !== 'none'; }).length;
      badge.hidden = !n;
      badge.textContent = n;
      btn.setAttribute('aria-label', n ? 'Werkzeuge, ' + n + ' an' : 'Werkzeuge');
    }
    function focusables(){ return [].filter.call(backdrop.querySelectorAll('button,select'), function(el){ return !el.disabled && el.getClientRects().length; }); }
    function open(){
      sync();
      layoutPick.innerHTML = layoutSel.innerHTML; // the Vorlagen depend on the dancers (js/stage.js)
      layoutPick.value = layoutSel.value;
      layoutPick.disabled = layoutSel.disabled; // not while playing
      backdrop.hidden = false;
      focusables()[1].focus(); // the first tile, not the close button
    }
    function close(focusBack){
      if(backdrop.hidden) return;
      backdrop.hidden = true;
      if(focusBack) btn.focus();
    }
    btn.addEventListener('click', open);
    document.getElementById('toolsCloseBtn').addEventListener('click', function(){ close(true); });
    backdrop.addEventListener('click', function(e){
      if(e.target === backdrop){ close(true); return; }
      var el = e.target.closest('button[data-toggle],button[data-proxy]');
      if(!el) return;
      if(el.dataset.toggle){ target(el).click(); sync(); return; } // a switch: the sheet stays, so more can be switched
      close(true); // the focus waits on „Werkzeuge“ unless what opens takes it (the note does)
      target(el).click();
    });
    layoutPick.addEventListener('change', function(){
      layoutSel.value = layoutPick.value;
      layoutSel.dispatchEvent(new Event('change'));
      close(true);
    });
    backdrop.addEventListener('keydown', function(e){
      if(e.key === 'Escape'){ e.preventDefault(); close(true); return; }
      if(e.key !== 'Tab') return;
      var f = focusables(), first = f[0], last = f[f.length - 1]; // the focus stays in the sheet
      if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
    });
    phoneMq.addEventListener('change', function(){ if(!phoneMq.matches) close(false); });
    ['pathsToggle', 'clashToggle', 'pathDrawToggle'].forEach(function(id){ document.getElementById(id).addEventListener('change', sync); });
    new MutationObserver(sync).observe(layoutOn, {attributes: true, attributeFilter: ['hidden']});
    new MutationObserver(sync).observe(document.body, {attributes: true, attributeFilter: ['class']}); // view-only link, Tänzer-Ansicht
    sync();
  })();

  /* ----- Auswahl: „⋯“ opens the whole selection panel as a sheet (the long-press menu, js/stage.js) ----- */
  document.getElementById('pairMoreBtn').addEventListener('click', function(e){
    var r = this.getBoundingClientRect(), panel = document.getElementById('pairRotate');
    if(!openSelectionMenu(r.left, r.top) || e.detail) return; // js/stage.js; a tap leaves the focus alone, no keyboard pops up
    var first = panel.querySelector('input:not([disabled]),button:not([hidden]):not(:disabled)');
    if(first) first.focus({preventScroll: true}); // the button itself is gone now
  });

  /* ----- Zeitleiste im Dock (#2202): the whole choreo as a strip — the Abschnitte as grey pieces, the
     Bilder as ticks, the played part blue. Swiping moves the playhead, a tap jumps there; running
     playback pauses meanwhile and goes on from there, as on the desktop timeline (js/playback.js). ----- */
  var phoneScrub = (function(){
    var strip = document.getElementById('phoneScrub'), track = document.getElementById('phoneScrubTrack'), fill = document.getElementById('phoneScrubFill');
    var shown = null, press = null, resume = false;

    function build(){
      if(!phoneMq.matches) return;
      var n = state.formations.length, dur = songDurationSec(), times = isSyncActive() && dur ? syncTimes(dur) : null; // js/playback.js, js/stage.js
      function at(i){ return times ? (times[i] === null ? null : times[i] / dur * 100) : n > 1 ? i / (n - 1) * 100 : 0; }
      var cuts = [0], segs = '', ticks = '';
      state.formations.forEach(function(f, i){ var x = at(i); if(i && f.category && x !== null && x > 0.5 && x < 99.5) cuts.push(x); }); // a Bild with an Abschnitt name starts one
      cuts.push(100);
      for(var k = 0; k + 1 < cuts.length; k++) segs += '<i style="left:calc(' + cuts[k] + '% + 1px);width:calc(' + (cuts[k + 1] - cuts[k]) + '% - 2px)"></i>';
      state.formations.forEach(function(f, i){ var x = at(i); if(x !== null) ticks += '<b style="left:' + x + '%"></b>'; });
      track.innerHTML = segs + ticks;
      fill.innerHTML = segs;
    }
    function show(){
      var p = Math.round(timelinePct * 100) / 100; // js/playback.js
      if(p === shown) return;
      shown = p;
      strip.style.setProperty('--p', p + '%');
      strip.setAttribute('aria-valuenow', playScrubEl.getAttribute('aria-valuenow'));
      strip.setAttribute('aria-valuetext', playScrubEl.getAttribute('aria-valuetext') || '');
    }

    function begin(){
      if(typeof stopMusicOnly === 'function') stopMusicOnly(); // js/music.js
      editingBetween = null;
      resume = playing;
      if(playing) playPause();
    }
    function finish(){
      var atEnd = !pausedAt && state.activeIndex === state.formations.length - 1; // nothing left to play there
      if(resume && !playing && !atEnd) playPause();
      resume = false;
      if(!playing) saveState(); // remember the selected Bild
    }
    function seek(e){
      var r = strip.getBoundingClientRect(), n = state.formations.length;
      if(r.width > 0) scrubTo((e.clientX - r.left) / r.width, Math.min(0.25, 8 * (n - 1) / r.width)); // within 8px of a Bild: that Bild
    }
    strip.addEventListener('pointerdown', function(e){
      if(e.button !== 0 || press || state.formations.length < 2) return;
      e.preventDefault();
      strip.setPointerCapture(e.pointerId);
      press = {id: e.pointerId, x: e.clientX, moved: false};
    });
    strip.addEventListener('pointermove', function(e){
      if(!press || e.pointerId !== press.id) return;
      if(!press.moved){
        if(Math.abs(e.clientX - press.x) < 5) return; // still a tap
        press.moved = true;
        begin();
      }
      seek(e);
    });
    function lift(e){
      if(!press || e.pointerId !== press.id) return;
      var p = press;
      press = null;
      if(e.type === 'pointercancel'){ if(p.moved) finish(); return; }
      if(!p.moved) begin();
      seek(e);
      finish();
    }
    strip.addEventListener('pointerup', lift);
    strip.addEventListener('pointercancel', lift);
    // The arrow keys, Home and End do what they do on the desktop timeline.
    strip.addEventListener('keydown', function(e){
      var ev = new KeyboardEvent('keydown', {key: e.key, cancelable: true});
      playScrubEl.dispatchEvent(ev);
      if(ev.defaultPrevented) e.preventDefault();
    });
    // A new song, new marks or a new Bild redraw the desktop timeline's numbers (js/marker.js); the strip follows.
    new MutationObserver(build).observe(document.getElementById('scrubTicks'), {childList: true});
    phoneMq.addEventListener('change', build);
    build();
    show();
    return {build: build, show: show, begin: begin, finish: finish};
  })();

  /* ----- Ablauf: the Jetzt line ----- */
  var ablauf = (function(){
    var track = document.getElementById('filmTrack'), area = document.getElementById('sideBilder');
    var lastT = null, nowEl = null, setTop = -1, userScroll = false, touching = false;
    var idleTimer = 0, userUntil = 0, seeking = false, seekRaf = 0;

    function lineY(){ return parseFloat(getComputedStyle(area).getPropertyValue('--now')) || 0; }
    function on(){ return phoneMq.matches && area.offsetParent !== null; }
    function editing(){ var a = document.activeElement; return picking() || !!a && track.contains(a) && a.matches('input,textarea'); }
    // While a new Bild waits for its place (js/formations.js, #2259) the list holds still: it doesn't
    // follow, scrub or settle, so the slots stay where the finger looks for them.
    function picking(){ return !!track.querySelector('.film-slot'); }

    // The row that stands for song time t (sync): the bar it falls in, or its folded run; without
    // bars the selected Bild's card.
    function targetFor(t){
      if(t !== null){
        var rows = track.querySelectorAll('.film-bar'), lo = 0, hi = rows.length - 1, hit = null;
        while(lo <= hi){
          var mid = (lo + hi) >> 1, r = rows[mid];
          if(t < +r.dataset.t) hi = mid - 1;
          else if(t >= +r.dataset.end) lo = mid + 1;
          else { hit = r; break; }
        }
        if(hit){
          return {el: hit.closest('details:not([open])') || hit, bar: hit};
        }
      }
      var card = track.querySelector('.film-card.active');
      return card ? {el: card, bar: null} : null;
    }
    function topOf(el){ return el.getBoundingClientRect().top - track.getBoundingClientRect().top + track.scrollTop; }
    // Where the list rests with row el (bar: its bar) at the line: the row's top edge on the line. The first
    // bar after a Bild rests lower if need be, so the Bild's card stays in view under the Abschnitt header;
    // the line then falls in the empty strip under the card.
    function restTop(el, bar){
      var top = topOf(el) - lineY(), conn = bar && bar.closest('.film-connector'), card = conn && conn.previousElementSibling;
      if(card && card.classList.contains('film-card') && el.contains(conn.querySelector('.film-bar'))){
        var sec = track.querySelector('.ablauf-sec');
        top = Math.min(top, topOf(card) - (sec ? sec.offsetHeight : 0));
      }
      return Math.max(0, Math.round(top));
    }
    function scrollTo(top, smooth){
      setTop = top;
      if(Math.abs(top - track.scrollTop) < 1) return;
      if(smooth) track.scrollTo({top: top, behavior: 'smooth'}); else track.scrollTop = top;
    }

    function follow(t, force){
      lastT = t;
      if(!on()){ if(nowEl){ nowEl.classList.remove('now'); nowEl = null; } return; }
      var tg = targetFor(t), bar = tg && tg.bar, changed = bar !== nowEl;
      if(changed){
        if(nowEl) nowEl.classList.remove('now');
        if(bar) bar.classList.add('now');
        nowEl = bar;
      }
      if(!tg || seeking || userScroll || editing()) return;
      // The bar's top edge sits on the line, so the line never runs through a Figur; how far into the
      // bar the music is shows on the stage. Playing, it steps along (a moment after the finger let
      // go); paused, it moves only to a new spot.
      if(playing ? Date.now() < userUntil : !changed && !force) return; // js/state.js
      var top = restTop(tg.el, tg.bar);
      if(top !== setTop || force) scrollTo(top, !force); // a rebuild or resize lines up at once, a step glides
    }

    // Paused, the finger on the list moves the play position: the row under the Jetzt line.
    // What is under the line: a bar, a Bild's card, or a folded run of bars (el: the fold, row: its
    // first bar); null on anything else (a Zwischenposition's row, the gaps between).
    function atLine(){
      var ar = track.getBoundingClientRect(), y = ar.top + lineY() + 1;
      var hit = document.elementFromPoint(ar.left + ar.width / 2, y);
      if(!hit || !track.contains(hit)) return null;
      var fold = hit.closest('details:not([open])');
      if(fold){ var first = fold.querySelector('.film-bar'); return first ? {el: fold, row: first, y: y} : null; }
      var row = hit.closest('.film-bar, .film-card');
      return row ? {el: row, row: row, y: y} : null;
    }
    function seekFromScroll(){
      seekRaf = 0;
      if(!on() || playing || picking()) return;
      var at = atLine(), row = at && at.row, y = at && at.y;
      if(!row) return;
      seeking = true;
      try{
        var dur = isSyncActive() ? songDurationSec() : 0, t = null; // js/stage.js, js/playback.js
        if(row.classList.contains('film-card')){
          var idx = state.formations.findIndex(function(f){ return f.id === row.dataset.id; });
          if(idx < 0) return;
          t = formationTime(state.formations[idx]); // js/stage.js
          if(!dur || t === null){ if(idx !== state.activeIndex || pausedAt) selectFormation(idx); return; } // js/formations.js
        }else{
          var rr = at.el.getBoundingClientRect();
          t = at.el !== row ? +row.dataset.t : +row.dataset.t + Math.min(1, Math.max(0, (y - rr.top) / rr.height)) * (row.dataset.end - row.dataset.t);
        }
        if(dur) scrubTo(t / dur);
      }finally{ seeking = false; }
    }

    // Once the list rests and no finger is on it, the bar under the line settles onto it.
    function settleSoon(){
      clearTimeout(idleTimer);
      idleTimer = setTimeout(function(){
        if(touching || !userScroll) return;
        userScroll = false;
        var at = !playing && on() && !picking() && atLine();
        if(at && !at.row.classList.contains('film-card')) scrollTo(restTop(at.el, at.row), true);
      }, 180);
    }
    function lift(){ touching = false; if(userScroll) settleSoon(); }
    track.addEventListener('touchstart', function(){ touching = true; }, {passive: true});
    track.addEventListener('touchmove', function(){ userScroll = true; }, {passive: true});
    track.addEventListener('touchend', lift, {passive: true});
    track.addEventListener('touchcancel', lift, {passive: true});
    track.addEventListener('wheel', function(){ userScroll = true; }, {passive: true});

    // A tap first goes there, a second one edits (#2376): a bar away from the line jumps to its start
    // (its Figur field takes taps only on the line, css/app.css), a Bild gets selected, a
    // Zwischenposition posed — no keyboard from a finger that only meant to scroll or to get somewhere.
    track.addEventListener('click', function(e){
      if(!on() || picking() || e.target.closest('button, input, textarea, summary, .film-preview, .film-between-chip')) return;
      var bar = e.target.closest('.film-bar'), dur = isSyncActive() ? songDurationSec() : 0;
      if(bar && dur){
        phoneScrub.begin();
        scrubTo((+bar.dataset.t + 0.001) / dur); // a hair in, so rounding doesn't land in the bar before
        phoneScrub.finish();
        return;
      }
      var card = e.target.closest('.film-card:not(.active)');
      if(card){
        var idx = state.formations.findIndex(function(f){ return f.id === card.dataset.id; });
        if(idx >= 0) selectFormation(idx); // js/formations.js
        return;
      }
      var chip = e.target.closest('.film-bar-between') && e.target.closest('.film-bar-between').querySelector('.film-between-chip:not(.active)');
      if(chip) chip.click();
    });
    track.addEventListener('scroll', function(){
      if(!userScroll) return; // our own scrolling
      userUntil = Date.now() + 2500; // playing, the list waits a moment before it follows again
      if(!seekRaf) seekRaf = requestAnimationFrame(seekFromScroll);
      settleSoon();
    }, {passive: true});

    // A header per Abschnitt (renderSectionHeads, js/formations.js — the desktop list has them too since
    // #2272), sticky, so it names the dance while its bars pass under the line.
    function sections(){
      renderSectionHeads();
      phoneScrub.build(); // the Abschnitte of the dock's strip too
    }
    var secTimer = 0;
    track.addEventListener('input', function(e){
      if(!e.target.classList.contains('film-category-input')) return;
      clearTimeout(secTimer); secTimer = setTimeout(sections, 400);
    });

    // The list is rebuilt on most changes (js/formations.js): headers and the bar's mark again, no jump.
    new MutationObserver(function(list){
      var ours = list.every(function(m){
        return [].slice.call(m.addedNodes).concat([].slice.call(m.removedNodes)).every(function(n){ return n.classList && n.classList.contains('ablauf-sec'); });
      });
      if(ours) return;
      sections();
      nowEl = null;
      requestAnimationFrame(function(){ follow(lastT, true); });
    }).observe(track, {childList: true});
    // A late layout change (the list loads again, a bar appears under the stage): line up again.
    new ResizeObserver(function(){ requestAnimationFrame(function(){ follow(lastT, true); }); }).observe(track);
    phoneMq.addEventListener('change', function(){ sections(); follow(lastT, true); });
    sections();

    return follow;
  })();

  /* ----- Bild-Marken flags (Musik page): two rows by collision; a flag with no room keeps its stick and
     shows its number again once − / + zoom in far enough ----- */
  (function(){
    ['markerTimelineFlags'].forEach(function(id){
      var box = document.getElementById(id);
      function lay(){
        var flags = [].slice.call(box.children), w = box.clientWidth, ends = [-Infinity, -Infinity];
        flags.forEach(function(f){ f.classList.remove('row2', 'mute'); });
        if(!phoneMq.matches || !w) return;
        flags.map(function(f){ var c = parseFloat(f.style.left) / 100 * w, h = f.offsetWidth / 2; return {f: f, l: c - h, r: c + h}; })
          .sort(function(a, b){ return a.l - b.l; })
          .forEach(function(x){
            var row = x.l > ends[0] + 2 ? 0 : x.l > ends[1] + 2 ? 1 : -1;
            if(row < 0){ x.f.classList.add('mute'); return; }
            if(row) x.f.classList.add('row2');
            ends[row] = x.r;
          });
      }
      new MutationObserver(lay).observe(box, {childList: true});
      new ResizeObserver(lay).observe(box); // the page opens, the phone turns
      phoneMq.addEventListener('change', lay);
    });
  })();

  var tempoChip = document.getElementById('tempoChipBtn'), tempoIn = document.getElementById('tempoInput'), tempoUnitEl = document.getElementById('tempoUnit');
  function showTempo(){
    var u = tempoUnitEl.textContent.trim(), text = tempoIn.value + (u === '×' ? '×' : ' ' + u);
    if(tempoChip.textContent !== text) tempoChip.textContent = text;
  }
  document.getElementById('tempoControl').addEventListener('click', function(){ setTimeout(showTempo, 0); });
  tempoIn.addEventListener('input', showTempo);
  tempoIn.addEventListener('change', showTempo);
  document.getElementById('tempoSlider').addEventListener('input', showTempo); // after js/main.js has set the tempo

  // „Neues Bild“: the + in the dock is always in reach; the list's own + sits under the whole choreo (#2259).
  document.getElementById('dockAddBildBtn').addEventListener('click', openAddBildModal); // js/formations.js

  function ablaufNow(t){ ablauf(t, false); showTempo(); phoneScrub.show(); }
