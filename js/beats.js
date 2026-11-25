"use strict";

/* ---------- Musik & Takte (#2041, #2096, #2081) ----------
   The beats are the source (state.beats; js/state.js has the shape of state.music): the app's own AI
   (#2155) finds them and each section's 1, Essentia in the dance's tempo where it can't load (js/beats-
   worker.js); the user corrects them.
   Each section has its dance and beats per bar; the user marks a 1 once, and from it every per-th
   beat starts a bar — back to the section's start and on to the next 1 or the section's end.
   "Klicks", "Jetzt", "Alle Marken auf Schläge rücken", the bar in the playbar and the Phrasierung on
   the Schritte sheets use them. The Musik page (#2275, below) lists the sections and opens one to
   work on. Everything runs in this browser; the song never leaves it. */

  var beatSnapAllBtn = document.getElementById('beatSnapAllBtn');
  var beatClickBtn = document.getElementById('beatClickBtn'), dockClickBtn = document.getElementById('dockClickBtn');
  var musikStatusEl = document.getElementById('musikStatus');
  var BEATS_WORKER_URL = document.currentScript.src.replace('beats.js', 'beats-worker.js'); // same ?v=
  var BEAT_CLICK_KEY = 'aufstellung-beat-click';
  var BEAT_SNAP_MAX = 0.3; // s — further from any beat (a pause in the music) a time stays as it is
  var BAR_SLACK = 0.05; // s — a bar this close before a Bild's mark already counts to the next Bild

  var beatClickOn = false; // "Klicks" (#2146) in the Marker dialog and the view, kept under BEAT_CLICK_KEY
  try{
    beatClickOn = localStorage.getItem(BEAT_CLICK_KEY) === '1';
  }catch(e){}

  function roundMs(t){ return Math.round(t * 1000) / 1000; }
  function byNum(a, b){ return a - b; }
  function median(a){ a = a.slice().sort(byNum); return a.length ? a[a.length >> 1] : 0; }
  function inRange(t, a, b){ return t >= a && t < b; }
  // The index of the first value in sorted arr not below t.
  function lowerBound(arr, t){
    var lo = 0, hi = arr.length;
    while(lo < hi){ var mid = (lo + hi) >> 1; if(arr[mid] < t) lo = mid + 1; else hi = mid; }
    return lo;
  }
  // The value in a sorted array nearest to t, or null.
  function nearestIn(arr, t){
    if(!arr || !arr.length) return null;
    var i = Math.min(lowerBound(arr, t), arr.length - 1);
    return i > 0 && Math.abs(arr[i - 1] - t) <= Math.abs(arr[i] - t) ? arr[i - 1] : arr[i];
  }

  /* ---------- the sections and their bars ---------- */

  // What follows from state.beats and state.music, worked out again when one of them or the song's
  // length changes: {secs, bars, starts}. secs: [{k, start, end, key, dance, per, beats, ones, bars}];
  // bars: every bar in song order, {t (its 1), n (counted from 1 in its section), end, i (its beat's
  // index in sec.beats), p (Phrasierung), f (Figur), sec}; starts: the times of the bars' 1s.
  var musicMemo = {};
  function music(){
    var dur = songDur(), c = musicMemo;
    if(c.beats === state.beats && c.music === state.music && c.dur === dur) return c;
    var m = state.music, phrases = m ? m.phrases : {}, figures = m && m.figures || {};
    var list = (m ? m.sections : [{t: 0}]).filter(function(s, k){ return !k || !dur || s.t < dur - 0.5; });
    var all = beatsWithCuts(state.beats || [], list); // js/state.js: each cut is a beat
    c = musicMemo = {beats: state.beats, music: state.music, dur: dur, all: all, bars: [], starts: new Set()};
    c.secs = list.map(function(s, k){
      var start = k ? s.t : 0, end = k + 1 < list.length ? list[k + 1].t : (dur || Infinity), d = danceByKey(s.dance);
      var sec = {k: k, start: start, end: end, key: s.dance || '', dance: d, name: s.name || '', per: s.per || (d ? d.per : 4), beats: all.slice(lowerBound(all, start), lowerBound(all, end))};
      var b = sec.beats, per = sec.per, at = [];
      sec.ones = (m ? m.ones : []).filter(function(t){ return inRange(t, start, end); });
      var idx = sec.ones.map(function(t){ return b.indexOf(t); }).filter(function(i){ return i >= 0; });
      if(idx.length) for(var i = idx[0] - per; i >= 0; i -= per) at.unshift(i);
      idx.forEach(function(o, j){ for(var i = o; i < (j + 1 < idx.length ? idx[j + 1] : b.length); i += per) at.push(i); });
      // The last bar ends a beat after the section's last beat (or at its end, if that comes first).
      var tail = b.length > 1 ? Math.min(end, b[b.length - 1] + (b[b.length - 1] - b[0]) / (b.length - 1)) : end;
      sec.bars = at.map(function(i, n){
        return {t: b[i], n: n + 1, i: i, p: phrases[b[i]] || '', f: figures[b[i]] || '', sec: sec, end: n + 1 < at.length ? b[at[n + 1]] : i + per < b.length ? b[i + per] : tail};
      });
      sec.bars.forEach(function(bar){ c.bars.push(bar); c.starts.add(bar.t); });
      return sec;
    });
    return c;
  }
  // Every beat, the cuts included — what is drawn, clicked and counted.
  function allBeats(){ return music().all; }
  function isCut(t){ return music().secs.some(function(s){ return s.k && s.start === t; }); }
  function secAt(t){
    var secs = music().secs;
    for(var k = secs.length - 1; k > 0; k--) if(t >= secs[k].start) return secs[k];
    return secs[0];
  }
  // The bar playing at song time t, or null (before a section's first bar, in one without a 1).
  function barAt(t){
    var bars = music().bars, lo = 0, hi = bars.length;
    while(lo < hi){ var mid = (lo + hi) >> 1; if(bars[mid].t <= t + 0.02) lo = mid + 1; else hi = mid; }
    var b = bars[lo - 1];
    return b && t < b.end ? b : null;
  }
  function barOf(t){ return music().bars.filter(function(b){ return b.t === t; })[0] || null; }
  function danceLabel(sec){ return sec.dance ? sec.dance.name : sec.key === DANCE_OTHER ? 'anderer Tanz' : ''; }
  // What a section is called (#2274): its own name from the Musik page, else its dance.
  function secName(sec){ return sec.name || danceLabel(sec); }
  function secTitle(sec){ var d = secName(sec); return 'Abschnitt ' + (sec.k + 1) + (d ? ' (' + d + ')' : ''); }
  // The sections' labels, „2. Tango“: counted per name, the same name right after goes on; '' for a
  // nameless one, which doesn't break a run either. The Musik page and bildAbschnitte() share them.
  function secLabels(secs){
    var counts = {}, prev = null;
    return secs.map(function(sec){
      var name = secName(sec), key = name.toLowerCase();
      if(!name) return '';
      if(key !== prev) counts[key] = (counts[key] || 0) + 1;
      prev = key;
      return counts[key] + '. ' + name;
    });
  }
  /* The Abschnitte as the Bilder list, Ablauf, PDF, video and videos show them: [{idx, name, label}] —
     idx: its first Bild, label: „2. Tango“, counted per name (the same name right after goes on).
     With music (#2274) a Bild belongs to the section its mark lies in (sectionIndexAt: one reached
     right at a cut starts the next) and the Abschnitt has the section's name and label, as the Musik
     page lists it; without, a Bild's own Abschnitt text (f.category) starts one, as before. */
  function bildAbschnitte(){
    var out = [], counts = {}, prev = null, times = state.music ? syncTimes() : null, t = 0; // js/stage.js
    var secs = state.music ? music().secs : null, cuts = secs && secs.map(function(sec){ return {t: sec.start}; }), labels = secs && secLabels(secs);
    state.formations.forEach(function(f, i){
      var name, label, k;
      if(secs){
        if(times[i] !== null) t = times[i];
        k = sectionIndexAt(cuts, t);
        name = secName(secs[k]);
        label = labels[k];
      }else name = (f.category || '').trim();
      var key = secs ? label : name.toLowerCase();
      if(!name || key === prev) return; // nameless: still the Abschnitt before
      prev = key;
      if(!secs){ counts[key] = (counts[key] || 0) + 1; label = counts[key] + '. ' + name; }
      out.push({idx: i, name: name, label: label});
    });
    return out;
  }
  function secTitles(list){ return list.map(secTitle).join(', '); }
  // A section's tempo from its beats: {text, off}; off: outside its dance's tempo — detection heard
  // half or double time, or the dance is another one. null with fewer than 5 beats.
  function sectionTempo(sec){
    var g = sec.beats;
    if(g.length < 5) return null;
    var bpm = 60 / median(g.slice(1).map(function(t, i){ return t - g[i]; })), d = sec.dance;
    var off = !!d && (bpm < d.lo * 0.94 || bpm > d.hi * 1.06);
    return {off: off, text: (bpm / sec.per).toFixed(1).replace('.', ',') + ' Takte pro Minute' + (off ? ', üblich ' + Math.round(d.lo / sec.per) + '–' + Math.round(d.hi / sec.per) : '')};
  }

  /* ---------- changes ---------- */

  // A copy of m (state.music by default) to change.
  function musicCopy(m){
    if(m === undefined) m = state.music;
    return {sections: m ? m.sections.map(function(s){ return Object.assign({}, s); }) : [{t: 0}], ones: m ? m.ones.slice() : [], phrases: m ? Object.assign({}, m.phrases) : {}, figures: m ? Object.assign({}, m.figures) : {}, named: !!(m && m.named)};
  }
  // Every change ends here. live: true during a drag (saved when it ends), 'soon' while typing.
  function setMusic(beats, m, live){
    if(!musikCanEdit()){ renderMusikView(); return; } // a view-only link (js/share.js)
    var mu = sanitizeMusic({beats: beats, music: m, formations: state.formations}); // 1s and Phrasierung only where a beat is; the Bilder name new sections (#2274)
    state.beats = mu.beats;
    state.music = mu.music;
    if(live === 'soon') saveStateDebounced(); else if(!live) saveState();
    renderBeats();
  }
  // m with the 1, Phrasierung and Figur at time a moved to b (dropped for b null).
  function carryMarks(m, a, b){
    if(m.ones.indexOf(a) !== -1){ m.ones = m.ones.filter(function(t){ return t !== a; }); if(b !== null) m.ones.push(b); }
    Object.keys(BAR_TEXTS).forEach(function(key){
      var x = m[key];
      if(x[a]){ if(b !== null && !x[b]) x[b] = x[a]; delete x[a]; }
    });
    return m;
  }
  // m without the 1s, Phrasierung and Figuren from a to b (their beats are about to go).
  function musicWithout(m, a, b){
    m.ones = m.ones.filter(function(t){ return !inRange(t, a, b); });
    Object.keys(BAR_TEXTS).forEach(function(key){
      Object.keys(m[key]).forEach(function(t){ if(inRange(+t, a, b)) delete m[key][t]; });
    });
    return m;
  }
  // Section k's beats, 1s and Phrasierung d s later (earlier for d < 0), from base ({beats, music}
  // as before a drag): {beats, music, d}. d stops short of the neighbours' beats; a cut the beats
  // cross gives way. null without beats.
  function shiftedSection(base, k, d){
    var beats = base.beats || [], m = musicCopy(base.music), secs = m.sections;
    var start = k ? secs[k].t : 0, end = k + 1 < secs.length ? secs[k + 1].t : Infinity, i0 = lowerBound(beats, start), i1 = lowerBound(beats, end);
    if(i0 === i1) return null;
    var first = k ? start : beats[i0]; // a cut is its section's first beat (beatsWithCuts)
    var lo = Math.min(0, (i0 ? beats[i0 - 1] + 0.05 : 0) - first), hi = Math.max(0, Math.min(i1 < beats.length ? beats[i1] : Infinity, end) - 0.05 - beats[i1 - 1]);
    d = Math.min(hi, Math.max(lo, d));
    function mv(t){ return inRange(t, start, end) ? roundMs(t + d) : t; }
    var out = beats.map(mv);
    if(k) secs[k].t = roundMs(start + d);
    if(k && secs[k].t < secs[k - 1].t + 0.5) return null; // would swallow the section before
    m.ones = m.ones.map(mv);
    Object.keys(BAR_TEXTS).forEach(function(key){
      var moved = {};
      Object.keys(m[key]).forEach(function(t){ moved[mv(+t)] = m[key][t]; });
      m[key] = moved;
    });
    return {beats: out, music: m, d: d};
  }

  /* ---------- detection: the app's own AI, Essentia as the fallback ---------- */

  // The app's own AI (#2155; js/beatnet.js, models/beatnet.onnx) hears beats and bar starts, told the
  // section's dance; the beats are then searched in that dance's tempo, so it can't count half or
  // double time, and its bar starts give the 1. onnxruntime-web comes from the CDN: offline, the old
  // Essentia search in the dance's tempo takes over (js/beats-worker.js).
  var ORT_URL = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.30.0/dist/';
  var JS_BASE = document.currentScript.src.replace(/beats\.js.*$/, '');
  var BEATNET_URL = document.currentScript.src.replace('beats.js', 'beatnet.js'); // same ?v=
  var beatNet = null, aiMemo = null;
  function loadBeatNet(){
    if(!beatNet){
      beatNet = Promise.all([import(ORT_URL + 'ort.wasm.bundle.min.mjs'), import(BEATNET_URL)]).then(function(mods){
        var ort = mods[0];
        ort.env.wasm.wasmPaths = ORT_URL;
        ort.env.wasm.numThreads = 1; // threads would need cross-origin isolation
        return ort.InferenceSession.create(JS_BASE + '../models/beatnet.onnx', {executionProviders: ['wasm']})
          .then(function(session){ return {ort: ort, bn: mods[1], session: session}; });
      });
      beatNet.catch(function(){ beatNet = null; }); // try again next time
    }
    return beatNet;
  }
  // A section's beats from `from` to r.end and its bar starts among them, as the AI hears them in the
  // section's dance. The song's spectrogram and the AI's activations per dance are kept per song.
  function aiSection(blob, r, from){
    return loadBeatNet().then(function(L){
      var bn = L.bn, id = bn.danceId(r.dance ? r.dance.key : '');
      if(!aiMemo || aiMemo.blob !== blob) aiMemo = {blob: blob, spect: songMono(blob, bn.SR).then(bn.logMel), acts: {}};
      if(!aiMemo.acts[id]) aiMemo.acts[id] = aiMemo.spect.then(function(sp){ return bn.activations(L.ort, L.session, sp, id); });
      return aiMemo.acts[id].then(function(act){
        var f0 = Math.floor(from * bn.FPS), f1 = Math.min(act.beat.length, Math.ceil(r.end * bn.FPS)), d = r.dance;
        var beat = act.beat.subarray(f0, f1);
        var ticks = d ? bn.dpBeats(beat, d.lo * 0.9, d.hi * 1.1) : bn.peaks(beat);
        var ph = bn.barPhase(ticks, act.down.subarray(f0, f1), r.per);
        ticks = ticks.map(function(t){ return roundMs(t + f0 / bn.FPS); });
        return {ticks: ticks, downs: ph === null ? [] : ticks.filter(function(t, i){ return i % r.per === ph; })};
      });
    });
  }
  /* Grenzen erkennen (#2193): a second, small AI (models/dancenet.onnx; dance.py in the training
     folder) tells from 8 s of song which dance plays there — from the beat AI's beats and bar starts
     with the dance unknown, as a tempogram, and from the sound. Once a second over the whole song;
     then the likeliest run of dances where every change costs DANCE_SWITCH: its changes are the
     Grenzen, its dances the sections'. */
  var DANCE_WIN = 400, DANCE_FEATS = 400, DANCE_SWITCH = 6, DANCE_KEYS = [DANCE_OTHER, 'langsam', 'wiener', 'tango', 'slow', 'quick', 'samba', 'cha', 'rumba', 'paso', 'jive'];
  var danceNet = null;
  function loadDanceNet(){
    if(!danceNet){
      danceNet = loadBeatNet().then(function(L){
        return L.ort.InferenceSession.create(JS_BASE + '../models/dancenet.onnx', {executionProviders: ['wasm']});
      });
      danceNet.catch(function(){ danceNet = null; });
    }
    return danceNet;
  }
  // dance.py feats(): autocorrelation of the beat curve at 0.2–3 s and of the bar start curve at
  // 0.8–6 s (every 2nd frame), then the window's mean log-mel / 5 — for the window from frame o.
  function danceFeats(beat, down, spect, o, out){
    var k = 0;
    function autocorr(x, lo, hi, step){
      var mean = 0, e = 1e-6;
      for(var i = 0; i < DANCE_WIN; i++) mean += x[o + i] / DANCE_WIN;
      for(i = 0; i < DANCE_WIN; i++) e += (x[o + i] - mean) * (x[o + i] - mean);
      for(var L = lo; L <= hi; L += step){
        var s = 0;
        for(i = 0; i + L < DANCE_WIN; i++) s += (x[o + i] - mean) * (x[o + i + L] - mean);
        out[k++] = s / e;
      }
    }
    autocorr(beat, 10, 150, 1);
    autocorr(down, 40, 300, 2);
    for(var m = 0; m < 128; m++){
      var s = 0;
      for(var i = 0; i < DANCE_WIN; i++) s += spect[(o + i) * 128 + m];
      out[k++] = s / DANCE_WIN / 5;
    }
    return k;
  }
  // The likeliest class per step when a change of class costs `sw` (log units) — dance.py viterbi().
  function danceRun(logp, n, K, sw){
    var score = new Float64Array(K), back = [], k;
    for(k = 0; k < K; k++) score[k] = logp[k];
    for(var t = 1; t < n; t++){
      var best = 0;
      for(k = 1; k < K; k++) if(score[k] > score[best]) best = k;
      var b = new Int8Array(K), next = new Float64Array(K);
      for(k = 0; k < K; k++){
        var stay = score[k], jump = score[best] - sw;
        b[k] = stay >= jump ? k : best;
        next[k] = Math.max(stay, jump) + logp[t * K + k];
      }
      back.push(b); score = next;
    }
    var path = [0];
    for(k = 1; k < K; k++) if(score[k] > score[path[0]]) path[0] = k;
    for(t = n - 1; t > 0; t--) path.push(back[t - 1][path[path.length - 1]]);
    return path.reverse();
  }
  // The sections the AI hears in the song: [{t, dance}], a cut on the beat nearest it where beats are.
  function aiFindSections(blob){
    return Promise.all([loadBeatNet(), loadDanceNet()]).then(function(r){
      var L = r[0], session = r[1], bn = L.bn;
      if(!aiMemo || aiMemo.blob !== blob) aiMemo = {blob: blob, spect: songMono(blob, bn.SR).then(bn.logMel), acts: {}};
      if(!aiMemo.acts[0]) aiMemo.acts[0] = aiMemo.spect.then(function(sp){ return bn.activations(L.ort, L.session, sp, 0); });
      return Promise.all([aiMemo.spect, aiMemo.acts[0]]).then(function(x){
        var spect = x[0], act = x[1], T = act.beat.length, n = Math.ceil(T / bn.FPS), feats = new Float32Array(n * DANCE_FEATS);
        if(T < DANCE_WIN) return [{t: 0}]; // under 8 s: nothing to tell apart
        for(var c = 0; c < n; c++) danceFeats(act.beat, act.down, spect, Math.min(Math.max(0, c * bn.FPS - DANCE_WIN / 2), T - DANCE_WIN), feats.subarray(c * DANCE_FEATS));
        return session.run({feats: new L.ort.Tensor('float32', feats, [n, DANCE_FEATS])}).then(function(res){
          var z = res.logits.data, K = DANCE_KEYS.length, logp = new Float64Array(n * K);
          for(var t = 0; t < n; t++){
            var mx = -Infinity, sum = 0, k;
            for(k = 0; k < K; k++) mx = Math.max(mx, z[t * K + k]);
            for(k = 0; k < K; k++) sum += Math.exp(z[t * K + k] - mx);
            for(k = 0; k < K; k++) logp[t * K + k] = z[t * K + k] - mx - Math.log(sum);
          }
          var path = danceRun(logp, n, K, DANCE_SWITCH), out = [{t: 0, dance: DANCE_KEYS[path[0]]}];
          for(t = 1; t < n; t++) if(path[t] !== path[t - 1]){
            var at = t, near = nearestIn(state.beats, at);
            out.push({t: near !== null && Math.abs(near - at) < 0.5 ? near : at, dance: DANCE_KEYS[path[t]]});
          }
          return out;
        });
      });
    });
  }
  function songMono(blob, sr){
    return blob.arrayBuffer().then(function(buf){
      return new OfflineAudioContext(1, 1, sr).decodeAudioData(buf);
    }).then(function(audio){
      var off = new OfflineAudioContext(1, Math.ceil(audio.duration * sr), sr);
      var src = off.createBufferSource();
      src.buffer = audio; src.connect(off.destination); src.start();
      return off.startRendering();
    }).then(function(r){ return r.getChannelData(0); });
  }
  // What hangs on a section's bars: Phrasierung and Figur {t, p, f} (also those a changed dance left
  // off its bar starts), and the Bilder standing on one of its bar lines (#2180) — taken before
  // "Neu erkennen", so they can follow onto the new bars.
  function barTies(sec){
    var lines = sec.bars.map(function(b){ return b.t; }), m = state.music || {}, ph = m.phrases || {}, fi = m.figures || {};
    if(lines.length) lines.push(sec.bars[lines.length - 1].end);
    return {
      texts: Object.keys(Object.assign({}, ph, fi)).filter(function(t){ return inRange(+t, sec.start, sec.end); })
        .map(function(t){ return {t: +t, p: ph[t] || '', f: fi[t] || ''}; }).sort(function(a, b){ return a.t - b.t; }),
      bilder: state.formations.filter(function(f){
        var t = formationTime(f);
        return t !== null && lines.some(function(x){ return Math.abs(x - t) < 0.006; });
      })
    };
  }
  // Finds the beats of the given sections (from music().secs), one after the other. Each section's
  // beats replace only its own, and each is saved as soon as it is done. With the AI loaded, every
  // section also gets its 1 — but where Phrasierung, Figuren or Bilder hang on the bars, the old 1s
  // stay (where a new beat is) and those follow onto the nearest new bar.
  var detectJob = null;
  function detectSections(list){
    if(detectJob || !state.song || !state.song.blob || !list.length) return;
    var song = state.song, worker = null, mono = null, ai = true, found = 0, carry = {ones: 0, texts: 0, bilder: 0, lostTexts: 0, lostBilder: 0};
    var todo = list.map(function(s){ return {k: s.k, start: s.start, end: s.end, dance: s.dance, per: s.per}; });
    detectJob = {i: 0, n: todo.length, k: todo[0].k};
    mtSay('');
    renderMusikView();
    // Essentia in the section's dance tempo, the song decoded at 44.1 kHz only when it's needed.
    function essentiaTicks(r, from){
      return (mono ? Promise.resolve(mono) : songMono(song.blob, 44100).then(function(m){ return (mono = m); })).then(function(mo){
        var d = r.dance, samples = mo.slice(Math.floor(from * 44100), Math.floor(Math.min(r.end, mo.length / 44100) * 44100));
        if(!worker) worker = new Worker(BEATS_WORKER_URL);
        return new Promise(function(resolve, reject){
          worker.onmessage = function(e){ if(e.data.error) reject(new Error(e.data.error)); else resolve(e.data); };
          worker.onerror = function(e){ reject(new Error(e.message || 'Worker')); };
          worker.postMessage({id: r.k, samples: samples, minTempo: d ? Math.round(d.lo * 0.9) : 40, maxTempo: d ? Math.round(d.hi * 1.1) : 208}, [samples.buffer]);
        });
      }).then(function(res){ return {ticks: res.ticks.map(function(t){ return roundMs(t + from); }), downs: []}; });
    }
    todo.reduce(function(chain, r, i){
      return chain.then(function(){
        if(state.song !== song) return; // song swapped meanwhile
        detectJob.i = i; detectJob.k = r.k;
        renderMusikView();
        var from = r.k ? Math.max(0, r.start - 1) : 0; // a beat before the cut, to hear the beat it should sit on
        var heard = ai ? aiSection(song.blob, r, from).catch(function(err){
          console.warn('KI nicht verfügbar – Essentia übernimmt', err);
          ai = false;
        }) : null;
        return Promise.resolve(heard).then(function(h){ return h || essentiaTicks(r, from); }).then(function(h){
          if(state.song !== song) return;
          var old = music().secs[r.k], ties = old ? barTies(old) : {texts: [], bilder: []}, tied = ties.texts.length || ties.bilder.length;
          var ticks = h.ticks, m = musicWithout(musicCopy(), r.start, r.end), start = r.start;
          var near = r.k ? nearestIn(ticks, r.start) : null, half = ticks.length > 1 ? (ticks[ticks.length - 1] - ticks[0]) / (ticks.length - 1) / 2 : 0;
          if(near !== null && Math.abs(near - r.start) < Math.max(CUT_BEAT_GAP, half) && m.sections[r.k]){ start = near; m.sections[r.k].t = near; } // the cut onto the beat heard there, as it is the section's first
          ticks = ticks.filter(function(t){ return inRange(t, start, r.end); });
          // The value in arr within tol (half a beat) of t, or null.
          function onto(arr, t, tol){ var x = nearestIn(arr, t); return x !== null && Math.abs(x - t) < (tol || half) ? x : null; }
          var kept = tied ? old.ones.map(function(t){ return onto(ticks, t); }).filter(function(t){ return t !== null; }) : [];
          var one = h.downs.filter(function(t){ return t >= start && t < r.end; })[0];
          if(kept.length){ m.ones = m.ones.concat(kept); carry.ones++; } else if(one !== undefined) m.ones.push(one);
          var beats = (state.beats || []).filter(function(t){ return !inRange(t, Math.min(start, r.start), r.end); }).concat(ticks).sort(byNum);
          found += ticks.length;
          beats = beats.filter(function(t, x){ return !x || t - beats[x - 1] > 0.08; });
          if(!tied){ setMusic(beats, m); return; }
          setMusic(beats, m, true); // for the new bars; saved below
          var bars = music().secs[r.k].bars, starts = bars.map(function(b){ return b.t; }), lines = bars.length ? starts.concat([bars[bars.length - 1].end]) : [];
          var halfBar = bars.length ? (bars[bars.length - 1].end - bars[0].t) / bars.length / 2 : 0; // texts may move that far, Bilder only half a beat
          var m2 = musicCopy();
          ties.texts.forEach(function(b){
            var t = onto(starts, b.t, halfBar);
            if(t === null || m2.phrases[t] || m2.figures[t]){ carry.lostTexts++; return; }
            if(b.p) m2.phrases[t] = b.p;
            if(b.f) m2.figures[t] = b.f;
            carry.texts++;
          });
          ties.bilder.forEach(function(f){
            var t = onto(lines, formationTime(f));
            if(t === null || (typeof bildLockHolder === 'function' && bildLockHolder(f.id))){ carry.lostBilder++; return; } // js/share.js (#2076)
            f.time = snapTime(t); // js/marker.js
            carry.bilder++;
          });
          setMusic(state.beats, m2);
          if(ties.bilder.length) refreshMarks(); // js/marker.js
        });
      });
    }, Promise.resolve()).then(function(){
      var off = music().secs.filter(function(s){ return (sectionTempo(s) || {}).off; });
      var moved = [carry.texts && carry.texts + (carry.texts === 1 ? ' Takt' : ' Takte') + ' mit Phrasierung/Figur', carry.bilder && carry.bilder + (carry.bilder === 1 ? ' Bild' : ' Bilder')].filter(Boolean);
      var lost = [carry.lostTexts && carry.lostTexts + '× Phrasierung/Figur weggefallen', carry.lostBilder && carry.lostBilder + (carry.lostBilder === 1 ? ' Bild steht' : ' Bilder stehen') + ' nicht mehr auf einer Taktgrenze'].filter(Boolean);
      mtSay(found + ' Schläge gefunden' + (ai ? ', mit KI' + (carry.ones ? '. ' : ' – die 1 hat sie auch gleich vorgeschlagen. ') : '. Die KI ließ sich nicht laden (offline?), darum die einfache Erkennung im Tempo des Tanzes. ')
        + (carry.ones ? 'Wo schon etwas an den Takten hing, ist deine 1 geblieben. ' : '')
        + (moved.length ? 'Auf die neuen Takte mitgenommen: ' + moved.join(' und ') + '. ' : '')
        + (lost.length ? 'Die Takte liegen dort jetzt anders: ' + lost.join(', ') + ' – prüfen oder Rückgängig (Strg+Z). ' : '')
        + (off.length ? 'Achtung: In ' + secTitles(off) + ' passt das Tempo nicht zum Tanz – Tanz prüfen, dann dort „Schläge neu erkennen“.' : ''));
    }).catch(function(err){
      console.error('Schläge erkennen fehlgeschlagen', err);
      mtSay('Erkennen hat nicht geklappt: ' + (err && err.message || err));
    }).then(function(){
      if(worker) worker.terminate();
      detectJob = null;
      renderBeats();
    });
  }

  /* ---------- Klicks, "Jetzt", marks onto the bars ---------- */

  function renderBeats(){
    var has = !!state.beats;
    beatSnapAllBtn.hidden = !has;
    beatSnapAllBtn.textContent = has && music().bars.length ? 'Alle Bild-Marken auf Taktgrenzen rücken' : 'Alle Bild-Marken auf Schläge rücken';
    [beatClickBtn, dockClickBtn].forEach(function(btn){
      btn.disabled = !has;
      btn.setAttribute('aria-pressed', beatClickOn ? 'true' : 'false');
      btn.title = has ? 'Beim Abspielen jeden Schlag mitklicken, die 1 höher' : 'Erst Schläge erkennen (Musik)';
    });
    syncBeatClicks(); // beats set or removed while the song plays
    updatePlaybarBar();
    drawDockTimeline();
    if(typeof updateBildBar === 'function'){ updateBildBar(); updateFilmMarks(); } // js/marker.js, js/formations.js
    renderMusikView();
  }
  // A time set from the play position ("Jetzt", a Bild added while paused) on the nearest beat.
  function nearestBeat(t, maxDist){
    var b = nearestIn(allBeats(), t);
    return b !== null && Math.abs(b - t) <= maxDist ? b : null;
  }
  function beatSnap(t){
    var b = nearestBeat(t, BEAT_SNAP_MAX);
    return b === null ? t : b;
  }
  // Inside the bars a Bild sits on the line between two of them (#2180): the nearer end of the bar
  // playing at t, or null where no bar plays.
  function nearestBarLine(t){
    var b = barAt(t);
    return !b ? null : t - b.t <= b.end - t ? b.t : b.end;
  }
  // Where a Bild goes — "Jetzt", a typed time, a Bild added while paused: on a bar line, outside the
  // bars on a beat; a free time only where there is neither (#2187).
  function bildSnap(t){
    var b = nearestBarLine(t);
    return b === null ? beatSnap(t) : b;
  }
  // The bar line after (dir 1) or before (dir -1) a Bild's mark t, for − / +; outside the bars the
  // next beat (#2187), null without beats. The 0.02 / 0.03 s step past t: a mark keeps 0.01 s
  // (snapTime), so it may sit just off its line.
  function stepBildMark(t, dir){
    var b = barAt(dir > 0 ? t + 0.02 : t - 0.03);
    if(b) return dir > 0 ? b.end : b.t;
    var beats = allBeats() || [], i = lowerBound(beats, dir > 0 ? t + 0.02 : t - 0.02), beat = beats[dir > 0 ? i : i - 1];
    return beat === undefined ? null : beat;
  }
  // "T. 12|13" for a mark on the line between bars 12 and 13, '' off the bar lines.
  function barLineLabel(t){
    if(t === null || !state.music) return '';
    var before = null, after = null;
    music().bars.forEach(function(b){
      if(Math.abs(b.end - t) < 0.006) before = b;
      if(Math.abs(b.t - t) < 0.006) after = b;
    });
    return before || after ? 'T. ' + (before ? before.n : '') + '|' + (after ? after.n : '') : '';
  }
  // Moves every Bild mark onto its nearest bar line, outside the bars onto its nearest beat (marks
  // in a pause of the music stay).
  function snapAllMarks(){
    var moved = 0;
    state.formations.forEach(function(f){
      var t = formationTime(f), b = t === null ? null : nearestBarLine(t);
      if(b === null && t !== null) b = nearestBeat(t, BEAT_SNAP_MAX);
      if(b !== null && Math.abs(b - t) > 0.006){ f.time = snapTime(b); moved++; } // snapTime() keeps 0.01 s
    });
    if(moved){ saveState(); refreshMarks(); } // js/marker.js
    mtSay(moved ? moved + (moved === 1 ? ' Marke' : ' Marken') + ' auf Taktgrenze oder Schlag gerückt.' : 'Alle Marken liegen schon auf Taktgrenzen oder Schlägen.');
  }
  beatSnapAllBtn.addEventListener('click', snapAllMarks);

  /* While the song plays — on any page, the dock has the toggle too (#2267) — a short click on every
     beat, the 1 higher. */
  var clickCtx = null, clickTimer = null, clickedUntil = 0;
  function clickTick(){
    var now = songAudioEl.currentTime, until = now + 0.12, rate = songAudioEl.playbackRate || 1, starts = music().starts;
    allBeats().forEach(function(t){
      if(t <= clickedUntil || t < now || t > until) return;
      var at = clickCtx.currentTime + (t - now) / rate, o = clickCtx.createOscillator(), g = clickCtx.createGain();
      o.frequency.value = starts.has(t) ? 2500 : 1500;
      g.gain.setValueAtTime(0.4, at); g.gain.exponentialRampToValueAtTime(0.001, at + 0.04);
      o.connect(g); g.connect(clickCtx.destination); o.start(at); o.stop(at + 0.05);
    });
    clickedUntil = until;
  }
  // Starts or stops the clicks to match the toggle, the beats and playback — also mid-song.
  function syncBeatClicks(){
    var run = beatClickOn && !!state.beats && !songAudioEl.paused;
    if(run === !!clickTimer) return;
    clearInterval(clickTimer);
    clickTimer = null;
    if(!run) return;
    clickCtx = clickCtx || new (window.AudioContext || window.webkitAudioContext)();
    clickCtx.resume();
    clickedUntil = songAudioEl.currentTime - 0.01;
    clickTimer = setInterval(clickTick, 40);
    clickTick(); // a beat right at the start is not past yet when the first interval fires
  }
  ['play', 'pause', 'ended'].forEach(function(t){ songAudioEl.addEventListener(t, syncBeatClicks); });
  songAudioEl.addEventListener('seeking', function(){ clickedUntil = songAudioEl.currentTime - 0.01; });
  function toggleClicks(){
    beatClickOn = !beatClickOn;
    try{ localStorage.setItem(BEAT_CLICK_KEY, beatClickOn ? '1' : '0'); }catch(e){}
    renderBeats();
  }
  beatClickBtn.addEventListener('click', toggleClicks);
  dockClickBtn.addEventListener('click', toggleClicks);

  /* ---------- the bar in the playbar, the Phrasierung on the Schritte sheets ---------- */

  /* The bar being heard in the main playbar: its number in the section, Phrasierung and Figur — while
     anything plays the song, paused, and at the selected Bild. playback.js calls this with every
     timeline update; while the song plays a frame loop keeps it current ("Nur Musik" too). */
  var playbarBarEl = document.getElementById('playbarBar'), playbarBarShown = null, playTimeEl = document.getElementById('playTime');
  function updatePlaybarBar(){
    var b = null, dur = songDur(), t = dur ? (!songAudioEl.paused ? heardSongTime() : pausedAt ? pausedAt.songTime : playbackStartTime()) : 0; // js/playback.js
    if(typeof ablaufNow === 'function') ablaufNow(dur && state.music ? t : null); // the phone's Ablauf list follows (js/phone.js)
    playTimeEl.hidden = !dur;
    if(dur) playTimeEl.innerHTML = formatTime(Math.max(0, t), 2) + ' <span>/ ' + formatTime(dur) + '</span>';
    if(state.music && dur) b = barAt(t);
    var label = b ? 'Takt ' + b.n : '', phrase = b ? b.p : '', fig = b ? b.f : '';
    if(playbarBarShown === label + '|' + phrase + '|' + fig) return;
    playbarBarShown = label + '|' + phrase + '|' + fig;
    playbarBarEl.hidden = !label;
    playbarBarEl.textContent = label + (phrase ? ' ' : '');
    playbarBarEl.title = label + (phrase ? ': ' + phrase : '') + (fig ? ' – ' + fig : '');
    if(phrase) playbarBarEl.appendChild(document.createElement('b')).textContent = phrase;
    if(fig) playbarBarEl.append(' ' + fig);
  }
  function barPlayFrame(){
    updatePlaybarBar();
    if(!songAudioEl.paused) requestAnimationFrame(barPlayFrame);
  }
  songAudioEl.addEventListener('play', function(){ requestAnimationFrame(barPlayFrame); });
  ['pause', 'seeked', 'durationchange'].forEach(function(t){ songAudioEl.addEventListener(t, barPlayFrame); });

  // The bars that start from song time t0 up to t1 (a Bild's mark to the next one's); [] without.
  function barsBetween(t0, t1){
    if(!state.music || t0 === null || t1 === null || !(t1 > t0)) return [];
    return music().bars.filter(function(b){ return b.t + BAR_SLACK >= t0 && b.t + BAR_SLACK < t1; });
  }
  // For the Tänzer-Ansicht and the Schritte sheets: the bars from song time t0 to t1 — head: their
  // numbers ("Takt 5–12", a new range where a section starts counting again), runs: bars with the
  // same Phrasierung and Figur folded together ([] without either); null without bars.
  function barPhrasing(t0, t1){
    var bars = barsBetween(t0, t1);
    if(!bars.length) return null;
    var ranges = [], runs = [];
    bars.forEach(function(b, i){
      var r = ranges[ranges.length - 1], last = runs[runs.length - 1];
      if(r && bars[i - 1].sec === b.sec) r[1] = b.n; else ranges.push([b.n, b.n]);
      if(last && last.p === b.p && last.f === b.f) last.to = b.n; else runs.push({from: b.n, to: b.n, p: b.p, f: b.f});
    });
    return {head: 'Takt ' + ranges.map(function(r){ return r[0] === r[1] ? r[0] : r[0] + '–' + r[1]; }).join(' + '),
      runs: bars.some(function(b){ return b.p || b.f; }) ? runs : []};
  }
  // Those runs as a small table, one line each: bar numbers, Phrasierung, Figur — easier to read than
  // one long line. null without Phrasierung and Figuren.
  function barPhrasingTable(ph, cls){
    if(!ph || !ph.runs.length) return null;
    var table = document.createElement('div');
    table.className = cls;
    ph.runs.forEach(function(r){
      [[r.from === r.to ? r.from : r.from + '–' + r.to, 'n'], [r.p, 'p'], [r.f || (r.p ? '' : '–'), 'f']].forEach(function(c){
        var el = table.appendChild(document.createElement('span'));
        el.className = c[1];
        el.textContent = c[0];
      });
    });
    return table;
  }

  /* ---------- the Musik page (#2275) ----------
     On top the song with the one player of the page and a strip of the whole song: the sections as
     coloured bands (a press goes there, a cut can be dragged). Below, the sections as a list; a row
     opens its section under itself (one at a time): its dance, name and beats per bar, its beats over
     the waveform with the Bild-Marken as flags (js/marker.js), the selected beat's and bar's actions,
     and the Bilder in it. A tap on a beat selects it; setting a beat happens at the play position
     ("Schlag hier setzen"), so a tap never has two meanings. Dragging a cut moves it, dragging the
     selected beat moves its whole section, dragging elsewhere scrubs (zoomed in: pans). */
  var musikView = markerBackdrop; // js/marker.js
  var mkListEl = document.getElementById('mkList'), mkEditEl = document.getElementById('mkEdit');
  var mtSecsEl = document.getElementById('mtSecs'), mtNoteEl = document.getElementById('mtNote'), mtProgress = document.getElementById('mtProgress');
  var mtOverview = document.getElementById('mtOverview'), mtLupe = document.getElementById('mtLupe');
  var songPickBtn = document.getElementById('songPickBtn'), songMenuWrap = document.getElementById('songMenuBtn').parentNode;
  var songDurEl = document.getElementById('songDur'), songEmptyHint = document.getElementById('songEmptyHint'), mkPlayer = musikView.querySelector('.mk-player');
  var mkDetectBtn = document.getElementById('mkDetectBtn'), mtFindCutsBtn = document.getElementById('mtFindCutsBtn'), mtDetectBtn = document.getElementById('mtDetectBtn');
  var mkDance = document.getElementById('mkDance'), mkName = document.getElementById('mkName'), mkPer = document.getElementById('mkPer'), mkTempo = document.getElementById('mkTempo');
  var mtCutBtn = document.getElementById('mtCutBtn'), mtCutDelBtn = document.getElementById('mtCutDelBtn'), mkRedetectBtn = document.getElementById('mkRedetectBtn');
  var mtBeatInfo = document.getElementById('mtBeatInfo'), mtBeatDelBtn = document.getElementById('mtBeatDelBtn'), mtOneBtn = document.getElementById('mtOneBtn');
  var mtRestartBtn = document.getElementById('mtRestartBtn'), mtBeatAddBtn = document.getElementById('mtBeatAddBtn');
  var mtShiftBtns = Array.prototype.slice.call(musikView.querySelectorAll('[data-shift]'));
  var mkBarRow = document.getElementById('mkBarRow'), mtPhraseLabel = document.getElementById('mtPhraseLabel'), mtPhrase = document.getElementById('mtPhrase');
  var mtFigure = document.getElementById('mtFigure'), mtFillBtn = document.getElementById('mtFillBtn');
  var mkPlaySecBtn = document.getElementById('mkPlaySecBtn'), mkZoomIn = document.getElementById('markerZoomInBtn'), mkZoomOut = document.getElementById('markerZoomOutBtn');
  var SEC_COLORS = [['--accent', '--accent-wash'], ['--pair', '--pair-wash'], ['--split', '--split-wash']];
  var DANCE_ABBR = {langsam: 'LW', wiener: 'WW', tango: 'TG', slow: 'SF', quick: 'QS', samba: 'SB', cha: 'CC', rumba: 'RB', paso: 'PD', jive: 'JV'}; // the strip's short labels
  var coarseMq = window.matchMedia('(pointer: coarse)');
  // mtOpen: the open section's k (-1: none); mtSel: the selected beat; mtCut: the selected cut (its
  // section's k); mtBar: the bar whose Phrasierung and Figur are shown; mkZoom: {span, start} of the
  // beats' view when zoomed in or paged on, null: the open section from its start.
  var mtOpen = -1, mtSel = null, mtCut = -1, mtBar = null, mtNote = '', mtSeen = {}, mtRaf = 0, mkZoom = null;

  function musikCanEdit(){ return !(typeof isShareReadOnly === 'function' && isShareReadOnly()); } // js/share.js
  function mtSay(text){ mtNote = text; mtNoteEl.textContent = text; }
  function seek(t){
    var dur = songDur();
    if(!dur) return;
    songAudioEl.currentTime = Math.max(0, Math.min(dur - 0.05, t));
    mtSeen.drawn = null;
  }
  // Where an action from the play position lands: paused, the play position; playing, what is heard
  // (minus the Bluetooth delay, js/playback.js, and the moment the press waited in the queue).
  function timeNow(eventTime){
    if(songAudioEl.paused) return songAudioEl.currentTime;
    var lag = eventTime ? Math.min(0.1, Math.max(0, (performance.now() - eventTime) / 1000)) * (songAudioEl.playbackRate || 1) : 0;
    return Math.max(0, heardSongTime() - lag);
  }
  // The beat an action on "the 1" means: paused, the selected one, else the one at the play position;
  // playing, the one heard.
  function beatNow(eventTime){ return songAudioEl.paused && mtSel !== null ? mtSel : nearestIn(allBeats(), timeNow(eventTime)); }
  function mtOpenSec(){ var secs = music().secs; return mtOpen >= 0 && mtOpen < secs.length ? secs[mtOpen] : null; }

  // What a section still needs: [text, kind] — kind 'ok' (✓), 'warn' (a chip) or 'todo' (grey).
  function secStatus(sec){
    if(detectJob && detectJob.k === sec.k) return ['erkenne …', 'todo'];
    if(!sec.key) return ['Tanz wählen', 'todo'];
    if(!sec.beats.length) return ['ohne Schläge', 'todo'];
    if((sectionTempo(sec) || {}).off) return ['Tempo prüfen', 'warn'];
    if(!sec.bars.length) return ['1 fehlt', 'warn'];
    return ['✓', 'ok'];
  }
  function plural(n, one, many){ return n + ' ' + (n === 1 ? one : many); }

  function renderMusikView(){
    if(musikView.hidden) return;
    var has = !!(state.song && state.song.url), mm = music(), dur = songDur();
    mtSeen.state = state; mtSeen.beats = state.beats; mtSeen.music = state.music; mtSeen.dur = dur; mtSeen.drawn = null;
    if(mtOpen >= mm.secs.length) mtOpen = -1;
    if(mtSel !== null && allBeats().indexOf(mtSel) === -1) mtSel = null;
    if(mtCut >= mm.secs.length) mtCut = -1;
    if(mtBar !== null && !barOf(mtBar)) mtBar = null;
    musikView.classList.toggle('is-empty', !has);
    songPickBtn.hidden = has;
    songMenuWrap.hidden = mkPlayer.hidden = mtOverview.hidden = mkListEl.hidden = !has;
    songEmptyHint.hidden = has;
    songDurEl.textContent = has && dur ? '· ' + formatTime(dur, 1) : '';
    if(!has){ mtOpen = -1; renderSecList(mm); renderMarkerList(); return; }
    // „14 Abschnitte · 218 Takte · 38 Bild-Marken“, on the phone „14 · 218 Takte“
    var marks = state.formations.filter(function(f){ return formationTime(f) !== null; }).length;
    musikStatusEl.textContent = mm.secs.length;
    musikStatusEl.appendChild(document.createElement('span')).textContent = mm.secs.length === 1 ? ' Abschnitt' : ' Abschnitte';
    musikStatusEl.append(' · ' + (mm.bars.length ? plural(mm.bars.length, 'Takt', 'Takte') : 'ohne Takte'));
    musikStatusEl.appendChild(document.createElement('span')).textContent = ' · ' + plural(marks, 'Bild-Marke', 'Bild-Marken');
    Array.prototype.forEach.call(musikStatusEl.children, function(s){ s.className = 'mk-long'; });
    var missing = mm.secs.filter(function(s){ return !s.beats.length; }), busy = !!detectJob || findingCuts;
    mtFindCutsBtn.disabled = mtDetectBtn.disabled = busy;
    mtFindCutsBtn.textContent = findingCuts ? 'Höre zu …' : 'Grenzen erkennen lassen';
    mtDetectBtn.textContent = detectJob ? 'Erkenne … ' + (detectJob.i + 1) + '/' + detectJob.n : !state.beats ? 'Schläge erkennen' : missing.length ? 'Fehlende Schläge erkennen' : 'Schläge neu erkennen';
    mtDetectBtn.classList.toggle('btn-accent', !busy && missing.length > 0);
    mkDetectBtn.textContent = busy ? 'Erkenne …' : 'Erkennen';
    mtProgress.hidden = !detectJob;
    if(detectJob){ mtProgress.max = detectJob.n; mtProgress.value = detectJob.i + 0.5; }
    renderSecList(mm);
    renderEditor();
    renderMarkerList(); // js/marker.js — the open section's Bilder
    renderMarkerFlags();
  }

  // One row per section; the open one has the editor (mkEdit) right after it. The editor is never
  // taken out while it stays open, so a field in it keeps its focus.
  function renderSecList(mm){
    var ae = document.activeElement, focusK = ae && ae.classList.contains('mk-sec-head') ? +ae.parentNode.dataset.k : null;
    if(mtOpen < 0 && mkEditEl.parentNode === mtSecsEl) mkListEl.appendChild(mkEditEl);
    mkEditEl.hidden = mtOpen < 0;
    Array.prototype.slice.call(mtSecsEl.querySelectorAll('.mk-sec')).forEach(function(r){ r.remove(); });
    if(!songDur()) return;
    var inPlace = mkEditEl.parentNode === mtSecsEl, dur = songDur(), labels = secLabels(mm.secs);
    var cuts = mm.secs.map(function(s){ return {t: s.start}; }), bilder = mm.secs.map(function(){ return 0; });
    syncTimes().forEach(function(t){ if(t !== null) bilder[sectionIndexAt(cuts, t)]++; }); // js/stage.js, js/state.js
    mm.secs.forEach(function(sec){
      var k = sec.k, open = k === mtOpen, end = Math.min(sec.end, dur), st = secStatus(sec), dance = danceLabel(sec), n = bilder[k];
      var row = document.createElement('div');
      row.className = 'mk-sec' + (open ? ' is-open' : '');
      row.dataset.k = k;
      var head = row.appendChild(document.createElement('button'));
      head.type = 'button';
      head.className = 'mk-sec-head';
      head.setAttribute('aria-expanded', open ? 'true' : 'false');
      if(open) head.setAttribute('aria-controls', 'mkEdit');
      function cell(cls, text){ var el = head.appendChild(document.createElement('span')); el.className = cls; if(text !== undefined) el.textContent = text; return el; }
      cell('mk-chev').appendChild(svgIcon('chevron-right', 14));
      var nameCell = cell('mk-c-name'), dot = nameCell.appendChild(document.createElement('i'));
      dot.className = 'mk-dot';
      dot.style.background = 'var(' + SEC_COLORS[k % 3][0] + ')';
      var txt = nameCell.appendChild(document.createElement('span'));
      txt.className = 'mk-txt';
      var nm = txt.appendChild(document.createElement('span'));
      nm.className = 'mk-nm';
      nm.appendChild(document.createElement('b')).textContent = labels[k] || 'Abschnitt ' + (k + 1);
      if(sec.name && dance) nm.appendChild(document.createElement('em')).textContent = '(' + dance + ')';
      // on the phone under the name: „0:38.7 · 17 Takte · 4/4-Takt · 3 Bilder“
      txt.appendChild(document.createElement('span')).textContent = [formatTime(sec.start, 1), sec.bars.length ? plural(sec.bars.length, 'Takt', 'Takte') : 'ohne Takte', sec.per + '/4-Takt', n ? plural(n, 'Bild', 'Bilder') : 'keine Bilder'].join(' · ');
      txt.lastChild.className = 'mk-meta';
      cell('mk-c-time', formatTime(sec.start, 1) + '–' + formatTime(end, 1));
      cell('mk-c-dance', dance || '–');
      cell('r mk-c-num', String(sec.per));
      cell('r mk-c-num', sec.bars.length ? String(sec.bars.length) : '–');
      cell('r mk-c-num', n ? String(n) : '–');
      var status = cell('mk-c-st').appendChild(document.createElement('span'));
      status.className = 'mk-st is-' + st[1];
      if(st[1] === 'warn') status.appendChild(document.createElement('i')).className = 'mk-warn-ico';
      if(st[0] === 'Tempo prüfen'){ status.appendChild(document.createElement('span')).textContent = 'Tempo '; status.lastChild.className = 'mk-long'; status.append('prüfen'); }
      else status.append(st[0]);
      if(st[1] === 'ok') status.setAttribute('aria-label', 'fertig');
      head.addEventListener('click', function(){ openSec(k); });
      if(inPlace && k <= mtOpen) mtSecsEl.insertBefore(row, mkEditEl); else mtSecsEl.appendChild(row);
    });
    if(mtOpen >= 0 && !inPlace) mtSecsEl.insertBefore(mkEditEl, mtSecsEl.children[mtOpen].nextSibling);
    if(focusK !== null){
      var again = mtSecsEl.querySelector('.mk-sec[data-k="' + focusK + '"] .mk-sec-head');
      if(again) again.focus({preventScroll: true});
    }
  }
  // Opens section k (closes it when it is the open one); paused outside it, the play position goes to
  // its start, so play, "Jetzt" and "Schlag hier setzen" act there.
  function openSec(k){
    mtOpen = mtOpen === k ? -1 : k;
    mtSel = null; mtCut = -1; mkZoom = null; markerSel = null; // js/marker.js
    mtSay('');
    var sec = mtOpenSec();
    mtBar = sec && sec.bars.length ? sec.bars[0].t : null;
    if(sec && songAudioEl.paused && !inRange(songAudioEl.currentTime, sec.start, sec.end)) seek(sec.start);
    renderMusikView();
    var row = mtSecsEl.querySelector('.mk-sec[data-k="' + k + '"]');
    if(row) row.scrollIntoView({block: 'nearest'});
  }

  // The open section's fields and the buttons for what is selected.
  function renderEditor(){
    var sec = mtOpenSec(), ro = !musikCanEdit();
    if(!sec) return;
    var ae = document.activeElement;
    if(ae !== mkDance){
      mkDance.innerHTML = '';
      if(!sec.key) mkDance.add(new Option('Tanz wählen …', ''));
      BEAT_DANCES.forEach(function(d){ mkDance.add(new Option(d.name, d.key)); });
      mkDance.add(new Option('anderer Tanz', DANCE_OTHER));
      mkDance.value = sec.key;
    }
    if(ae !== mkName) mkName.value = sec.name;
    if(ae !== mkPer) mkPer.value = sec.per;
    mkDance.disabled = ro;
    mkName.readOnly = mkPer.readOnly = ro;
    var tempo = sectionTempo(sec);
    mkTempo.hidden = !tempo;
    if(tempo){
      mkTempo.textContent = tempo.text;
      mkTempo.classList.toggle('is-warn', tempo.off);
      if(tempo.off) mkTempo.insertBefore(document.createElement('i'), mkTempo.firstChild).className = 'mk-warn-ico';
    }
    mtCutDelBtn.hidden = !sec.k;
    mkRedetectBtn.textContent = sec.beats.length ? 'Schläge neu erkennen' : 'Schläge erkennen';
    mkRedetectBtn.disabled = !!detectJob || findingCuts;
    var sel = mtSel, own = sel !== null && sec.ones.indexOf(sel) !== -1;
    mtBeatInfo.textContent = '';
    if(sel !== null){ mtBeatInfo.appendChild(document.createElement('b')).textContent = 'Schlag ' + formatTime(sel, 2); mtBeatInfo.append(' gewählt'); }
    else mtBeatInfo.textContent = 'Kein Schlag gewählt';
    mtBeatDelBtn.disabled = sel === null;
    mtOneBtn.disabled = !allBeats().length;
    mtOneBtn.textContent = own ? 'Keine feste 1 mehr' : 'Das ist die 1';
    mtRestartBtn.hidden = !(sel !== null && sec.ones.length && !own);
    mtBeatAddBtn.disabled = !songDur();
    mtShiftBtns.forEach(function(b){ b.disabled = !sec.beats.length; });
    // The bar shown: the one picked, else the selected beat's or the play position's in this section, else its first.
    var b = mtBar !== null ? barOf(mtBar) : null;
    if(!b || b.sec.k !== sec.k){
      b = [mtSel !== null ? barAt(mtSel) : null, barAt(songAudioEl.currentTime), sec.bars[0]].filter(function(x){ return x && x.sec.k === sec.k; })[0] || null;
      mtBar = b ? b.t : null;
    }
    mkBarRow.hidden = !sec.bars.length;
    mtPhraseLabel.textContent = b ? 'Takt ' + b.n : 'Takt';
    mtPhrase.disabled = mtFigure.disabled = mtFillBtn.disabled = !b;
    mtPhrase.readOnly = mtFigure.readOnly = ro;
    if(ae !== mtPhrase) mtPhrase.value = b ? b.p : '';
    if(ae !== mtFigure) mtFigure.value = b ? b.f : '';
    updateZoomBtns();
  }
  function updateZoomBtns(){
    var v = waveView();
    mkZoomOut.disabled = !v || !v.zoomed;
    mkZoomIn.disabled = !v || v.t1 - v.t0 <= 1.01;
  }

  /* ---------- the open section's beats: what is in view ---------- */

  // The open section with 0.3 s around it — by default as much of it as keeps the beats 9 px apart
  // (a finger, 22 px, on touch), from its start; zoomed or paged on, mkZoom. null without one.
  function waveView(){
    var sec = mtOpenSec(), dur = songDur();
    if(!sec || !dur) return null;
    var lo = Math.max(0, sec.start - 0.3), hi = Math.min(dur, Math.min(sec.end, dur) + 0.3), full = hi - lo, g = sec.beats;
    var gap = g.length > 1 ? (g[g.length - 1] - g[0]) / (g.length - 1) : 0, W = mtLupe.clientWidth || 600;
    var span = mkZoom ? mkZoom.span : gap > 0 ? W / (coarseMq.matches ? 22 : 9) * gap : full;
    span = Math.min(full, Math.max(1, span));
    var t0 = Math.min(hi - span, Math.max(lo, mkZoom ? mkZoom.start : lo));
    return {t0: t0, t1: t0 + span, lo: lo, hi: hi, zoomed: span < full - 0.01};
  }
  function wavePct(t){ var v = waveView(); return v ? (t - v.t0) / (v.t1 - v.t0) * 100 : 0; }
  function waveTimeAt(clientX){ var v = waveView(); return v ? timeAtX(mtLupe, clientX, v) : 0; }
  function waveSet(v, span, start){
    mkZoom = {span: span, start: Math.min(v.hi - span, Math.max(v.lo, start))};
    mtSeen.drawn = null;
  }
  // factor < 1 zooms in, around `at` (default: the play position where it is in view).
  function waveZoom(factor, at){
    var v = waveView();
    if(!v) return;
    var span = Math.min(v.hi - v.lo, Math.max(1, (v.t1 - v.t0) * factor)), t = songAudioEl.currentTime;
    if(at === undefined) at = t >= v.t0 && t <= v.t1 ? t : (v.t0 + v.t1) / 2;
    waveSet(v, span, at - (at - v.t0) / (v.t1 - v.t0) * span);
    updateZoomBtns();
  }
  // Pages the view so t is in it (a mark nudged with − / +).
  function waveShow(t){
    var v = waveView();
    if(v && (t < v.t0 || t > v.t1)) waveSet(v, v.t1 - v.t0, t - (v.t1 - v.t0) / 3);
  }

  /* ---------- the page's actions ---------- */

  // The open section after its sections changed: the one that now holds its start.
  function keepOpen(start){ if(start !== null) mtOpen = secAt(start).k; }
  function addCutHere(eventTime){
    var t = roundMs(timeNow(eventTime)), dur = songDur(), m = musicCopy(), near = nearestIn(state.beats, t), open = mtOpenSec();
    if(near !== null && Math.abs(near - t) < CUT_BEAT_GAP) t = near; // a beat right there: the cut is that beat
    if(t < 1 || t > dur - 1){ mtSay('So nah am Anfang oder Ende des Lieds braucht es keine Grenze.'); return; }
    if(m.sections.some(function(s){ return Math.abs(s.t - t) < 1; })){ mtSay('Hier ist schon eine Grenze.'); return; }
    m.sections.push({t: t});
    m.sections.sort(function(a, b){ return a.t - b.t; });
    setMusic(state.beats, m);
    keepOpen(open && open.start);
    mtCut = secAt(t).k;
    mtSay('Grenze bei ' + formatTime(t, 1) + ' gesetzt – Abschnitt ' + (mtCut + 1) + ' braucht noch seinen Tanz.');
    renderMusikView();
  }
  function removeCut(k){
    var m = musicCopy(), open = mtOpenSec();
    if(!(k > 0 && k < m.sections.length)) return;
    var at = m.sections[k].t, back = nearestIn(state.beats, at);
    m.sections.splice(k, 1);
    carryMarks(m, at, back !== null && Math.abs(back - at) < CUT_BEAT_GAP ? back : null);
    mtCut = -1;
    mtSay('Grenze entfernt – Abschnitt ' + (k + 1) + ' gehört jetzt zu Abschnitt ' + k + '.');
    setMusic(state.beats, m);
    keepOpen(open && (open.k === k ? at - 0.001 : open.start));
    renderMusikView();
  }
  // The cut before section k at t, kept half a second from its neighbours; live: during a drag.
  function moveCut(k, t, base, live){
    var b = base || {beats: state.beats, music: state.music}, m = musicCopy(b.music), s = m.sections, lo = s[k - 1].t + 0.5, hi = (k + 1 < s.length ? s[k + 1].t : songDur()) - 0.5, at = s[k].t;
    s[k].t = roundMs(Math.min(hi, Math.max(lo, t)));
    setMusic(b.beats, carryMarks(m, at, s[k].t), live);
  }
  function setDance(k, key){
    var m = musicCopy(), s = m.sections[k], had = music().secs[k].beats.length;
    if(!s) return;
    if(key) s.dance = key; else delete s.dance;
    delete s.per; // the new dance's beats per bar
    mtSay(had ? 'Tanz geändert. Passen die Schläge oder die 1 nicht mehr: „Schläge neu erkennen“.' : '');
    setMusic(state.beats, m);
  }
  function setSecName(k, value){
    var m = musicCopy(), s = m.sections[k], name = (value || '').replace(/\s+/g, ' ').trim();
    if(!s) return;
    if(name && name.toLowerCase() !== danceLabel(music().secs[k]).toLowerCase()) s.name = name; else delete s.name; // the dance's own name needs none
    setMusic(state.beats, m);
  }
  function setPer(k, value){
    var m = musicCopy(), s = m.sections[k], per = Math.round(+value), d = danceByKey(s && s.dance);
    if(!s || !(per >= 1 && per <= 12)){ renderMusikView(); return; }
    if(per === (d ? d.per : 4)) delete s.per; else s.per = per;
    setMusic(state.beats, m);
    var sec = music().secs[k];
    mtSay(secTitle(sec) + ': ' + per + ' Schläge je Takt' + (sec.bars.length ? ' – ' + sec.bars.length + ' Takte.' : '.'));
  }
  function detectAsk(list, btn){
    if(!list.some(function(s){ return s.beats.length; })){ detectSections(list); return; }
    var texts = 0, bilder = 0;
    list.forEach(function(s){ var t = barTies(s); texts += t.texts.length; bilder += t.bilder.length; });
    var tied = [texts && texts + (texts === 1 ? ' Takt' : ' Takte') + ' mit Phrasierung oder Figur', bilder && bilder + (bilder === 1 ? ' Bild' : ' Bilder') + ' auf einer Taktgrenze'].filter(Boolean).join(' und ');
    confirmDelete((list.length === 1 ? 'Schläge in ' + secTitle(list[0]) : 'Alle Schläge') + ' neu erkennen?', function(){ detectSections(list); }, btn, 'Neu erkennen',
      'Deine Korrekturen an den Schlägen gehen dabei verloren. ' + (tied
        ? 'Achtung, an den Takten hängen ' + tied + '. Die 1 bleibt, wo ein neuer Schlag auf ihr liegt, und alles rückt auf den nächsten neuen Takt. Liegen die neuen Schläge deutlich anders, kann dabei etwas verrutschen oder wegfallen – dann Rückgängig (Strg+Z).'
        : 'Die KI schlägt auch die 1 neu vor.'));
  }
  // t becomes a 1. restart: one more 1, the count starts again there ("Ab hier neu zählen"); else the
  // 1 that counts at t moves there ("Das ist die 1": set once, moved when it was wrong).
  function makeOne(t, restart){
    if(t === null){ mtSay('Erst Schläge erkennen oder setzen.'); return; }
    var sec = secAt(t), m = musicCopy(), own = sec.ones;
    if(!restart && own.length){
      var counting = own.filter(function(x){ return x <= t; }).pop();
      if(counting === undefined) counting = own[0];
      m.ones = m.ones.filter(function(x){ return x !== counting; });
    }
    if(m.ones.indexOf(t) === -1) m.ones.push(t);
    mtSel = t;
    setMusic(state.beats, m);
    var n = secAt(t).bars.length;
    mtSay((restart ? 'Ab ' + formatTime(t, 2) + ' zählt die App neu. ' : 'Die 1 sitzt bei ' + formatTime(t, 2) + ' – ') + secTitle(sec) + ' hat jetzt ' + n + ' Takte. '
      + (beatClickOn ? 'Hör mit, ob die hohen Klicks auf der 1 liegen.' : 'Mit „Klicks“ klickt die 1 höher.'));
  }
  function removeOne(t){
    var m = musicCopy(), sec = secAt(t);
    m.ones = m.ones.filter(function(x){ return x !== t; });
    setMusic(state.beats, m);
    mtSay(sec.ones.length > 1 ? 'Keine feste 1 mehr bei ' + formatTime(t, 2) + ' – die Takte zählen von der 1 davor weiter.' : secTitle(sec) + ' hat jetzt keine 1 mehr.');
  }
  // "Das ist die 1" and the key 1: on the selected beat that already is its own 1, that 1 goes.
  function oneAction(eventTime){
    var t = beatNow(eventTime);
    if(t !== null && songAudioEl.paused && t === mtSel && secAt(t).ones.indexOf(t) !== -1) removeOne(t); else makeOne(t, false);
  }
  function deleteBeat(t){
    if(isCut(t)){ mtSay('Das ist eine Grenze – sie zählt als Schlag. Entfernen: Rechtsklick auf die Grenze oder „Grenze davor entfernen“.'); return; }
    var counted = secAt(t).bars.length > 0;
    mtSel = null;
    setMusic((state.beats || []).filter(function(x){ return x !== t; }), musicCopy());
    mtSay('Schlag bei ' + formatTime(t, 2) + ' gelöscht.' + (counted ? ' Die Takte dahinter zählen neu.' : ''));
  }
  function addBeatHere(eventTime){
    var t = roundMs(timeNow(eventTime)), near = nearestIn(allBeats(), t);
    if(!songDur()) return;
    if(near !== null && Math.abs(near - t) < 0.06){ mtSel = near; mtSay('Dort ist schon ein Schlag – er ist jetzt gewählt.'); renderMusikView(); return; }
    setMusic((state.beats || []).concat([t]), musicCopy());
    mtSel = t;
    mtSay('Schlag bei ' + formatTime(t, 2) + ' gesetzt.' + (secAt(t).bars.length ? ' Die Takte dahinter zählen neu.' : ''));
    renderMusikView();
  }
  // The section "Alle früher / später" acts on: the open one, else the one heard or selected.
  function shiftSec(){ return mtOpenSec() || secAt(songAudioEl.paused && mtSel !== null ? mtSel : heardSongTime()); }
  function shiftBy(d){
    var sec = shiftSec(), r = shiftedSection({beats: state.beats, music: state.music}, sec.k, d);
    if(!r) return;
    if(mtSel !== null && inRange(mtSel, sec.start, sec.end)) mtSel = roundMs(mtSel + r.d);
    setMusic(r.beats, r.music);
    var ms = Math.round(Math.abs(r.d) * 1000);
    mtSay(ms ? 'Alle Schläge in ' + secTitle(sec) + ' ' + ms + ' ms ' + (r.d < 0 ? 'früher' : 'später') + '.' : 'Weiter geht es nicht – sonst rücken die Schläge in den Nachbarabschnitt.');
  }
  // field: mtPhrase or mtFigure to type into, else none. A bar of another section opens that one.
  function selectBar(b, field){
    if(!b) return;
    if(b.sec.k !== mtOpen){ mtOpen = b.sec.k; mtSel = null; mtCut = -1; mkZoom = null; }
    mtBar = b.t;
    seek(b.t);
    waveShow(b.t);
    renderMusikView();
    if(!field) return;
    field.value = field === mtFigure ? b.f : b.p; // the field keeps what is typed only while it stays on one bar
    field.focus();
    field.select();
  }
  // key: 'phrases' or 'figures' (BAR_TEXTS in js/state.js).
  // at: the bar's time (the Bilder list, #2183), else the selected bar.
  function setBarText(key, text, at){
    var t = at === undefined ? mtBar : at, b = t !== null ? barOf(t) : null;
    if(!b) return;
    var m = musicCopy();
    text = text.trim().slice(0, BAR_TEXTS[key]);
    if(text) m[key][b.t] = text; else delete m[key][b.t];
    setMusic(state.beats, m, 'soon');
  }
  // The selected bar's Phrasierung for every later bar of its section that has none yet.
  function fillEmptyBars(){
    var b = mtBar !== null ? barOf(mtBar) : null, text = mtPhrase.value.trim(), n = 0, m = musicCopy();
    if(!b) return;
    if(!text){ mtSay('Erst eine Phrasierung eintragen.'); return; }
    b.sec.bars.forEach(function(x){ if(x.n > b.n && !x.p){ m.phrases[x.t] = text; n++; } });
    m.phrases[b.t] = text;
    setMusic(state.beats, m);
    mtSay(n ? '„' + text + '“ für ' + n + (n === 1 ? ' leeren Takt' : ' leere Takte') + ' danach übernommen.' : 'Danach ist kein Takt des Abschnitts mehr leer.');
  }
  // The previous or next beat of the open section (dir -1 / 1) from the selected one or the play
  // position, selected; its bar becomes the one shown.
  function stepBeat(dir){
    var sec = mtOpenSec(), beats = sec ? sec.beats : allBeats(), from = mtSel !== null ? mtSel : songAudioEl.currentTime, i = lowerBound(beats, from);
    var t = dir > 0 ? beats[mtSel !== null && beats[i] === mtSel ? i + 1 : (beats[i] - from < 0.01 ? i + 1 : i)] : beats[i - 1];
    if(t === undefined) return;
    mtSel = t;
    var b = barAt(t);
    if(b && b.sec.k === mtOpen) mtBar = b.t;
    seek(t);
    waveShow(t);
    renderMusikView();
  }

  // The cuts from the Abschnitte that have a mark, with the dances their names give — once, while
  // the song has no sections yet.
  function prefillSections(){
    var dur = songDur();
    if(state.music || !dur || !musikCanEdit()) return false;
    var secs = [];
    abschnittSections(state.formations).forEach(function(s, k){
      var d = danceOfName(s.name), last = secs[secs.length - 1];
      if(k && (s.t >= dur - 1 || (d && last.d === d))) return; // the same dance goes on: no cut there
      secs.push({t: s.t, name: s.name, d: d});
    });
    if(secs.length < 2 && !secs[0].d) return false;
    setMusic(state.beats, {sections: secs.map(function(s){ var out = {t: s.t}; if(s.d) out.dance = s.d.key; return out; }), ones: [], phrases: {}});
    mtSay('Grenzen und Tänze sind aus deinen Abschnitten übernommen (' + secs.map(function(s){ return s.name || 'Anfang'; }).join(', ') + ') – beim Anhören prüfen.');
    return true;
  }

  // js/main.js shows and hides the page with its tab.
  function openMusikView(){
    var was = musikView.hidden;
    musikView.hidden = false;
    loadWavePeaks(); // js/marker.js
    if(was){ mtSel = null; mtCut = -1; mtSay(''); }
    prefillSections();
    updateMarkerWarnings(); // js/marker.js
    renderBeats();
    if(!mtRaf) mtRaf = requestAnimationFrame(mkFrame);
  }
  function closeMusikView(){
    if(musikView.hidden) return;
    mtPtr = null;
    if(!songAudioEl.paused) songAudioEl.pause();
    saveStateDebounced.flush();
    musikView.hidden = true;
  }
  function openMarkerModal(){ openMusikView(); } // js/export.js calls it after a state swap
  songAudioEl.addEventListener('durationchange', function(){ if(!musikView.hidden) prefillSections(); });
  ['emptied', 'loadstart'].forEach(function(t){ songAudioEl.addEventListener(t, renderMusikView); });

  // What the page shows: while playing, what is heard — but not before where play started, until
  // the sound arrives there.
  var mtPlayFrom = 0;
  ['play', 'seeking'].forEach(function(t){ songAudioEl.addEventListener(t, function(){ mtPlayFrom = songAudioEl.currentTime; }); });
  function viewTime(){ return songAudioEl.paused ? songAudioEl.currentTime : Math.max(mtPlayFrom, heardSongTime()); }
  // Pause where the song is heard (Bluetooth delay, js/playback.js), so what is grabbed stays put.
  function holdSong(){
    var h = heardSongTime();
    songAudioEl.pause();
    songAudioEl.currentTime = h;
  }

  /* ---------- the buttons ---------- */

  // On press, not on release: a click comes a good bit after the finger lands. The click that
  // follows a press is no second one; Enter on the focused button still counts.
  [[mtCutBtn, addCutHere], [mtOneBtn, oneAction]].forEach(function(x){
    x[0].addEventListener('pointerdown', function(e){ if(e.button === 0){ e.preventDefault(); x[0].dataset.at = e.timeStamp; x[1](e.timeStamp); } });
    x[0].addEventListener('click', function(e){ if(e.timeStamp - (+x[0].dataset.at || -Infinity) > 1000) x[1](e.timeStamp); });
  });
  mtRestartBtn.addEventListener('click', function(){ if(mtSel !== null) makeOne(mtSel, true); });
  mtCutDelBtn.addEventListener('click', function(){ removeCut(mtOpen); });
  mkRedetectBtn.addEventListener('click', function(){ var sec = mtOpenSec(); if(sec) detectAsk([sec], mkRedetectBtn); });
  // Grenzen erkennen lassen (#2193): replaces the Grenzen and dances, so it asks first when there are any.
  var findingCuts = false;
  function findCuts(){
    if(findingCuts || !state.song || !state.song.blob) return;
    findingCuts = true;
    mtSay('Die KI hört sich das ganze Lied an – einen Moment.');
    renderMusikView();
    aiFindSections(state.song.blob).then(function(found){
      var m = musicCopy();
      m.sections = found;
      mtOpen = -1; mtCut = -1;
      setMusic(state.beats, m);
      mtSay(found.length === 1 ? 'Die KI hört durchgehend ' + (danceByKey(found[0].dance) || {name: 'einen anderen Tanz'}).name + ' – keine Grenze gesetzt.'
        : found.length + ' Abschnitte erkannt. Bitte Grenzen und Tänze prüfen.');
    }, function(){
      mtSay('Die KI konnte nicht geladen werden (offline?). Grenzen bitte von Hand setzen.');
    }).then(function(){ findingCuts = false; renderMusikView(); });
  }
  mtFindCutsBtn.addEventListener('click', function(){
    var secs = music().secs;
    if(secs.length === 1 && !secs[0].key){ findCuts(); return; }
    confirmDelete('Grenzen und Tänze erkennen lassen?', findCuts, mtFindCutsBtn, 'Erkennen',
      'Die KI ersetzt ' + (secs.length === 1 ? 'den Abschnitt samt seinem Tanz' : 'die ' + secs.length + ' Abschnitte samt ihren Tänzen') + '. Schläge, die 1, Phrasierung und Figuren bleiben, wo sie sind – stimmen die neuen Abschnitte nicht, dann Rückgängig (Strg+Z).');
  });
  mtDetectBtn.addEventListener('click', function(){
    var secs = music().secs, missing = secs.filter(function(s){ return !s.beats.length; });
    detectAsk(missing.length ? missing : secs, mtDetectBtn);
  });
  document.getElementById('mtResetBtn').addEventListener('click', function(){
    confirmDelete('Grenzen, Schläge, die 1, Phrasierung und Figuren dieses Lieds löschen?', function(){
      mtSel = null; mtCut = -1; mtBar = null; mtOpen = -1;
      setMusic(null, null);
      if(!prefillSections()) mtSay('Alles zurückgesetzt.');
    }, songMenuWrap.querySelector('button'), 'Zurücksetzen');
  });
  // ±10 ms, with Umschalt ±50 ms.
  mtShiftBtns.forEach(function(btn){ btn.addEventListener('click', function(e){ shiftBy(+btn.dataset.shift * (e.shiftKey ? 5 : 1)); }); });
  mtBeatAddBtn.addEventListener('click', function(e){ addBeatHere(e.timeStamp); });
  mtBeatDelBtn.addEventListener('click', function(){ if(mtSel !== null) deleteBeat(mtSel); });
  mkPlaySecBtn.addEventListener('click', function(){ var sec = mtOpenSec(); if(sec) playSection(sec); }); // js/music.js
  mkZoomIn.addEventListener('click', function(){ waveZoom(0.5); });
  mkZoomOut.addEventListener('click', function(){ waveZoom(2); });
  mkDance.addEventListener('change', function(){ if(mtOpen >= 0) setDance(mtOpen, mkDance.value); });
  mkName.addEventListener('change', function(){ if(mtOpen >= 0) setSecName(mtOpen, mkName.value); });
  mkPer.addEventListener('change', function(){ if(mtOpen >= 0) setPer(mtOpen, mkPer.value); });
  [mkName, mkPer].forEach(function(f){ f.addEventListener('keydown', function(e){ if(e.key === 'Enter'){ e.preventDefault(); f.blur(); } }); });
  // Enter: the same field a bar on (Shift: back); Tab: Phrasierung → Figur → the next bar's Phrasierung.
  [[mtPhrase, 'phrases'], [mtFigure, 'figures']].forEach(function(x){
    var field = x[0];
    field.addEventListener('input', function(){ setBarText(x[1], field.value); });
    field.addEventListener('keydown', function(e){
      if(e.key === 'Enter' && (e.ctrlKey || e.metaKey)){ e.preventDefault(); if(field === mtPhrase) fillEmptyBars(); return; }
      if((e.key !== 'Enter' && e.key !== 'Tab') || e.altKey || e.ctrlKey || e.metaKey) return;
      if(e.key === 'Tab' && field !== (e.shiftKey ? mtPhrase : mtFigure)) return; // Tab between the two fields of one bar
      var to = e.key === 'Enter' ? field : field === mtPhrase ? mtFigure : mtPhrase;
      var bars = music().bars, cur = barOf(mtBar), next = cur ? bars[bars.indexOf(cur) + (e.shiftKey ? -1 : 1)] : null;
      if(!next){ if(e.key === 'Enter') e.preventDefault(); return; }
      e.preventDefault();
      saveStateDebounced.flush(); // each bar its own undo step
      selectBar(next, to);
    });
  });
  mtFillBtn.addEventListener('click', fillEmptyBars);

  // Keys while the page is open (not while typing; a dialog goes first). A view-only link plays and
  // steps through the beats, nothing more.
  document.addEventListener('keydown', function(e){
    if(musikView.hidden || document.querySelector('.modal-backdrop:not([hidden])')) return;
    var ae = document.activeElement, typing = ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT' || ae.isContentEditable);
    if(e.key === 'Escape'){
      if(ae === mtPhrase || ae === mtFigure){ mtLupe.focus(); e.preventDefault(); return; }
      if(typing || mtOpen < 0) return;
      var k = mtOpen;
      openSec(k);
      var head = mtSecsEl.querySelector('.mk-sec[data-k="' + k + '"] .mk-sec-head');
      if(head) head.focus();
      e.preventDefault();
      return;
    }
    if(typing || e.ctrlKey || e.metaKey || e.altKey || e.repeat && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' || !songDur()) return;
    var key = e.key, edit = musikCanEdit(), done = true;
    if(key === ' ') toggleMusic(); // js/music.js — also on a focused button: the one just pressed shouldn't fire again
    else if(edit && (key === 'g' || key === 'G')) addCutHere(e.timeStamp);
    else if(edit && e.code === 'Digit1' && e.shiftKey) makeOne(beatNow(e.timeStamp), true);
    else if(edit && key === '1') oneAction(e.timeStamp);
    else if(edit && (key === 's' || key === 'S')) addBeatHere(e.timeStamp);
    else if(edit && (key === 'Delete' || key === 'Backspace') && mtCut > 0 && (mtSel === null || isCut(mtSel))) removeCut(mtCut);
    else if(edit && (key === 'Delete' || key === 'Backspace') && mtSel !== null) deleteBeat(mtSel);
    else if((key === 'ArrowLeft' || key === 'ArrowRight') && (!ae || ae === document.body || ae === mtLupe || ae === mtOverview || ae.tagName === 'BUTTON')){
      var dir = key === 'ArrowRight' ? 1 : -1;
      if(e.shiftKey && edit && mtCut > 0) moveCut(mtCut, music().secs[mtCut].start + dir * 0.1);
      else if(e.shiftKey && edit) shiftBy(dir * 0.01);
      else if(mtOpen >= 0 && state.beats) stepBeat(dir);
      else seek(songAudioEl.currentTime + dir);
    }else done = false;
    if(done){ e.preventDefault(); e.stopImmediatePropagation(); }
  });

  /* ---------- drawing ---------- */

  function fitCanvas(c){
    var dpr = window.devicePixelRatio || 1, w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr);
    if(c.width !== w || c.height !== h){ c.width = w; c.height = h; }
    var g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, c.clientWidth, c.clientHeight);
    return g;
  }
  function mtColors(){
    var cs = getComputedStyle(musikView);
    function v(n){ return cs.getPropertyValue(n).trim(); }
    return {ink: v('--ink'), ink2: v('--ink-2'), ink3: v('--ink-3'), panel: v('--panel'), panel3: v('--panel-3'), line: v('--line-strong'), accent: v('--accent'), accentWash: v('--accent-wash'),
      pair: v('--pair'), split: v('--split'), warn: v('--warn-ink'), font: cs.fontFamily,
      sec: SEC_COLORS.map(function(c){ return v(c[0]); }), wash: SEC_COLORS.map(function(c){ return v(c[1]); })};
  }
  // The loudest moment per pixel of the song from t0 to t1 (wavePeaks from js/marker.js), as bars.
  function drawWave(g, t0, t1, W, top, h){
    if(!wavePeaks) return;
    var d = wavePeaks.data, per = (t1 - t0) / W * WAVE_RATE;
    for(var x = 0; x < W; x++){
      var k0 = Math.floor(t0 * WAVE_RATE + x * per), k1 = Math.max(k0 + 1, Math.floor(t0 * WAVE_RATE + (x + 1) * per)), m = 0;
      for(var k = Math.max(0, k0); k < k1 && k < d.length; k++) if(d[k] > m) m = d[k];
      var bar = m / wavePeaks.max * h;
      if(bar > 0.5) g.fillRect(x, top + (h - bar) / 2, 1, bar);
    }
  }
  /* The Choreo dock's timeline under the Bild numbers: while it spans the song (sync), the sections as
     pale tints with their dance, the bar lines with their numbers and the waveform. */
  var scrubWave = document.getElementById('scrubWave');
  function drawDockTimeline(){
    var g = fitCanvas(scrubWave), W = scrubWave.clientWidth, H = scrubWave.clientHeight, dur = songDur();
    if(!W || !H || !dur || !isSyncActive()) return;
    var cs = getComputedStyle(scrubWave), vw = dockView(), X = function(t){ return (t - vw.t0) / (vw.t1 - vw.t0) * W; }, mm = music(), top = 15; // js/playback.js — zoomed in, a part of the song
    function v(n){ return cs.getPropertyValue(n).trim(); }
    g.font = '500 10px ' + cs.fontFamily;
    g.textBaseline = 'middle';
    if(state.music) mm.secs.forEach(function(sec){
      var a = X(sec.start), b = X(Math.min(sec.end, dur));
      if(b < 0 || a > W) return;
      g.fillStyle = v(SEC_COLORS[sec.k % 3][1]); g.fillRect(a, 0, b - a, top);
      if(sec.k){ g.fillStyle = v('--line-strong'); g.fillRect(Math.round(a), 0, 1, H); }
      var name = (sec.k + 1) + (secName(sec) ? ' · ' + secName(sec) : '') + (sec.bars.length ? ' · ' + sec.bars.length + ' Takte' : '');
      g.fillStyle = v('--ink-2');
      a = Math.max(0, a); // a section begun left of the view keeps its name in sight
      if(b - a > 24){ g.save(); g.beginPath(); g.rect(a, 0, b - a - 4, top); g.clip(); g.fillText(name, a + 5, top / 2 + 1); g.restore(); }
    });
    g.fillStyle = v('--ink-3'); g.globalAlpha = 0.4;
    drawWave(g, vw.t0, vw.t1, W, top + 14, H - top - 34);
    g.globalAlpha = 1;
    // Bar lines, numbered as densely as they stay readable (every 1st, 2nd, 4th … bar of a section).
    var bars = mm.bars, px = bars.length ? W / (vw.t1 - vw.t0) * (bars[bars.length - 1].end - bars[0].t) / bars.length : 0, step = 1;
    while(step < 64 && step * px < 22) step *= 2;
    bars.forEach(function(b){
      var x = Math.round(X(b.t)), label = (b.n - 1) % step === 0;
      if(x < 0 || x > W || !label && px < 4) return;
      g.fillStyle = v('--line-strong'); g.fillRect(x, top, 1, H - top - 18);
      if(label){ g.fillStyle = v('--ink-3'); g.fillText(String(b.n), x + 3, top + 7); }
    });
  }
  if(window.ResizeObserver) new ResizeObserver(function(){ drawDockTimeline(); }).observe(scrubWave);

  // A small warning triangle with its ! (canvas), its tip at (x, y), h tall.
  function drawWarn(g, x, y, h, col, bg){
    g.fillStyle = col;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + h * 0.58, y + h); g.lineTo(x - h * 0.58, y + h); g.closePath(); g.fill();
    g.fillStyle = bg;
    g.fillRect(x - 0.75, y + h * 0.35, 1.5, h * 0.35);
    g.fillRect(x - 0.75, y + h * 0.78, 1.5, 1.5);
  }
  // A section's name on the strip, as long as it fits: „1. Langsamer Walzer“, „1. LW“, „LW“ or nothing.
  function stripLabel(g, sec, label, room){
    var abbr = !sec.name && DANCE_ABBR[sec.key];
    var tries = [label].concat(abbr ? [label.split('.')[0] + '. ' + abbr, abbr] : []);
    for(var i = 0; i < tries.length; i++) if(tries[i] && g.measureText(tries[i]).width <= room) return tries[i];
    return '';
  }
  // The strip: the whole song, its sections as bands with their names (⚠ where the tempo is off),
  // the waveform, the cuts, the open section framed, the play position.
  function drawStrip(col, t){
    var g = fitCanvas(mtOverview), W = mtOverview.clientWidth, H = mtOverview.clientHeight, dur = songDur();
    if(!W || !H || !dur) return;
    var X = function(x){ return x / dur * W; }, mm = music(), labels = secLabels(mm.secs), top = 18;
    g.font = '600 11px ' + col.font;
    g.textBaseline = 'middle';
    mm.secs.forEach(function(sec){
      var a = X(sec.start), b = X(Math.min(sec.end, dur)), warn = (sectionTempo(sec) || {}).off;
      g.fillStyle = col.wash[sec.k % 3]; g.fillRect(a, 0, b - a, H);
      var text = stripLabel(g, sec, labels[sec.k], b - a - 10 - (warn ? 16 : 0)), x = a + 5;
      g.fillStyle = col.sec[sec.k % 3];
      if(text){ g.fillText(text, x, top / 2 + 1); x += g.measureText(text).width + 9; }
      else x += 5;
      if(warn && b - a > 16) drawWarn(g, x, 3, 11, col.warn, col.panel);
    });
    g.fillStyle = col.ink3; g.globalAlpha = 0.55;
    drawWave(g, 0, dur, W, top + 1, H - top - 3);
    g.globalAlpha = 1;
    mm.secs.forEach(function(sec){
      if(!sec.k) return;
      var on = sec.k === mtCut;
      g.fillStyle = on ? col.accent : col.line;
      g.fillRect(Math.round(X(sec.start)) - (on ? 1 : 0), 0, on ? 3 : 1, H);
    });
    var open = mtOpenSec();
    if(open){
      g.strokeStyle = col.accent; g.lineWidth = 2;
      g.strokeRect(X(open.start) + 1, 1, Math.max(2, X(Math.min(open.end, dur)) - X(open.start) - 2), H - 2);
    }
    var px = Math.round(X(t));
    g.fillStyle = col.ink; g.fillRect(px - 1, 0, 2, H);
    g.beginPath(); g.moveTo(px - 5, 0); g.lineTo(px + 5, 0); g.lineTo(px, 6); g.closePath(); g.fill();
  }
  /* The open section's beats over its waveform: on top the lane of the Bild-Marken flags (js/marker.js,
     --mk-flags), then the bar numbers; bar starts thick in green, the other beats thin, a triangle on
     a 1 set by hand; the selected bar washed, the selected beat framed, the cuts with a grip, the
     Phrasierung and Figur at the bottom where they fit. */
  function drawLupe(col, t, v){
    var g = fitCanvas(mtLupe), W = mtLupe.clientWidth, H = mtLupe.clientHeight, dur = songDur(), sec = mtOpenSec();
    if(!W || !H || !sec || !dur) return;
    var pps = W / (v.t1 - v.t0), X = function(x){ return (x - v.t0) * pps; }, mm = music();
    var lane = parseFloat(getComputedStyle(mtLupe.parentNode).getPropertyValue('--mk-flags')) || 24, top = lane + 16;
    var texts = sec.bars.some(function(b){ return b.p || b.f; }), foot = texts ? 20 : 2, bottom = H - foot;
    var a = X(sec.start), b = X(Math.min(sec.end, dur));
    g.fillStyle = col.panel3; g.fillRect(0, 0, W, H); // outside the section
    g.fillStyle = col.panel; g.fillRect(a, 0, b - a, H);
    g.fillStyle = col.wash[sec.k % 3]; g.fillRect(a, 0, b - a, H);
    var selBar = mtBar !== null ? barOf(mtBar) : null;
    if(selBar && selBar.sec.k === sec.k){ g.fillStyle = col.accentWash; g.fillRect(X(selBar.t), top, X(selBar.end) - X(selBar.t), bottom - top); }
    g.fillStyle = col.ink3; g.globalAlpha = 0.5;
    drawWave(g, v.t0, v.t1, W, top + 4, bottom - top - 8);
    g.globalAlpha = 1;
    var beats = allBeats(), ones = new Set(state.music ? state.music.ones : []);
    for(var i = lowerBound(beats, v.t0 - 0.2); i < beats.length && beats[i] <= v.t1 + 0.2; i++){
      var bt = beats[i], x = X(bt), bar = mm.starts.has(bt);
      g.fillStyle = bar ? col.pair : col.ink2;
      g.globalAlpha = bar ? 1 : 0.45;
      g.fillRect(x - (bar ? 1.25 : 0.5), top, bar ? 2.5 : 1, bottom - top);
      g.globalAlpha = 1;
      if(ones.has(bt)){ g.beginPath(); g.moveTo(x - 5, top); g.lineTo(x + 5, top); g.lineTo(x, top + 7); g.closePath(); g.fill(); }
    }
    // Bar numbers, as densely as they stay readable.
    var inView = sec.bars.filter(function(br){ return br.end >= v.t0 && br.t <= v.t1; }), barPx = sec.bars.length ? pps * (sec.bars[sec.bars.length - 1].end - sec.bars[0].t) / sec.bars.length : 0, step = 1;
    while(step < 64 && step * barPx < 20) step *= 2;
    g.textBaseline = 'middle';
    g.font = '700 11px ' + col.font;
    g.fillStyle = col.pair;
    inView.forEach(function(br){ if((br.n - 1) % step === 0) g.fillText(String(br.n), X(br.t) + 3, lane + 8); });
    if(texts){ // only what fits whole into its bar
      g.textBaseline = 'alphabetic';
      inView.forEach(function(br){
        var fx = X(br.t) + 4, room = X(br.end) - fx - 4;
        g.font = '600 11px ' + col.font;
        if(br.p && g.measureText(br.p).width <= room){ g.fillStyle = col.ink; g.fillText(br.p, fx, H - 6); room -= g.measureText(br.p).width + 6; fx += g.measureText(br.p).width + 6; }
        g.font = '400 11px ' + col.font;
        if(br.f && g.measureText(br.f).width <= room){ g.fillStyle = col.ink2; g.fillText(br.f, fx, H - 6); }
      });
    }
    // The cuts at both ends, the selected one in blue, with a grip to show they can be dragged.
    mm.secs.forEach(function(s){
      if(!s.k || (s.k !== sec.k && s.k !== sec.k + 1)) return;
      var cx = Math.round(X(s.start)), on = s.k === mtCut;
      if(cx < -4 || cx > W + 4) return;
      g.fillStyle = on ? col.accent : col.split;
      g.fillRect(cx - 1, 0, 2, H);
      if(musikCanEdit()){ g.beginPath(); g.roundRect ? g.roundRect(cx - 3, top + (bottom - top) / 2 - 10, 6, 20, 3) : g.rect(cx - 3, top + (bottom - top) / 2 - 10, 6, 20); g.fill(); }
    });
    if(mtSel !== null && mtSel >= v.t0 - 0.1 && mtSel <= v.t1 + 0.1){
      g.strokeStyle = col.accent; g.lineWidth = 2;
      g.strokeRect(X(mtSel) - 6, top, 12, bottom - top);
    }
    var px = X(t);
    if(px >= -2 && px <= W + 2){
      g.fillStyle = col.ink; g.fillRect(px - 1, lane, 2, H - lane);
      g.beginPath(); g.moveTo(px - 5, lane); g.lineTo(px + 5, lane); g.lineTo(px, lane + 6); g.closePath(); g.fill();
    }
  }
  // While the page is open: drawn again whenever what it shows changed; a state swapped from outside
  // (Rückgängig, a share update) builds the list again. Playing past the beats' view pages it on.
  var mkThemeMq = window.matchMedia('(prefers-color-scheme: dark)');
  mkThemeMq.addEventListener('change', function(){ mtSeen.drawn = null; renderMusikView(); });
  function mkFrame(){
    mtRaf = 0;
    if(musikView.hidden) return;
    mtRaf = requestAnimationFrame(mkFrame);
    if(mtSeen.state !== state || mtSeen.beats !== state.beats || mtSeen.music !== state.music || mtSeen.dur !== songDur()) renderMusikView();
    if(!state.song || !songDur()) return;
    var t = viewTime(), v = waveView();
    if(v && !mtPtr && t !== mtSeen.t && t >= v.lo && t <= v.hi && (t < v.t0 || t > v.t1 - (v.t1 - v.t0) * 0.02)){
      waveSet(v, v.t1 - v.t0, t - (v.t1 - v.t0) * 0.05);
      v = waveView();
    }
    mtSeen.t = t;
    var vk = v ? v.t0 + '|' + v.t1 : '', theme = document.documentElement.getAttribute('data-theme');
    var key = [t, mtLupe.clientWidth, mtLupe.clientHeight, mtOverview.clientWidth, mtOverview.clientHeight, !!wavePeaks, mtSel, mtCut, mtBar, mtOpen, vk, theme].join('|');
    if(key !== mtSeen.drawn){
      mtSeen.drawn = key;
      var col = mtColors();
      drawStrip(col, t);
      if(v) drawLupe(col, t, v);
      updateMusicTime(t); // js/music.js
    }
    if(vk !== mtSeen.vk || theme !== mtSeen.theme){ mtSeen.vk = vk; mtSeen.theme = theme; renderMarkerFlags(); updateZoomBtns(); }
    markCurrentBild(t); // js/marker.js
  }

  /* ---------- pressing and dragging on the strip and the beats ---------- */

  function canvasView(c){ if(c === mtLupe) return waveView(); var d = songDur(); return d ? {t0: 0, t1: d} : null; }
  function timeAtX(c, clientX, v){ var r = c.getBoundingClientRect(); return v.t0 + (clientX - r.left) / (r.width || 1) * (v.t1 - v.t0); }
  // The cut (its section's k) within reach px of clientX, or -1; never on a view-only link.
  function cutNear(c, clientX, reach){
    var v = canvasView(c);
    if(!v || !musikCanEdit()) return -1;
    var pps = c.getBoundingClientRect().width / (v.t1 - v.t0), t = timeAtX(c, clientX, v), best = -1, dist = Infinity;
    music().secs.forEach(function(s){ var d = Math.abs(s.start - t) * pps; if(s.k && d <= reach && d < dist){ best = s.k; dist = d; } });
    return best;
  }
  // Holding the beats stops the song where it is heard, so what is grabbed stays under the pointer;
  // letting go plays on from where it was let go.
  var mtPtr = null, mtLastTouch = false;
  function pressCanvas(e){
    var c = e.currentTarget;
    mtLastTouch = e.pointerType !== 'mouse';
    if(e.button !== 0 || mtPtr) return;
    var v = canvasView(c);
    if(!v) return;
    var resume = !songAudioEl.paused;
    if(resume) holdSong();
    var reach = e.pointerType === 'mouse' ? 8 : 18, pps = c.getBoundingClientRect().width / (v.t1 - v.t0), t = timeAtX(c, e.clientX, v);
    var p = mtPtr = {c: c, id: e.pointerId, x: e.clientX, v: v, pps: pps, t: t, moved: false, cut: cutNear(c, e.clientX, reach), beat: null, resume: resume};
    if(c === mtLupe && p.cut < 0){ var b = nearestIn(allBeats(), t); if(b !== null && Math.abs(b - t) * pps <= reach) p.beat = b; }
    if(p.cut > 0) p.base = {beats: state.beats, music: state.music};
    else if(p.beat !== null && p.beat === mtSel && musikCanEdit() && !isCut(p.beat)) p.base = {beats: state.beats, music: state.music, k: secAt(p.beat).k};
    c.setPointerCapture(e.pointerId);
    if(c === mtLupe) c.focus({preventScroll: true});
    e.preventDefault();
  }
  function moveCanvas(e){
    var p = mtPtr, c = e.currentTarget;
    if(!p){ // the mouse shows what can be dragged
      if(e.pointerType !== 'mouse') return;
      var v = canvasView(c);
      c.style.cursor = cutNear(c, e.clientX, 8) > 0 ? 'col-resize'
        : c === mtLupe && v && mtSel !== null && musikCanEdit() && Math.abs(timeAtX(c, e.clientX, v) - mtSel) * c.getBoundingClientRect().width / (v.t1 - v.t0) <= 8 ? 'ew-resize'
        : c === mtLupe && v && v.zoomed ? 'grab' : '';
      return;
    }
    if(e.pointerId !== p.id) return;
    var dx = e.clientX - p.x;
    if(!p.moved && Math.abs(dx) < 5) return; // a shaky tap stays a tap
    p.moved = true;
    if(p.cut > 0){
      // A cut dropped near a beat lands on it.
      var t = p.base.music.sections[p.cut].t + dx / p.pps, b = nearestIn(p.base.beats, t);
      moveCut(p.cut, b !== null && Math.abs(b - t) * p.pps <= 6 ? b : t, p.base, true);
    }else if(p.base){
      var r = shiftedSection(p.base, p.base.k, dx / p.pps);
      if(r){ mtSel = roundMs(p.beat + r.d); setMusic(r.beats, r.music, true); }
    }else if(p.c === mtLupe && p.v.zoomed){ waveSet(p.v, p.v.t1 - p.v.t0, p.v.t0 - dx / p.pps); renderMarkerFlags(); }
    else seek(p.t + dx / p.pps); // scrub
  }
  function endCanvas(e){
    var p = mtPtr;
    if(!p || e.pointerId !== p.id) return;
    mtPtr = null;
    if(e.type === 'pointercancel'){
      if(p.moved && p.base){ state.beats = p.base.beats; state.music = p.base.music; renderBeats(); }
    }else if(p.moved){
      if(p.cut > 0){ mtCut = p.cut; setMusic(state.beats, state.music); mtSay('Grenze verschoben auf ' + formatTime(music().secs[p.cut].start, 2) + '.'); }
      else if(p.base){ setMusic(state.beats, state.music); var ms = Math.round((mtSel - p.beat) * 1000); mtSay('Alle Schläge in ' + secTitle(secAt(mtSel)) + ' ' + Math.abs(ms) + ' ms ' + (ms < 0 ? 'früher' : 'später') + '.'); }
    }else{
      // A tap goes there; on the beats a cut or a beat is also selected (a cut is a beat too), and its bar shown.
      var t = p.cut > 0 ? music().secs[p.cut].start : p.beat !== null ? p.beat : p.t;
      mtCut = p.cut;
      if(p.c === mtLupe){
        mtSel = p.cut > 0 || p.beat !== null ? t : null;
        var b = barAt(t);
        if(b && b.sec.k === mtOpen) mtBar = b.t;
      }
      seek(t);
      renderMusikView();
    }
    if(p.resume) playMusicFrom(songAudioEl.currentTime); // js/music.js
  }
  [mtOverview, mtLupe].forEach(function(c){
    c.addEventListener('pointerdown', pressCanvas);
    c.addEventListener('pointermove', moveCanvas);
    c.addEventListener('pointerup', endCanvas);
    c.addEventListener('pointercancel', endCanvas);
    // Right-click on a cut removes it (with a finger the long press only selects: no menu there).
    c.addEventListener('contextmenu', function(e){
      var k = cutNear(c, e.clientX, c === mtLupe ? 10 : 6);
      if(k < 0) return;
      e.preventDefault();
      if(!mtLastTouch) removeCut(k);
    });
  });
  // The wheel zooms the beats around the pointer; with Umschalt (or sideways) it pans them.
  mtLupe.addEventListener('wheel', function(e){
    var v = waveView();
    if(!v) return;
    e.preventDefault();
    if(e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)){
      if(v.zoomed){ waveSet(v, v.t1 - v.t0, v.t0 + (e.deltaX || e.deltaY) / (mtLupe.clientWidth || 1) * (v.t1 - v.t0)); renderMarkerFlags(); }
    }else waveZoom(e.deltaY > 0 ? 1.25 : 0.8, timeAtX(mtLupe, e.clientX, v));
  }, {passive: false});
