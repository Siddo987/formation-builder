"use strict";

/* ---------- the Musik page's player (#2275): one for the whole page ----------
   Plays the song alone, without animating the stage — to listen, set marks and rehearse: from any
   point (a time typed into the readout), from a Bild or an Abschnitt with a Vorlauf, optionally
   stopping at the next Bild (an Abschnitt stops at its end). The Tempo button holds the song's speed
   (the same value as the dock's tempo chip), the Vorlauf and that stop. It shares songAudioEl with
   sync playback; musicOnlyActive only marks that *this* player started it. Any pause of the element
   (ours, the song ending, leaving the page) clears it. The popovers of the page are wired here too. */

  var musicPlayBtn = document.getElementById('musicPlayBtn');
  var musicIconPlay = document.getElementById('musicIconPlay');
  var musicIconPause = document.getElementById('musicIconPause');
  var musicStartInput = document.getElementById('musicStartInput');
  var musicDurOut = document.getElementById('musicDurOut');
  var musicTempoBtn = document.getElementById('musicTempoBtn');
  var musicStopAtNext = document.getElementById('musicStopAtNext');
  var musicPrerollInput = document.getElementById('musicPrerollInput');
  var musicRateSlider = document.getElementById('musicRateSlider');
  var musicRateInput = document.getElementById('musicRateInput');
  var musicRateResetBtn = document.getElementById('musicRateResetBtn');

  var musicOnlyActive = false;
  var musicStopAt = null;
  var musicAnchor = 0; // where "am nächsten Bild anhalten" counts from — the Bild, not the Vorlauf start
  var musicRafId = 0;

  // "Vorlauf": starting at a Bild or Abschnitt begins this many seconds earlier, to hear the run-up.
  // A personal rehearsal habit rather than part of the choreography, so it lives in localStorage
  // instead of the project (and isn't shared).
  var PREROLL_KEY = 'aufstellung-music-preroll';
  function prerollSec(){
    var v = parseFloat(musicPrerollInput.value);
    return isFinite(v) && v > 0 ? Math.min(60, v) : 0;
  }

  function hasSong(){ return !!(state.song && state.song.url); }

  // First marker strictly after t (small epsilon so starting exactly on a marker doesn't
  // immediately count that same marker as "the next one").
  function nextMarkerAfter(t){
    var pts = markerWaypoints();
    for(var i = 0; i < pts.length; i++) if(pts[i].time > t + 0.05) return pts[i].time;
    return null;
  }

  // anchor: the Bild a Vorlauf start leads up to, so stopping at the next Bild doesn't stop right at
  // that one (defaults to t itself); stopAt: where to stop instead (an Abschnitt's end).
  function playMusicFrom(t, anchor, stopAt){
    if(!hasSong()) return;
    if(playing) pausePlayback(); // never animate alongside — that's the dock's play button
    t = Math.max(0, t || 0);
    var dur = songDur();
    if(dur > 0) t = Math.min(t, dur);
    songAudioEl.currentTime = t;
    musicAnchor = Math.max(t, anchor || 0);
    musicStopAt = stopAt !== undefined ? stopAt : musicStopAtNext.checked ? nextMarkerAfter(musicAnchor) : null;
    musicOnlyActive = true;
    songAudioEl.play().catch(function(){ stopMusicOnly(); });
    cancelAnimationFrame(musicRafId);
    musicRafId = requestAnimationFrame(musicTick);
    updateMusicUI();
  }

  function stopMusicOnly(){
    if(!musicOnlyActive) return;
    musicOnlyActive = false;
    musicStopAt = null;
    cancelAnimationFrame(musicRafId);
    songAudioEl.pause();
    updateMusicUI();
  }

  // rAF rather than the element's timeupdate (only ~4×/s) so a stop lands close to the Bild instead of
  // up to a quarter second into the next part.
  function musicTick(){
    if(!musicOnlyActive) return;
    if(musicStopAt !== null && songAudioEl.currentTime >= musicStopAt){
      songAudioEl.currentTime = musicStopAt;
      stopMusicOnly();
      return;
    }
    musicRafId = requestAnimationFrame(musicTick);
  }

  // The play button and the Leertaste. Paused where the song is heard (Bluetooth delay, js/playback.js),
  // so "Jetzt" and the next play carry on from what was heard; paused during a Vorlauf, play still
  // leads up to that Bild rather than stopping at it.
  function toggleMusic(){
    if(!hasSong()) return;
    if(!songAudioEl.paused){
      var h = heardSongTime();
      stopMusicOnly();
      songAudioEl.pause(); // also a song started elsewhere
      songAudioEl.currentTime = h;
      return;
    }
    var dur = songDur(), ct = songAudioEl.currentTime;
    if(dur > 0 && ct >= dur - 0.05){ playMusicFrom(0); return; }
    playMusicFrom(ct, musicAnchor > ct && musicAnchor - ct <= prerollSec() ? musicAnchor : ct);
  }
  // From an Abschnitt's start (with the Vorlauf) to its end.
  function playSection(sec){
    playMusicFrom(Math.max(0, sec.start - prerollSec()), sec.start, Math.min(sec.end, songDur() || sec.end));
  }

  function updateMusicUI(){
    var on = !songAudioEl.paused;
    musicIconPlay.hidden = on;
    musicIconPause.hidden = !on;
    musicPlayBtn.setAttribute('aria-label', on ? 'Anhalten' : 'Abspielen');
  }
  ['play', 'pause'].forEach(function(t){ songAudioEl.addEventListener(t, updateMusicUI); });
  // The readout, called by the page's frame loop (js/beats.js); not while a time is being typed.
  function updateMusicTime(t){
    if(document.activeElement !== musicStartInput) musicStartInput.value = formatTime(t);
    musicDurOut.textContent = ' / ' + formatTime(songDur());
  }
  // A typed time goes there (playing, play goes on from there).
  function seekFromInput(){
    var t = parseTimeInput(musicStartInput.value);
    if(t === null || !songDur()) return;
    t = Math.min(songDur(), Math.max(0, t));
    if(musicOnlyActive) playMusicFrom(t); else { songAudioEl.currentTime = t; musicAnchor = t; }
  }
  musicStartInput.addEventListener('change', seekFromInput);
  musicStartInput.addEventListener('keydown', function(e){
    if(e.key === 'Enter'){ e.preventDefault(); musicStartInput.blur(); }
    else if(e.key === 'Escape'){ e.stopPropagation(); musicStartInput.value = ''; musicStartInput.blur(); }
  });

  // The Tempo popover carries its own copy of the dock's Tempo slider and field: same songTempo, same
  // songRate() mapping. applyTempo() (js/playback.js) calls this after every change, from either
  // control or a song being loaded/removed.
  function syncMusicRate(){
    var r = songRate();
    musicRateSlider.value = songTempo;
    if(document.activeElement !== musicRateInput) musicRateInput.value = formatDecimal(r, 2);
    musicTempoBtn.textContent = '';
    musicTempoBtn.appendChild(document.createElement('span')).textContent = 'Tempo'; // the phone shows only the value
    musicTempoBtn.firstChild.className = 'mk-long';
    musicTempoBtn.append(formatDecimal(r, Math.round(r * 100) % 10 ? 2 : 1) + '×');
  }
  musicRateSlider.addEventListener('input', function(){ setSongTempo(+musicRateSlider.value); });
  wireTempoInput(musicRateInput, function(r){ setSongTempo(songTempoForRate(r)); });
  musicRateResetBtn.addEventListener('click', function(){ setSongTempo(50); });

  musicPlayBtn.addEventListener('click', toggleMusic);
  musicStopAtNext.addEventListener('change', function(){
    if(musicOnlyActive) musicStopAt = musicStopAtNext.checked ? nextMarkerAfter(Math.max(songAudioEl.currentTime, musicAnchor)) : null;
  });
  try{ var storedPreroll = localStorage.getItem(PREROLL_KEY); if(storedPreroll !== null) musicPrerollInput.value = storedPreroll; }catch(e){}
  musicPrerollInput.addEventListener('change', function(){
    musicPrerollInput.value = String(prerollSec());
    try{ localStorage.setItem(PREROLL_KEY, musicPrerollInput.value); }catch(e){}
  });

  // The paused check matters: playMusicFrom() may pausePlayback() and then play() in the same
  // turn, and that pause event still arrives afterwards while the song is already running again.
  songAudioEl.addEventListener('pause', function(){
    if(!musicOnlyActive || !songAudioEl.paused) return;
    musicOnlyActive = false;
    musicStopAt = null;
    cancelAnimationFrame(musicRafId);
    updateMusicUI();
  });
  // applySongSource() (js/main.js) sets or clears src whenever the project's song changes.
  songAudioEl.addEventListener('emptied', function(){ if(!hasSong()) stopMusicOnly(); });

  /* The page's popovers: the song's „…“, Tempo, the keys behind „?“ and, on the phone, „Erkennen“.
     One open at a time; Escape or a press outside closes it, a menu item closes its menu. */
  var musikPops = [['songMenuBtn', 'songMenu'], ['musicTempoBtn', 'musicTempoPop'], ['musikKeysBtn', 'musikKeys'], ['mkDetectBtn', 'mkDetect']].map(function(p){
    return {btn: document.getElementById(p[0]), pop: document.getElementById(p[1])};
  });
  function setPop(p, open){
    p.btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    p.pop.classList.toggle('open', open);
  }
  musikPops.forEach(function(p){
    p.btn.addEventListener('click', function(){
      var open = !p.pop.classList.contains('open');
      musikPops.forEach(function(o){ setPop(o, false); });
      setPop(p, open);
    });
    p.pop.addEventListener('click', function(e){
      var b = e.target.closest('button');
      if(b && p.pop.id !== 'musicTempoPop') setPop(p, false);
    });
  });
  document.addEventListener('pointerdown', function(e){
    musikPops.forEach(function(p){ if(p.pop.classList.contains('open') && !p.pop.contains(e.target) && !p.btn.contains(e.target)) setPop(p, false); });
  });
  // Capture: Escape closes the popover only, not also the open Abschnitt (js/beats.js); a field in it
  // takes the first Escape itself (it drops what was typed).
  document.addEventListener('keydown', function(e){
    if(e.key !== 'Escape') return;
    musikPops.forEach(function(p){
      if(!p.pop.classList.contains('open') || p.pop.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
      setPop(p, false);
      p.btn.focus();
      e.stopImmediatePropagation();
    });
  }, true);
