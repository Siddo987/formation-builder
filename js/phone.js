"use strict";

/* ---------- the phone layout (css/app.css, „Handy / Tablet hoch“) ----------
   Header: the page switch („Choreo ▾“ opens the workspace tabs as a menu) and „Mehr“ (Verlauf,
   Choreos, Konto, Bedienung — the buttons the phone header hides, clicked for the user).
   Tempo: one „1,00×“ button in the dock opens − Wert +.
   Ablauf: the Bilder list under the stage is the timeline. A fixed Jetzt line marks what is heard;
   playing, the list steps under it bar by bar (the bar's top edge on the line); paused, scrolling the
   list scrubs the stage, and once the finger lets go the bar under the line settles onto it. Each
   Abschnitt gets a header that stays on top while its bars pass. */

  var phoneMq = matchMedia('(max-width:899.98px) and (orientation:portrait),(max-width:599.98px)');

  /* ----- menus ----- */
  (function(){
    var menus = [
      {btn: document.getElementById('wsSwitchBtn'), panel: document.getElementById('wsTabs'), cls: 'open'},
      {btn: document.getElementById('tbMoreBtn'), panel: document.getElementById('tbMenu')},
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

    // The switch shows the page that is open (js/main.js sets body[data-ws]).
    var label = document.getElementById('wsSwitchLabel');
    function showWs(){
      var cur = document.querySelector('.ws-tab[aria-current="page"]');
      label.textContent = cur ? cur.textContent.trim() : 'Choreo';
    }
    new MutationObserver(showWs).observe(document.body, {attributes: true, attributeFilter: ['data-ws']});
    showWs();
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
    track.addEventListener('scroll', function(){
      if(!userScroll) return; // our own scrolling
      userUntil = Date.now() + 2500; // playing, the list waits a moment before it follows again
      if(!seekRaf) seekRaf = requestAnimationFrame(seekFromScroll);
      settleSoon();
    }, {passive: true});

    // A header per Abschnitt (a Bild with an Abschnitt name starts one): its number and name and how
    // many bars it has; sticky, so it names the dance while its bars pass under the line.
    function sections(){
      Array.prototype.forEach.call(track.querySelectorAll('.ablauf-sec'), function(h){ h.remove(); });
      if(!phoneMq.matches) return;
      var heads = [];
      Array.prototype.forEach.call(track.children, function(el){
        if(el.classList.contains('film-card') && el.querySelector('.film-category.has-category')) heads.push({card: el, bars: 0});
        else if(heads.length && el.classList.contains('film-connector')) heads[heads.length - 1].bars += el.querySelectorAll('.film-bar').length; // not the bars after the last Bild
      });
      heads.forEach(function(x){
        var h = document.createElement('div'), num = x.card.querySelector('.film-category-num'), name = x.card.querySelector('.film-category-input');
        h.className = 'ablauf-sec';
        h.setAttribute('aria-hidden', 'true'); // the card itself carries the Abschnitt for screen readers
        h.textContent = ((num ? num.textContent.trim() + ' ' : '') + name.value.trim()).trim();
        if(x.bars) h.appendChild(document.createElement('span')).textContent = x.bars + (x.bars === 1 ? ' Takt' : ' Takte');
        track.insertBefore(h, x.card);
      });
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
    ['markerTimelineFlags', 'musicTimelineFlags'].forEach(function(id){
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

  // „Neues Bild“: the + in the dock is always in reach; the list's own + sits under the whole choreo (#2259).
  document.getElementById('dockAddBildBtn').addEventListener('click', openAddBildModal); // js/formations.js

  function ablaufNow(t){ ablauf(t, false); showTempo(); }
