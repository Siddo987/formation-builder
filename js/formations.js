"use strict";

/* ---------- formations / filmstrip ---------- */

  var dragSourceId = null;
  var betweenDragEl = null; // the chip wrap being dragged to reorder Zwischenpositionen (#2062, #2070)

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

  // Zwischenposition bIdx after Bild idx as a chip (edit; right-click renames) with its × (removes).
  function buildBetweenChip(f, idx, bIdx, hint){
    var between = f.betweens[bIdx], next = state.formations[idx + 1];
    var chipWrap = document.createElement('div');
    chipWrap.className = 'film-between-chip-wrap';
    var chip = chipWrap.appendChild(document.createElement('button'));
    chip.type = 'button';
    chip.className = 'film-between-chip' + (editingBetween && editingBetween.fIdx === idx && editingBetween.bIdx === bIdx ? ' active' : '');
    chip.dataset.f = idx; chip.dataset.b = bIdx; // renderFilmstripActiveOnly (playback.js)
    chip.textContent = String(bIdx + 1);
    chip.title = 'Zwischenposition ' + (bIdx + 1) + (between.name ? ' — ' + between.name : '')
      + ' bearbeiten — zwischen „' + f.name + '“ und „' + (next ? next.name : '?') + '“ (umbenennen per Rechtsklick' + hint + ')';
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

  // span: the song time from this Bild to the next ([t0, t1], filmBarSpans) — its bars are listed here.
  function buildBetweenConnector(f, idx, span){
    var wrap = document.createElement('div');
    var next = state.formations[idx + 1];
    var turns = next ? moveTurnSummary(f) : null;
    var anySpeed = [f].concat(f.betweens || []).some(function(s){ return sanitizeSpeedCurve(s.speedCurve); });
    wrap.className = 'film-connector' + (anySpeed ? ' speed-set' : '') + (turns ? ' turn-set' : '');
    wrap.dataset.f = idx;

    var chips = document.createElement('div');
    chips.className = 'film-between-chips';
    (f.betweens || []).forEach(function(between, bIdx){
      var chipWrap = buildBetweenChip(f, idx, bIdx, ', verschieben per Ziehen — auch in eine andere Lücke');
      chipWrap.draggable = true;
      chipWrap.dataset.f = idx; chipWrap.dataset.b = bIdx;
      chipWrap.addEventListener('dragstart', function(e){
        betweenDragEl = chipWrap;
        chipWrap.classList.add('dragging');
        startBetweenDrag(e, idx, bIdx);
      });
      // Like the Bild cards: the DOM previews the new place while dragging, the data follows once.
      chipWrap.addEventListener('dragend', function(){
        chipWrap.classList.remove('dragging');
        betweenDragEl = null;
        if(endBetweenDrag()) return; // dropped onto the dock's timeline
        var to = chipWrap.closest('.film-connector');
        if(!to) return;
        moveBetween(idx, bIdx, +to.dataset.f, Array.prototype.indexOf.call(chipWrap.parentNode.children, chipWrap));
      });
      chips.appendChild(chipWrap);
    });

    var addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'film-between-add';
    addBtn.appendChild(svgIcon('plus', 12));
    addBtn.title = 'Zwischenposition hinzufügen — eine zusätzliche Pose auf dem Weg zu „' + (next ? next.name : '?') + '“, ohne eigenes Bild';
    addBtn.addEventListener('click', function(){ addBetween(idx); });

    // Dropping a dragged Zwischenposition here — between its chips, or into an empty gap.
    wrap.addEventListener('dragover', function(e){
      if(!betweenDragEl) return;
      e.preventDefault();
      var over = e.target.closest && e.target.closest('.film-between-chip-wrap');
      if(over === betweenDragEl) return;
      if(!over || over.parentNode !== chips){ if(betweenDragEl.parentNode !== chips) chips.appendChild(betweenDragEl); return; }
      var rect = over.getBoundingClientRect();
      var before = getComputedStyle(wrap).flexDirection === 'column' ? (e.clientY - rect.top) < rect.height / 2 : (e.clientX - rect.left) < rect.width / 2; // chips flow in the move's own row (#2089)
      chips.insertBefore(betweenDragEl, before ? over : over.nextSibling);
    });
    wrap.addEventListener('drop', function(e){ if(betweenDragEl) e.preventDefault(); });

    // The bars of the move with their Figuren (#2183), the Zwischenpositionen between them. The chips
    // with their + stay for phones, where the list doesn't fit (css/app.css).
    var bars = buildFilmBars(span, idx, idx + 1), head = wrap;
    if(bars){
      // Tempo and Drehungen hold per leg: those of the leg out of the Bild head its bars, each
      // Zwischenposition's own sit on its row (buildFilmBars). A bracket spans the move's bars (#2186).
      wrap.classList.add('has-bars');
      head = wrap.appendChild(document.createElement('div'));
      head.className = 'film-move-head';
      wrap.appendChild(bars);
    }
    wrap.appendChild(chips);
    wrap.appendChild(addBtn);
    head.appendChild(buildSpeedCurveButton(f));
    var headTurns = bars ? moveTurnSummary(f, 0) : turns; // without the bars' rows: the whole move
    if(headTurns) head.appendChild(buildCoupleTurnBadge(headTurns, idx, bars ? 0 : undefined));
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
    if(!bars.length) return null;
    var list = document.createElement('div');
    list.className = 'film-bars';
    var f = fIdx === undefined ? null : state.formations[fIdx], len = span[1] - span[0];
    var reached = f ? betweenTimes(fIdx).map(function(x){ return span[0] + x * len; }) : [], k = 0; // js/state.js
    // A Zwischenposition: its number (click: pose it on the stage) and its name, typed right here —
    // clicking into the name poses it too. The row is dragged like a Bild card: onto a bar line here
    // or onto the dock's timeline (#2265).
    function betweenRow(){
      var row = list.appendChild(document.createElement('div')), between = f.betweens[k], bIdx = k;
      row.className = 'film-bar-between';
      row.appendChild(buildBetweenChip(f, fIdx, bIdx, ', ziehen auf einen Takt oder auf die Zeitleiste unten setzt ihren Zeitpunkt'));
      row.draggable = true;
      row.addEventListener('pointerdown', function(e){ row.draggable = !e.target.closest('input'); }); // a draggable row would drag instead of selecting text in the name
      row.addEventListener('dragstart', function(e){
        if(e.target !== row) return; // text dragged out of the name
        row.classList.add('dragging');
        startBetweenDrag(e, fIdx, bIdx);
      });
      row.addEventListener('dragend', function(){ row.classList.remove('dragging'); endBetweenDrag(); });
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
      row.appendChild(buildSpeedCurveButton(between)); // Tempo and Drehungen of the leg out of it
      var legTurns = moveTurnSummary(f, bIdx + 1);
      if(legTurns) row.appendChild(buildCoupleTurnBadge(legTurns, fIdx, bIdx + 1));
      k++;
    }
    bars.forEach(function(b, n){
      while(k < reached.length && reached[k] <= b.t + 0.01) betweenRow();
      var row = list.appendChild(document.createElement('div'));
      row.className = 'film-bar';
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
        gap.className = 'film-bars-gap';
        gap.open = !!filmGapOpen[key];
        gap.addEventListener('toggle', function(){ filmGapOpen[key] = gap.open; });
        gap.appendChild(document.createElement('summary')).textContent = run.length + ' Takte ohne Figur';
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

  // Marks a move with a set Drehung im Paar, Eigendrehung or Kreisbahn (set in the selection bar under the
  // stage, in the Bild or in one of its Zwischenpositionen).
  // leg: only the leg out of that stop of the move (see moveTurnSummary), else the whole move.
  function buildCoupleTurnBadge(lines, fIdx, leg){
    var badge = document.createElement('button'), key = fIdx + (leg === undefined ? '' : ':' + leg);
    badge.type = 'button';
    badge.className = 'film-between-turn';
    badge.dataset.f = fIdx;
    badge.setAttribute('aria-label', 'Übersicht der Drehungen');
    badge.setAttribute('aria-haspopup', 'dialog');
    badge.appendChild(svgIcon('turn', 12));
    var to = leg === undefined ? state.formations[fIdx + 1].name : legToName(fIdx, leg);
    badge.title = 'Drehungen auf dem Weg zu „' + to + '“ — ' + lines.join('; ') + ' (klicken für die Übersicht)';
    if(moveTurnChecks(fIdx).some(function(c){ return c.actual !== c.set && (leg === undefined || c.i === leg); })){
      badge.classList.add('film-between-turn--warn');
      badge.title = 'Eine Drehung passt nicht mehr zu „' + state.formations[fIdx + 1].name + '“ — ' + badge.title;
    }
    badge.addEventListener('click', function(){
      if(turnOverviewEl && turnOverviewEl.dataset.key === key){ closeTurnOverview(); return; }
      openTurnOverview(badge, fIdx, leg);
      turnOverviewEl.dataset.key = key;
    });
    return badge;
  }

  // Übersicht der Drehungen (#2050): everything set on the move out of Bild fIdx, leg by leg —
  // every Drehung runs to the next stop, Bild or Zwischenposition. First each couple's Paardrehung,
  // then each person's Eigendrehung, then the Kreisbahnen.
  var turnOverviewEl = null;
  function closeTurnOverview(){
    if(!turnOverviewEl) return;
    turnOverviewEl.remove();
    turnOverviewEl = null;
    document.removeEventListener('pointerdown', onTurnOverviewOutside, true);
    document.removeEventListener('keydown', onTurnOverviewKey);
  }
  function onTurnOverviewOutside(e){
    if(turnOverviewEl.contains(e.target) || (e.target.closest && e.target.closest('.film-between-turn'))) return;
    closeTurnOverview();
  }
  function onTurnOverviewKey(e){ if(e.key === 'Escape') closeTurnOverview(); }
  // The name of where the leg out of stop `leg` of the move out of Bild fIdx ends (0 = the Bild).
  function legToName(fIdx, leg){
    var b = (state.formations[fIdx].betweens || [])[leg];
    return b ? (b.name || 'Zwischenposition ' + (leg + 1)) : state.formations[fIdx + 1].name;
  }
  // leg: only that leg of the move (see moveTurnSummary).
  function openTurnOverview(anchorEl, fIdx, leg){
    closeTurnOverview();
    var f = state.formations[fIdx], next = state.formations[fIdx + 1];
    var stops = [f].concat(f.betweens || []).map(function(s, i){ return leg === undefined || i === leg ? s : {}; });
    function toName(i){ return legToName(fIdx, i); }
    var checks = {};
    moveTurnChecks(fIdx).forEach(function(c){ checks[c.field + '|' + c.i + '|' + c.key] = c.actual; });
    var anyOff = false;
    function deg(v){ return roundNum(Math.abs(v)) + '°' + (v > 0 ? ' ↻' : v < 0 ? ' ↺' : ''); }
    function part(v, i, field, key){
      var actual = checks[field + '|' + i + '|' + key], text = deg(v) + (stops.length > 1 && leg === undefined ? ' bis „' + toName(i) + '“' : '');
      if(actual === undefined || actual === v) return text;
      anyOff = true;
      return text + ' ⚠ tatsächlich ' + deg(actual);
    }
    function order(k){ return state.dancers.findIndex(function(d){ return d.id === baseDancerId(k); }) * 2 + (isFollowKey(k) ? 1 : 0); }
    var pop = document.createElement('div');
    pop.className = 'between-rename-popover turn-overview';
    pop.dataset.f = fIdx;
    pop.setAttribute('role', 'dialog');
    var heading = 'Drehungen bis „' + (leg === undefined ? next.name : toName(leg)) + '“';
    pop.setAttribute('aria-label', heading);
    var head = document.createElement('h4');
    head.textContent = heading;
    pop.appendChild(head);
    function section(title, rows){
      if(!rows.length) return;
      var h = document.createElement('h5');
      h.textContent = title;
      pop.appendChild(h);
      rows.forEach(function(r){
        var row = document.createElement('p');
        if(r.parts.join().indexOf('⚠') !== -1) row.className = 'turn-overview-warn';
        var who = document.createElement('b');
        who.textContent = r.who;
        row.appendChild(who);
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
    var legend = document.createElement('p');
    legend.className = 'turn-overview-legend';
    legend.textContent = '↻ im Uhrzeigersinn, ↺ dagegen' + (anyOff ? '. ⚠ Die Bewegung endet immer auf dem nächsten Bild. Steht dort jemand anders, als die Drehung ergibt, dreht er so weit, wie es dorthin passt — neu setzen oder das Bild anpassen.' : '');
    pop.appendChild(legend);
    document.body.appendChild(pop);
    turnOverviewEl = pop;
    var rect = anchorEl.getBoundingClientRect(), pr = pop.getBoundingClientRect();
    pop.style.left = Math.min(Math.max(rect.left + rect.width / 2, pr.width / 2 + 8), window.innerWidth - pr.width / 2 - 8) + 'px';
    var top = rect.bottom + 8;
    if(top + pr.height > window.innerHeight - 8) top = Math.max(8, rect.top - pr.height - 8);
    pop.style.top = top + 'px';
    document.addEventListener('pointerdown', onTurnOverviewOutside, true);
    document.addEventListener('keydown', onTurnOverviewKey);
  }

  // Opens the Geschwindigkeitsverlauf graph for the move out of this Bild (see speedEase in
  // state.js). Like the "+", it only shows on hover while the move uses the standard profile;
  // once a curve is drawn it stays visible, highlighted, so the gap shows that it's not standard.
  // The Geschwindigkeitsverlauf of one leg: out of `stop`, a Bild or a Zwischenposition, to the next stop.
  function buildSpeedCurveButton(f){
    var custom = !!sanitizeSpeedCurve(f.speedCurve), leg = legById(f.id);
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'film-between-speed' + (custom ? ' custom' : '');
    btn.dataset.fid = f.id;
    btn.setAttribute('aria-label', 'Geschwindigkeitsverlauf');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.appendChild(svgIcon('speed', 14));
    btn.title = 'Geschwindigkeitsverlauf auf dem Weg zu „' + (leg ? leg.to : '?') + '“ — '
      + (custom ? 'eigener Verlauf' : 'Standard') + ' (klicken zum Bearbeiten)';
    btn.addEventListener('click', function(){
      if(speedPopover && speedPopover.fid === f.id){ closeSpeedCurvePopover(); return; }
      openSpeedCurvePopover(btn, f.id);
    });
    return btn;
  }

  /* ---------- Geschwindigkeitsverlauf: speed over the course of one move, drawn as a graph ----------
     SPEED_SAMPLES handles from Start to Ziel; dragging sets the one nearest the pointer to its height
     (and fills any skipped in between, so a sweep draws the whole curve). Edits go straight into the
     Bild — looked up by id each time, so an undo while the popover is open can't strand it on a
     stale object — and are saved once the pointer is released. */
  var SPEED_PRESETS = [
    {label: 'Standard', curve: null},
    {label: 'Gleichmäßig', curve: [1, 1, 1, 1, 1]},
    {label: 'Sanft', curve: [0.1, 0.7, 1, 0.7, 0.1]},
    {label: 'Beschleunigen', curve: [0.1, 0.35, 0.6, 0.85, 1]},
    {label: 'Abbremsen', curve: [1, 0.85, 0.6, 0.35, 0.1]}
  ];
  var speedPopover = null;
  // A stop of some move — a Bild or one of its Zwischenpositionen — by id, with the names of both
  // ends of the leg out of it; null when nothing follows it.
  function legById(id){
    for(var i = 0; i + 1 < state.formations.length; i++){
      var f = state.formations[i], stops = [f].concat(f.betweens || []);
      for(var k = 0; k < stops.length; k++) if(stops[k].id === id){
        return {stop: stops[k], from: k ? stops[k].name || 'Zwischenposition ' + k : f.name, to: legToName(i, k)};
      }
    }
    return null;
  }
  function closeSpeedCurvePopover(){
    if(!speedPopover) return;
    document.removeEventListener('pointerdown', speedPopover.onOutside, true);
    document.removeEventListener('keydown', speedPopover.onKey);
    speedPopover.el.remove();
    speedPopover = null;
  }
  function openSpeedCurvePopover(anchorEl, fid){
    closeSpeedCurvePopover();
    function bild(){ var l = legById(fid); return l ? l.stop : null; } // the stop the leg leaves from
    function nextBild(){ return legById(fid); }
    if(!bild() || !nextBild()) return;

    var W = 240, H = 120, PAD = 8, n = SPEED_SAMPLES;
    var pop = document.createElement('div');
    pop.className = 'speed-curve-popover';
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Geschwindigkeitsverlauf');

    var head = document.createElement('div');
    head.className = 'speed-curve-head';
    var title = document.createElement('div');
    title.className = 'speed-curve-title';
    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'speed-curve-close';
    closeBtn.setAttribute('aria-label', 'Schließen');
    closeBtn.appendChild(svgIcon('x', 12));
    closeBtn.addEventListener('click', closeSpeedCurvePopover);
    head.appendChild(title);
    head.appendChild(closeBtn);

    var plot = document.createElement('div');
    plot.className = 'speed-curve-plot';
    var yLab = document.createElement('div');
    yLab.className = 'speed-curve-ylab';
    yLab.innerHTML = '<span>schnell</span><span>langsam</span>';
    var svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'speed-curve-graph');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('tabindex', '0');
    svg.setAttribute('aria-label', 'Geschwindigkeitsverlauf — Pfeiltasten links/rechts wählen einen Punkt, hoch/runter ändern das Tempo');
    function svgEl(tag, cls){ var el = document.createElementNS(SVG_NS, tag); if(cls) el.setAttribute('class', cls); svg.appendChild(el); return el; }
    for(var g = 1; g < n - 1; g++){
      var gl = svgEl('line', 'speed-curve-grid');
      gl.setAttribute('x1', px(g)); gl.setAttribute('x2', px(g)); gl.setAttribute('y1', PAD); gl.setAttribute('y2', H - PAD);
    }
    var area = svgEl('path', 'speed-curve-area');
    var line = svgEl('path', 'speed-curve-line');
    var dots = [];
    for(var d = 0; d < n; d++) dots.push(svgEl('circle', 'speed-curve-dot'));
    plot.appendChild(yLab);
    plot.appendChild(svg);
    var xLab = document.createElement('div');
    xLab.className = 'speed-curve-xlab';
    xLab.innerHTML = '<span>Start</span><span>Ziel</span>';

    var presets = document.createElement('div');
    presets.className = 'speed-curve-presets';
    var presetBtns = SPEED_PRESETS.map(function(pr){
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'speed-curve-preset';
      b.textContent = pr.label;
      b.addEventListener('click', function(){ commit(pr.curve ? pr.curve.slice() : null); });
      presets.appendChild(b);
      return b;
    });

    var hint = document.createElement('p');
    hint.className = 'speed-curve-hint';
    hint.textContent = 'Die Form zählt, nicht die Höhe – die Kurve wird auf Strecke und Dauer der Bewegung skaliert.';

    pop.appendChild(head);
    pop.appendChild(plot);
    pop.appendChild(xLab);
    pop.appendChild(presets);
    pop.appendChild(hint);
    document.body.appendChild(pop);

    function px(i){ return PAD + (W - 2*PAD) * i / (n - 1); }
    function py(v){ return H - PAD - (H - 2*PAD) * v; }
    var focusIdx = 0;
    function shown(){ return sanitizeSpeedCurve(bild() && bild().speedCurve) || STANDARD_SPEED_CURVE; }
    function redraw(){
      var f = bild(), nx = nextBild();
      if(!f || !nx){ closeSpeedCurvePopover(); return; }
      var custom = !!sanitizeSpeedCurve(f.speedCurve), c = shown();
      title.textContent = '„' + nx.from + '“ → „' + nx.to + '“';
      pop.classList.toggle('custom', custom);
      var pts = c.map(function(v, i){ return px(i).toFixed(1) + ',' + py(v).toFixed(1); });
      line.setAttribute('d', 'M' + pts.join('L'));
      area.setAttribute('d', 'M' + px(0) + ',' + py(0) + 'L' + pts.join('L') + 'L' + px(n - 1) + ',' + py(0) + 'Z');
      dots.forEach(function(dot, i){
        dot.setAttribute('cx', px(i)); dot.setAttribute('cy', py(c[i])); dot.setAttribute('r', i === focusIdx && svg === document.activeElement ? 6 : 4.5);
        dot.classList.toggle('focus', i === focusIdx && svg === document.activeElement);
      });
      presetBtns.forEach(function(b, i){
        var pc = SPEED_PRESETS[i].curve;
        b.classList.toggle('active', custom ? !!pc && pc.every(function(v, k){ return Math.abs(v - c[k]) < 0.005; }) : !pc);
      });
    }
    // Live edits only touch the Bild; the save (history snapshot, persistence) and the filmstrip
    // refresh happen once per gesture, in commit().
    function setCurve(c){
      var f = bild();
      if(!f) return;
      if(c && Math.max.apply(null, c) < 0.05) c[focusIdx] = 0.05;
      f.speedCurve = sanitizeSpeedCurve(c);
      redraw();
    }
    function commit(c){
      if(arguments.length) setCurve(c);
      saveState();
      renderFilmstrip();
    }

    var dragging = false, lastIdx = null;
    function applyPointer(e){
      var r = svg.getBoundingClientRect();
      var fx = ((e.clientX - r.left) / r.width * W - PAD) / (W - 2*PAD);
      var fy = ((e.clientY - r.top) / r.height * H - PAD) / (H - 2*PAD);
      var i = Math.max(0, Math.min(n - 1, Math.round(fx * (n - 1))));
      var v = Math.max(0, Math.min(1, 1 - fy));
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
      e.preventDefault();
      svg.focus();
      dragging = true; lastIdx = null;
      svg.setPointerCapture(e.pointerId);
      applyPointer(e);
    });
    svg.addEventListener('pointermove', function(e){ if(dragging) applyPointer(e); });
    function endDrag(){ if(!dragging) return; dragging = false; commit(); }
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);
    svg.addEventListener('focus', redraw);
    svg.addEventListener('blur', redraw);
    svg.addEventListener('keydown', function(e){
      if(e.key === 'ArrowLeft' || e.key === 'ArrowRight'){
        e.preventDefault();
        focusIdx = Math.max(0, Math.min(n - 1, focusIdx + (e.key === 'ArrowLeft' ? -1 : 1)));
        redraw();
      }else if(e.key === 'ArrowUp' || e.key === 'ArrowDown'){
        e.preventDefault();
        var c = shown().slice(), delta = (e.shiftKey ? 0.2 : 0.05) * (e.key === 'ArrowUp' ? 1 : -1);
        c[focusIdx] = Math.max(0, Math.min(1, Math.round((c[focusIdx] + delta) * 100) / 100));
        commit(c);
      }
    });

    // Right of the button if the filmstrip column leaves room (desktop), otherwise above it (the
    // phone's horizontal filmstrip sits at the bottom) — clamped into the viewport either way.
    var rect = anchorEl.getBoundingClientRect(), popRect = pop.getBoundingClientRect();
    var left, top;
    if(rect.right + 12 + popRect.width <= window.innerWidth - 8){
      left = rect.right + 12;
      top = rect.top + rect.height / 2 - popRect.height / 2;
    }else{
      left = rect.left + rect.width / 2 - popRect.width / 2;
      top = rect.top - popRect.height - 12;
    }
    pop.style.left = Math.max(8, Math.min(left, window.innerWidth - popRect.width - 8)) + 'px';
    pop.style.top = Math.max(8, Math.min(top, window.innerHeight - popRect.height - 8)) + 'px';

    speedPopover = {
      el: pop, fid: fid,
      onOutside: function(e){
        if(pop.contains(e.target)) return;
        var b = e.target.closest && e.target.closest('.film-between-speed');
        if(b && b.dataset.fid === fid) return; // its own click handler toggles it closed
        closeSpeedCurvePopover();
      },
      onKey: function(e){ if(e.key === 'Escape') closeSpeedCurvePopover(); }
    };
    document.addEventListener('pointerdown', speedPopover.onOutside, true);
    document.addEventListener('keydown', speedPopover.onKey);
    redraw();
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
      card.draggable = true;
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

      var removeEl = document.createElement('button');
      removeEl.className = 'film-remove';
      removeEl.type = 'button';
      removeEl.appendChild(svgIcon('x', 12, 2.5));
      removeEl.setAttribute('aria-label', 'Bild "' + f.name + '" löschen');
      armDeleteButton(removeEl, function(){ deleteFormation(f.id); });

      var preview = document.createElement('div');
      preview.className = 'film-preview';
      preview.style.aspectRatio = stageAspect();
      preview.appendChild(removeEl);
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

      card.appendChild(categoryWrap);
      card.appendChild(preview);
      card.appendChild(nameInput);

      card.addEventListener('dragstart', function(e){
        dragSourceId = f.id;
        card.classList.add('dragging');
        if(e.dataTransfer){
          e.dataTransfer.effectAllowed = 'move';
          try{ e.dataTransfer.setData('text/plain', f.id); }catch(err){}
        }
      });
      card.addEventListener('dragend', function(){
        card.classList.remove('dragging');
        dragSourceId = null;
        showFilmBarDrop(null);
        var d = filmBarDropped, c = cardDrop, s = scrubDropped;
        filmBarDropped = scrubDropped = null;
        showCardDrop(null);
        showScrubDrop(null);
        if(s && s.idx !== undefined) moveBildTo(s.idx, s.t); // js/marker.js — onto the dock's timeline
        else if(d) setBildMark(d.idx, d.t); // js/marker.js — re-renders, so the order stays as it was
        else if(c){ filmTrackEl.insertBefore(card, c.before ? c.card : c.card.nextSibling); commitFilmstripOrder(); }
      });
      // While dragging, the other cards stay put and only a line shows where the card will land;
      // it moves there on release (commitFilmstripOrder reads the DOM order).
      card.addEventListener('dragover', function(e){
        e.preventDefault();
        if(!dragSourceId) return;
        if(dragSourceId === f.id){ showCardDrop(null); return; }
        var rect = card.getBoundingClientRect();
        // The Bilder list runs top-to-bottom on desktop and left-to-right on phones.
        var vertical = getComputedStyle(filmTrackEl).flexDirection === 'column';
        showCardDrop(card, vertical ? (e.clientY - rect.top) < rect.height / 2 : (e.clientX - rect.left) < rect.width / 2);
      });
      card.addEventListener('drop', function(e){ e.preventDefault(); });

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
    addCard.appendChild(svgIcon('plus', 18));
    addCard.setAttribute('aria-label', 'Neues Bild hinzufügen');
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
    filmTrackEl.scrollTop = keepTop; filmTrackEl.scrollLeft = keepLeft;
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
      var f = state.formations[i], t = f ? formationTime(f) : null, el = card.querySelector('.film-mark');
      if(el) el.textContent = t === null ? '' : barLineLabel(t) || formatTime(t); // js/beats.js, js/marker.js
    });
    renumberFilmCategories(); // with music a moved mark or section can move an Abschnitt (#2274)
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

  // A Bild card dragged onto the bars in the list moves its mark onto that bar line: the upper half
  // of a bar means its start, the lower half its end — wherever it stays between the marked Bilder
  // around it (js/marker.js). Over the other cards it still reorders.
  var filmBarDropped = null;
  var cardDrop = null; // where a dragged card lands on release: {card, before}
  function showCardDrop(card, before){
    if(cardDrop) cardDrop.card.classList.remove('drop-before', 'drop-after');
    cardDrop = card ? {card: card, before: before} : null;
    if(card) card.classList.add(before ? 'drop-before' : 'drop-after');
  }
  // A Zwischenposition the same (#2265), into whichever move that bar line falls in (moveBetweenTo).
  function filmBarDropAt(e){
    var row = (dragSourceId || betweenDragSrc) && e.target.closest && e.target.closest('.film-bar');
    if(!row) return null;
    var r = row.getBoundingClientRect(), after = e.clientY - r.top > r.height / 2, t = +(after ? row.dataset.end : row.dataset.t);
    if(betweenDragSrc) return isFinite(t) && betweenFits(betweenDragSrc, t, syncTimes()) ? {row: row, after: after, f: betweenDragSrc.f, b: betweenDragSrc.b, t: t} : null; // js/marker.js
    var idx = state.formations.findIndex(function(f){ return f.id === dragSourceId; });
    return idx >= 0 && isFinite(t) && bildMarkMovable(idx) && bildMarkFits(idx, t) ? {row: row, after: after, idx: idx, t: t} : null;
  }
  function showFilmBarDrop(d){
    var old = filmTrackEl.querySelector('.film-bar.drop-before, .film-bar.drop-after');
    if(old) old.classList.remove('drop-before', 'drop-after');
    if(d) d.row.classList.add(d.after ? 'drop-after' : 'drop-before');
  }
  filmTrackEl.addEventListener('dragover', function(e){
    var d = filmBarDropAt(e);
    showFilmBarDrop(d);
    if(d){ e.preventDefault(); showCardDrop(null); }
  });
  filmTrackEl.addEventListener('dragleave', function(e){ if(!filmTrackEl.contains(e.relatedTarget)){ showCardDrop(null); dragScroll = 0; } });
  // While a card or Zwischenposition is dragged: folded bars open when it is held over them a moment,
  // and near the list's ends the list scrolls that way, the faster the closer to the edge.
  var dragHover = null, dragHoverAt = 0, dragScroll = 0, dragScrollRaf = 0;
  function dragScrollStep(){
    if(!dragScroll){ dragScrollRaf = 0; return; }
    if(getComputedStyle(filmTrackEl).flexDirection === 'column') filmTrackEl.scrollTop += dragScroll;
    else filmTrackEl.scrollLeft += dragScroll;
    dragScrollRaf = requestAnimationFrame(dragScrollStep);
  }
  filmTrackEl.addEventListener('dragover', function(e){
    if(!dragSourceId && !betweenDragSrc && !betweenDragEl) return;
    var fold = e.target.closest && e.target.closest('details:not([open])');
    if(fold !== dragHover){ dragHover = fold; dragHoverAt = Date.now(); }
    else if(fold && Date.now() - dragHoverAt > 350) fold.open = true;
    var r = filmTrackEl.getBoundingClientRect(), vertical = getComputedStyle(filmTrackEl).flexDirection === 'column';
    var p = vertical ? e.clientY : e.clientX, lo = vertical ? r.top : r.left, hi = vertical ? r.bottom : r.right, zone = 48;
    dragScroll = p < lo + zone ? -Math.ceil((lo + zone - p) / 4) : p > hi - zone ? Math.ceil((p - hi + zone) / 4) : 0;
    if(dragScroll && !dragScrollRaf) dragScrollRaf = requestAnimationFrame(dragScrollStep);
  });
  function stopDragScroll(){ dragScroll = 0; dragHover = null; }
  document.addEventListener('dragend', stopDragScroll);
  document.addEventListener('drop', stopDragScroll);
  // A card dragged onto the dock's timeline lands at that spot in the song and in the order there
  // (moveBildTo, js/marker.js); a ghost number shows where, on the bar line or beat nearest the pointer.
  // Zwischenpositionen too: one lands in whichever move that spot falls in (moveBetweenTo).
  var scrubGhost = null, scrubDropped = null, betweenDragSrc = null; // playScrubEl: js/state.js
  function startBetweenDrag(e, fIdx, bIdx){
    betweenDragSrc = {f: fIdx, b: bIdx};
    if(e.dataTransfer){
      e.dataTransfer.effectAllowed = 'move';
      try{ e.dataTransfer.setData('text/plain', 'bw'); }catch(err){}
    }
  }
  // true when the chip was dropped onto the dock's timeline or a bar line in the list (and moved there)
  function endBetweenDrag(){
    var s = scrubDropped || filmBarDropped;
    betweenDragSrc = scrubDropped = filmBarDropped = null;
    showScrubDrop(null);
    showFilmBarDrop(null);
    if(s) moveBetweenTo(s.f, s.b, s.t); // js/marker.js
    return !!s;
  }
  function scrubDropAt(e){
    if(!isSyncActive() || !songDurationSec()) return null;
    var r = scrubTicksEl.getBoundingClientRect(), t = bildSnap(dockTimeAt((e.clientX - r.left) / r.width));
    if(betweenDragSrc) return betweenFits(betweenDragSrc, t, syncTimes()) ? {f: betweenDragSrc.f, b: betweenDragSrc.b, t: t} : null; // js/marker.js
    var idx = dragSourceId ? state.formations.findIndex(function(f){ return f.id === dragSourceId; }) : -1;
    if(idx < 0 || !bildMarkMovable(idx)) return null;
    return bildMarkFree(idx, t, syncTimes()) ? {idx: idx, t: t} : null;
  }
  function showScrubDrop(d){
    if(!d){ if(scrubGhost) scrubGhost.remove(); scrubGhost = null; return; }
    if(!scrubGhost || !scrubGhost.isConnected) scrubGhost = scrubTicksEl.appendChild(document.createElement('span'));
    var between = d.f === undefined ? null : state.formations[d.f].betweens[d.b];
    scrubGhost.className = 'dragging' + (between ? ' between' : '');
    scrubGhost.style.left = dockPct(d.t) + '%';
    scrubGhost.textContent = (between ? between.name || 'Zwischenposition ' + (d.b + 1) : d.idx + 1) + ' · ' + (barLineLabel(d.t) || formatTime(d.t, 2));
  }
  playScrubEl.addEventListener('dragover', function(e){
    var d = scrubDropAt(e);
    showScrubDrop(d);
    if(d){ e.preventDefault(); showCardDrop(null); }
  });
  playScrubEl.addEventListener('dragleave', function(e){ if(!playScrubEl.contains(e.relatedTarget)) showScrubDrop(null); });
  playScrubEl.addEventListener('drop', function(e){
    var d = scrubDropAt(e);
    showScrubDrop(null);
    if(d){ e.preventDefault(); scrubDropped = d; }
  });
  filmTrackEl.addEventListener('drop', function(e){
    var d = filmBarDropAt(e);
    if(d){ e.preventDefault(); filmBarDropped = d; }
  });

  // Reconciles state.formations to match whatever order the drag-hover live-preview (see the
  // dragover handler in renderFilmstrip) already put the DOM cards in, then does one clean
  // re-render to normalize index badges/listeners. Called once on dragend, never mid-drag.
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
