"use strict";

/* ---------- Bühnenboden (#2262) ----------
   What the stage stands on, for the whole choreo: state.stage.floor names a look from FLOORS (left
   out = Schlicht, the theme's plain --floor), 'bild' an own picture kept as a data URL in
   state.stage.floorImg — sanitizeStage (js/state.js) checks both, which is why this file loads first.
   Every look is drawn onto a canvas in the stage's real metres (paintFloor): the editor stage, the
   Bild previews, the preview under Einstellungen and the Schritte-PDF get it as a CSS background
   (applyFloor), the video draws it into its frame (paintVideoFloor). tone says which grid and text
   colours read on it. */

  // lines: court lines as [Handball, Basketball, Volleyball]; plank: [width, length] in metres.
  var FLOORS = {
    'schlicht': {name: 'Schlicht'},
    'parkett-hell': {name: 'Parkett hell', tone: 'light', base: '#d2ad80', plank: [0.2, 1.6], vary: 0.12},
    'parkett-dunkel': {name: 'Parkett dunkel', tone: 'dark', base: '#5c3b25', plank: [0.2, 1.6], vary: 0.15},
    'teppich-grau': {name: 'Tanzteppich grau', tone: 'light', base: '#a5a8ac', carpet: true},
    'teppich-schwarz': {name: 'Tanzteppich schwarz', tone: 'dark', base: '#1e1e20', carpet: true},
    'halle-holz': {name: 'Sporthalle Holz', tone: 'light', base: '#e3c38f', plank: [0.1, 3], vary: 0.1, lines: ['#2557a8', '#1f1f1f', '#c8302f']},
    'halle-gruen': {name: 'Sporthalle grün', tone: 'dark', base: '#3e7558', lines: ['#f2f2f2', '#f2c94c', '#ff9a4d']},
    'halle-rot': {name: 'Sporthalle rot', tone: 'dark', base: '#a24d38', lines: ['#f2f2f2', '#1f1f1f', '#f2c94c']},
    'bild': {name: 'Eigenes Bild'}
  };
  // An own picture: a JPEG/PNG/WebP data URL only (never SVG, which could carry script). The upload
  // aims at FLOOR_IMG_TARGET characters (~150 KB); FLOOR_IMG_MAX is what a file or link may bring.
  // shortcut: the picture rides inside the project JSON, so every share commit, history step and
  // local save carries it again; move it to a media file like the logo if pictures need to be bigger.
  var FLOOR_IMG_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+\/]+=*$/, FLOOR_IMG_TARGET = 200000, FLOOR_IMG_MAX = 400000;

  var floorPic = null; // {src, img, ready, tone, base} for the own picture, once decoded

  function floorKey(){
    var st = stageSize();
    return [st.floor, st.w, st.d, st.floorImg ? st.floorImg.length + st.floorImg.slice(-40) : ''].join('|');
  }
  // The current floor as something paintFloor can draw, or null for Schlicht (and for an own picture
  // that isn't decoded yet).
  function floorLook(){
    var st = stageSize();
    if(st.floor === 'bild') return floorPic && floorPic.src === st.floorImg && floorPic.ready ? floorPic : null;
    return st.floor && FLOORS[st.floor] && FLOORS[st.floor].tone ? FLOORS[st.floor] : null;
  }
  function loadFloorPic(src){
    var pic = floorPic = {src: src, img: new Image(), ready: false};
    pic.img.onload = function(){
      // Its average colour fills what the picture leaves free and picks the grid colours.
      var c = document.createElement('canvas'), cx = c.getContext('2d');
      c.width = c.height = 1;
      cx.drawImage(pic.img, 0, 0, 1, 1);
      var p = cx.getImageData(0, 0, 1, 1).data;
      pic.base = 'rgb(' + p[0] + ',' + p[1] + ',' + p[2] + ')';
      pic.tone = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] > 140 ? 'light' : 'dark';
      pic.ready = true;
      if(floorPic === pic) applyFloor();
    };
    pic.img.onerror = function(){ if(floorPic === pic) applyFloor(); }; // never ready: shown as Schlicht
    pic.img.src = src;
  }

  // A repeatable pseudo-random sequence, so a floor looks the same on every redraw and in the video.
  function floorRand(seed){
    return function(){ seed = seed * 16807 % 2147483647; return (seed - 1) / 2147483646; };
  }
  function floorShade(hex, f){
    var n = parseInt(hex.slice(1), 16);
    return 'rgb(' + [n >> 16, n >> 8 & 255, n & 255].map(function(c){ return Math.round(f < 0 ? c * (1 + f) : c + (255 - c) * f); }).join(',') + ')';
  }
  function floorNoise(ctx, rand, alpha){
    var t = document.createElement('canvas'), tc = t.getContext('2d');
    t.width = t.height = 128;
    var d = tc.createImageData(128, 128);
    for(var i = 0; i < d.data.length; i += 4){
      d.data[i] = d.data[i + 1] = d.data[i + 2] = rand() < 0.5 ? 0 : 255;
      d.data[i + 3] = rand() * alpha * 255;
    }
    tc.putImageData(d, 0, 0);
    return ctx.createPattern(t, 'repeat');
  }

  // Paints `look` into `box` (px). `grid` is the stage with its margin — the rectangle the editor's
  // stage element and the video's grid fill — which sets where the metres are: court lines and an own
  // picture sit on it, plank rows and carpet seams start from its middle.
  function paintFloor(ctx, box, grid, look){
    var s = stageSize(), ppm = grid.w / (s.w + 2 * stageMargin());
    var cx = grid.x + grid.w / 2, cy = grid.y + grid.h / 2, rand = floorRand(2262), x, y;
    ctx.save();
    ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
    ctx.fillStyle = look.base;
    ctx.fillRect(box.x, box.y, box.w, box.h);
    if(look.img){
      ctx.save();
      ctx.beginPath(); ctx.rect(grid.x, grid.y, grid.w, grid.h); ctx.clip();
      var iw = look.img.naturalWidth, ih = look.img.naturalHeight, k = Math.max(grid.w / iw, grid.h / ih); // cover: the overhang is cut off
      ctx.drawImage(look.img, cx - iw * k / 2, cy - ih * k / 2, iw * k, ih * k);
      ctx.restore();
      // A veil towards its own tone, so dots and grid still stand out on a busy photo.
      ctx.fillStyle = look.tone === 'light' ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.28)';
      ctx.fillRect(box.x, box.y, box.w, box.h);
    }
    if(look.plank){
      // Rows of planks left to right, the joints staggered at random, a few streaks of grain on each.
      var pw = look.plank[0] * ppm, pl = look.plank[1] * ppm, joint = Math.max(1, ppm / 90);
      for(y = cy - Math.ceil((cy - box.y) / pw) * pw; y < box.y + box.h; y += pw){
        for(x = box.x - rand() * pl; x < box.x + box.w; x += pl){
          ctx.fillStyle = floorShade(look.base, (rand() - 0.5) * look.vary);
          ctx.fillRect(x, y, pl, pw);
          for(var g = 0; g < 4; g++){
            ctx.fillStyle = g % 2 ? 'rgba(255,255,255,.06)' : 'rgba(0,0,0,.07)';
            ctx.fillRect(x + rand() * pl * 0.4, y + rand() * pw, pl * (0.3 + rand() * 0.6), Math.max(0.6, pw * 0.05));
          }
          ctx.fillStyle = 'rgba(0,0,0,.18)';
          ctx.fillRect(x, y, joint, pw);
        }
        ctx.fillStyle = 'rgba(0,0,0,.18)';
        ctx.fillRect(box.x, y, box.w, joint);
      }
    }
    if(look.carpet || (look.lines && !look.plank)){
      ctx.fillStyle = floorNoise(ctx, rand, look.carpet ? 0.09 : 0.05);
      ctx.fillRect(box.x, box.y, box.w, box.h);
    }
    if(look.carpet){
      // Seams of 2 m rolls laid front to back, on the odd metres where the grid has a line anyway.
      ctx.fillStyle = look.tone === 'light' ? 'rgba(0,0,0,.1)' : 'rgba(255,255,255,.06)';
      for(x = Math.floor((box.x - cx) / ppm) | 1; cx + x * ppm < box.x + box.w; x += 2) ctx.fillRect(cx + x * ppm - 1, box.y, 2, box.h);
    }
    if(look.lines) paintCourts(ctx, cx, cy, ppm, look.lines, s.d > s.w);
    ctx.restore();
  }

  // A sports hall's court lines in their real sizes around the stage's middle, the long side along
  // the stage's longer side: on a 14 m stage mostly the volleyball court and the centre circle show.
  function paintCourts(ctx, cx, cy, ppm, colors, turn){
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(ppm, ppm);
    if(turn) ctx.rotate(Math.PI / 2);
    ctx.lineWidth = Math.max(0.05, 1.5 / ppm); // 5 cm as in a real hall, at least 1.5 px
    ctx.globalAlpha = 0.85;
    function both(draw){ [1, -1].forEach(function(side){ ctx.save(); ctx.scale(side, 1); draw(); ctx.restore(); }); }
    function line(x1, y1, x2, y2){ ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    // Handball 40 × 20: goal areas (6 m round the posts), 7-m marks, dashed free-throw lines (9 m).
    var a = Math.asin(8.5 / 9);
    ctx.strokeStyle = colors[0];
    ctx.beginPath();
    ctx.rect(-20, -10, 40, 20); line(0, -10, 0, 10);
    both(function(){
      ctx.moveTo(20, -7.5); ctx.arc(20, -1.5, 6, -Math.PI / 2, Math.PI, true); ctx.arc(20, 1.5, 6, Math.PI, Math.PI / 2, true);
      line(13, -0.5, 13, 0.5);
    });
    ctx.stroke();
    ctx.setLineDash([0.15, 0.15]);
    ctx.beginPath();
    both(function(){ ctx.moveTo(20 - 9 * Math.cos(a), -10); ctx.arc(20, -1.5, 9, a - Math.PI, Math.PI, true); ctx.arc(20, 1.5, 9, Math.PI, Math.PI - a, true); });
    ctx.stroke();
    ctx.setLineDash([]);
    // Basketball 28 × 15: centre circle, three-point lines (6.75 m), keys and free-throw circles.
    var b = Math.asin(6.6 / 6.75);
    ctx.strokeStyle = colors[1];
    ctx.beginPath();
    ctx.rect(-14, -7.5, 28, 15); line(0, -7.5, 0, 7.5);
    ctx.moveTo(1.8, 0); ctx.arc(0, 0, 1.8, 0, 2 * Math.PI);
    both(function(){
      ctx.moveTo(14, -6.6); ctx.arc(12.425, 0, 6.75, b - Math.PI, Math.PI - b, true); ctx.lineTo(14, 6.6);
      ctx.rect(8.2, -2.45, 5.8, 4.9);
      ctx.moveTo(10, 0); ctx.arc(8.2, 0, 1.8, 0, 2 * Math.PI);
    });
    ctx.stroke();
    // Volleyball 18 × 9: centre and attack lines (3 m).
    ctx.strokeStyle = colors[2];
    ctx.beginPath();
    ctx.rect(-9, -4.5, 18, 9); line(0, -4.5, 0, 4.5); line(3, -4.5, 3, 4.5); line(-3, -4.5, -3, 4.5);
    ctx.stroke();
    ctx.restore();
  }

  // The DOM side: one picture of the floor at the stage's proportions, behind .stage, .film-preview,
  // .floor-preview and .step-room (css/app.css, css/dialogs.css), with grid and ghost colours that
  // read on it. Schlicht clears it, so the theme's own colours come back.
  var floorStyle = document.head.appendChild(document.createElement('style'));
  var floorShown = '', floorUrl = null;
  function applyFloor(){
    var st = stageSize();
    if(st.floor === 'bild' && (!floorPic || floorPic.src !== st.floorImg)) return loadFloorPic(st.floorImg); // back here once decoded
    var look = floorLook(), key = look ? floorKey() : '';
    if(key === floorShown) return;
    floorShown = key;
    if(!look){ floorStyle.textContent = ''; return; }
    var ar = stageAspect(), c = document.createElement('canvas');
    c.width = Math.round(ar >= 1 ? 1600 : 1600 * ar);
    c.height = Math.round(ar >= 1 ? 1600 / ar : 1600);
    var box = {x: 0, y: 0, w: c.width, h: c.height};
    paintFloor(c.getContext('2d'), box, box, look);
    c.toBlob(function(blob){
      if(floorShown !== key || !blob) return;
      if(floorUrl) URL.revokeObjectURL(floorUrl);
      floorUrl = URL.createObjectURL(blob);
      var ink = look.tone === 'light' ? '0,0,0' : '255,255,255';
      floorStyle.textContent = '.stage,.film-preview,.floor-preview,.step-room{--floor-img:url(' + floorUrl + ');--floor:' + look.base +
        ';--grid:rgba(' + ink + ',.2);--grid-zero:rgba(' + ink + ',.45);--grid-label:rgba(' + ink + ',.62);--grid-label-zero:rgba(' + ink + ',.88)' +
        ';--ghost:' + (look.tone === 'light' ? '#3d3d3d' : '#e0e0e0') + ';}' +
        // Weglinien in the dancers' colours: stronger than on the plain floor, on a light one with a dark rim.
        '.path-lines polyline{opacity:.9;}' + (look.tone === 'light' ? '.path-lines{filter:drop-shadow(0 0 1px rgba(0,0,0,.6));}' : '');
    }, 'image/jpeg', 0.9);
  }

  // The video's stage box (drawStageFloor in js/export.js): the texture fills the whole box, the
  // metres sit on the centred stage rectangle drawStageElement puts the grid in. Drawn once per box
  // and scale, then copied into every frame. false: Schlicht, the video keeps its own background.
  var videoFloorCache = null;
  function paintVideoFloor(ctx, el){
    var look = floorLook();
    if(!look) return false;
    var ar = stageAspect(), sideW = Math.min(el.w, el.h * ar), sideH = sideW / ar;
    var k = Math.abs(ctx.getTransform().a) || 1, key = [floorKey(), el.w, el.h, k].join('|');
    if(!videoFloorCache || videoFloorCache.key !== key){
      var c = document.createElement('canvas'), cc = c.getContext('2d');
      c.width = Math.ceil(el.w * k); c.height = Math.ceil(el.h * k);
      cc.scale(k, k);
      paintFloor(cc, {x: 0, y: 0, w: el.w, h: el.h}, {x: (el.w - sideW) / 2, y: (el.h - sideH) / 2, w: sideW, h: sideH}, look);
      videoFloorCache = {key: key, canvas: c};
    }
    ctx.drawImage(videoFloorCache.canvas, el.x, el.y, el.w, el.h);
    return true;
  }
  // Grid, metre numbers, room sides and names in the video: dark on a light floor, else white as ever.
  function videoFloorInk(el){
    var look = !el.floor && floorLook();
    return look && look.tone === 'light' ? '20,20,20' : '255,255,255';
  }

  // An own picture from a file: scaled down on a canvas (longest side ≤ 1000 px, smaller if need be)
  // and stored as a JPEG of about FLOOR_IMG_TARGET characters. Transparent parts turn white.
  function floorImageFromFile(file){
    return new Promise(function(resolve, reject){
      if(!/^image\//.test(file.type)) return reject(new Error('Das ist kein Bild – bitte ein Foto oder eine Grafik (JPG, PNG, WebP) wählen.'));
      if(file.size > 40 * 1048576) return reject(new Error('Das Bild ist zu groß (höchstens 40 MB).'));
      var url = URL.createObjectURL(file), img = new Image();
      img.onerror = function(){ URL.revokeObjectURL(url); reject(new Error('Das Bild lässt sich nicht öffnen – bitte als JPG oder PNG speichern und noch einmal versuchen.')); };
      img.onload = function(){
        URL.revokeObjectURL(url);
        var out = '', long = Math.max(img.naturalWidth, img.naturalHeight, 1);
        for(var side = 1000; side >= 300; side = Math.round(side * 0.8)){
          var k = Math.min(1, side / long), c = document.createElement('canvas'), cx = c.getContext('2d');
          c.width = Math.max(1, Math.round(img.naturalWidth * k));
          c.height = Math.max(1, Math.round(img.naturalHeight * k));
          cx.fillStyle = '#fff';
          cx.fillRect(0, 0, c.width, c.height);
          cx.drawImage(img, 0, 0, c.width, c.height);
          for(var q = 0.82; q > 0.45; q -= 0.12){
            out = c.toDataURL('image/jpeg', q);
            if(out.length <= FLOOR_IMG_TARGET) return resolve(out);
          }
        }
        if(out.length <= FLOOR_IMG_MAX && FLOOR_IMG_RE.test(out)) resolve(out);
        else reject(new Error('Das Bild lässt sich nicht klein genug speichern.'));
      };
      img.src = url;
    });
  }

  /* ----- Einstellungen › Bühne › Boden ----- */
  var floorSelect = document.getElementById('floorSelect');
  var floorPreviewEl = document.getElementById('floorPreview');
  var floorImgInput = document.getElementById('floorImgInput');
  var floorImgActions = document.getElementById('floorImgActions');
  var floorImgError = document.getElementById('floorImgError');
  Object.keys(FLOORS).forEach(function(id){
    var o = floorSelect.appendChild(document.createElement('option'));
    o.value = id;
    o.textContent = FLOORS[id].name + (id === 'bild' ? ' …' : '');
  });
  // Called with the other settings on every swap of the whole state (updateSettingsUI, js/main.js).
  function updateFloorUI(){
    var st = stageSize();
    floorSelect.value = st.floor || 'schlicht';
    floorImgActions.hidden = st.floor !== 'bild';
    floorPreviewEl.style.aspectRatio = stageAspect();
    applyFloor();
  }
  function setFloor(floor, img){
    var st = stageSize();
    state.stage = sanitizeStage({w: st.w, d: st.d, floor: floor, floorImg: img});
    floorImgError.hidden = true;
    saveState();
    updateFloorUI();
  }
  floorSelect.addEventListener('change', function(){
    if(floorSelect.value !== 'bild') return setFloor(floorSelect.value);
    floorSelect.value = stageSize().floor || 'schlicht'; // stays as it is until a picture is really chosen
    floorImgInput.click();
  });
  document.getElementById('floorImgBtn').addEventListener('click', function(){ floorImgInput.click(); });
  document.getElementById('floorImgRemoveBtn').addEventListener('click', function(){ setFloor('schlicht'); });
  floorImgInput.addEventListener('change', function(){
    var file = floorImgInput.files[0];
    floorImgInput.value = '';
    if(!file) return;
    floorImageFromFile(file).then(function(dataUrl){ setFloor('bild', dataUrl); }, function(err){
      floorImgError.textContent = err.message;
      floorImgError.hidden = false;
    });
  });
