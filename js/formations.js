"use strict";

/* ---------- formations / filmstrip ---------- */

  // The Bilder list's own icons for its „…“ menu (#2272), in the shared set of js/state.js.
  ICON_PATHS.more = '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>';
  ICON_PATHS.trash = '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>';
  ICON_PATHS.copy = '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>';
  ICON_PATHS.flag = '<path d="M4 22V4"/><path d="M4 4h13l-2 4 2 4H4"/>';

  // A new Bild created from an existing one (addFormation, applyFigure) inherits its per-Bild-only
  // axes as a starting point, same as it inherits positions/showAxes — copied per-object so editing
  // one Bild's local axes afterward never mutates the source Bild's.
  function copyLocalAxes(src){
    return (src.localAxes || []).map(function(ax){
      return {id: uid('ax'), x1:ax.x1, y1:ax.y1, x2:ax.x2, y2:ax.y2, label:ax.label||''};
    });
  }

  /* ---------- Figuren (preset movement templates, fetched from api/figures.php) ---------- */

  var figuresCatalog = null; // null until first fetch resolves
  var figuresFetchPromise = null;

  function ensureFiguresLoaded(){
    if(!figuresFetchPromise){
      figuresFetchPromise = fetch('api/figures.php')
        .then(function(res){ return res.ok ? res.json() : {figures:[]}; })
        .then(function(data){ figuresCatalog = Array.isArray(data.figures) ? data.figures : []; })
        .catch(function(){ figuresCatalog = []; })
        .then(function(){ if(!addBildBackdrop.hidden) renderAddBildModal(); }); // refresh if already open
    }
    return figuresFetchPromise;
  }

  // Rotates+translates a single point around (px,py) per a {rotateDeg,translateX,translateY}
  // recipe — the same rigid-transform math rotatePairSelection() already uses for the pair-rotate
  // control, generalized to an arbitrary pivot and an additional translation.
  function applyRigidTransform(newPos, id, p, px, py, recipe){
    recipe = recipe || {};
    var deg = recipe.rotateDeg || 0;
    var rad = deg * Math.PI / 180;
    var cos = Math.cos(rad), sin = Math.sin(rad);
    var dx = p.x - px, dy = p.y - py;
    var nx = px + dx*cos - dy*sin + (recipe.translateX||0);
    var ny = py + dx*sin + dy*cos + (recipe.translateY||0);
    newPos[id] = { x: clampX(nx), y: clampY(ny), rot: normAngle((p.rot||0) + deg) };
  }

  // Partner pairs a couples-Figur acts on, as [Lead/A, Follow/B] pos keys: saved pairs from older
  // projects plus every dot split into Lead & Follow in the current Bild.
  function figureCouples(){
    var cf = currentFormation();
    var list = state.pairs.map(function(p){ return p.memberIds; });
    state.dancers.forEach(function(d){ if(isCoupleSplitIn(cf, d.id)) list.push([d.id, followKey(d.id)]); });
    return list;
  }

  // Applies a Figur to the current Bild, producing a new Bild seeded with the transformed
  // positions (so the result is a normal, freely-editable Bild afterward — no separate
  // "editable preset instance" concept needed).
  function applyFigure(figure){
    editingBetween = null; // a new Bild always applies to the real timeline, not whatever Zwischenposition was being posed
    var t = figure.transform || {};
    var paused = pausedMidMove(); // js/playback.js — paused mid-move: applies to the pose shown there
    var srcPos = paused ? roundedPoseAt(paused.fromIdx, paused.t) : currentFormation().pos;
    var newPos = {};
    Object.keys(srcPos).forEach(function(id){
      newPos[id] = {x:srcPos[id].x, y:srcPos[id].y, rot:srcPos[id].rot||0};
    });

    if(t.mode === 'couples'){
      var couples = figureCouples();
      if(!couples.length) return;
      var selCouple = couples.find(function(m){ return pairSelection.length === 2 && pairSelection.indexOf(m[0]) !== -1 && pairSelection.indexOf(m[1]) !== -1; });
      var targetPairs = selCouple ? [selCouple] : couples;
      targetPairs.forEach(function(members){
        var idA = members[0], idB = members[1];
        var posA = srcPos[idA], posB = srcPos[idB];
        if(!posA || !posB) return;
        var mx = (posA.x + posB.x) / 2, my = (posA.y + posB.y) / 2;
        applyRigidTransform(newPos, idA, posA, mx, my, t.partnerA);
        applyRigidTransform(newPos, idB, posB, mx, my, t.partnerB);
      });
    }else{
      var targetIds = pairSelection.length ? pairSelection.slice() : state.dancers.map(function(d){ return d.id; });
      var pivot = {x:0, y:0};
      if(t.pivot === 'selection-centroid'){
        var sx=0, sy=0, n=0;
        targetIds.forEach(function(id){ var p = srcPos[id]; if(p){ sx+=p.x; sy+=p.y; n++; } });
        if(n) pivot = {x: sx/n, y: sy/n};
      }
      targetIds.forEach(function(id){
        var p = srcPos[id];
        if(p) applyRigidTransform(newPos, id, p, pivot.x, pivot.y, t);
      });
    }

    // startPos freezes exactly where the dancers stood right before this Figur was applied — the
    // Bild's own fixed "came from here" reference (see renderOnionSkin()), independent of whatever
    // Bild ends up sitting before this one later (reordering, deletes, further edits to srcPos).
    var f = { id: uid('f'), name: 'Bild ' + (state.formations.length+1), pos: newPos, showAxes: currentFormation().showAxes !== false, localAxes: copyLocalAxes(currentFormation()), category: '', startPos: snapshotPos(srcPos), splitPairs: [] };
    pickBildSlot(f, paused);
  }

  // ---------- "Neues Bild" modal: empty copy, admin Figuren-Katalog, per-project custom Figuren ----------
  // A real modal (not a corner popover) on purpose: the popover this replaced opened *above* the
  // "+" card, but the filmstrip track it lived in scrolls horizontally (overflow-x:auto), which —
  // per the CSS overflow spec — forces overflow-y to 'auto' too, silently clipping almost the
  // entire popover out of view. A modal sidesteps that class of bug entirely and has room to grow
  // (it now also hosts the custom-Figuren list + creation form).

  var addBildBackdrop = document.getElementById('addBildBackdrop');
  var addBildCloseBtn = document.getElementById('addBildCloseBtn');
  var addEmptyBildBtn = document.getElementById('addEmptyBildBtn');
  var catalogFiguresListEl = document.getElementById('catalogFiguresList');
  var catalogFiguresEmptyHint = document.getElementById('catalogFiguresEmptyHint');
  var customFiguresListEl = document.getElementById('customFiguresList');
  var customFiguresEmptyHint = document.getElementById('customFiguresEmptyHint');
  var newCustomFigureBtn = document.getElementById('newCustomFigureBtn');
  var customFigureForm = document.getElementById('customFigureForm');
  var cfNameInput = document.getElementById('cfName');
  var cfModeSelect = document.getElementById('cfMode');
  var cfSoloFields = document.getElementById('cfSoloFields');
  var cfCouplesFields = document.getElementById('cfCouplesFields');
  var cfPivotSelect = document.getElementById('cfPivot');
  var cfRotateInput = document.getElementById('cfRotate');
  var cfTxInput = document.getElementById('cfTx');
  var cfTyInput = document.getElementById('cfTy');
  var cfCoupleTogetherCheckbox = document.getElementById('cfCoupleTogether');
  var cfARotateInput = document.getElementById('cfARotate');
  var cfARotateLabel = document.getElementById('cfARotateLabel');
  var cfATxInput = document.getElementById('cfATx');
  var cfATyInput = document.getElementById('cfATy');
  var cfBRotateField = document.getElementById('cfBRotateField');
  var cfBRotateInput = document.getElementById('cfBRotate');
  var cfBTxInput = document.getElementById('cfBTx');
  var cfBTyInput = document.getElementById('cfBTy');
  var cfCancelBtn = document.getElementById('cfCancelBtn');
  var cfSaveBtn = document.getElementById('cfSaveBtn');

  function figureItem(fig, opts){
    opts = opts || {};
    var isCouples = fig.transform && fig.transform.mode === 'couples';
    var disabled = isCouples && !figureCouples().length;
    var row = document.createElement('div');
    row.className = 'figure-row';

    var item = document.createElement('button');
    item.type = 'button';
    item.className = 'export-menu-item';
    item.disabled = disabled;
    var desc = fig.description || '';
    if(disabled) desc = 'Kein Paar in Lead & Follow aufgeteilt (Doppelklick auf einen Punkt teilt ihn)';
    item.innerHTML = '<strong></strong><span></span>';
    item.querySelector('strong').textContent = fig.name;
    item.querySelector('span').textContent = desc;
    if(!disabled) item.addEventListener('click', function(){ closeAddBildModal(); applyFigure(fig); });
    row.appendChild(item);

    if(opts.onDelete){
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'figure-delete';
      del.appendChild(svgIcon('x', 16));
      del.setAttribute('aria-label', 'Figur "' + fig.name + '" löschen');
      armDeleteButton(del, opts.onDelete);
      row.appendChild(del);
    }

    return row;
  }

  function renderAddBildModal(){
    catalogFiguresListEl.innerHTML = '';
    if(figuresCatalog === null){
      var loading = document.createElement('p');
      loading.className = 'settings-hint';
      loading.textContent = 'Figuren werden geladen…';
      catalogFiguresListEl.appendChild(loading);
      catalogFiguresEmptyHint.hidden = true;
    }else{
      (figuresCatalog || []).forEach(function(fig){ catalogFiguresListEl.appendChild(figureItem(fig)); });
      catalogFiguresEmptyHint.hidden = !!(figuresCatalog && figuresCatalog.length);
    }

    customFiguresListEl.innerHTML = '';
    (state.customFigures || []).forEach(function(fig){
      customFiguresListEl.appendChild(figureItem(fig, { onDelete: function(){ deleteCustomFigure(fig.id); } }));
    });
    customFiguresEmptyHint.hidden = !!(state.customFigures && state.customFigures.length);
  }

  function openAddBildModal(){
    cancelBildSlot(); // starting over drops a Bild still waiting for its place
    hideCustomFigureForm();
    renderAddBildModal();
    addBildBackdrop.hidden = false;
  }
  function closeAddBildModal(){ addBildBackdrop.hidden = true; hideCustomFigureForm(); }

  addBildCloseBtn.addEventListener('click', closeAddBildModal);
  addBildBackdrop.addEventListener('click', function(e){ if(e.target === addBildBackdrop) closeAddBildModal(); });
  addEmptyBildBtn.addEventListener('click', function(){ closeAddBildModal(); addFormation(); });

  /* ---------- where the new Bild goes (#2259, #2269) ----------
     The Bild is built as soon as it is chosen in the dialog (from what the stage shows then, so
     scrolling the phone's Ablauf meanwhile doesn't change it), but only goes into the choreo once
     its place is picked. With the song in sync the places are the bars in the Bilder list: the new
     Bild is reached at the start of the bar picked (buildBarSlot); the bar under the playhead is
     preselected and focused, so Enter takes it. Without bars (no song in sync, no beat grid, or a
     move without bars) the list shows a slot between the Bilder instead, the one after the current
     Bild preselected. Escape or Abbrechen drop it. */
  var pendingBild = null; // {f, paused, afterId, at: the playhead's song time}
  var filmPickEl = document.getElementById('filmPick');
  function pickBildSlot(f, paused){
    var at = !songAudioEl.paused ? heardSongTime() : pausedAt ? pausedAt.songTime : playbackStartTime(); // the playhead as the playbar shows it (updatePlaybarBar, js/beats.js)
    pausePlayback(); // js/playback.js — the list mustn't roll on under the finger
    pendingBild = {f: f, paused: paused, afterId: state.formations[paused ? paused.fromIdx : state.activeIndex].id, at: at};
    renderFilmstrip();
    var def = filmTrackEl.querySelector('.film-slot.is-default');
    if(def){ def.focus({preventScroll: true}); def.scrollIntoView({block: 'center'}); } // the folded bars have opened (filmPickBars)
  }
  function cancelBildSlot(){
    if(!pendingBild) return;
    pendingBild = null;
    renderFilmstrip();
  }
  // at: the song time of the bar picked (#2269), else undefined (a slot between two Bilder).
  function insertBildAt(slot, at){
    var p = pendingBild, from = p.paused && state.formations[p.paused.fromIdx];
    pendingBild = null;
    placeNewBild(p.f, from && from.id === p.afterId ? p.paused : null, slot, at); // a remote edit may have shifted the Bilder meanwhile
    saveState(); // one step for Rückgängig (js/history.js)
    renderFilmstrip();
    revealFilmCard(slot); // the bars opened for picking have folded again
    positionMarkers(currentFormation().pos);
    refreshRosterCoords();
    updatePlaybarInfo();
    updatePlayButton();
    resetLayoutGhost();
  }
  // A place to pick: a click or Enter takes it, the arrow keys, Home and End go to the other places.
  function slotButton(text, label, pick){
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'film-slot';
    btn.appendChild(document.createElement('span')).textContent = text;
    btn.setAttribute('aria-label', label);
    btn.addEventListener('click', pick);
    btn.addEventListener('keydown', function(e){
      var all = filmTrackEl.querySelectorAll('.film-slot'), i = Array.prototype.indexOf.call(all, btn);
      var to = {ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: all.length - 1}[e.key];
      if(to === undefined) return;
      e.preventDefault(); // not also the dancers' arrow keys (js/stage.js)
      if(all[to]) all[to].focus();
    });
    return btn;
  }
  // slot: the index the new Bild gets; def: the preselected one.
  function buildBildSlot(slot, def){
    var n = state.formations.length;
    var btn = slotButton('Hier einfügen', 'Neues Bild hier einfügen: ' + (slot < n ? 'vor „' + state.formations[slot].name + '“' : 'am Ende, nach „' + state.formations[n - 1].name + '“'), function(){ insertBildAt(slot); });
    if(slot === def) btn.classList.add('is-default');
    return btn;
  }
  // Bar b as the place (#2269): the new Bild is reached at its start, so it splits the move there.
  function buildBarSlot(b, slot){
    var prev = state.formations[slot - 1], next = state.formations[slot];
    var btn = slotButton('Hier einfügen · ' + barLineLabel(b.t), 'Neues Bild zu Beginn von Takt ' + b.n + ' in ' + secTitle(b.sec) + ' einfügen, ' // js/beats.js
      + (prev && next ? 'zwischen „' + prev.name + '“ und „' + next.name + '“' : next ? 'vor „' + next.name + '“' : 'nach „' + prev.name + '“'), function(){ insertBildAt(slot, b.t); });
    btn.classList.add('film-bar-slot');
    btn.dataset.end = b.end; // the playhead's bar is preselected (renderFilmstrip)
    return btn;
  }
  document.getElementById('filmPickCancelBtn').addEventListener('click', cancelBildSlot);
  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && pendingBild && !document.querySelector('.modal-backdrop:not([hidden])')) cancelBildSlot();
  });

  function updateCfModeFields(){
    var isCouples = cfModeSelect.value === 'couples';
    cfSoloFields.hidden = isCouples;
    cfCouplesFields.hidden = !isCouples;
  }
  cfModeSelect.addEventListener('change', updateCfModeFields);

  // "Paar dreht sich als Ganzes um seinen Mittelpunkt" is just the couples transform's existing
  // per-partner rotateDeg with the same value on both sides (applyRigidTransform already rotates
  // each partner around their pair's shared midpoint) — this checkbox is only a convenience so you
  // don't have to type the same angle into both Lead and Follow by hand and keep them in sync.
  // Follow's own rotate field is hidden and mirrors Lead's while it's checked.
  function updateCfCoupleTogetherUI(){
    var together = cfCoupleTogetherCheckbox.checked;
    cfBRotateField.hidden = together;
    cfARotateLabel.textContent = together ? 'Drehung ° (für beide)' : 'Drehung °';
    if(together) cfBRotateInput.value = cfARotateInput.value;
  }
  cfCoupleTogetherCheckbox.addEventListener('change', updateCfCoupleTogetherUI);
  cfARotateInput.addEventListener('input', function(){
    if(cfCoupleTogetherCheckbox.checked) cfBRotateInput.value = cfARotateInput.value;
  });

  function showCustomFigureForm(){
    cfNameInput.value = '';
    cfModeSelect.value = 'solo';
    cfPivotSelect.value = 'stage-center';
    cfCoupleTogetherCheckbox.checked = false;
    [cfRotateInput,cfTxInput,cfTyInput,cfARotateInput,cfATxInput,cfATyInput,cfBRotateInput,cfBTxInput,cfBTyInput].forEach(function(el){ el.value = 0; });
    updateCfModeFields();
    updateCfCoupleTogetherUI();
    customFigureForm.hidden = false;
    cfNameInput.focus();
  }
  function hideCustomFigureForm(){ customFigureForm.hidden = true; }

  newCustomFigureBtn.addEventListener('click', showCustomFigureForm);
  cfCancelBtn.addEventListener('click', hideCustomFigureForm);

  function num(el){ var v = parseFloat(el.value); return isFinite(v) ? v : 0; }

  cfSaveBtn.addEventListener('click', function(){
    var name = cfNameInput.value.trim();
    if(!name){ cfNameInput.focus(); return; }
    var transform;
    if(cfModeSelect.value === 'couples'){
      // "Together" always writes the same rotateDeg into both partners regardless of whatever's
      // sitting in the (hidden) Follow rotate field, so it can't drift out of sync with Lead's.
      var bRotate = cfCoupleTogetherCheckbox.checked ? num(cfARotateInput) : num(cfBRotateInput);
      transform = {
        mode: 'couples',
        partnerA: { rotateDeg: num(cfARotateInput), translateX: num(cfATxInput), translateY: num(cfATyInput) },
        partnerB: { rotateDeg: bRotate, translateX: num(cfBTxInput), translateY: num(cfBTyInput) }
      };
    }else{
      transform = {
        mode: 'solo',
        pivot: cfPivotSelect.value,
        rotateDeg: num(cfRotateInput), translateX: num(cfTxInput), translateY: num(cfTyInput)
      };
    }
    state.customFigures.push({ id: uid('cf'), name: name, transform: transform });
    saveState();
    hideCustomFigureForm();
    renderAddBildModal();
  });

  function deleteCustomFigure(id){
    state.customFigures = state.customFigures.filter(function(fig){ return fig.id !== id; });
    saveState();
    renderAddBildModal();
  }

  function autosizeFnameInput(el){
    el.style.height = 'auto';
    el.style.height = el.scrollHeight + 'px';
  }

  /* ---------- Zwischenpositionen: poses along a move that don't get their own Bild ----------
     Sit in the filmstrip's gap between the Bild they leave from and the next one (see
     renderFilmstrip()'s buildBetweenConnector call) rather than as cards of their own — no section
     number, no onion-skin ghost, nothing in the "NN / NN" counter. Posing one reuses the exact same
     stage/roster editing code a real Bild uses, via currentFormation()'s editingBetween override
     (state.js) — see interpolateThroughBetweens() there for how they play back. */

  // Zwischenposition bIdx after Bild idx as a chip (pose it; right-click renames) with its × (removes).
  // On the desktop rail the chip is the green diamond, also what is dragged (railPress).
  function buildBetweenChip(f, idx, bIdx){
    var between = f.betweens[bIdx], next = state.formations[idx + 1];
    var chipWrap = document.createElement('div');
    chipWrap.className = 'film-between-chip-wrap';
    var chip = chipWrap.appendChild(document.createElement('button'));
    chip.type = 'button';
    chip.className = 'film-between-chip' + (editingBetween && editingBetween.fIdx === idx && editingBetween.bIdx === bIdx ? ' active' : '');
    chip.dataset.f = idx; chip.dataset.b = bIdx; // renderFilmstripActiveOnly (playback.js)
    chip.textContent = String(bIdx + 1);
    chip.title = 'Zwischenposition ' + (bIdx + 1) + (between.name ? ' — ' + between.name : '')
      + ' bearbeiten — zwischen „' + f.name + '“ und „' + (next ? next.name : '?') + '“ (umbenennen per Rechtsklick, ziehen setzt ihren Zeitpunkt)';
    chip.addEventListener('click', function(){ enterBetweenEdit(idx, bIdx); });
    chip.addEventListener('contextmenu', function(e){ e.preventDefault(); openBetweenRenamePopover(chip, idx, bIdx); });
    var del = chipWrap.appendChild(document.createElement('button'));
    del.type = 'button';
    del.className = 'film-between-chip-remove';
    del.setAttribute('aria-label', 'Zwischenposition ' + (bIdx + 1) + ' entfernen');
    del.appendChild(svgIcon('x', 9, 3));
    armDeleteButton(del, function(){ removeBetween(idx, bIdx); });
    return chipWrap;
  }

  // span: the song time from this Bild to the next ([t0, t1], filmBarSpans) — its bars are listed here,
  // the Zwischenpositionen between them (without bars just those). Tempo and Drehungen open in the
  // Übergang dialog: on the desktop rail its button covers the move's stretch of rail, on the phone it
  // heads the move (css/app.css). A set tempo colours the rail (desktop) or the bracket (phone).
  function buildBetweenConnector(f, idx, span){
    var wrap = document.createElement('div');
    var next = state.formations[idx + 1];
    var turns = next ? moveTurnSummary(f) : null;
    var anySpeed = [f].concat(f.betweens || []).some(function(s){ return sanitizeSpeedCurve(s.speedCurve); });
    wrap.className = 'film-connector' + (anySpeed ? ' speed-set' : '') + (turns ? ' turn-set' : '') + (moveDlg && moveDlg.fid === f.id ? ' sel' : '');
    wrap.dataset.f = idx;
    var head = wrap.appendChild(document.createElement('div'));
    head.className = 'film-move-head';
    var open = head.appendChild(document.createElement('button'));
    open.type = 'button';
    open.className = 'film-move-open';
    open.setAttribute('aria-haspopup', 'dialog');
    open.setAttribute('aria-label', 'Übergang von „' + f.name + '“ zu „' + next.name + '“: Tempo und Drehungen');
    open.title = 'Übergang zu „' + next.name + '“ – Tempo, Zwischenpositionen und Drehungen' + (anySpeed ? ' (eigenes Tempo)' : '');
    open.appendChild(document.createElement('span')).textContent = 'Übergang';
    open.appendChild(svgIcon('chevron-right', 12));
    open.addEventListener('click', function(){ openMoveDialog(idx, 0); });

    var bars = buildFilmBars(span, idx, idx + 1);
    if(bars){
      wrap.appendChild(bars);
      if(bars.querySelector('.film-bar')) wrap.classList.add('has-bars'); // a bracket spans the move's bars on the phone (#2186)
    }
    if(!wrap.classList.contains('has-bars')){
      var addBtn = wrap.appendChild(document.createElement('button'));
      addBtn.type = 'button';
      addBtn.className = 'film-between-add';
      addBtn.appendChild(svgIcon('plus', 12));
      addBtn.title = 'Zwischenposition hinzufügen — eine zusätzliche Pose auf dem Weg zu „' + next.name + '“, ohne eigenes Bild';
      addBtn.setAttribute('aria-label', 'Zwischenposition hinzufügen');
      addBtn.addEventListener('click', function(){ addBetween(idx); });
    }
    // Drehungen hold per leg: those of the leg out of the Bild head the move, each Zwischenposition's own sit on its row.
    var headTurns = moveTurnSummary(f, 0);
    if(headTurns) head.appendChild(buildCoupleTurnBadge(headTurns, idx, 0));
    return wrap;
  }

  /* ---------- Takte zwischen den Bildern (#2183) ----------
     Once the song has bars and the Bilder sit in it, the list shows after each Bild the bars up to the
     next one, each with its Figur to type (state.music.figures, the same as Musik › Phrasierung): the
     figures are what is danced from one Bild to the next. Bars before the first Bild and after the
     last get a block of their own. */
  var filmBarsShown = '';
  var filmPickBars = false; // a new Bild waits for its place and the bars are the places (#2269)
  // [t0, t1] per stretch of song: 0 before Bild 1, i + 1 after Bild i (the last to the song's end);
  // null without bars or without the Bilder in the song. Needs only the bars and the Bilder's marks,
  // not the song itself: that can take a while to load, and the list is there from the start.
  function filmBarSpans(){
    var bars = typeof music === 'function' ? music().bars : []; // js/beats.js
    if(!bars.length) return null;
    var dur = songDurationSec() || bars[bars.length - 1].end; // js/playback.js
    if(syncWaypoints(dur).length < 2) return null; // js/stage.js
    return [0].concat(syncTimes(dur)).map(function(t, i, all){ return [t, i + 1 < all.length ? all[i + 1] : dur]; });
  }
  function filmBarsKey(spans){
    return spans ? JSON.stringify([spans, music().bars.map(function(b){ return [b.t, b.n]; })]) : '';
  }
  // The bars of span with their Figur fields, or null without bars there. In a move (fIdx: the Bild
  // it leaves from) its Zwischenpositionen sit between the bars, where they are reached, and a + on
  // each bar line inside it adds one there. Enter goes to the next bar's field (Shift: back).
  // slot: the index a new Bild placed in span gets (#2269).
  var filmGapOpen = {}; // folded runs of bars without a Figur, by their first bar's time
  function buildFilmBars(span, fIdx, slot){
    var bars = span ? barsBetween(span[0], span[1]) : []; // js/beats.js
    var f = fIdx === undefined ? null : state.formations[fIdx], len = span ? span[1] - span[0] : 1;
    var reached = f ? betweenTimes(fIdx).map(function(x){ return (span ? span[0] : 0) + x * len; }) : [], k = 0; // js/state.js
    if(!bars.length && !reached.length) return null;
    var list = document.createElement('div');
    list.className = 'film-bars';
    // Which legs run by their own Geschwindigkeitsverlauf: their stretch of the rail is green (desktop).
    var legSet = f ? [f].concat(f.betweens || []).map(function(s){ return !!sanitizeSpeedCurve(s.speedCurve); }) : [];
    // A Zwischenposition: its number (click: pose it on the stage) and its name, typed right here —
    // clicking into the name poses it too. Dragged by its diamond on the rail (desktop, railPress) onto
    // a bar line here or onto the dock's timeline (#2265).
    function betweenRow(){
      var row = list.appendChild(document.createElement('div')), between = f.betweens[k], bIdx = k;
      row.className = 'film-bar-between' + (legSet[k + 1] ? ' leg-set' : '');
      row.dataset.f = fIdx; row.dataset.b = bIdx;
      row.appendChild(buildBetweenChip(f, fIdx, bIdx));
      var name = row.appendChild(document.createElement('input'));
      name.type = 'text';
      name.className = 'film-between-name';
      name.maxLength = 40;
      name.spellcheck = false;
      name.autocomplete = 'off';
      name.value = between.name || '';
      name.placeholder = 'Zwischenposition ' + (bIdx + 1);
      name.dataset.f = fIdx; name.dataset.b = bIdx;
      name.setAttribute('aria-label', 'Name der Zwischenposition ' + (bIdx + 1));
      name.addEventListener('focus', function(){
        if(editingBetween && editingBetween.fIdx === fIdx && editingBetween.bIdx === bIdx) return;
        enterBetweenEdit(fIdx, bIdx); // re-renders the list, so the focus goes to the new field
        var again = filmTrackEl.querySelector('.film-between-name[data-f="' + fIdx + '"][data-b="' + bIdx + '"]');
        if(again) again.focus();
      });
      name.addEventListener('input', function(){
        between.name = name.value;
        saveState();
        updatePlaybarInfo(); // the playbar's name readout also carries a Zwischenposition's own name
      });
      name.addEventListener('keydown', function(e){ if(e.key === 'Enter' || e.key === 'Escape'){ e.preventDefault(); name.blur(); } });
      var legTurns = moveTurnSummary(f, bIdx + 1); // the Drehungen of the leg out of it
      if(legTurns) row.appendChild(buildCoupleTurnBadge(legTurns, fIdx, bIdx + 1));
      k++;
    }
    bars.forEach(function(b, n){
      while(k < reached.length && reached[k] <= b.t + 0.01) betweenRow();
      var row = list.appendChild(document.createElement('div'));
      row.className = 'film-bar' + (legSet[k] ? ' leg-set' : '');
      row.dataset.t = b.t; row.dataset.end = b.end; // the bar lines a dragged Bild card can land on
      var free = !reached.some(function(t){ return Math.abs(t - b.t) < 0.05; }); // no Zwischenposition reached on this bar line
      // A new Bild can't be reached where a Bild or Zwischenposition already is: no move without time.
      if(filmPickBars){ if(free && (slot === 0 || b.t - span[0] >= BAR_SLACK)) row.appendChild(buildBarSlot(b, slot)); } // js/beats.js
      else if(f && n && free){
        var add = row.appendChild(document.createElement('button'));
        add.type = 'button';
        add.className = 'film-bar-add';
        add.appendChild(svgIcon('plus', 10, 2.5));
        add.setAttribute('aria-label', 'Zwischenposition zwischen Takt ' + bars[n - 1].n + ' und ' + b.n);
        add.title = 'Zwischenposition hier – zwischen Takt ' + bars[n - 1].n + ' und ' + b.n;
        add.addEventListener('click', function(){ addBetween(fIdx, (b.t - span[0]) / len); });
      }
      var num = row.appendChild(document.createElement('span'));
      num.className = 'film-bar-n';
      num.textContent = b.n;
      var inp = row.appendChild(document.createElement('input'));
      inp.type = 'text';
      inp.className = 'film-bar-fig';
      inp.maxLength = BAR_TEXTS.figures;
      inp.spellcheck = false;
      inp.autocomplete = 'off';
      inp.enterKeyHint = 'next';
      inp.placeholder = 'Figur';
      inp.value = b.f;
      inp.dataset.t = b.t;
      inp.setAttribute('aria-label', 'Figur in Takt ' + b.n + ' von ' + secTitle(b.sec)); // js/beats.js
      inp.addEventListener('input', function(){ setBarText('figures', inp.value, b.t); });
      var ph = row.appendChild(document.createElement('span')); // the Phrasierung, a column on the phone (css/app.css)
      ph.className = 'film-bar-p';
      ph.textContent = b.p || '';
      inp.addEventListener('keydown', function(e){
        if(e.key !== 'Enter' || e.altKey || e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        var all = filmTrackEl.querySelectorAll('.film-bar-fig'), to = all[Array.prototype.indexOf.call(all, inp) + (e.shiftKey ? -1 : 1)];
        if(to){ if(to.closest('details')) to.closest('details').open = true; to.focus(); }
      });
    });
    while(k < reached.length) betweenRow();
    // In a move, more than 3 bars in a row without a Figur fold into one line that opens on a click.
    var run = [];
    if(f && !filmPickBars) Array.prototype.slice.call(list.children).concat([null]).forEach(function(row){
      if(row && row.classList.contains('film-bar') && !row.querySelector('.film-bar-fig').value){ run.push(row); return; }
      if(run.length > 3){
        var key = run[0].dataset.t, gap = list.insertBefore(document.createElement('details'), run[0]);
        gap.className = 'film-bars-gap' + (run[0].classList.contains('leg-set') ? ' leg-set' : ''); // a run never spans a Zwischenposition
        gap.open = !!filmGapOpen[key];
        gap.addEventListener('toggle', function(){ filmGapOpen[key] = gap.open; });
        var sum = gap.appendChild(document.createElement('summary'));
        sum.textContent = run.length + ' Takte ohne Figur';
        sum.dataset.range = run[0].querySelector('.film-bar-n').textContent + '–' + run[run.length - 1].querySelector('.film-bar-n').textContent; // the rail's number column (desktop)
        run.forEach(function(r){ gap.appendChild(r); });
      }
      run = [];
    });
    return list;
  }
  // Before the first Bild and after the last nobody dances: those bars stay folded into one line (#2190)
  // — open while they are places for a new Bild (#2269).
  var filmEdgeOpen = {};
  function buildFilmBarsEdge(span, where, slot){
    var bars = buildFilmBars(span, undefined, slot);
    if(!bars) return null;
    var n = bars.querySelectorAll('.film-bar').length, wrap = document.createElement('details');
    wrap.className = 'film-bars-edge';
    wrap.open = !!filmEdgeOpen[where] || filmPickBars;
    wrap.addEventListener('toggle', function(){ if(!filmPickBars) filmEdgeOpen[where] = wrap.open; });
    wrap.appendChild(document.createElement('summary')).textContent = n + (n === 1 ? ' Takt ' : ' Takte ') + where; // bar numbers restart per section
    wrap.appendChild(bars);
    return wrap;
  }

  // Every Drehung im Paar and Eigendrehung set anywhere on the move out of Bild `f` — on the Bild
  // itself (its first leg) or on one of its Zwischenpositionen (the leg after it) — as one line per
  // stop that has any, or null if none does.
  // leg: only the leg out of that stop (0 = the Bild, i = its Zwischenposition i).
  function moveTurnSummary(f, leg){
    var lines = [];
    [f].concat(f.betweens || []).forEach(function(stop, i){
      if(leg !== undefined && i !== leg) return;
      var parts = [];
      var turns = sanitizeCoupleTurns(stop.coupleTurns), spins = sanitizeSpins(stop.spins);
      if(turns) Object.keys(turns).forEach(function(k){ parts.push(markerDisplayName(k) + ' ' + roundNum(turns[k]) + '°'); });
      if(spins) Object.keys(spins).forEach(function(k){ parts.push(markerDisplayName(k) + ' Eigendrehung ' + roundNum(spins[k]) + '°'); });
      (sanitizeOrbits(stop.orbits) || []).forEach(function(g){ parts.push('Kreisbahn ' + roundNum(g.turn) + '° (' + g.ids.length + ' Punkte' + orbitPivotLabel(g) + ')'); });
      if(parts.length) lines.push((i ? 'ab Zwischenposition ' + i : 'ab „' + f.name + '“') + ': ' + parts.join(', '));
    });
    return lines.length ? lines : null;
  }

  // How far each turn set on the move out of Bild fIdx really goes (#2083). The move always ends on
  // the next stop, so once that stop changed after the turn was set, the turn takes the way round
  // that fits it and comes closest to the setting (turnSweep, js/state.js) — which can differ.
  // One entry per setting: {i: leg, field, key: dancer key or orbit ids, set, actual}.
  function moveTurnChecks(fIdx){
    var f = state.formations[fIdx], next = state.formations[fIdx + 1], out = [];
    if(!f || !next) return out;
    var stops = [f].concat(f.betweens || [], [next]);
    function spot(w, k){ return w[k] || w[baseDancerId(k)] || null; }
    function ang(p, q){ return Math.hypot(p.x - q.x, p.y - q.y) < 1e-6 ? null : Math.atan2(p.y - q.y, p.x - q.x) * 180 / Math.PI; }
    function sweep(a0, a1, set){ return a0 === null || a1 === null ? null : turnSweep(a1 - a0, set); }
    function check(i, field, key, set, vals){
      var off = vals.filter(function(v){ return v !== null && Math.abs(v - set) > 1; })[0];
      out.push({i: i, field: field, key: key, set: set, actual: off === undefined ? set : off});
    }
    stops.slice(0, -1).forEach(function(s, i){
      var a = s.pos || {}, b = stops[i + 1].pos || {};
      ['coupleTurns', 'spins'].forEach(function(field){
        var set = sanitizeCoupleTurns(s[field]);
        if(set) Object.keys(set).forEach(function(k){
          var pa = spot(a, k), pb = spot(b, k), vals = [];
          if(pa && pb){
            vals.push(turnSweep((pb.rot || 0) - (pa.rot || 0), set[k]));
            // A split couple (or a saved pair) turns its Follow→Lead axis too.
            var fk = followKey(k), pr = field === 'coupleTurns' && (state.pairs || []).filter(function(p){ return p.memberIds && p.memberIds[0] === k; })[0];
            var q = field !== 'coupleTurns' ? null : a[fk] && b[fk] ? fk : pr && a[pr.memberIds[1]] && b[pr.memberIds[1]] ? pr.memberIds[1] : null;
            if(q) vals.unshift(sweep(ang(pa, a[q]), ang(pb, b[q]), set[k]));
          }
          check(i, field, k, set[k], vals);
        });
      });
      (sanitizeOrbits(s.orbits) || []).forEach(function(g){
        var ids = g.ids.filter(function(k){ return spot(a, k) && spot(b, k); }), vals = [];
        function mid(w){ return orbitCentre(g, ids, w); } // js/state.js
        if(ids.length >= 2){
          var ca = mid(a), cb = mid(b);
          ids.forEach(function(k){ vals.push(sweep(ang(spot(a, k), ca), ang(spot(b, k), cb), g.turn)); });
        }
        check(i, 'orbits', g.ids.join(), g.turn, vals);
      });
    });
    return out;
  }
  function moveTurnMismatch(fIdx){
    return moveTurnChecks(fIdx).some(function(c){ return c.actual !== c.set; });
  }

  // Marks a leg with a set Drehung im Paar, Eigendrehung or Kreisbahn (set in the selection bar under the
  // stage, in the Bild or in one of its Zwischenpositionen); a click opens the Übergang on that leg.
  // leg: the leg out of that stop of the move (see moveTurnSummary).
  function buildCoupleTurnBadge(lines, fIdx, leg){
    var badge = document.createElement('button');
    badge.type = 'button';
    badge.className = 'film-between-turn';
    badge.dataset.f = fIdx;
    badge.setAttribute('aria-haspopup', 'dialog');
    badge.appendChild(svgIcon('turn', 12));
    badge.title = 'Drehungen auf dem Weg zu „' + legToName(fIdx, leg) + '“ — ' + lines.join('; ') + ' (klicken öffnet den Übergang)';
    if(moveTurnChecks(fIdx).some(function(c){ return c.actual !== c.set && c.i === leg; })){
      badge.classList.add('film-between-turn--warn');
      badge.title = 'Eine Drehung passt nicht mehr zu „' + state.formations[fIdx + 1].name + '“ — ' + badge.title;
    }
    badge.setAttribute('aria-label', badge.title);
    badge.addEventListener('click', function(){ openMoveDialog(fIdx, leg); });
    return badge;
  }

  // The name of where the leg out of stop `leg` of the move out of Bild fIdx ends (0 = the Bild).
  function legToName(fIdx, leg){
    var b = (state.formations[fIdx].betweens || [])[leg];
    return b ? (b.name || 'Zwischenposition ' + (leg + 1)) : state.formations[fIdx + 1].name;
  }
  // Übersicht der Drehungen (#2050), in the Übergang dialog: everything set on the move out of Bild
  // fIdx, leg by leg — every Drehung runs to the next stop, Bild or Zwischenposition. First each couple's
  // Paardrehung, then each person's Eigendrehung, then the Kreisbahnen. False when nothing is set.
  function fillTurnOverview(pop, fIdx){
    var f = state.formations[fIdx], stops = [f].concat(f.betweens || []);
    function toName(i){ return legToName(fIdx, i); }
    var checks = {}, any = false, anyOff = false;
    moveTurnChecks(fIdx).forEach(function(c){ checks[c.field + '|' + c.i + '|' + c.key] = c.actual; });
    function deg(v){ return roundNum(Math.abs(v)) + '°' + (v > 0 ? ' ↻' : v < 0 ? ' ↺' : ''); }
    function part(v, i, field, key){
      var actual = checks[field + '|' + i + '|' + key], text = deg(v) + (stops.length > 1 ? ' bis „' + toName(i) + '“' : '');
      if(actual === undefined || actual === v) return text;
      anyOff = true;
      return text + ' ⚠ tatsächlich ' + deg(actual);
    }
    function order(k){ return state.dancers.findIndex(function(d){ return d.id === baseDancerId(k); }) * 2 + (isFollowKey(k) ? 1 : 0); }
    function section(title, rows){
      if(!rows.length) return;
      any = true;
      pop.appendChild(document.createElement('h4')).textContent = title;
      rows.forEach(function(r){
        var row = document.createElement('p');
        if(r.parts.join().indexOf('⚠') !== -1) row.className = 'turn-overview-warn';
        row.appendChild(document.createElement('b')).textContent = r.who;
        row.appendChild(document.createTextNode(' ' + r.parts.join(' · ')));
        pop.appendChild(row);
      });
    }
    ['coupleTurns', 'spins'].forEach(function(field){
      var byKey = {};
      stops.forEach(function(s, i){
        var set = sanitizeCoupleTurns(s[field]);
        if(set) Object.keys(set).forEach(function(k){ (byKey[k] = byKey[k] || []).push(part(set[k], i, field, k)); });
      });
      section(field === 'spins' ? 'Eigendrehung' : 'Paardrehung', Object.keys(byKey).sort(function(a, b){ return order(a) - order(b); }).map(function(k){
        return {who: markerDisplayName(k), parts: byKey[k]};
      }));
    });
    var orbits = [];
    stops.forEach(function(s, i){
      (sanitizeOrbits(s.orbits) || []).forEach(function(g){ orbits.push({who: g.ids.map(markerDisplayName).join(', ') + orbitPivotLabel(g) + ':', parts: [part(g.turn, i, 'orbits', g.ids.join())]}); });
    });
    section('Kreisbahn', orbits);
    if(!any) return false;
    var legend = pop.appendChild(document.createElement('p'));
    legend.className = 'turn-overview-legend';
    legend.textContent = '↻ im Uhrzeigersinn, ↺ dagegen' + (anyOff ? '. ⚠ Die Bewegung endet immer auf dem nächsten Bild. Steht dort jemand anders, als die Drehung ergibt, dreht er so weit, wie es dorthin passt — neu setzen oder das Bild anpassen.' : '');
    return true;
  }

  /* ---------- Übergang (#2272): Tempo, Zwischenpositionen und Drehungen eines Übergangs ----------
     The move from one Bild to the next in one dialog: a ruler of exactly its bars (without bars its
     stretch of time) with the Geschwindigkeitsverlauf over it, one segment per leg between the
     Zwischenpositionen (speedCurve on the stop the leg leaves from, see speedEase in js/state.js); the
     Zwischenpositionen as boxes on the ruler that drag (or step with ←/→) onto another bar line; which
     leg to edit; the presets as small pictures; the Drehungen of every leg. A bottom sheet on the phone
     (css/dialogs.css). The move is looked up by its Bild's id each time, so undo or a remote change while
     it is open redraws it (renderFilmstrip → refreshMoveDialog) instead of stranding it on a stale object.
     Curve points: dragging sets the one nearest the pointer to its height (and fills any skipped in
     between, so a sweep draws the whole curve); saved once the pointer is released. */
  var SPEED_PRESETS = [
    {label: 'Standard', curve: null},
    {label: 'Gleichmäßig', curve: [1, 1, 1, 1, 1]},
    {label: 'Sanft', curve: [0.1, 0.7, 1, 0.7, 0.1]},
    {label: 'Beschleunigen', curve: [0.1, 0.35, 0.6, 0.85, 1]},
    {label: 'Abbremsen', curve: [1, 0.85, 0.6, 0.35, 0.1]}
  ];
  // A smooth path through curve samples spread over x0..x0+w, value 1 at y0-h: {line, area, pts}.
  function curvePath(c, x0, w, y0, h){
    var P = c.map(function(v, i){ return [x0 + w * i / (c.length - 1), y0 - h * v]; });
    var d = 'M' + P[0][0].toFixed(1) + ',' + P[0][1].toFixed(1);
    for(var i = 0; i < P.length - 1; i++){
      var p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      d += 'C' + (p1[0] + (p2[0] - p0[0]) / 6).toFixed(1) + ',' + (p1[1] + (p2[1] - p0[1]) / 6).toFixed(1) + ' '
        + (p2[0] - (p3[0] - p1[0]) / 6).toFixed(1) + ',' + (p2[1] - (p3[1] - p1[1]) / 6).toFixed(1) + ' ' + p2[0].toFixed(1) + ',' + p2[1].toFixed(1);
    }
    return {line: d, area: d + 'L' + (x0 + w).toFixed(1) + ',' + y0 + 'L' + x0.toFixed(1) + ',' + y0 + 'Z', pts: P};
  }
  var moveBackdrop = document.getElementById('moveBackdrop'), moveBodyEl = document.getElementById('moveBody');
  var moveDlg = null; // {fid: the Bild the move leaves, leg: the one being edited, busy: a gesture runs in the ruler}
  function moveDlgIdx(){
    var i = moveDlg ? state.formations.findIndex(function(f){ return f.id === moveDlg.fid; }) : -1;
    return i >= 0 && i + 1 < state.formations.length ? i : -1;
  }
  function markMoveSel(){
    var i = moveDlgIdx();
    Array.prototype.forEach.call(filmTrackEl.querySelectorAll('.film-connector'), function(c){ c.classList.toggle('sel', +c.dataset.f === i); });
  }
  function openMoveDialog(fIdx, leg){
    if(!state.formations[fIdx + 1]) return;
    closeBildMenu();
    pausePlayback(); // js/playback.js
    moveDlg = {fid: state.formations[fIdx].id, leg: leg || 0};
    moveBackdrop.hidden = false;
    renderMoveDialog();
    markMoveSel();
    moveBodyEl.querySelector('.move-leg[aria-pressed="true"], .move-graph').focus({preventScroll: true});
  }
  function closeMoveDialog(){
    if(!moveDlg) return;
    var i = moveDlgIdx();
    moveDlg = null;
    moveBackdrop.hidden = true;
    markMoveSel();
    var back = i >= 0 && filmTrackEl.querySelector('.film-connector[data-f="' + i + '"] .film-move-open'); // the list may have been rebuilt meanwhile
    if(back && back.getClientRects().length) back.focus({preventScroll: true});
  }
  function refreshMoveDialog(){
    if(!moveDlg || moveDlg.busy) return;
    if(moveDlgIdx() < 0){ closeMoveDialog(); return; }
    var a = document.activeElement, key = a && moveBodyEl.contains(a) ? a.getAttribute('data-focus') : null;
    renderMoveDialog();
    var again = key && moveBodyEl.querySelector('[data-focus="' + key + '"]');
    if(again) again.focus({preventScroll: true});
  }
  document.getElementById('moveCloseBtn').addEventListener('click', closeMoveDialog);
  moveBackdrop.addEventListener('click', function(e){ if(e.target === moveBackdrop) closeMoveDialog(); });
  moveBackdrop.addEventListener('keydown', function(e){
    if(e.key === 'Escape'){ e.preventDefault(); closeMoveDialog(); return; }
    if(e.key !== 'Tab') return;
    var f = Array.prototype.filter.call(moveBackdrop.querySelectorAll('button, [tabindex="0"]'), function(el){ return !el.disabled && el.getClientRects().length; });
    var first = f[0], last = f[f.length - 1]; // the focus stays in the dialog
    if(e.shiftKey && document.activeElement === first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey && document.activeElement === last){ e.preventDefault(); first.focus(); }
  });
  window.addEventListener('resize', function(){ if(moveDlg && !moveDlg.busy) refreshMoveDialog(); }); // the ruler is drawn to its width

  function renderMoveDialog(){
    var fIdx = moveDlgIdx(), f = state.formations[fIdx], next = state.formations[fIdx + 1];
    var stops = [f].concat(f.betweens || []), shares = [0].concat(betweenTimes(fIdx), [1]); // js/state.js
    var spans = filmBarSpans(), span = spans && spans[fIdx + 1], len = span ? span[1] - span[0] : 0;
    var bars = span ? barsBetween(span[0], span[1]) : []; // js/beats.js
    var locked = !bildMarkMovable(fIdx); // js/marker.js: a view-only link, or someone else holds this Bild
    if(moveDlg.leg >= stops.length) moveDlg.leg = stops.length - 1;
    var n = SPEED_SAMPLES, focusIdx = moveDlg.point || 0;
    function el(tag, cls, parent, text){ var e = document.createElement(tag); if(cls) e.className = cls; if(text !== undefined) e.textContent = text; (parent || moveBodyEl).appendChild(e); return e; }
    function stopName(k){ return k ? stops[k].name || 'Zwischenposition ' + k : f.name; }
    function legStop(){ var i = moveDlgIdx(); return i < 0 ? null : [state.formations[i]].concat(state.formations[i].betweens || [])[moveDlg.leg] || null; }
    function shown(){ var s = legStop(); return sanitizeSpeedCurve(s && s.speedCurve) || STANDARD_SPEED_CURVE; }
    moveBodyEl.innerHTML = '';
    document.getElementById('moveTitle').textContent = 'Übergang ' + (fIdx + 1) + ' → ' + (fIdx + 2);

    var route = el('div', 'move-route');
    [[fIdx, f], [fIdx + 1, next]].forEach(function(x){
      var r = el('p', null, route);
      el('span', 'move-num', r, String(x[0] + 1));
      el('span', 'move-name', r, x[1].name);
    });
    var t0 = span ? span[0] : null, t1 = span ? span[1] : null;
    el('p', 'move-meta', null, bars.length ? bars.length + (bars.length === 1 ? ' Takt' : ' Takte') + ' · Takt ' + bars[0].n + ' bis ' + bars[bars.length - 1].n
      : t0 !== null ? formatTime(t0) + ' bis ' + formatTime(t1) : 'Ohne Lied im Takt: die Länge ergibt sich aus der Wiedergabe.'); // js/marker.js

    el('h3', null, null, 'Tempo');
    if(stops.length > 1){
      var legs = el('div', 'move-legs');
      legs.setAttribute('role', 'group');
      legs.setAttribute('aria-label', 'Wegstück');
      stops.forEach(function(s, k){
        var b = el('button', 'move-leg', legs);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(k === moveDlg.leg));
        b.setAttribute('data-focus', 'leg' + k);
        b.setAttribute('aria-label', 'Tempo von „' + stopName(k) + '“ bis „' + legToName(fIdx, k) + '“');
        if(k === 0 || k === stops.length - 1) el('span', null, b, k ? 'ab' : 'bis'); // „bis 1“, „1 – 2“, „ab 2“
        if(k) el('i', 'move-chip', b, String(k));
        if(k && k < stops.length - 1) el('span', null, b, '–');
        if(k < stops.length - 1) el('i', 'move-chip', b, String(k + 1));
        b.addEventListener('click', function(){ moveDlg.leg = k; moveDlg.point = 0; refreshMoveDialog(); });
      });
    }

    // The ruler: the bars of the move (or its stretch of time), the curve of every leg over it.
    var ruler = el('div', 'move-ruler'), W = Math.max(200, Math.round(ruler.clientWidth));
    var TOP = 20, TH = 84, BASE = TOP + TH, STRIP = 9, H = BASE + STRIP + (bars.length ? 19 : 2); // TOP: room for the tip over a dragged box
    function X(share){ return Math.max(0, Math.min(W, share * W)); }
    function barX(t){ return X((t - span[0]) / len); }
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'move-graph');
    svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('role', 'application'); // its own keys, told in the label
    svg.setAttribute('data-focus', 'graph');
    svg.setAttribute('aria-label', 'Tempo von „' + stopName(moveDlg.leg) + '“ bis „' + legToName(fIdx, moveDlg.leg) + '“, oben schnell, unten langsam — Pfeiltasten links/rechts wählen einen Punkt, hoch/runter ändern das Tempo');
    ruler.appendChild(svg);
    function legX(k){ return [X(shares[k]), X(shares[k + 1])]; }
    function draw(){
      var h = '';
      if(bars.length){
        bars.forEach(function(b, j){
          var x0 = barX(b.t), x1 = barX(b.end);
          h += '<rect class="move-bar' + (j % 2 ? ' odd' : '') + '" x="' + x0.toFixed(1) + '" y="' + BASE + '" width="' + Math.max(0, x1 - x0).toFixed(1) + '" height="' + STRIP + '"/>';
          if(j) h += '<line class="move-tick" x1="' + x0.toFixed(1) + '" x2="' + x0.toFixed(1) + '" y1="' + BASE + '" y2="' + (BASE + STRIP) + '"/>';
          if(bars.length <= 16 || j % 4 === 0) h += '<text class="move-bn" x="' + ((x0 + x1) / 2).toFixed(1) + '" y="' + (BASE + STRIP + 15) + '">' + b.n + '</text>';
        });
      }else h += '<rect class="move-bar" x="0" y="' + BASE + '" width="' + W + '" height="' + STRIP + '"/>';
      stops.forEach(function(s, k){
        var x = legX(k), c = sanitizeSpeedCurve(s.speedCurve), on = k === moveDlg.leg, p = curvePath(c || STANDARD_SPEED_CURVE, x[0] + 6, Math.max(1, x[1] - x[0] - 12), BASE - 1, TH - 6);
        var cls = (c ? ' custom' : '') + (on ? ' on' : ' dim');
        h += '<path class="move-area' + cls + '" d="' + p.area + '"/><path class="move-line' + cls + '" d="' + p.line + '"/>';
        if(on && !locked) p.pts.forEach(function(q, i){ h += '<circle class="move-dot' + (c ? ' custom' : '') + (i === focusIdx && svg === document.activeElement ? ' focus' : '') + '" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="' + (i === focusIdx && svg === document.activeElement ? 6 : 4.5) + '"/>'; });
        if(k) h += '<line class="move-split" x1="' + x[0].toFixed(1) + '" x2="' + x[0].toFixed(1) + '" y1="' + (TOP - 6) + '" y2="' + BASE + '"/>';
      });
      svg.innerHTML = h;
    }
    draw();
    svg.addEventListener('focus', draw);
    svg.addEventListener('blur', draw);

    // Live edits only touch the stop; the save (one Rückgängig step) and the list follow per gesture.
    function setCurve(c){
      var s = legStop();
      if(!s) return;
      if(c && Math.max.apply(null, c) < 0.05) c[focusIdx] = 0.05;
      s.speedCurve = sanitizeSpeedCurve(c);
      moveDlg.point = focusIdx;
      draw();
      syncPresets();
    }
    function commit(c){
      if(arguments.length) setCurve(c);
      saveState();
      renderFilmstrip(); // the rail's green stripe; redraws this dialog too
    }
    var lastIdx = null;
    function applyPointer(e){
      var r = svg.getBoundingClientRect(), x = legX(moveDlg.leg), px = e.clientX - r.left, py = e.clientY - r.top;
      var i = Math.max(0, Math.min(n - 1, Math.round((px - x[0] - 6) / Math.max(1, x[1] - x[0] - 12) * (n - 1))));
      var v = Math.max(0, Math.min(1, (BASE - 1 - py) / (TH - 6)));
      var c = shown().slice();
      if(lastIdx !== null && Math.abs(i - lastIdx) > 1){
        var step = i > lastIdx ? 1 : -1, v0 = c[lastIdx];
        for(var k = lastIdx + step; k !== i; k += step) c[k] = v0 + (v - v0) * (k - lastIdx) / (i - lastIdx);
      }
      c[i] = v;
      focusIdx = lastIdx = i;
      setCurve(c);
    }
    svg.addEventListener('pointerdown', function(e){
      if(e.button !== 0) return;
      var px = e.clientX - svg.getBoundingClientRect().left, k = 0;
      while(k + 1 < stops.length && X(shares[k + 1]) <= px) k++;
      e.preventDefault();
      if(k !== moveDlg.leg){ moveDlg.leg = k; moveDlg.point = 0; renderMoveDialog(); moveBodyEl.querySelector('.move-graph').focus({preventScroll: true}); return; } // another leg: choose it
      svg.focus({preventScroll: true});
      if(locked) return;
      moveDlg.busy = true; lastIdx = null;
      svg.setPointerCapture(e.pointerId);
      applyPointer(e);
      function move(ev){ applyPointer(ev); }
      function up(){
        svg.removeEventListener('pointermove', move); svg.removeEventListener('pointerup', up); svg.removeEventListener('pointercancel', up);
        moveDlg.busy = false;
        commit();
      }
      svg.addEventListener('pointermove', move);
      svg.addEventListener('pointerup', up);
      svg.addEventListener('pointercancel', up);
    });
    svg.addEventListener('keydown', function(e){
      if(e.key === 'ArrowLeft' || e.key === 'ArrowRight'){
        e.preventDefault();
        focusIdx = moveDlg.point = Math.max(0, Math.min(n - 1, focusIdx + (e.key === 'ArrowLeft' ? -1 : 1)));
        draw();
      }else if((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !locked){
        e.preventDefault();
        var c = shown().slice(), delta = (e.shiftKey ? 0.2 : 0.05) * (e.key === 'ArrowUp' ? 1 : -1);
        c[focusIdx] = Math.max(0, Math.min(1, Math.round((c[focusIdx] + delta) * 100) / 100));
        commit(c);
      }
    });

    // The Zwischenpositionen as boxes on the ruler: dragged (or ←/→) onto another bar line of this move —
    // not onto another one (betweenFits, js/marker.js); without bars anywhere between their neighbours.
    // A click chooses the leg out of it.
    var tip = el('span', 'move-tip', ruler);
    tip.hidden = true;
    function zpPlace(bIdx, x){ // the place nearest x: {t, share, label} or null
      if(bars.length){
        var best = null, times = syncTimes();
        bars.forEach(function(b, j){
          if(!j || !(b.t < span[1])) return;
          var d = Math.abs(barX(b.t) - x);
          if(best && d >= best.d) return;
          if(betweenFits({f: fIdx, b: bIdx}, b.t, times)) best = {d: d, t: b.t, share: (b.t - span[0]) / len, label: 'nach Takt ' + bars[j - 1].n};
        });
        return best;
      }
      var lo = shares[bIdx], hi = shares[bIdx + 2], s = Math.round(Math.min(hi - 0.01, Math.max(lo + 0.01, x / W)) * 200) / 200;
      return s > lo && s < hi ? {share: s, label: Math.round(s * 100) + ' %'} : null;
    }
    function zpApply(bIdx, to){
      if(Math.abs(to.share - shares[bIdx + 1]) < 1e-4) return;
      if(to.t !== undefined){ moveBetweenTo(fIdx, bIdx, to.t); return; } // js/marker.js — saves, poses it, redraws
      (f.betweens || []).forEach(function(x, k){ if(k !== bIdx && sanitizeBetweenAt(x.at) === null) x.at = sanitizeBetweenAt(shares[k + 1]); }); // the spread ones keep their place
      setBetweenAt(fIdx, bIdx, to.share);
    }
    (f.betweens || []).forEach(function(bw, bIdx){
      var box = el('button', 'move-zp', ruler, String(bIdx + 1)), x = X(shares[bIdx + 1]);
      var here = bars.length ? barLineLabel(span[0] + shares[bIdx + 1] * len) : '', m = /T\. (\d*)\|(\d*)/.exec(here);
      box.type = 'button';
      box.style.left = x + 'px';
      box.style.top = (BASE + STRIP / 2) + 'px'; // centred on the bar strip (css translate)
      box.disabled = locked;
      box.setAttribute('data-focus', 'zp' + bw.id);
      box.setAttribute('aria-label', 'Zwischenposition ' + (bIdx + 1) + (bw.name ? ' „' + bw.name + '“' : '') + ', ' + (m ? (m[1] ? 'nach Takt ' + m[1] : 'vor Takt ' + m[2]) : Math.round(shares[bIdx + 1] * 100) + ' % des Wegs') + ' — ziehen oder Pfeiltasten links/rechts verschieben sie');
      box.addEventListener('pointerdown', function(e){
        if(e.button !== 0) return;
        e.preventDefault();
        box.focus({preventScroll: true});
        box.setPointerCapture(e.pointerId);
        var x0 = e.clientX, moved = false, to = null;
        moveDlg.busy = true;
        function move(ev){
          if(!moved && Math.abs(ev.clientX - x0) < 3) return;
          moved = true;
          var p = zpPlace(bIdx, ev.clientX - svg.getBoundingClientRect().left);
          if(!p) return;
          to = p;
          box.classList.add('lift');
          box.style.left = tip.style.left = X(p.share) + 'px';
          tip.textContent = p.label;
          tip.hidden = false;
        }
        function up(ev){
          box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up);
          moveDlg.busy = false;
          if(!moved){ if(ev.type === 'pointerup'){ moveDlg.leg = bIdx + 1; refreshMoveDialog(); } return; }
          if(ev.type === 'pointerup' && to) zpApply(bIdx, to);
          refreshMoveDialog(); // also when nothing changed: back to its place
        }
        box.addEventListener('pointermove', move);
        box.addEventListener('pointerup', up);
        box.addEventListener('pointercancel', up);
      });
      box.addEventListener('keydown', function(e){
        if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        var dir = e.key === 'ArrowLeft' ? -1 : 1, to = null;
        if(bars.length){ // the next free bar line that way
          var cur = span[0] + shares[bIdx + 1] * len, times = syncTimes();
          var lines = bars.filter(function(b, j){ return j && b.t < span[1] && (dir > 0 ? b.t > cur + 1e-3 : b.t < cur - 1e-3); }).map(function(b){ return b.t; });
          if(dir < 0) lines.reverse();
          var t = lines.find(function(u){ return betweenFits({f: fIdx, b: bIdx}, u, times); });
          if(t !== undefined) to = {t: t, share: (t - span[0]) / len};
        }else to = zpPlace(bIdx, (shares[bIdx + 1] + dir * 0.02) * W);
        if(to) zpApply(bIdx, to);
      });
    });
    var ends = el('div', 'move-ends');
    el('span', null, ends, f.name);
    el('span', null, ends, next.name);

    var presets = el('div', 'move-presets');
    presets.setAttribute('role', 'group');
    presets.setAttribute('aria-label', 'Vorlage für dieses Wegstück');
    var presetBtns = SPEED_PRESETS.map(function(pr, i){
      var b = el('button', 'move-preset', presets), p = curvePath(pr.curve || STANDARD_SPEED_CURVE, 2, 34, 14, 10);
      b.type = 'button';
      b.disabled = locked;
      b.setAttribute('data-focus', 'preset' + i);
      b.innerHTML = '<svg width="38" height="16" viewBox="0 0 38 16" aria-hidden="true" focusable="false"><path class="mini-area" d="' + p.area + '"/><path class="mini-line" d="' + p.line + '"/></svg>';
      el('span', null, b, pr.label);
      if(pr.curve) b.classList.add('custom');
      b.addEventListener('click', function(){ commit(pr.curve ? pr.curve.slice() : null); });
      return b;
    });
    function syncPresets(){
      var s = legStop(), custom = !!sanitizeSpeedCurve(s && s.speedCurve), c = shown();
      presetBtns.forEach(function(b, i){
        var pc = SPEED_PRESETS[i].curve;
        b.setAttribute('aria-pressed', String(custom ? !!pc && pc.every(function(v, k){ return Math.abs(v - c[k]) < 0.005; }) : !pc));
      });
    }
    syncPresets();
    el('p', 'move-hint', null, locked ? 'Jemand anderes bearbeitet gerade dieses Bild – du kannst zusehen.' : 'Oben schnell, unten langsam: Die Punkte der Kurve lassen sich ziehen. Die Form zählt, nicht die Höhe – die Kurve wird auf Strecke und Dauer des Wegstücks skaliert.');

    el('h3', null, null, 'Drehungen');
    var turns = el('div', 'move-turns');
    if(!fillTurnOverview(turns, fIdx)) el('p', 'move-hint', turns, 'Keine. Wähle auf der Bühne ein Paar oder eine Person und setze unten „Paardrehung“, „Eigendrehung“ oder „Kreisbahn“ – sie gilt bis zur nächsten Station.');
  }

  // What playback shows `t` (share of the move's time) into the move out of Bild fIdx, split
  // couples and speed curve included, rounded like a hand-placed pose.
  function roundedPoseAt(fIdx, t){
    var seen = interpolateThroughBetweens(fIdx, fIdx + 1, t);
    var pos = {};
    Object.keys(seen).forEach(function(k){
      var p = seen[k];
      pos[k] = {x: Math.round(p.x*100)/100, y: Math.round(p.y*100)/100, rot: normAngle(Math.round(p.rot*10)/10)};
    });
    return pos;
  }

  // A new stop `into` splits the leg `leaving` starts (and `end` ended): a Drehung im Paar,
  // Eigendrehung or Kreisbahn set on it is shared out — `share` stays on `leaving`, the rest moves on
  // with `into` — so the move still turns as far in total; a drawn way is cut there, its points
  // before the cut stay, the rest move on (#2192).
  function splitLegTurns(leaving, into, share, end){
    var paths = sanitizePaths(leaving.paths);
    if(paths){
      var first = {}, rest = {};
      Object.keys(paths).forEach(function(k){
        var a = stopSpot(leaving.pos, k), b = stopSpot(end && end.pos, k), curve = a && b ? pathCurve(a, paths[k], b) : null;
        paths[k].forEach(function(p, i){
          var side = curve && curve.knots[i] >= share * curve.len[curve.len.length - 1] ? rest : first;
          (side[k] = side[k] || []).push(p);
        });
      });
      leaving.paths = sanitizePaths(first);
      if(!leaving.paths) delete leaving.paths;
      if(sanitizePaths(rest)) into.paths = sanitizePaths(rest);
    }
    ['coupleTurns', 'spins'].forEach(function(field){
      var set = sanitizeCoupleTurns(leaving[field]);
      if(!set) return;
      var first = {}, rest = {};
      Object.keys(set).forEach(function(k){
        first[k] = Math.round(set[k] * share * 10) / 10;
        rest[k] = Math.round((set[k] - first[k]) * 10) / 10;
      });
      if(sanitizeCoupleTurns(first)) leaving[field] = sanitizeCoupleTurns(first); else delete leaving[field];
      if(sanitizeCoupleTurns(rest)) into[field] = sanitizeCoupleTurns(rest);
    });
    var orbits = sanitizeOrbits(leaving.orbits);
    if(!orbits) return;
    var firstTurns = orbits.map(function(g){ return Math.round(g.turn * share * 10) / 10; });
    leaving.orbits = sanitizeOrbits(orbits.map(function(g, i){ return {ids: g.ids, turn: firstTurns[i], pivot: g.pivot}; }));
    into.orbits = sanitizeOrbits(orbits.map(function(g, i){ return {ids: g.ids.slice(), turn: g.turn - firstTurns[i], pivot: g.pivot}; }));
    if(!leaving.orbits) delete leaving.orbits;
    if(!into.orbits) delete into.orbits;
  }

  // New Zwischenposition's starting pose: a plain copy of the selected Bild (or Zwischenposition),
  // like a freshly duplicated Bild — not the half-way pose of the move. Timed to `at` (a share of the
  // move, e.g. a bar line: #2183) or, paused in this move, to that moment (#2031); otherwise after the
  // last one so far, untimed, so spread like the others (see betweenAnchors).
  function addBetween(fIdx, at){
    var f = state.formations[fIdx];
    var next = state.formations[fIdx + 1];
    if(!f || !next) return;
    if(!Array.isArray(f.betweens)) f.betweens = [];
    var paused = pausedMidMove(); // js/playback.js
    var before = betweenAnchors(fIdx, fIdx + 1);
    var between = {id: uid('bw'), name: '', pos: {}};
    var idx, target;
    if(at === undefined && paused && paused.fromIdx === fIdx) at = paused.t;
    if(at !== undefined){
      between.at = sanitizeBetweenAt(at);
      idx = betweenTimes(fIdx).filter(function(bt){ return bt < at; }).length;
      target = moveEase(fIdx, fIdx + 1, at);
    }else{
      idx = f.betweens.length;
      f.betweens.push({pos: {}});
      target = betweenAnchors(fIdx, fIdx + 1)[idx + 1];
      f.betweens.pop();
      var lo = 0, hi = 1;
      for(var i = 0; i < 40; i++){
        var mid = (lo + hi) / 2;
        if(moveEase(fIdx, fIdx + 1, mid) < target) lo = mid; else hi = mid;
      }
      at = (lo + hi) / 2;
    }
    var src = currentFormation().pos;
    Object.keys(src).forEach(function(k){ between.pos[k] = {x: src[k].x, y: src[k].y, rot: src[k].rot || 0}; });
    var legStart = before[idx], legEnd = before[idx + 1];
    splitLegTurns(idx ? f.betweens[idx - 1] : f, between, legEnd > legStart ? Math.min(1, Math.max(0, (target - legStart) / (legEnd - legStart))) : 0.5, f.betweens[idx] || next);
    f.betweens.splice(idx, 0, between);
    saveState();
    renderFilmstrip();
    enterBetweenEdit(fIdx, idx);
  }

  function removeBetween(fIdx, bIdx){
    var f = state.formations[fIdx];
    if(!f || !Array.isArray(f.betweens)) return;
    f.betweens.splice(bIdx, 1);
    if(editingBetween && editingBetween.fIdx === fIdx){
      if(editingBetween.bIdx === bIdx){ exitBetweenEdit(); return; }
      if(editingBetween.bIdx > bIdx) editingBetween.bIdx -= 1;
    }
    saveState();
    renderFilmstrip();
  }

  // Within its own move it takes the new place but the times stay where they were (the 2nd
  // Zwischenposition stays at the 2nd one's time); into another move it goes untimed, spread like
  // the others there.
  function moveBetween(fromF, fromB, toF, toB){
    var src = (state.formations[fromF] || {}).betweens, dst = state.formations[toF];
    var b = src && src[fromB];
    if(!b || !dst || toF >= state.formations.length - 1 || (fromF === toF && fromB === toB)){ renderFilmstrip(); return; }
    var edited = editingBetween ? (state.formations[editingBetween.fIdx].betweens || [])[editingBetween.bIdx] : null;
    var ats = src.map(function(x){ return x.at; });
    src.splice(fromB, 1);
    if(fromF === toF){
      src.splice(toB, 0, b);
      src.forEach(function(x, i){ if(ats[i] === undefined) delete x.at; else x.at = ats[i]; });
    }else{
      delete b.at;
      if(!Array.isArray(dst.betweens)) dst.betweens = [];
      dst.betweens.splice(toB, 0, b);
    }
    if(edited){
      var fIdx = state.formations.findIndex(function(f){ return (f.betweens || []).indexOf(edited) >= 0; });
      enterBetweenEdit(fIdx, state.formations[fIdx].betweens.indexOf(edited)); // saves and re-renders
      return;
    }
    saveState();
    renderFilmstrip();
  }

  function enterBetweenEdit(fIdx, bIdx){
    pausePlayback();
    // Also adopts fIdx as the active Bild — otherwise clicking a between chip on a connector
    // elsewhere in the filmstrip would pose that Zwischenposition while onion-skin, the "NN / NN"
    // counter and the gold active-card highlight all kept pointing at some unrelated Bild.
    state.activeIndex = fIdx;
    editingBetween = {fIdx: fIdx, bIdx: bIdx};
    renderFilmstrip(); // refreshes the chips' .active state (and the active-card highlight)
    positionMarkers(currentFormation().pos);
    refreshRosterCoords();
    updatePlaybarInfo();
    resetLayoutGhost();
    saveState();
  }

  function exitBetweenEdit(){
    if(!editingBetween) return;
    editingBetween = null;
    renderFilmstrip();
    positionMarkers(currentFormation().pos);
    refreshRosterCoords();
    updatePlaybarInfo();
    resetLayoutGhost();
  }

  // Also used by the Marker dialog (js/marker.js): a time in the song when both Bilder around the
  // move have a time marker, otherwise a share of the move in %.
  function betweenTimeSpan(fIdx){
    var t0 = formationTime(state.formations[fIdx]), t1 = formationTime(state.formations[fIdx + 1]);
    return t0 !== null && t1 !== null && t1 > t0 ? {t0: t0, t1: t1} : null;
  }
  function formatBetweenAt(fIdx, at){
    var span = betweenTimeSpan(fIdx);
    if(span) return formatTime(span.t0 + (span.t1 - span.t0) * at, 2);
    return roundNum(Math.round(at * 1000) / 10) + ' %';
  }
  // Also used by the Marker dialog (js/marker.js, #2068).
  function setBetweenAt(fIdx, bIdx, at){
    var list = state.formations[fIdx].betweens || [], between = list[bIdx];
    if(!between) return;
    if(at === null) delete between.at;
    else {
      // Stays between the nearest timed Zwischenpositionen before and after it.
      var lo = 0, hi = 1;
      for(var i = bIdx - 1; i >= 0; i--){ var a = sanitizeBetweenAt(list[i].at); if(a !== null){ lo = a; break; } }
      for(var j = bIdx + 1; j < list.length; j++){ var b = sanitizeBetweenAt(list[j].at); if(b !== null){ hi = b; break; } }
      between.at = sanitizeBetweenAt(Math.min(hi - 0.001, Math.max(lo + 0.001, at)));
      if(between.at === null) delete between.at;
    }
    saveState();
    renderFilmstrip(); // its place between the bars (#2183)
    updatePlaybarInfo();
  }
  // Notiz (#2055) on what the stage shows — the Zwischenposition being edited, else the Bild — opened
  // from the toolbar button, which is marked while there is one. Goes into the Schritte-PDF.
  var noteBtn = document.getElementById('noteBtn');
  var notePopoverEl = null;
  function noteStop(){
    if(editingBetween) return (state.formations[editingBetween.fIdx].betweens || [])[editingBetween.bIdx] || null;
    return state.formations[state.activeIndex] || null;
  }
  function updateNoteBtn(){
    var note = (noteStop() || {}).note;
    noteBtn.classList.toggle('active', !!note);
    noteBtn.title = note || 'Notiz zu diesem Bild – erscheint auf Wunsch in der Schritte-PDF';
  }
  function closeNotePopover(){
    if(notePopoverEl){ notePopoverEl.remove(); notePopoverEl = null; }
  }
  // Keeps the textarea focused, so a click on the button while it's open closes it instead of
  // closing (blur) and reopening.
  noteBtn.addEventListener('mousedown', function(e){ if(notePopoverEl) e.preventDefault(); });
  noteBtn.addEventListener('click', function(){
    if(notePopoverEl){ notePopoverEl.querySelector('textarea').blur(); return; }
    var stop = noteStop();
    if(!stop) return;
    var pop = document.createElement('div');
    pop.className = 'between-rename-popover note-popover';
    var area = document.createElement('textarea');
    area.className = 'note-input';
    area.maxLength = NOTE_MAX;
    area.rows = 4;
    area.value = stop.note || '';
    area.placeholder = 'Notiz zu „' + currentFormation().name + '“';
    area.setAttribute('aria-label', area.placeholder);
    area.readOnly = !!state.shareReadOnly || (typeof isBildLocked === 'function' && isBildLocked());
    pop.appendChild(area);
    document.body.appendChild(pop);
    notePopoverEl = pop;
    var rect = noteBtn.getBoundingClientRect(), w = pop.getBoundingClientRect().width;
    pop.style.left = Math.min(Math.max(rect.left + rect.width / 2, w / 2 + 8), window.innerWidth - w / 2 - 8) + 'px';
    pop.style.top = (rect.bottom + 8) + 'px';
    area.focus();
    area.addEventListener('input', function(){
      if(area.value.trim()) stop.note = area.value; else delete stop.note;
      saveState();
      updateNoteBtn();
    });
    area.addEventListener('keydown', function(e){
      if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); area.blur(); }
    });
    area.addEventListener('blur', closeNotePopover);
  });

  // Right-click a between chip to rename it — a floating popover rather
  // than swapping the tiny 22px chip itself into a text field, which has no room for typing. Follows
  // this app's existing "commit as you type" convention (pair/dancer/Bild names all save on every
  // 'input' event, not on blur/Enter) — blur just closes the popover and refreshes the chip's
  // tooltip/banner text with whatever's already been saved.
  var betweenRenamePopoverEl = null;
  function closeBetweenRenamePopover(){
    if(betweenRenamePopoverEl){ betweenRenamePopoverEl.remove(); betweenRenamePopoverEl = null; }
  }
  function openBetweenRenamePopover(anchorEl, fIdx, bIdx, below){
    var f = state.formations[fIdx];
    var between = f && f.betweens && f.betweens[bIdx];
    if(!between) return;
    openRenamePopover(anchorEl, below, {
      value: between.name || '', max: 40, placeholder: 'Zwischenposition ' + (bIdx + 1), label: 'Name der Zwischenposition ' + (bIdx + 1),
      set: function(v){ between.name = v; },
      done: function(){
        if(editingBetween) updatePlaybarInfo(); // the playbar's Bild-name readout also carries a between's own name
      }
    });
  }
  // o: {value, max, placeholder, label, set(value) while typing, done() once closed}
  function openRenamePopover(anchorEl, below, o){
    closeBetweenRenamePopover();
    var rect = anchorEl.getBoundingClientRect();
    var pop = document.createElement('div');
    pop.className = 'between-rename-popover';

    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'between-rename-input';
    input.maxLength = o.max;
    input.placeholder = o.placeholder;
    input.value = o.value;
    input.setAttribute('aria-label', o.label);

    pop.appendChild(input);
    document.body.appendChild(pop);
    betweenRenamePopoverEl = pop;

    // Chips sit low in the filmstrip row, at roughly the same height as the Bild name fields either
    // side of them — anchoring the popover *below* the chip (like a normal dropdown) landed it right
    // on top of "Startlinie"/"Kreis" etc. Above the chip is clear space instead (the card previews
    // end well before the chip's own height), so open upward; only measurable once it's in the DOM.
    // The horizontal centering is also clamped so it can't run off either edge of the viewport for a
    // chip near the start/end of a scrolled filmstrip.
    var popRect = pop.getBoundingClientRect();
    var left = rect.left + rect.width / 2;
    left = Math.min(Math.max(left, popRect.width / 2 + 8), window.innerWidth - popRect.width / 2 - 8);
    pop.style.left = left + 'px';
    // The banner's pencil (below = true) sits right under the top bar — open downward there.
    var top = rect.top - popRect.height - 14;
    if(below || top < 8) top = rect.bottom + 8;
    pop.style.top = top + 'px';

    input.focus();
    input.select();

    input.addEventListener('input', function(){
      o.set(input.value);
      saveState();
    });
    input.addEventListener('keydown', function(e){
      if(e.key === 'Enter' || e.key === 'Escape'){ e.preventDefault(); input.blur(); }
    });
    input.addEventListener('blur', function(){
      renderFilmstrip();
      if(o.done) o.done();
      closeBetweenRenamePopover();
    });
  }

  function renderFilmstrip(){
    // Keep the list where it was: clearing the track would otherwise jump it back to Bild 1.
    var keepTop = filmTrackEl.scrollTop, keepLeft = filmTrackEl.scrollLeft;
    var spans = filmBarSpans();
    // A new Bild waiting for its place goes onto a bar with the song in sync (#2269); without a song
    // or beat grid there are no bars to pick, so a slot between two Bilder as before (#2259).
    filmPickBars = !!(pendingBild && spans && isSyncActive() && songDurationSec()); // js/stage.js, js/playback.js
    var intro = spans && buildFilmBarsEdge(spans[0], 'vor dem ersten Bild', 0);
    filmBarsShown = filmBarsKey(spans);
    filmTrackEl.innerHTML = '';
    if(intro) filmTrackEl.appendChild(intro);
    var slotDef = pendingBild && !filmPickBars ? state.formations.findIndex(function(g){ return g.id === pendingBild.afterId; }) + 1 || state.formations.length : -1;
    state.formations.forEach(function(f, idx){
      var card = document.createElement('div');
      card.className = 'film-card' + (idx === state.activeIndex && !editingBetween ? ' active' : ''); // while posing a Zwischenposition only its chip is marked (#2078)
      card.dataset.id = f.id;

      // Setting a Bild's own category text marks it as the START of a new named section (e.g.
      // "1. Langsamer Walzer") that visually continues through however many following Bilder are
      // left blank — not a per-card tag every Bild needs, just where each section begins. The
      // running number is recomputed by renumberFilmCategories() (a lightweight pass over just
      // the number badges, never rebuilding the inputs) so typing isn't interrupted by losing
      // focus mid-edit.
      var categoryWrap = document.createElement('div');
      categoryWrap.className = 'film-category';
      var categoryNumEl = document.createElement('span');
      categoryNumEl.className = 'film-category-num';
      var categoryInput = document.createElement('input');
      categoryInput.type = 'text';
      categoryInput.className = 'film-category-input';
      categoryInput.placeholder = '+ Abschnitt';
      categoryInput.maxLength = 40;
      categoryInput.spellcheck = false;
      categoryInput.value = f.category || '';
      categoryInput.setAttribute('aria-label', 'Abschnitt ab Bild "' + f.name + '" (leer = gehört noch zum vorherigen Abschnitt)');
      categoryInput.addEventListener('input', function(){
        f.category = categoryInput.value;
        categoryWrap.classList.toggle('has-category', !!f.category);
        saveState();
        renumberFilmCategories();
      });
      categoryWrap.classList.toggle('has-category', !!f.category);
      categoryWrap.appendChild(categoryNumEl);
      categoryWrap.appendChild(categoryInput);

      var indexEl = document.createElement('span');
      indexEl.className = 'film-index';
      indexEl.textContent = String(idx+1).padStart(2,'0');
      categoryWrap.insertBefore(indexEl, categoryWrap.firstChild);
      var markEl = document.createElement('span');
      markEl.className = 'film-mark'; // its place in the song, filled by updateFilmMarks()
      categoryWrap.appendChild(markEl);

      var preview = document.createElement('div');
      preview.className = 'film-preview';
      preview.style.aspectRatio = stageAspect();
      state.dancers.forEach(function(d){
        [d.id, followKey(d.id)].forEach(function(k){
          var pos = f.pos[k];
          if(!pos) return;
          var dot = document.createElement('span');
          dot.className = k === d.id ? (f.pos[followKey(d.id)] ? 'film-dot film-dot-split' : 'film-dot') : 'film-dot film-dot-split film-dot-follow';
          dot.style.left = gridToPercentX(pos.x) + '%';
          dot.style.top = gridToPercentY(pos.y) + '%';
          dot.style.background = d.color;
          dot.dataset.dancer = k;
          preview.appendChild(dot);
        });
      });
      preview.addEventListener('click', function(){ selectFormation(idx); });

      var nameInput = document.createElement('textarea');
      nameInput.className = 'fname';
      nameInput.rows = 1;
      nameInput.spellcheck = false;
      nameInput.value = f.name;
      nameInput.setAttribute('aria-label', 'Name des Bildes (mehrere Zeilen möglich, z. B. für mehrere Figuren)');
      nameInput.addEventListener('input', function(){ f.name = nameInput.value; autosizeFnameInput(nameInput); saveState(); if(idx===state.activeIndex) activeNameEl.textContent = f.name; });
      nameInput.addEventListener('blur', function(){ if(!nameInput.value.trim()){ nameInput.value = f.name = 'Bild ' + (idx+1); autosizeFnameInput(nameInput); saveState(); } });

      // On the desktop rail (#2272) the Bild is a numbered dot on its bar line, what is dragged (railPress);
      // everything else to do with it sits in its „…“ menu.
      var dot = document.createElement('span');
      dot.className = 'film-rail-dot';
      dot.textContent = idx + 1;
      dot.title = 'Ziehen setzt den Zeitpunkt im Lied';
      var more = document.createElement('button');
      more.type = 'button';
      more.className = 'film-more';
      more.setAttribute('aria-label', 'Bild „' + f.name + '“: Menü');
      more.setAttribute('aria-haspopup', 'menu');
      more.setAttribute('aria-expanded', 'false');
      more.appendChild(svgIcon('more', 16));
      more.addEventListener('click', function(){ openBildMenu(more, idx); });

      card.appendChild(categoryWrap);
      card.appendChild(dot);
      card.appendChild(preview);
      card.appendChild(nameInput);
      card.appendChild(more);

      // Before the card, so each card keeps its move right after it; with bars only where a move has none.
      if(pendingBild && (!filmPickBars || idx && !barsBetween(spans[idx][0], spans[idx][1]).length)) filmTrackEl.appendChild(buildBildSlot(idx, slotDef)); // js/beats.js
      filmTrackEl.appendChild(card);
      autosizeFnameInput(nameInput);
      // Zwischenpositionen (see enterBetweenEdit() below) live in the gap after this Bild, so the
      // connector only makes sense while there's a next Bild to move to — never after the last one.
      if(idx < state.formations.length - 1) filmTrackEl.appendChild(buildBetweenConnector(f, idx, spans && spans[idx + 1]));
      else{ var outro = spans && buildFilmBarsEdge(spans[idx + 1], 'nach dem letzten Bild', idx + 1); if(outro) filmTrackEl.appendChild(outro); }
    });

    var addWrap = document.createElement('div');
    addWrap.className = 'film-add-wrap';

    var addCard = document.createElement('button');
    addCard.className = 'film-add';
    addCard.type = 'button';
    setIconLabel(addCard, 'plus', 14, 'Neues Bild');
    addCard.setAttribute('aria-haspopup', 'dialog');
    addCard.addEventListener('click', openAddBildModal);

    addWrap.appendChild(addCard);
    if(!pendingBild) filmTrackEl.appendChild(addWrap);
    else if(!filmPickBars) filmTrackEl.appendChild(buildBildSlot(state.formations.length, slotDef));
    else{ // the bar under the playhead, or the next one a Bild can go
      var places = filmTrackEl.querySelectorAll('.film-slot');
      var def = Array.prototype.find.call(places, function(s){ return +s.dataset.end > pendingBild.at; }) || places[places.length - 1];
      if(def) def.classList.add('is-default');
    }
    filmPickEl.hidden = !pendingBild;
    filmPickEl.firstElementChild.textContent = filmPickBars ? 'Takt für das neue Bild wählen' : 'Stelle für das neue Bild wählen';
    renumberFilmCategories();
    // Reordering/adding/deleting Bilder can leave the song time markers out of Bild order — keep the
    // toolbar Marker button's warning dot in sync (js/marker.js, loaded after this file).
    if(typeof updateMarkerWarnings === 'function') updateMarkerWarnings();
    if(typeof updateBildLocks === 'function') updateBildLocks(true); // lock badges of shared Bilder (js/share.js)
    updateClashBadges(); // too-close warnings per move (js/stage.js) — now, cached, so rows don't grow after the scroll is restored (#2084)
    renderSectionHeads(); // before the scroll is restored: they take room
    filmTrackEl.scrollTop = keepTop; filmTrackEl.scrollLeft = keepLeft;
    refreshMoveDialog(); // an undo or a remote change while the Übergang is open
  }

  // A heading per Abschnitt above its first Bild (a Bild with an Abschnitt starts one, renumberFilmCategories):
  // its number and name and how many bars it has (shown on the phone); sticky, so it names the dance while
  // its bars pass. The card itself carries the Abschnitt for screen readers.
  function renderSectionHeads(){
    Array.prototype.forEach.call(filmTrackEl.querySelectorAll('.ablauf-sec'), function(h){ h.remove(); });
    var heads = [];
    Array.prototype.forEach.call(filmTrackEl.children, function(el){
      if(el.classList.contains('film-card') && el.querySelector('.film-category.has-category')) heads.push({card: el, bars: 0});
      else if(heads.length && el.classList.contains('film-connector')) heads[heads.length - 1].bars += el.querySelectorAll('.film-bar').length; // not the bars after the last Bild
    });
    heads.forEach(function(x){
      var h = document.createElement('div'), num = x.card.querySelector('.film-category-num'), name = x.card.querySelector('.film-category-input');
      h.className = 'ablauf-sec';
      h.setAttribute('aria-hidden', 'true');
      h.textContent = ((num && !num.hidden ? num.textContent.trim() + ' ' : '') + name.value.trim()).trim();
      if(x.bars) h.appendChild(document.createElement('span')).textContent = x.bars + (x.bars === 1 ? ' Takt' : ' Takte');
      filmTrackEl.insertBefore(h, x.card);
    });
  }

  // Each Bild's mark beside its name: the bar line („T. 8|9“) or else the time; nothing without a mark.
  // The bars between the Bilder (#2183): the list is built again when they moved, else only their
  // Figuren are refreshed (not the one being typed in).
  function updateFilmMarks(){
    if(filmBarsKey(filmBarSpans()) !== filmBarsShown) renderFilmstrip();
    else Array.prototype.forEach.call(filmTrackEl.querySelectorAll('.film-bar-fig'), function(inp){
      var b = inp === document.activeElement ? null : barOf(+inp.dataset.t), ph = inp.nextElementSibling;
      if(b && inp.value !== b.f) inp.value = b.f;
      if(b && ph && ph.textContent !== (b.p || '')) ph.textContent = b.p || '';
    });
    Array.prototype.forEach.call(filmTrackEl.querySelectorAll('.film-card'), function(card, i){
      var f = state.formations[i], t = f ? formationTime(f) : null, el = card.querySelector('.film-mark'), bar = t === null ? '' : barLineLabel(t); // js/beats.js
      if(!el) return;
      el.textContent = bar ? bar.slice(3) : t === null ? '' : formatTime(t); // js/marker.js; the rail's column has no room for „T. “ (#2272), css adds it elsewhere
      el.classList.toggle('bar', !!bar);
    });
    renumberFilmCategories(); // with music a moved mark or section can move an Abschnitt (#2274)
    renderSectionHeads();
  }

  // Recomputes each section-start badge's running number without touching the
  // .film-category-input elements themselves — called after a full renderFilmstrip() and also
  // directly from a category input's own 'input' handler, so retyping a section name never loses
  // focus/cursor position the way a full re-render would.
  //
  // The number is per distinct section name, not a flat running count: typing "Langsamer Walzer"
  // gets "1." the first time it starts a section; a "Tango" section elsewhere in the sequence gets
  // its own "1."; a later section again named "Langsamer Walzer" automatically becomes "2." — so
  // the user only ever types the dance name itself ("Langsamer Walzer"), never a number.
  //
  // Consecutive Bilder sharing the same name (nothing of a different name between them) still
  // count as one run of the same dance and get the same number — a bump only happens the moment
  // the name actually changes to something else, not just because the field was typed again
  // instead of left blank.
  function renumberFilmCategories(){
    var wraps = filmTrackEl.querySelectorAll('.film-category');
    if(state.music){
      // With music the Abschnitte are the Musik page's sections, named there (#2274): here they're
      // only shown, on the Bild each starts with (bildAbschnitte() in js/beats.js).
      var starts = {};
      bildAbschnitte().forEach(function(a){ starts[a.idx] = a; });
      wraps.forEach(function(wrap, i){
        var a = starts[i], numEl = wrap.querySelector('.film-category-num'), input = wrap.querySelector('.film-category-input');
        numEl.hidden = !a;
        numEl.textContent = a ? a.label.slice(0, a.label.indexOf('.') + 1) : '';
        input.value = a ? a.name : '';
        input.readOnly = true;
        input.tabIndex = -1;
        input.placeholder = '';
        input.title = 'Abschnitte und ihre Namen legst du auf der Musik-Seite fest.';
        input.setAttribute('aria-label', a ? 'Abschnitt ' + a.label : 'Gehört zum Abschnitt davor');
        wrap.classList.toggle('has-category', !!a);
      });
      return;
    }
    var counts = {}; // normalized section name -> how many separate runs of that name seen so far
    var prevKey = null; // the previous Bild's own effective (non-blank) category, normalized
    wraps.forEach(function(wrap, i){
      var f = state.formations[i];
      var numEl = wrap.querySelector('.film-category-num'), input = wrap.querySelector('.film-category-input');
      if(input.readOnly && f){ // the music was just removed: back to the Bild's own, editable name
        input.readOnly = false;
        input.removeAttribute('tabindex');
        input.placeholder = '+ Abschnitt';
        input.title = '';
        input.value = f.category || '';
        input.setAttribute('aria-label', 'Abschnitt ab Bild "' + f.name + '" (leer = gehört noch zum vorherigen Abschnitt)');
        wrap.classList.toggle('has-category', !!f.category);
      }
      var text = f && f.category ? f.category.trim() : '';
      if(text){
        var key = text.toLowerCase();
        if(key !== prevKey) counts[key] = (counts[key] || 0) + 1;
        numEl.textContent = counts[key] + '.';
        numEl.hidden = false;
        prevKey = key;
      }else{
        numEl.hidden = true;
        // blank continues whatever the previous Bild's name was — prevKey stays as-is
      }
    });
  }

  function updateMiniDots(formationIndex){
    var f = state.formations[formationIndex];
    var card = filmTrackEl.querySelector('.film-card[data-id="' + f.id + '"]');
    if(!card) return;
    card.querySelectorAll('.film-dot').forEach(function(dot){
      var pos = f.pos[dot.dataset.dancer];
      if(!pos) return;
      dot.style.left = gridToPercentX(pos.x) + '%';
      dot.style.top = gridToPercentY(pos.y) + '%';
    });
  }

  // Where a new Bild goes — slot: the index it gets, picked in the Bilder list (#2259); at: the song
  // time of the bar picked there (#2269), where the move it falls in splits. Otherwise between two
  // Bilder as a standstill at the start of the move out of the one before, so the move's
  // Zwischenpositionen and Drehungen go on with the new Bild (gapSplit); paused in the middle of that
  // very move (pausedMidMove, js/playback.js) right at that spot instead (#2031). Split at a spot, the
  // Zwischenpositionen of the move after it, and the rest of a Drehung on the leg it splits, move on
  // with the new Bild. With a song in sync it gets its place in the song as its time marker, and the
  // two Bilder around it keep theirs, so nothing else in the song shifts. Before the first or after
  // the last Bild it just goes there: at its bar, or unmarked, so it starts or ends the song
  // (syncTimes, js/stage.js).
  function placeNewBild(f, paused, slot, at){
    var n = state.formations.length, i = slot - 1, inner = slot > 0 && slot < n;
    if(at !== undefined) paused = inner ? gapSplit(slot, at) : null;
    else if(!paused || paused.fromIdx !== i) paused = inner ? gapSplit(slot) : null;
    if(paused){
      var t = paused.t, prev = state.formations[i], next = state.formations[slot];
      var anchors = betweenAnchors(i, slot), times = betweenTimes(i), keep = [], moved = [];
      (prev.betweens || []).forEach(function(b, k){
        var own = sanitizeBetweenAt(b.at) !== null || paused.sync && t > 0; // split at a spot in the song: each keeps its time there, spread ones too
        if(times[k] < t){ if(own) b.at = sanitizeBetweenAt(times[k] / t); keep.push(b); }
        else{ if(own) b.at = sanitizeBetweenAt((times[k] - t) / (1 - t)); moved.push(b); }
        if(b.at === null) delete b.at;
      });
      var legStart = anchors[keep.length], legEnd = anchors[keep.length + 1], target = moveEase(i, slot, t);
      splitLegTurns(keep.length ? keep[keep.length - 1] : prev, f, legEnd > legStart ? Math.min(1, Math.max(0, (target - legStart) / (legEnd - legStart))) : 0.5, moved[0] || next);
      prev.betweens = keep;
      f.betweens = moved;
      if(paused.sync){
        var songTimes = syncTimes(), mark = bildSnap(paused.songTime);
        if(i > 0 && formationTime(prev) === null) prev.time = snapTime(songTimes[i]);
        if(slot < n - 1 && formationTime(next) === null) next.time = snapTime(songTimes[slot]);
        f.time = snapTime(mark > songTimes[i] && mark < songTimes[slot] ? mark : paused.songTime); // never onto or past a neighbour's mark
      }
    }else if(at !== undefined) f.time = snapTime(at);
    // Default names follow the position: the new one is "Bild slot+1", the untouched "Bild N" after it move up one
    state.formations.forEach(function(g, k){ if(k >= slot && g.name === 'Bild ' + (k + 1)) g.name = 'Bild ' + (k + 2); });
    f.name = 'Bild ' + (slot + 1);
    state.formations.splice(slot, 0, f);
    state.activeIndex = slot;
  }
  // The new Bild in the gap before Bild `slot`: at the start of the move into it; with the song in
  // sync its mark goes halfway through the move's stretch of song, on the nearest bar line or else
  // beat, as long as that still lies between the two. at: a picked bar's time, where the move splits.
  function gapSplit(slot, at){
    var times = isSyncActive() ? syncTimes() : [], lo = times[slot - 1], hi = times[slot];
    if(!(hi > lo)) return {fromIdx: slot - 1, t: 0}; // no song in sync, the length not known yet, or no room
    if(at !== undefined) return {fromIdx: slot - 1, t: (at - lo) / (hi - lo), sync: true, songTime: at};
    var mid = (lo + hi) / 2, at = [bildSnap(mid), beatSnap(mid)].filter(function(u){ return u > lo && u < hi; })[0]; // js/beats.js
    return {fromIdx: slot - 1, t: 0, sync: true, songTime: at === undefined ? mid : at};
  }

  function addFormation(){
    editingBetween = null;
    var paused = pausedMidMove(); // js/playback.js
    var src = currentFormation(), srcPos = paused ? roundedPoseAt(paused.fromIdx, paused.t) : src.pos;
    var copy = {};
    Object.keys(srcPos).forEach(function(k){ copy[k] = {x:srcPos[k].x, y:srcPos[k].y, rot:srcPos[k].rot||0}; });
    // startPos freezes the position this new Bild starts from (identical to `copy` right now, but
    // kept as an independent object — see snapshotPos — so later dragging dancers within this new
    // Bild, or editing the Bild before it, never changes what this Bild remembers as its own start).
    var f = { id: uid('f'), name: 'Bild ' + (state.formations.length+1), pos: copy, showAxes: src.showAxes !== false, localAxes: copyLocalAxes(src), category: '', startPos: snapshotPos(srcPos), splitPairs: [] };
    pickBildSlot(f, paused);
  }

  function deleteFormation(id){
    if(state.formations.length <= 1) return;
    if(typeof shareLacks === 'function' && shareLacks('delete')) return; // #2104: the edit link may not drop Bilder
    var idx = state.formations.findIndex(function(f){ return f.id === id; });
    if(idx < 0) return;
    editingBetween = null; // deleting a Bild can shift every fIdx after it — simplest to just drop out
    var wasActive = idx === state.activeIndex;
    state.formations.splice(idx, 1);
    if(state.activeIndex >= state.formations.length) state.activeIndex = state.formations.length - 1;
    else if(idx < state.activeIndex) state.activeIndex -= 1;
    saveState();
    renderFilmstrip();
    if(wasActive){ positionMarkers(currentFormation().pos); refreshRosterCoords(); resetLayoutGhost(); }
    else renderOnionSkin(); // the active Bild's neighbours may have changed
    updatePlaybarInfo();
    updatePlayButton();
  }

  // Scrolls the Bilder list to Bild idx's card — with bIdx to its Zwischenposition bIdx — gliding, only
  // if it isn't in view yet; the phone's Ablauf follows the playhead itself (js/phone.js).
  function revealFilmCard(idx, bIdx){
    var el = bIdx === undefined ? filmTrackEl.querySelectorAll('.film-card')[idx] : filmTrackEl.querySelector('.film-between-chip[data-f="' + idx + '"][data-b="' + bIdx + '"]'); // the one between the bars comes first
    if(el && !phoneMq.matches) el.scrollIntoView({block: 'nearest', behavior: 'smooth'});
  }

  function selectFormation(idx){
    pausePlayback();
    editingBetween = null;
    state.activeIndex = idx;
    saveState();
    renderFilmstrip();
    positionMarkers(currentFormation().pos);
    refreshRosterCoords();
    updatePlaybarInfo();
    resetLayoutGhost();
  }

  /* ---------- dragging along the rail (#2272) ----------
     A Bild (its dot, with the mouse its whole row) or a Zwischenposition (its diamond, with the mouse its
     row) is dragged along the list onto a bar line: the upper half of a bar means its start, the lower
     half its end; a blue line with „nach Takt 6“ shows where. A Bild stays between the marked Bilder
     around it (bildMarkFits, js/marker.js); a Zwischenposition may go into another move, not onto another
     one (betweenFits, #2265). Without any bars a Bild is dragged onto another Bild's row to reorder, a
     Zwischenposition between others or into another move. Dropped on the dock's timeline either lands at
     that spot in the song (moveBildTo, moveBetweenTo). Folded bars open when held over a moment; near the
     list's ends it scrolls that way. Pointer events, so touch works too: there only the dot and the
     diamond grab (they don't scroll the list), everywhere else the finger still scrolls. A press that
     doesn't move 4px stays a click. One Rückgängig step per drop. */
  filmTrackEl.addEventListener('pointerdown', function(e){
    var t = e.target;
    if(e.button !== 0 || pendingBild || t.closest('input, textarea, summary, .film-more, .film-move-open, .film-between-chip-remove, .film-between-turn, .film-between-clash, .film-bar-add, .film-slot')) return;
    var row = t.closest('.film-bar-between, .film-card');
    if(!row || (e.pointerType !== 'mouse' && !t.closest('.film-rail-dot, .film-between-chip'))) return; // touch scrolls the list everywhere else
    var what = row.classList.contains('film-card') ? {idx: Array.prototype.indexOf.call(filmTrackEl.querySelectorAll('.film-card'), row)} : {f: +row.dataset.f, b: +row.dataset.b};
    if(!bildMarkMovable(what.f === undefined ? what.idx : what.f)) return; // js/marker.js
    what.row = row;
    railPress(e, what);
  });
  function railPress(e, what){
    var id = e.pointerId, x0 = e.clientX, y0 = e.clientY, on = false, drop = null, ghost = null;
    function move(ev){
      if(ev.pointerId !== id) return;
      if(!on){
        if(Math.abs(ev.clientX - x0) < 4 && Math.abs(ev.clientY - y0) < 4) return;
        on = true;
        closeBildMenu();
        document.body.classList.add('rail-dragging');
        what.row.classList.add('dragging');
        if(window.getSelection) getSelection().removeAllRanges(); // the mouse press began selecting text
        ghost = document.body.appendChild(document.createElement('div'));
        ghost.className = 'rail-ghost' + (what.f === undefined ? '' : ' between');
        var name = what.f === undefined ? state.formations[what.idx].name : state.formations[what.f].betweens[what.b].name || 'Zwischenposition ' + (what.b + 1);
        ghost.appendChild(document.createElement('i')).textContent = what.f === undefined ? what.idx + 1 : '';
        ghost.appendChild(document.createElement('span')).textContent = name;
      }
      ev.preventDefault();
      ghost.style.transform = 'translate(' + (ev.clientX + 14) + 'px,' + (ev.clientY - 12) + 'px)';
      drop = railDropAt(ev.clientX, ev.clientY, what);
      showRailDrop(drop);
      railEdges(ev.clientX, ev.clientY);
    }
    function end(ev){
      if(ev.pointerId !== id) return;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', end);
      document.removeEventListener('pointercancel', end);
      if(!on) return;
      document.body.classList.remove('rail-dragging');
      what.row.classList.remove('dragging');
      ghost.remove();
      showRailDrop(null);
      dragScroll = 0; dragHover = null;
      window.addEventListener('click', swallowClick, true); // the release is no click on the row
      setTimeout(function(){ window.removeEventListener('click', swallowClick, true); }, 0);
      if(ev.type === 'pointerup' && drop) applyRailDrop(drop, what);
    }
    document.addEventListener('pointermove', move, {passive: false});
    document.addEventListener('pointerup', end);
    document.addEventListener('pointercancel', end);
  }
  function swallowClick(e){ e.stopPropagation(); e.preventDefault(); }
  // Where a drag at (x, y) lands: {dock}, {row, after, t} (a bar line), {card, before} or {f, b, el, before} (without bars), or null.
  function railDropAt(x, y, what){
    var sr = playScrubEl.getBoundingClientRect(); // js/state.js
    if(sr.width && x >= sr.left && x <= sr.right && y >= sr.top && y <= sr.bottom){ var d = scrubDropAt(x, what); return d && {dock: d}; }
    var hit = document.elementFromPoint(x, y);
    if(!hit || !filmTrackEl.contains(hit)) return null;
    var row = hit.closest('.film-bar');
    if(row){
      var r = row.getBoundingClientRect(), after = y - r.top > r.height / 2, t = +(after ? row.dataset.end : row.dataset.t);
      if(!isFinite(t)) return null;
      return (what.f === undefined ? bildMarkFits(what.idx, t) : betweenFits(what, t, syncTimes())) ? {row: row, after: after, t: t} : null; // js/marker.js
    }
    if(filmTrackEl.querySelector('.film-bar')) return null; // with bars only bar lines are places
    if(what.f === undefined){
      var card = hit.closest('.film-card');
      if(!card || card === what.row) return null;
      var cr = card.getBoundingClientRect();
      return {card: card, before: y - cr.top < cr.height / 2};
    }
    var zp = hit.closest('.film-bar-between'), conn = hit.closest('.film-connector');
    if(zp && zp !== what.row){
      var zr = zp.getBoundingClientRect(), before = y - zr.top < zr.height / 2;
      return {f: +zp.dataset.f, b: +zp.dataset.b + (before ? 0 : 1), el: zp, before: before};
    }
    return conn && !conn.querySelector('.film-bar-between') ? {f: +conn.dataset.f, b: 0, el: conn, before: false} : null;
  }
  var railDropEl = null, railDropOn = null;
  function showRailDrop(d){
    if(railDropOn) railDropOn.classList.remove('drop-before', 'drop-after');
    railDropOn = null;
    showScrubDrop(d && d.dock ? d.dock : null);
    if(!d || !d.row){
      if(railDropEl) railDropEl.hidden = true;
      if(d && (d.card || d.el)){ railDropOn = d.card || d.el; railDropOn.classList.add(d.before ? 'drop-before' : 'drop-after'); }
      return;
    }
    // A line across the list on that bar line, with where it is („nach Takt 6“)
    if(!railDropEl || !railDropEl.isConnected){ railDropEl = filmTrackEl.appendChild(document.createElement('div')); railDropEl.className = 'rail-drop'; railDropEl.appendChild(document.createElement('span')); }
    var r = d.row.getBoundingClientRect(), m = /T\. (\d*)\|(\d*)/.exec(barLineLabel(d.t)); // js/beats.js
    railDropEl.hidden = false;
    railDropEl.style.top = (r.top - filmTrackEl.getBoundingClientRect().top + filmTrackEl.scrollTop + (d.after ? r.height : 0)) + 'px';
    railDropEl.firstChild.textContent = m ? (m[1] ? 'nach Takt ' + m[1] : 'vor Takt ' + m[2]) : formatTime(d.t, 2);
  }
  function applyRailDrop(d, what){
    if(d.dock){ if(d.dock.f !== undefined) moveBetweenTo(d.dock.f, d.dock.b, d.dock.t); else moveBildTo(d.dock.idx, d.dock.t); return; } // js/marker.js
    if(d.row){ if(what.f === undefined) setBildMark(what.idx, d.t); else moveBetweenTo(what.f, what.b, d.t); return; } // js/marker.js — re-render
    if(d.card){ filmTrackEl.insertBefore(what.row, d.before ? d.card : d.card.nextSibling); commitFilmstripOrder(); return; }
    moveBetween(what.f, what.b, d.f, d.f === what.f && d.b > what.b ? d.b - 1 : d.b); // the index it ends up with
  }
  // While dragging: folded bars open when the pointer stays over them a moment, and near the list's
  // ends the list scrolls that way, the faster the closer to the edge.
  var dragHover = null, dragHoverAt = 0, dragScroll = 0, dragScrollRaf = 0;
  function dragScrollStep(){
    if(!dragScroll){ dragScrollRaf = 0; return; }
    filmTrackEl.scrollTop += dragScroll;
    dragScrollRaf = requestAnimationFrame(dragScrollStep);
  }
  function railEdges(x, y){
    var hit = document.elementFromPoint(x, y), fold = hit && filmTrackEl.contains(hit) ? hit.closest('details:not([open])') : null;
    if(fold !== dragHover){ dragHover = fold; dragHoverAt = Date.now(); }
    else if(fold && Date.now() - dragHoverAt > 350) fold.open = true;
    var r = filmTrackEl.getBoundingClientRect(), zone = 48;
    dragScroll = x < r.left || x > r.right ? 0 : y < r.top + zone ? -Math.ceil((r.top + zone - y) / 4) : y > r.bottom - zone && y < r.bottom + zone ? Math.ceil((y - r.bottom + zone) / 4) : 0;
    if(dragScroll && !dragScrollRaf) dragScrollRaf = requestAnimationFrame(dragScrollStep);
  }
  // A Bild or Zwischenposition dragged onto the dock's timeline lands at that spot in the song and in
  // the order there (moveBildTo, moveBetweenTo, js/marker.js); a ghost number shows where, on the bar line
  // or beat nearest the pointer. playScrubEl: js/state.js
  var scrubGhost = null;
  function scrubDropAt(x, what){
    if(!isSyncActive() || !songDurationSec()) return null;
    var r = scrubTicksEl.getBoundingClientRect(), t = bildSnap(dockTimeAt((x - r.left) / r.width));
    if(what.f !== undefined) return betweenFits(what, t, syncTimes()) ? {f: what.f, b: what.b, t: t} : null; // js/marker.js
    return bildMarkFree(what.idx, t, syncTimes()) ? {idx: what.idx, t: t} : null;
  }
  function showScrubDrop(d){
    if(!d){ if(scrubGhost) scrubGhost.remove(); scrubGhost = null; return; }
    if(!scrubGhost || !scrubGhost.isConnected) scrubGhost = scrubTicksEl.appendChild(document.createElement('span'));
    var between = d.f === undefined ? null : state.formations[d.f].betweens[d.b];
    scrubGhost.className = 'dragging' + (between ? ' between' : '');
    scrubGhost.style.left = dockPct(d.t) + '%';
    scrubGhost.textContent = (between ? between.name || 'Zwischenposition ' + (d.b + 1) : d.idx + 1) + ' · ' + (barLineLabel(d.t) || formatTime(d.t, 2));
  }

  /* ---------- the „…“ menu of a Bild row (#2272): what to do with one Bild, in one place ---------- */
  var bildMenuEl = null;
  function closeBildMenu(focusBack){
    if(!bildMenuEl) return;
    var btn = bildMenuEl.btn;
    bildMenuEl.remove();
    bildMenuEl = null;
    document.removeEventListener('pointerdown', onBildMenuOutside, true);
    btn.setAttribute('aria-expanded', 'false');
    if(focusBack && btn.isConnected) btn.focus();
  }
  function onBildMenuOutside(e){ if(!bildMenuEl.contains(e.target) && !bildMenuEl.btn.contains(e.target)) closeBildMenu(); }
  function openBildMenu(btn, idx){
    var again = bildMenuEl && bildMenuEl.btn === btn;
    closeBildMenu();
    if(again) return; // its button toggles it
    var f = state.formations[idx], next = state.formations[idx + 1];
    var locked = typeof bildLockHolder === 'function' && !!bildLockHolder(f.id); // js/share.js (#2076)
    var menu = document.createElement('div');
    menu.className = 'film-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Bild „' + f.name + '“');
    function item(icon, label, run, cls){
      var b = menu.appendChild(document.createElement('button'));
      b.type = 'button';
      b.setAttribute('role', 'menuitem');
      if(cls) b.className = cls;
      setIconLabel(b, icon, 14, label);
      b.addEventListener('click', function(){ closeBildMenu(); run(); });
    }
    function card(){ return filmTrackEl.querySelector('.film-card[data-id="' + f.id + '"]'); }
    if(!locked) item('pen', 'Umbenennen', function(){ var ta = card() && card().querySelector('textarea.fname'); if(ta){ ta.focus(); ta.select(); } });
    if(!locked && !state.music) item('flag', f.category ? 'Abschnitt umbenennen' : 'Abschnitt ab hier', function(){ // with music the Musik page names them (#2274)
      var c = card(), inp = c && c.querySelector('.film-category-input');
      if(!inp) return;
      c.classList.add('cat-edit'); // the field shows on the desktop rail only while typed in
      inp.addEventListener('blur', function(){ c.classList.remove('cat-edit'); }, {once: true});
      inp.focus();
    });
    if(next){
      item('plus', 'Zwischenposition einfügen', function(){ addBetween(idx); });
      item('speed', 'Übergang: Tempo und Drehungen', function(){ openMoveDialog(idx, 0); });
    }
    item('copy', 'Duplizieren', function(){ selectFormation(idx); addFormation(); }); // the copy then waits for its place
    if(!locked && state.formations.length > 1 && !(typeof shareLacks === 'function' && shareLacks('delete'))){ // #2104
      menu.appendChild(document.createElement('hr'));
      item('trash', 'Bild löschen', function(){ confirmDelete('Bild „' + f.name + '“ löschen?', function(){ deleteFormation(f.id); }); }, 'danger');
    }
    menu.btn = btn;
    document.body.appendChild(menu);
    bildMenuEl = menu;
    btn.setAttribute('aria-expanded', 'true');
    var r = btn.getBoundingClientRect(), m = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(r.right - m.width, window.innerWidth - m.width - 8)) + 'px';
    menu.style.top = (r.bottom + 4 + m.height <= window.innerHeight - 8 ? r.bottom + 4 : Math.max(8, r.top - m.height - 4)) + 'px';
    var items = menu.querySelectorAll('[role="menuitem"]');
    items[0].focus();
    menu.addEventListener('keydown', function(e){
      var i = Array.prototype.indexOf.call(items, document.activeElement);
      var to = {ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1}[e.key];
      if(to !== undefined){ e.preventDefault(); items[to].focus(); }
      else if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeBildMenu(true); }
      else if(e.key === 'Tab') closeBildMenu();
    });
    document.addEventListener('pointerdown', onBildMenuOutside, true);
  }

  // Reconciles state.formations to the order of the DOM cards (a dragged card was just put in its new
  // place, applyRailDrop), then does one clean re-render to normalize index badges/listeners.
  function commitFilmstripOrder(){
    editingBetween = null; // reordering changes what every fIdx even refers to
    var ids = Array.prototype.map.call(filmTrackEl.querySelectorAll('.film-card'), function(el){ return el.dataset.id; });
    var activeId = currentFormation() ? currentFormation().id : null;
    var byId = {};
    state.formations.forEach(function(f){ byId[f.id] = f; });
    var reordered = ids.map(function(id){ return byId[id]; }).filter(Boolean);
    if(reordered.length !== state.formations.length) return; // safety: never drop/duplicate a Bild
    state.formations = reordered;
    if(activeId) state.activeIndex = state.formations.findIndex(function(f){ return f.id === activeId; });
    saveState();
    renderFilmstrip();
    renderOnionSkin(); // reordering changes the active Bild's neighbours
  }
