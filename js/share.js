"use strict";

/* ---------- share via link ----------
   A share link is a standing pointer at "this Formation", not a one-time snapshot: once a project
   is bound to a share id (state.sharedId — set the first time "Teilen" creates a link, or by
   opening a ?share=<id> link), every local edit pushes to the server (schedulePushSharedUpdate,
   hooked into saveState() in state.js) and this tab periodically polls for edits made elsewhere
   (pollSharedUpdate) and applies them — so everyone holding the link keeps seeing the current
   state without anyone generating a new link. Since #2204 a share is made only for an account:
   „Neue Choreo“ and taking over the demo (js/state.js DEMO_ID) create it (createShare); the
   Teilen page then just shows its links.
*/

var shareBackdrop = document.getElementById('shareBackdrop');
var shareCloseBtn = document.getElementById('shareCloseBtn');
var shareIntroEl = document.getElementById('shareIntro');
var shareIntroText = document.getElementById('shareIntroText');
var shareCreateBtn = document.getElementById('shareCreateBtn');
var shareProgressEl = document.getElementById('shareProgress');
var shareProgressFillEl = document.getElementById('shareProgressFill');
var shareProgressTextEl = document.getElementById('shareProgressText');
var shareResultEl = document.getElementById('shareResult');
var shareLinkInput = document.getElementById('shareLinkInput');
var shareCopyBtn = document.getElementById('shareCopyBtn');
var shareCopiedHint = document.getElementById('shareCopiedHint');
var shareErrorTextEl = document.getElementById('shareErrorText');
var shareEditLinkField = document.getElementById('shareEditLinkField');
var shareEditLinkInput = document.getElementById('shareEditLinkInput');
var shareEditCopyBtn = document.getElementById('shareEditCopyBtn');
var shareViewOnlyNote = document.getElementById('shareViewOnlyNote');
var shareMainLinkHeading = document.getElementById('shareMainLinkHeading');
var shareLegacyNote = document.getElementById('shareLegacyNote');
var readonlyBanner = document.getElementById('readonlyBanner');
var historyBackdrop = document.getElementById('historyBackdrop');

// The share endpoints sit behind a proxy that caps the whole request body near 1 MB. The project
// JSON is always tiny, but a real song file (several MB, sometimes tens of MB) blows past that — a
// direct upload would just stall until the proxy resets it. So media only rides directly in the
// create/update/commit request when the whole thing comfortably fits under that cap; anything
// bigger is split into chunks first (see uploadMediaInChunks below and api/share/media_chunk.php)
// and only a small upload_id reference travels in the main request. Either way the full file
// reaches the server — nothing is skipped or dropped anymore, see [[share-link-1mb-upload-cap]].
var SHARE_BODY_BUDGET = 950 * 1024;
var MEDIA_CHUNK_BYTES = 700 * 1024; // comfortably under SHARE_BODY_BUDGET's own margin

// Uploads one media blob to media_chunk.php in pieces, each well under the proxy's cap, and
// resolves to the upload_id the main request should reference instead of the raw blob.
// onProgress(label, percent) — if given — is called after every chunk lands.
function uploadMediaInChunks(blob, label, onProgress){
  var uploadId = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  var total = Math.max(1, Math.ceil(blob.size / MEDIA_CHUNK_BYTES));
  var index = 0;
  function sendNext(){
    if(index >= total) return Promise.resolve(uploadId);
    var start = index * MEDIA_CHUNK_BYTES;
    var chunk = blob.slice(start, start + MEDIA_CHUNK_BYTES);
    var fd = new FormData();
    fd.append('upload_id', uploadId);
    fd.append('index', String(index));
    fd.append('chunk', chunk, 'chunk');
    return fetch('api/share/media_chunk.php', {method:'POST', body: fd})
      .then(function(res){ return res.json().catch(function(){ return {}; }).then(function(data){ return {res: res, data: data || {}}; }); })
      .then(function(r){
        var data = r.data;
        // The server's own words (too big, no disk space, too many uploads) instead of a bare code
        if(!r.res.ok || !data.ok) throw new Error(data.error || 'Hochladen fehlgeschlagen (HTTP ' + r.res.status + ').');
        index++;
        if(onProgress) onProgress(label, Math.round((index / total) * 100));
        return sendNext();
      });
  }
  return sendNext();
}

// Attaches the logo/song of src (default: state) to formData, either directly (small enough) or by
// chunk-uploading first and leaving a `<kind>_upload_id` + `<kind>_filename` reference for the
// server to resolve (see _media.php's share_resolve_incoming()). Returns a Promise that resolves once
// formData is ready to send; onProgress(label, percent), if given, reports chunk-upload progress only
// (the direct case is small enough that the caller's own xhr upload-progress event covers it).
function attachShareMedia(formData, usedBytes, onProgress, src){
  var items = [];
  src = src || state;
  if(src.logo && src.logo.blob) items.push({kind:'logo', label:'Logo', media: src.logo});
  if(src.song && src.song.blob) items.push({kind:'song', label:'Lied', media: src.song});

  var chain = Promise.resolve();
  items.forEach(function(item){
    chain = chain.then(function(){
      if(usedBytes + item.media.blob.size <= SHARE_BODY_BUDGET){
        formData.append(item.kind, item.media.blob, item.media.name || item.kind);
        usedBytes += item.media.blob.size;
        return;
      }
      return uploadMediaInChunks(item.media.blob, item.label, onProgress).then(function(uploadId){
        formData.append(item.kind + '_upload_id', uploadId);
        formData.append(item.kind + '_filename', item.media.name || item.kind);
      });
    });
  });
  return chain;
}

function shareUrlFor(id){ return location.origin + location.pathname + '?share=' + id; }
function shareEditUrlFor(id, token){ return shareUrlFor(id) + '&t=' + token; }

function isShareReadOnly(){ return !!(state.sharedId && state.shareReadOnly); }

// What the server lets this tab do with the bound share (#2104): {owner, owned, owner_name, rights,
// and for the owner the link settings}. Comes with every get.php/history.php; null until the first.
var shareAccess = null;
function shareLacks(right){ return !!(state.sharedId && shareAccess && shareAccess.rights.indexOf(right) === -1); }
function shareQuery(id, token){
  token = token === undefined ? state.shareEditToken : token;
  return 'id=' + encodeURIComponent(id) + (token ? '&t=' + encodeURIComponent(token) : '');
}
function applyShareAccess(access){
  if(!access || !state.sharedId) return;
  shareAccess = access;
  var ro = access.rights.indexOf('edit') === -1;
  // The owner on another device came in through the view link: hand them the edit link too.
  var newToken = access.edit_token && access.edit_token !== state.shareEditToken;
  if(newToken) state.shareEditToken = access.edit_token;
  if(newToken || ro !== state.shareReadOnly){ state.shareReadOnly = ro; writeLocalProject(); }
  applyShareReadonlyUi();
  if(!shareBackdrop.hidden && state.sharedId) showShareLink(state.sharedId);
}

// Blendet Banner + Sperr-Klasse für den Nur-Ansehen-Modus ein/aus.
function applyShareReadonlyUi(){
  var ro = isShareReadOnly();
  document.body.classList.toggle('share-readonly', ro);
  // „Choreo löschen“ entfernt geteilte Choreos nur lokal – der Link holt sie zurück.
  document.body.classList.toggle('shared', !!state.sharedId);
  if(readonlyBanner) readonlyBanner.hidden = !ro;
  document.body.classList.toggle('share-no-delete', shareLacks('delete'));
  document.body.classList.toggle('share-no-media', shareLacks('media'));
  projectNameInput.readOnly = ro || shareLacks('rename');
  applyDemoUi();
}

/* ---------- Demo (#2204) ----------
   Without a link the tab is the demo (js/state.js DEMO_ID): edited and kept only in this browser,
   nothing goes to the server. The banner says so and leads to Konto, where it becomes a choreo of the
   account. A copy whose share is gone (deleted, link switched off) is in the same spot. */
var demoBanner = document.getElementById('demoBanner');
var shareLinkPending = /[?&]share=/.test(location.search); // no demo banner flashing while a link loads
function applyDemoUi(){
  var unbound = !state.sharedId;
  demoBanner.hidden = !unbound || shareLinkPending;
  document.getElementById('demoBannerText').textContent = (state.localId === DEMO_ID ? 'Demo' : 'Nur auf diesem Gerät') + ' – '
    + (accountName ? 'noch nicht in deinem Konto' : 'zum Speichern und Teilen anmelden');
  document.getElementById('demoBannerBtn').textContent = accountName ? 'Übernehmen …' : 'Anmelden';
  if(unbound && !shareBackdrop.hidden) resetShareModal();
}

function showShareLink(id){
  shareIntroEl.hidden = true;
  shareProgressEl.hidden = true;
  shareErrorTextEl.hidden = true;
  shareResultEl.hidden = false;

  shareLinkInput.value = shareUrlFor(id);

  var haveToken = !!state.shareEditToken;
  var legacy = !haveToken && !isShareReadOnly();   // vor diesem Feature erstellter Link: ?share= erlaubt allen das Bearbeiten
  shareEditLinkField.hidden = !haveToken;
  if(haveToken) shareEditLinkInput.value = shareEditUrlFor(id, state.shareEditToken);
  shareViewOnlyNote.hidden = !isShareReadOnly();
  shareLegacyNote.hidden = !legacy;
  shareMainLinkHeading.textContent = legacy ? 'Link' : 'Nur zum Ansehen';
  renderShareOwner();
}

function resetShareModal(){
  shareErrorTextEl.hidden = true;
  shareCopiedHint.hidden = true;
  shareProgressFillEl.style.width = '0%';
  if(state.sharedId){
    showShareLink(state.sharedId);
  }else{
    shareIntroEl.hidden = false;
    shareProgressEl.hidden = true;
    shareResultEl.hidden = true;
    shareOwnerSection.hidden = true;
    var what = state.localId === DEMO_ID ? 'Die Demo' : 'Diese Choreo';
    shareIntroText.textContent = accountName
      ? what + ' liegt bisher nur in diesem Browser. Übernimm sie als Choreo in dein Konto, dann bekommt sie einen Link zum Ansehen und einen zum Bearbeiten.'
      : what + ' liegt nur in diesem Browser. Zum Teilen melde dich an und übernimm sie als Choreo – dann bekommt sie einen Link zum Ansehen und einen zum Bearbeiten.';
    shareCreateBtn.textContent = accountName ? 'Als Choreo übernehmen' : 'Anmelden';
  }
}
function openShareModal(){ resetShareModal(); shareBackdrop.hidden = false; refreshShareAccount(); }
function closeShareModal(){ shareBackdrop.hidden = true; }

shareCloseBtn.addEventListener('click', closeShareModal);
shareBackdrop.addEventListener('click', function(e){ if(e.target === shareBackdrop) closeShareModal(); });

function showShareError(message){
  shareProgressEl.hidden = true;
  shareIntroEl.hidden = !!state.sharedId; // its button tries again
  shareErrorTextEl.hidden = false;
  shareErrorTextEl.textContent = message;
}

// Uploads src (a project like `state`, logo/song as blobs) as a new choreo of the signed-in account —
// api/share/create.php refuses without one — and resolves to {id, edit_token, rev}.
// onProgress(text, percent) follows the upload; a failure rejects with a German message.
function createShare(src, onProgress){
  onProgress = onProgress || function(){};
  var payloadStr = JSON.stringify(buildProjectHeader(
    src,
    src.logo ? {name:src.logo.name, mime:src.logo.mime, opacity:src.logo.opacity||18} : null,
    src.song ? {name:src.song.name, mime:src.song.mime} : null
  ));
  var formData = new FormData();
  formData.append('payload', payloadStr);
  onProgress('Wird hochgeladen…', 0);
  return attachShareMedia(formData, payloadStr.length, function(label, pct){
    onProgress('Wird hochgeladen… ' + label + ' ' + pct + '%', pct);
  }, src).then(null, function(){
    throw new Error('Lied oder Logo ließen sich nicht hochladen. Bitte erneut versuchen.');
  }).then(function(){
    return new Promise(function(resolve, reject){
      var xhr = new XMLHttpRequest();
      xhr.open('POST', 'api/share/create.php');
      xhr.timeout = 45000; // never leave the user staring at "Wird hochgeladen…" forever
      xhr.upload.addEventListener('progress', function(e){
        if(e.lengthComputable){ var pct = Math.round((e.loaded/e.total)*100); onProgress('Wird hochgeladen… ' + pct + '%', pct); }
      });
      xhr.addEventListener('load', function(){
        var data = null;
        try{ data = JSON.parse(xhr.responseText); }catch(e){}
        if(xhr.status >= 200 && xhr.status < 300 && data && data.id) resolve(data);
        else if(xhr.status === 413) reject(new Error('Die Choreo ist zu groß. Meist liegt es am Lied — ohne Lied versuchen, oder das Server-Limit (SHARE_MAX_BYTES) erhöhen.'));
        else reject(new Error((data && data.error) ? data.error : 'Die Choreo konnte nicht angelegt werden.'));
      });
      xhr.addEventListener('error', function(){ reject(new Error('Die Choreo konnte nicht angelegt werden (Netzwerkfehler).')); });
      xhr.addEventListener('timeout', function(){ reject(new Error('Zeitüberschreitung beim Hochladen — bitte erneut versuchen.')); });
      xhr.send(formData);
    });
  });
}

// The demo (or a copy whose share is gone) becomes a choreo of the account right here in this tab:
// uploaded with logo and song, then bound like an opened edit link; its local videos follow.
function adoptCurrent(onProgress){
  saveStateDebounced.flush();
  return createShare(state, onProgress).then(function(data){
    var fromId = state.localId;
    state.sharedId = data.id;
    state.shareEditToken = data.edit_token || null;
    state.shareReadOnly = false;
    if(fromId === DEMO_ID){
      // The demo starts over next time; what was in it is the new choreo, under an id of its own.
      state.localId = uid('proj');
      forgetLocalProject(DEMO_ID);
      syncBlobsToIdb();
    }
    lastKnownRev = data.rev || null;
    lastPushedLogoRef = state.logo;
    lastPushedSongRef = state.song;
    suppressSharePush = true;
    saveState(); // persists the binding locally — the server already has this exact payload
    suppressSharePush = false;
    applyShareReadonlyUi();
    startSharePolling();        // first poll bootstraps shareBaseCommit from the graph head
    if(typeof initHistory === 'function') initHistory(); // re-file the Verlauf under the share id
    if(typeof moveLocalVideosToShare === 'function') renameLocalVideos(fromId, state.localId).then(moveLocalVideosToShare); // js/videos.js
  });
}

shareCreateBtn.addEventListener('click', function(){
  if(state.sharedId){ showShareLink(state.sharedId); return; } // already bound — nothing to create
  if(!accountName){ openAccount(); return; }
  shareIntroEl.hidden = true;
  shareErrorTextEl.hidden = true;
  shareProgressEl.hidden = false;
  adoptCurrent(function(text, pct){
    shareProgressFillEl.style.width = pct + '%';
    shareProgressTextEl.textContent = text;
  }).then(function(){ showShareLink(state.sharedId); }, function(err){ showShareError(err.message); });
});

function copyLinkFrom(inputEl){
  inputEl.focus();
  inputEl.select();
  function done(){ shareCopiedHint.hidden = false; }
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(inputEl.value).then(done).catch(function(){
      try{ document.execCommand('copy'); }catch(e){}
      done();
    });
  }else{
    try{ document.execCommand('copy'); }catch(e){}
    done();
  }
}
shareCopyBtn.addEventListener('click', function(){ copyLinkFrom(shareLinkInput); });
shareEditCopyBtn.addEventListener('click', function(){ copyLinkFrom(shareEditLinkInput); });

/* ---------- Besitz & Rechte (#2104) ----------
   Without an account nothing changes: nobody owns the choreo, the edit link may do everything. Signed
   in, whoever holds the edit link can take the choreo over; the owner then switches the links on and
   off, picks what the edit link may do, renews it and can delete the choreo for good. The server
   (api/lib/account.php) enforces all of it; this only shows the controls that fit. */
var shareOwnerSection = document.getElementById('shareOwnerSection');
var shareOwnerStatus = document.getElementById('shareOwnerStatus');
var shareAccountForm = document.getElementById('shareAccountForm');
var shareAccountName = document.getElementById('shareAccountName');
var shareAccountPw = document.getElementById('shareAccountPw');
var shareClaimBtn = document.getElementById('shareClaimBtn');
var shareOwnerSettings = document.getElementById('shareOwnerSettings');
var shareViewLinkToggle = document.getElementById('shareViewLinkToggle');
var shareEditLinkToggle = document.getElementById('shareEditLinkToggle');
var shareRightsInputs = Array.prototype.slice.call(document.querySelectorAll('#shareRightsList input'));
var shareRotateBtn = document.getElementById('shareRotateBtn');
var shareDeleteBtn = document.getElementById('shareDeleteBtn');
var shareAccountLine = document.getElementById('shareAccountLine');
var shareOwnerError = document.getElementById('shareOwnerError');
var accountName = null; // signed in on this device (api/account/me.php), null if not
// Signed in, the username is the fixed author of every change (#2203, js/history.js currentAuthor).
function setAccountName(name){
  accountName = name || null;
  if(typeof syncHistoryAuthor === 'function') syncHistoryAuthor();
  applyDemoUi();
  askAuthorName(); // signed out on an edit link: the name is needed now; signed in: never
}
var SHARE_RIGHTS_ALL = ['edit', 'rename', 'delete', 'media', 'videos'];
var SHARE_RIGHT_LABELS = {edit: 'bearbeiten', rename: 'umbenennen', delete: 'Bilder löschen', media: 'Lied und Logo ändern', videos: 'Videos hochladen und löschen'};

function renderShareOwner(){
  var a = shareAccess;
  shareOwnerSection.hidden = !state.sharedId || !a;
  if(shareOwnerSection.hidden) return;
  var full = a.rights.length === SHARE_RIGHTS_ALL.length;
  shareOwnerStatus.textContent = !a.owned
    ? 'Gehört niemandem: Wer den Bearbeiten-Link hat, darf alles.' + (full ? ' Mit einem Konto kannst du die Choreo übernehmen und festlegen, was der Bearbeiten-Link darf.' : '')
    : a.owner ? 'Gehört dir.'
    : 'Gehört ' + (a.owner_name || 'jemandem') + '. ' + (a.rights.length
      ? 'Du darfst: ' + a.rights.map(function(r){ return SHARE_RIGHT_LABELS[r]; }).join(', ') + '.'
      : 'Du darfst nur ansehen.');
  shareAccountForm.hidden = !!accountName || a.owner || (!a.owned && !full);
  shareClaimBtn.hidden = !accountName || a.owned || !full;
  shareOwnerSettings.hidden = !a.owner;
  if(a.owner){
    shareViewLinkToggle.checked = a.view_link_enabled;
    shareEditLinkToggle.checked = a.edit_link_enabled;
    shareRightsInputs.forEach(function(inp){ inp.checked = a.link_rights.indexOf(inp.value) !== -1; });
  }
  shareDeleteBtn.hidden = !(a.owner || (!a.owned && full));
  shareAccountLine.hidden = !accountName;
  document.getElementById('shareAccountUser').textContent = accountName || '';
}

function showOwnerError(msg){ shareOwnerError.hidden = !msg; shareOwnerError.textContent = msg || ''; }
function postForm(url, fields){
  var fd = new FormData();
  Object.keys(fields).forEach(function(k){ fd.append(k, fields[k]); });
  return fetch(url, {method: 'POST', body: fd}).then(function(res){
    return res.json().catch(function(){ return {}; }).then(function(data){
      if(!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      return data;
    });
  });
}
function ownerAction(action, extra){
  showOwnerError('');
  var fields = {id: state.sharedId, edit_token: state.shareEditToken || '', action: action};
  Object.keys(extra || {}).forEach(function(k){ fields[k] = extra[k]; });
  return postForm('api/share/owner.php', fields).catch(function(err){ showOwnerError(err.message); throw err; });
}
// Re-reads who is signed in and what they may do here (after login/logout, or opening the dialog).
function refreshShareAccount(){
  if(!state.sharedId) return;
  fetch('api/account/me.php').then(function(r){ return r.json(); }).then(function(me){
    setAccountName(me.username);
    return fetch('api/share/history.php?' + shareQuery(state.sharedId)).then(function(r){ return r.ok ? r.json() : null; });
  }).then(function(graph){
    if(graph) applyShareAccess(graph.access); else renderShareOwner();
  }).catch(function(){});
}
function accountSubmit(register){
  showOwnerError('');
  postForm('api/account/login.php', {username: shareAccountName.value, password: shareAccountPw.value, register: register ? '1' : '0'})
    .then(function(){ shareAccountPw.value = ''; refreshShareAccount(); })
    .catch(function(err){ showOwnerError(err.message); });
}
document.getElementById('shareLoginBtn').addEventListener('click', function(){ accountSubmit(false); });
document.getElementById('shareRegisterBtn').addEventListener('click', function(){ accountSubmit(true); });
shareAccountPw.addEventListener('keydown', function(e){ if(e.key === 'Enter') accountSubmit(false); });
document.getElementById('shareLogoutBtn').addEventListener('click', function(){
  postForm('api/account/logout.php', {}).then(refreshShareAccount, function(err){ showOwnerError(err.message); });
});
shareClaimBtn.addEventListener('click', function(){
  ownerAction('claim').then(function(data){ applyShareAccess(data.access); }, function(){});
});
function saveShareSettings(){
  ownerAction('settings', {
    view_link_enabled: shareViewLinkToggle.checked ? '1' : '0',
    edit_link_enabled: shareEditLinkToggle.checked ? '1' : '0',
    link_rights: shareRightsInputs.filter(function(inp){ return inp.checked; }).map(function(inp){ return inp.value; }).join(',')
  }).then(function(data){ applyShareAccess(data.access); }, function(){ renderShareOwner(); });
}
[shareViewLinkToggle, shareEditLinkToggle].concat(shareRightsInputs).forEach(function(inp){ inp.addEventListener('change', saveShareSettings); });
shareRotateBtn.addEventListener('click', function(){
  confirmDelete('Neuen Bearbeiten-Link erzeugen? Der alte bearbeitet dann nichts mehr.', function(){
    ownerAction('rotate').then(function(data){ applyShareAccess(data.access); }, function(){});
  }, shareRotateBtn, 'Erzeugen');
});
shareDeleteBtn.addEventListener('click', function(){
  confirmDelete('Choreo endgültig löschen? Alle Links hören auf zu funktionieren, der Verlauf ist weg. Deine Kopie auf diesem Gerät bleibt.', function(){
    ownerAction('delete').then(function(){ detachShare(); resetShareModal(); }, function(){});
  }, shareDeleteBtn, 'Endgültig löschen');
});

/* ---------- Konto & Choreos (#2184, #2204) ----------
   The person icon (phone: Werkzeuge › Konto): sign in; signed in, take over the demo, start a new
   choreo (empty, a copy, from a file), the account's own choreos (open, delete for good), a new
   password and deleting the account. Choreos that live only in this browser are listed for everyone.
   The rights per choreo stay in the share view. */
var accountBackdrop = document.getElementById('accountBackdrop');
var accountChoreoList = document.getElementById('accountChoreoList');
var accountNameInput = document.getElementById('accountNameInput'), accountPwInput = document.getElementById('accountPwInput');
var accountCurPwInput = document.getElementById('accountCurPwInput'), accountNewPwInput = document.getElementById('accountNewPwInput');
function accountMsg(err, note){
  var e = document.getElementById('accountError'), n = document.getElementById('accountNote');
  e.hidden = !err; e.textContent = err || '';
  n.hidden = !note; n.textContent = note || '';
}
function renderAccount(){
  var unbound = !state.sharedId, what = state.localId === DEMO_ID ? 'Die Demo' : 'Diese Choreo';
  document.getElementById('accountLoginSection').hidden = !!accountName;
  document.getElementById('accountSignedIn').hidden = !accountName;
  document.getElementById('accountManage').hidden = !accountName;
  document.getElementById('accountUserName').textContent = accountName || '';
  // Right after signing in on the demo: one click keeps it as a choreo of the account.
  document.getElementById('accountAdoptSection').hidden = !accountName || !unbound;
  document.getElementById('accountAdoptTitle').textContent = state.localId === DEMO_ID ? 'Demo übernehmen' : 'Diese Choreo übernehmen';
  document.getElementById('accountAdoptHint').textContent = what + ' liegt bisher nur in diesem Browser. Als Choreo in deinem Konto wird sie gespeichert, du findest sie auf jedem Gerät wieder und kannst sie teilen.';
  document.getElementById('newCopyBtn').hidden = unbound;
  renderLocalProjects();
  accountChoreoList.innerHTML = '';
  if(!accountName) return;
  fetch('api/account/choreos.php').then(function(r){ return r.ok ? r.json() : {choreos: []}; }).then(function(data){
    accountChoreoList.innerHTML = '';
    if(!data.choreos.length){ var none = accountChoreoList.appendChild(document.createElement('p')); none.className = 'settings-hint'; none.textContent = 'Noch keine.'; }
    data.choreos.forEach(function(c){
      var here = c.id === state.sharedId, name = c.name || 'Ohne Namen';
      var row = accountChoreoList.appendChild(document.createElement('div'));
      row.className = 'figure-row';
      var item = row.appendChild(document.createElement('button'));
      item.type = 'button';
      item.className = 'export-menu-item' + (here ? ' is-current' : '');
      item.disabled = here;
      item.innerHTML = '<strong></strong><span></span>';
      item.querySelector('strong').textContent = name;
      item.querySelector('span').textContent = (here ? 'Hier geöffnet · ' : '') + 'geändert ' + relTimeStr(c.updated_at);
      item.addEventListener('click', function(){
        saveStateDebounced.flush(); writeLocalProject(); // js/state.js — keep the open one before leaving it
        location.assign(shareEditUrlFor(c.id, c.edit_token));
      });
      var del = row.appendChild(document.createElement('button'));
      del.type = 'button';
      del.className = 'figure-delete';
      del.appendChild(svgIcon('x', 16));
      del.setAttribute('aria-label', '„' + name + '“ endgültig löschen');
      del.title = 'Endgültig löschen';
      del.addEventListener('click', function(){
        confirmDelete('„' + name + '“ endgültig löschen?', function(){
          postForm('api/share/owner.php', {id: c.id, edit_token: '', action: 'delete'}).then(function(){
            if(here){ detachShare(); resetShareModal(); }
            renderAccount();
          }, function(err){ accountMsg(err.message); });
        }, del, 'Endgültig löschen', 'Alle Links hören auf zu funktionieren, der Verlauf ist weg. Kopien auf den Geräten bleiben.');
      });
    });
  }).catch(function(){ accountMsg('Die Choreos ließen sich nicht laden.'); });
}
function openAccount(){
  accountMsg('');
  accountBackdrop.hidden = false;
  fetch('api/account/me.php').then(function(r){ return r.json(); }).then(function(me){
    setAccountName(me.username);
    renderAccount();
  }).catch(function(){ accountMsg('Keine Verbindung zum Server.'); });
}
function closeAccount(){ accountBackdrop.hidden = true; askAuthorName(); }

// Choreos from before accounts that were never shared live only in this browser (#2204). They stay
// listed until they are taken into the account or deleted here — never dropped silently.
function renderLocalProjects(){
  var list = document.getElementById('accountLocalList');
  var projects = listLocalProjects().filter(function(p){ return !p.sharedId && p.id !== DEMO_ID && p.id !== state.localId; });
  document.getElementById('accountLocalSection').hidden = !projects.length;
  document.getElementById('accountLocalHint').textContent = 'Nie geteilt, deshalb nur in diesem Browser gespeichert. '
    + (accountName ? 'Übernimm sie ins Konto, dann sind sie gesichert und du kannst sie teilen.' : 'Melde dich an, um sie ins Konto zu übernehmen.');
  list.innerHTML = '';
  projects.forEach(function(p){
    var row = list.appendChild(document.createElement('div'));
    row.className = 'figure-row';
    var info = row.appendChild(document.createElement('div'));
    info.className = 'export-menu-item';
    info.innerHTML = '<strong></strong><span></span>';
    info.querySelector('strong').textContent = p.name;
    info.querySelector('span').textContent = (p.savedAt ? 'geändert ' + relTimeStr(new Date(p.savedAt).toISOString()) + ' · ' : '') + p.bilder + (p.bilder === 1 ? ' Bild' : ' Bilder');
    if(accountName){
      var take = row.appendChild(document.createElement('button'));
      take.type = 'button';
      take.className = 'btn-ghost account-create';
      take.textContent = 'Ins Konto übernehmen';
      take.addEventListener('click', function(){ adoptLocalProject(p.id, p.name); });
    }
    var del = row.appendChild(document.createElement('button'));
    del.type = 'button';
    del.className = 'figure-delete';
    del.appendChild(svgIcon('x', 16));
    del.setAttribute('aria-label', '„' + p.name + '“ von diesem Gerät löschen');
    del.title = 'Löschen';
    del.addEventListener('click', function(){
      confirmDelete('„' + p.name + '“ löschen?', function(){ forgetLocalProject(p.id); renderLocalProjects(); }, del, 'Löschen',
        'Sie liegt nur in diesem Browser – danach ist sie weg, samt Lied und Logo.');
    });
  });
}
// While a choreo is being created, a second click mustn't create it twice.
function accountBusy(on){
  Array.prototype.forEach.call(accountBackdrop.querySelectorAll('.account-create'), function(b){ b.disabled = on; });
}
function accountProgress(text){ accountMsg('', text); }

// „Neue Choreo“: created on the server as a choreo of the account, then opened like its edit link.
function openNewChoreo(src){
  accountMsg('');
  accountBusy(true);
  return createShare(src, accountProgress).then(function(data){
    saveStateDebounced.flush(); // js/state.js — keep the open one before leaving it
    location.assign(shareEditUrlFor(data.id, data.edit_token));
  }, function(err){ accountMsg(err.message); accountBusy(false); });
}
function adoptLocalProject(id, name){
  var src = null;
  try{ src = parseProject(localStorage.getItem(projectStorageKey(id))); }catch(e){}
  if(!src){ accountMsg('„' + name + '“ ließ sich nicht lesen.'); return; }
  accountMsg('');
  accountBusy(true);
  Promise.all([idbGet(idbBlobKey('logo', id)), idbGet(idbBlobKey('song', id))]).then(function(rec){
    src.logo = rec[0] && rec[0].blob ? rec[0] : null;
    src.song = rec[1] && rec[1].blob ? rec[1] : null;
    return createShare(src, accountProgress);
  }).then(function(data){
    // The copy here stays, from now on as the choreo's copy on this device: nothing is deleted.
    try{
      var p = JSON.parse(localStorage.getItem(projectStorageKey(id)));
      p.sharedId = data.id; p.shareEditToken = data.edit_token; p.shareReadOnly = false;
      localStorage.setItem(projectStorageKey(id), JSON.stringify(p));
    }catch(e){}
    accountMsg('', '„' + name + '“ ist jetzt in deinem Konto.');
    renderAccount();
  }, function(err){ accountMsg(err.message); }).then(function(){ accountBusy(false); });
}
document.getElementById('accountAdoptBtn').addEventListener('click', function(){
  accountMsg('');
  accountBusy(true);
  adoptCurrent(accountProgress).then(function(){
    accountMsg('', '„' + state.projectName + '“ ist jetzt in deinem Konto.');
    renderAccount();
  }, function(err){ accountMsg(err.message); }).then(function(){ accountBusy(false); });
});
document.getElementById('newEmptyBtn').addEventListener('click', function(){ openNewChoreo(emptyState()); });
document.getElementById('newCopyBtn').addEventListener('click', function(){
  openNewChoreo(Object.assign({}, state, {projectName: forkName(state.projectName)}));
});
// A .stg/.auf file: signed in a new choreo of the account; signed out it goes into the demo instead.
['openFileBtn', 'demoFileBtn'].forEach(function(id){ document.getElementById(id).addEventListener('click', function(){ importInput.click(); }); });
importInput.addEventListener('change', function(e){
  var file = e.target.files[0];
  e.target.value = '';
  if(!file) return;
  readProjectFile(file).then(function(parsed){ // js/export.js
    if(accountName) return openNewChoreo(parsed);
    parsed.localId = DEMO_ID;
    closeAccount();
    applyImportedState(parsed);
  }).catch(function(){ accountMsg('Die Datei ließ sich nicht lesen (kein gültiges .stg/.auf-Format).'); });
});
// After signing in or out here, the share view's Besitz & Rechte follows.
function accountChanged(name, note){
  setAccountName(name);
  accountMsg('', note);
  renderAccount();
  refreshShareAccount();
}
function accountLogin(register){
  accountMsg('');
  postForm('api/account/login.php', {username: accountNameInput.value, password: accountPwInput.value, register: register ? '1' : '0'})
    .then(function(me){ accountPwInput.value = ''; accountChanged(me.username); }, function(err){ accountMsg(err.message); });
}
document.getElementById('accountBtn').addEventListener('click', openAccount);
document.getElementById('accountCloseBtn').addEventListener('click', closeAccount);
accountBackdrop.addEventListener('click', function(e){ if(e.target === accountBackdrop) closeAccount(); });
document.getElementById('accountLoginBtn').addEventListener('click', function(){ accountLogin(false); });
document.getElementById('accountRegisterBtn').addEventListener('click', function(){ accountLogin(true); });
accountPwInput.addEventListener('keydown', function(e){ if(e.key === 'Enter') accountLogin(false); });
document.getElementById('accountLogoutBtn').addEventListener('click', function(){
  postForm('api/account/logout.php', {}).then(function(){ accountChanged(null); }, function(err){ accountMsg(err.message); });
});
document.getElementById('accountPwBtn').addEventListener('click', function(){
  accountMsg('');
  postForm('api/account/manage.php', {action: 'password', password: accountCurPwInput.value, new_password: accountNewPwInput.value}).then(function(){
    accountCurPwInput.value = accountNewPwInput.value = '';
    accountMsg('', 'Passwort geändert. Alle anderen Geräte sind abgemeldet.');
  }, function(err){ accountMsg(err.message); });
});
var accountDeleteBtn = document.getElementById('accountDeleteBtn');
accountDeleteBtn.addEventListener('click', function(){
  if(!accountCurPwInput.value){ accountMsg('Zum Löschen oben dein aktuelles Passwort eingeben.'); accountCurPwInput.focus(); return; }
  accountMsg('');
  confirmDelete('Konto „' + accountName + '“ löschen?', function(){
    postForm('api/account/manage.php', {action: 'delete', password: accountCurPwInput.value}).then(function(){
      accountCurPwInput.value = accountNewPwInput.value = '';
      accountChanged(null, 'Konto gelöscht.');
    }, function(err){ accountMsg(err.message); });
  }, accountDeleteBtn, 'Konto löschen', 'Deine Choreos bleiben über ihre Links erreichbar, gehören dann aber niemandem mehr: wer den Bearbeiten-Link hat, darf wieder alles. Sollen sie weg, lösch sie vorher oben unter „Meine Choreos“.');
});
document.getElementById('demoBannerBtn').addEventListener('click', openAccount);
applyDemoUi();

// Known from the start, not only once a dialog asked: it names the author of every change (#2203).
var accountKnown = fetch('api/account/me.php').then(function(r){ return r.json(); }).then(function(me){ setAccountName(me.username); }).catch(function(){});
// Opening the app signed in without a link brings the account's choreos up first; choreos that live
// only in this browser are pointed out once per device, signed in or not (#2204).
var LOCAL_NOTICE_KEY = 'aufstellung-local-noticed';
accountKnown.then(function(){
  if(state.sharedId || shareLinkPending) return;
  var noticed = true;
  try{ noticed = !!localStorage.getItem(LOCAL_NOTICE_KEY); }catch(e){}
  var local = !noticed && listLocalProjects().some(function(p){ return !p.sharedId && p.id !== DEMO_ID; });
  if(local) try{ localStorage.setItem(LOCAL_NOTICE_KEY, '1'); }catch(e){}
  if(accountName || local) openAccount();
});

/* ---------- Name on edit links (#2204) ----------
   Signed out, whoever edits through a link says once per browser what their changes are called — in
   the Verlauf, in commits and for the Bild-Sperre (js/history.js currentAuthor). Signed in it's the
   username; view-only links and the demo never ask. */
var nameBackdrop = document.getElementById('nameBackdrop');
var nameInput = document.getElementById('nameInput');
function askAuthorName(){
  if(typeof accountKnown === 'undefined') return; // the first me.php answer asks again
  accountKnown.then(function(){
    var need = !!state.sharedId && !isShareReadOnly() && !accountName && !chosenAuthor() && !shareLinkPending;
    if(need && accountBackdrop.hidden && nameBackdrop.hidden){ nameBackdrop.hidden = false; nameInput.focus(); }
    else if(!need) nameBackdrop.hidden = true;
  });
}
function submitAuthorName(){
  if(!nameInput.value.trim()){ nameInput.focus(); return; }
  setCurrentAuthor(nameInput.value);
  syncHistoryAuthor();
  nameBackdrop.hidden = true;
}
document.getElementById('nameOkBtn').addEventListener('click', submitAuthorName);
nameInput.addEventListener('keydown', function(e){ if(e.key === 'Enter') submitAuthorName(); });
document.getElementById('nameLoginBtn').addEventListener('click', function(){ nameBackdrop.hidden = true; openAccount(); });

/* ---------- syncing a bound share as a commit graph -------------------------------------------
   Every edit that reaches the server is a commit (api/share/commit.php) on top of the head. If
   someone else committed first, the server stores nothing and answers 409 {diverged}; this tab then
   rebases its edit onto the new head (rebaseOntoHead: 3-way merge, the local edit wins conflicts)
   and commits again. There are no branches any more (#2260) — they piled up unnoticed when a
   second device of the same person committed on an old state. See also [[share-link-1mb-upload-cap]].
   ------------------------------------------------------------------------------------------- */

var PUSH_DEBOUNCE_MS = 700;
var pushDebounceTimer = null;
var pushInFlight = false;
var pushQueuedAgain = false;
var lastKnownRev = null;          // opaque mainline token (for read-only opens / dedup)
var lastPushedLogoRef = undefined;
var lastPushedSongRef = undefined;
var suppressSharePush = false;    // set while applying an incoming state, so it isn't pushed back

// Where this client sits in the commit graph.
var shareBaseCommit = null;   // the commit our current state descends from (last push or pull)
var shareHeadCommit = null;   // last-seen head
var shareNeedsInitialPull = false; // a returning tab (localStorage binding, no ?share=, no sync record) may hold a
                                   // stale project — its first poll pulls the current head instead
                                   // of adopting whatever it had as "current". Stays set until that
                                   // pull has landed, so a failed one is retried on the next tick.
var pushWaitingForBase = false;    // an edit before the first poll knows the graph: committing it
                                   // without a base fast-forwarded a stale copy over the head.

// Per share in localStorage: the commit this browser's copy descends from and whether it holds
// edits not committed yet. A reload carries on from there (loadSharedProjectFromUrl) instead of
// pulling the head over unsaved work — which lost a day of edits while history.php failed.
// A record from before #2260 may still name a `branch`: its edits never reached the head.
var SHARE_SYNC_KEY = 'aufstellung-share-sync:';
function rememberShareSync(){
  if(!state.sharedId) return;
  try{ localStorage.setItem(SHARE_SYNC_KEY + state.sharedId, JSON.stringify({base: shareBaseCommit, dirty: haveLocalPendingEdits()})); }catch(e){}
}
function readShareSync(id){
  try{ var s = JSON.parse(localStorage.getItem(SHARE_SYNC_KEY + id)); if(s && typeof s.base === 'string' && s.base) return s; }catch(e){}
  return null;
}

// A failed commit used to vanish silently: the edit stayed only in this tab, and the next poll or a
// reopen (shareNeedsInitialPull) could replace it with the server head. Now the failure shows in
// #saveErrorBanner; transient errors (network, 5xx, 408/429) are retried with backoff and on the
// `online` event, other 4xx wait for the next edit or the "Erneut versuchen" button. pushUnsaved
// counts as a pending local edit (haveLocalPendingEdits), so polling never pulls over it.
var PUSH_RETRY_DELAYS_MS = [2000, 5000, 15000, 30000];
var pushRetryTimer = null;
var pushFailCount = 0;
var pushUnsaved = false;
var saveErrorBanner = document.getElementById('saveErrorBanner');
var saveErrorTextEl = document.getElementById('saveErrorText');
var saveErrorRetryBtn = document.getElementById('saveErrorRetryBtn');

function schedulePushSharedUpdate(){
  if(suppressSharePush) return;
  clearTimeout(pushDebounceTimer);
  pushDebounceTimer = setTimeout(pushSharedUpdateNow, PUSH_DEBOUNCE_MS);
  rememberShareSync();
}

function clearPushFailure(){
  clearTimeout(pushRetryTimer); pushRetryTimer = null;
  pushFailCount = 0;
  pushUnsaved = false;
  if(saveErrorBanner) saveErrorBanner.hidden = true;
}

// r: {status, data} from the commit response, or {status:0} for a network/media-upload error.
function notePushFailure(r){
  pushUnsaved = true;
  pushFailCount++;
  var s = r.status;
  var transient = !s || s < 400 || s >= 500 || s === 408 || s === 429;
  var reason;
  if(!s) reason = navigator.onLine === false ? 'keine Internetverbindung' : 'Server nicht erreichbar';
  else if(s < 400) reason = 'unerwartete Antwort vom Server';
  else if(s === 413) reason = 'das Projekt ist zu groß (meist liegt es am Lied)';
  else if(r.data && r.data.error) reason = String(r.data.error).replace(/[.!\s]+$/, '');
  else reason = 'Serverfehler ' + s;
  var text = 'Speichern fehlgeschlagen: ' + reason + '. Deine letzten Änderungen sind nur in diesem Browser'
    + (transient ? ' — neuer Versuch läuft automatisch.' : '.');
  clearTimeout(pushRetryTimer); pushRetryTimer = null;
  if(transient){
    var delay = PUSH_RETRY_DELAYS_MS[Math.min(pushFailCount, PUSH_RETRY_DELAYS_MS.length) - 1];
    pushRetryTimer = setTimeout(function(){ pushRetryTimer = null; pushSharedUpdateNow(); }, delay);
  }
  if(saveErrorBanner){
    saveErrorTextEl.textContent = text;
    saveErrorRetryBtn.disabled = false;
    saveErrorRetryBtn.textContent = 'Jetzt erneut versuchen';
    saveErrorBanner.hidden = false;
  }
}

function retryPushNow(){
  if(!pushUnsaved || pushInFlight) return;
  clearTimeout(pushRetryTimer); pushRetryTimer = null;
  pushSharedUpdateNow();
}
if(saveErrorRetryBtn) saveErrorRetryBtn.addEventListener('click', retryPushNow);
window.addEventListener('online', retryPushNow);

// Closing the tab while an edit is still unsaved would lose it (a reopen pulls the server head),
// so ask first. A still-debounced edit goes out right away, so it can land while the dialog shows.
window.addEventListener('beforeunload', function(e){
  if(!state.sharedId || state.shareReadOnly) return;
  pushDebouncedNow();
  if(!haveLocalPendingEdits()) return;
  e.preventDefault();
  e.returnValue = '';
});
// Phones never fire beforeunload, and a hidden tab may be frozen or killed — send now (#2071).
// Registered after state.js's hide handler, so its flushed save has already scheduled this push.
function pushDebouncedNow(){ if(pushDebounceTimer){ clearTimeout(pushDebounceTimer); pushSharedUpdateNow(); } }
document.addEventListener('visibilitychange', function(){ if(document.visibilityState === 'hidden') pushDebouncedNow(); });
window.addEventListener('pagehide', pushDebouncedNow);

function shareLogoMeta(){ return state.logo ? {name:state.logo.name, mime:state.logo.mime, opacity:state.logo.opacity||18} : null; }
function shareSongMeta(){ return state.song ? {name:state.song.name, mime:state.song.mime} : null; }
function shareAuthor(){ return (typeof currentAuthor === 'function') ? currentAuthor() : ''; }

function detachShare(){
  state.sharedId = null;
  state.shareEditToken = null;
  state.shareReadOnly = false;
  shareAccess = null;
  shareBaseCommit = null; shareHeadCommit = null;
  shareNeedsInitialPull = false; pushWaitingForBase = false;
  rebasePending = false; clearTimeout(rebaseTimer); rebaseTimer = null;
  clearPushFailure();
  stopSharePolling();
  applyShareReadonlyUi();
  saveState();
}

function pushSharedUpdateNow(){
  pushDebounceTimer = null;
  if(!state.sharedId || state.shareReadOnly){ clearPushFailure(); return; }   // Nur-Ansehen-Link: nichts hochladen
  if(!shareBaseCommit){ pushWaitingForBase = true; return; }                  // first poll sends it (or drops it, see pollSharedUpdate)
  if(rebasePending) return;                                                    // rebaseOntoHead commits the current state when it lands
  if(pushInFlight){ pushQueuedAgain = true; return; }
  pushInFlight = true;
  clearTimeout(pushRetryTimer); pushRetryTimer = null;
  if(saveErrorBanner && !saveErrorBanner.hidden){
    saveErrorRetryBtn.disabled = true;
    saveErrorRetryBtn.textContent = 'Wird gespeichert…';
  }
  var id = state.sharedId;
  var mediaDirty = (state.logo !== lastPushedLogoRef) || (state.song !== lastPushedSongRef);
  var payloadStr = JSON.stringify(buildProjectHeader(state, shareLogoMeta(), shareSongMeta()));
  var formData = new FormData();
  formData.append('id', id);
  formData.append('edit_token', state.shareEditToken || '');
  formData.append('base_commit', shareBaseCommit || '');
  formData.append('payload', payloadStr);
  formData.append('author', shareAuthor());
  formData.append('note', (typeof lastEditSummary === 'function') ? lastEditSummary() : '');
  formData.append('logo_present', state.logo ? '1' : '0');
  formData.append('song_present', state.song ? '1' : '0');
  var mediaReady = mediaDirty ? attachShareMedia(formData, payloadStr.length) : Promise.resolve();

  mediaReady
    .then(function(){ return fetch('api/share/commit.php', {method:'POST', body: formData}); })
    .then(function(res){ return res.json().catch(function(){ return null; }).then(function(data){ return {ok:res.ok, status:res.status, data:data}; }); })
    .then(function(r){
      if(r.ok && r.data && r.data.commit_id){
        shareBaseCommit = shareHeadCommit = r.data.commit_id;
        if(r.data.rev) lastKnownRev = r.data.rev;
        lastPushedLogoRef = state.logo;
        lastPushedSongRef = state.song;
        rebaseRuns = 0;
        clearPushFailure();
      }else if(r.status === 409 && r.data && r.data.diverged){
        // Someone else committed first: nothing was stored. Rebase onto their head, then commit again.
        shareHeadCommit = r.data.head_commit || shareHeadCommit;
        rebasePending = true;
        clearTimeout(pushRetryTimer); pushRetryTimer = null;
        clearTimeout(rebaseTimer);
        rebaseTimer = setTimeout(rebaseOntoHead, REBASE_DELAYS_MS[Math.min(rebaseRuns, REBASE_DELAYS_MS.length - 1)]);
      }else if(r.status === 404){
        detachShare();
      }else{
        notePushFailure(r);
      }
    }, function(){ notePushFailure({status:0}); })
    .catch(function(){})
    .then(function(){
      pushInFlight = false;
      if(pushQueuedAgain){ pushQueuedAgain = false; schedulePushSharedUpdate(); }
      rememberShareSync();
    });
}

/* ---------- rebase: an edit made on an older state goes on top of the new head (#2260) ----------
   3-way merge (js/history.js mergeStates) of base = the commit this tab last synced to, theirs = the
   head, ours = the live state. Where both changed the same thing, ours wins — it is the latest edit;
   what it overwrote stays in the head's commit. Applied like a pull (same Bild, no reload while
   playing, typing or dragging), then committed as a fast-forward. If the head moved again meanwhile
   the commit comes back diverged and this runs again, each time a little later. */
var rebasePending = false;  // the server turned a commit down as diverged; until this lands nothing else is pushed
var rebaseTimer = null;
var rebaseRuns = 0;         // rebases since the last commit that landed
var REBASE_DELAYS_MS = [0, 1000, 3000, 8000, 20000];

function rebaseOntoHead(){
  rebaseTimer = null;
  if(!rebasePending) return;
  if(!state.sharedId || state.shareReadOnly){ rebasePending = false; return; }
  if(pushInFlight || applyBlockedByUi()){ rebaseTimer = setTimeout(rebaseOntoHead, 1000); return; }
  var id = state.sharedId;
  rebaseRuns++;
  fetch('api/share/history.php?' + shareQuery(id)).then(pullJson).then(function(graph){
    var head = graph.head_commit;
    // A sync record from before #2260 may sit on a side branch: merge from where it forked off.
    var base = findLCA(graph.commits || [], shareBaseCommit, head) || shareBaseCommit;
    return Promise.all([fetchCommitPayload(base), fetchCommitPayload(head)]).then(function(p){
      if(state.sharedId !== id || !rebasePending) return;
      if(applyBlockedByUi()){ rebaseTimer = setTimeout(rebaseOntoHead, 1000); return; } // became busy while fetching
      var merged = rebuildState(mergeStates(p[0], serializableState(state), p[1]).merged);
      // shortcut: logo/song stay as this tab has them (the server keeps the head's unless this tab
      // changed them), a remote media change shows here on the next pull — fetch p[1]'s if that bites.
      suppressSharePush = true;
      applyState(merged, {keepBinding: true, keepBlobs: true, keepView: true});
      suppressSharePush = false;
      shareBaseCommit = shareHeadCommit = head;
      rebasePending = false;
      pushSharedUpdateNow();
    });
  }).catch(function(err){
    console.error('Rebase fehlgeschlagen', err);
    if(state.sharedId !== id) return;
    rebasePending = false;
    notePushFailure({status: 0}); // its retry commits on the old base again, comes back diverged and rebases
  });
}

/* ---------- polling: watch the graph, fast-forward when it's safe ---------- */

var SHARE_POLL_MS = 8000;
var sharePollTimer = null;

function startSharePolling(){
  if(!state.sharedId){ stopSharePolling(); return; }
  clearInterval(sharePollTimer); clearInterval(presenceTimer);
  sharePollTimer = setInterval(pollSharedUpdate, SHARE_POLL_MS);
  presenceTimer = setInterval(sendPresence, PRESENCE_MS);
  pollSharedUpdate();
  sendPresence();
}
function stopSharePolling(){
  if(sharePollTimer){ clearInterval(sharePollTimer); sharePollTimer = null; }
  if(presenceTimer){ clearInterval(presenceTimer); presenceTimer = null; leavePresence(); }
}

/* ---------- Bild-Sperre (#2076/#2047): wer ein Bild offen hat, bearbeitet es allein ----------
   Every editing tab posts a heartbeat (api/share/presence.php) naming the Bild it has open. Per Bild,
   of the tabs with input in the last 2 min, the one that has had it open longest holds it; everyone
   else sees it read-only with the holder's name. Global data (Tänzer, Musik, Marker, Reihenfolge …)
   stays free and merges by itself (rebaseOntoHead). */

var PRESENCE_MS = 2500;
var PRESENCE_IDLE_MS = 120000;
var PRESENCE_ALIVE_MS = 20000; // no heartbeat for this long = tab closed or offline
var presenceClientId = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
var presenceTimer = null;
var presenceSent = null;       // {id, token} of the last heartbeat, for the goodbye
var presenceFormationId = null;
var presenceOnSince = Date.now();
// A reload keeps this tab's id and its claim on the open Bild (#2079) — otherwise the new page
// queues behind its own old entry. Taken out on load and put back on pagehide, so a duplicated tab
// (which copies sessionStorage) still starts with an id of its own.
var PRESENCE_KEEP_KEY = 'aufstellung-presence';
try{
  var keptPresence = JSON.parse(sessionStorage.getItem(PRESENCE_KEEP_KEY));
  sessionStorage.removeItem(PRESENCE_KEEP_KEY);
  if(keptPresence && /^[A-Za-z0-9]{8,32}$/.test(keptPresence.id)){
    presenceClientId = keptPresence.id;
    presenceFormationId = keptPresence.fid;
    presenceOnSince = keptPresence.since;
  }
}catch(e){}
var lastActivityAt = Date.now();
var presenceOthers = [];       // other tabs, times converted to this clock
var bildLockSig = null;
var bildLockBanner = document.getElementById('bildLockBanner');

['pointerdown', 'pointermove', 'keydown', 'wheel'].forEach(function(t){
  document.addEventListener(t, function(){
    var now = Date.now(), wasIdle = now - lastActivityAt > PRESENCE_IDLE_MS;
    lastActivityAt = now;
    // Back from a break: queue up behind whoever took the Bild over meanwhile.
    if(wasIdle){ presenceOnSince = now; updateBildLocks(); }
  }, {capture: true, passive: true});
});
window.addEventListener('pagehide', function(){
  try{ sessionStorage.setItem(PRESENCE_KEEP_KEY, JSON.stringify({id: presenceClientId, fid: presenceFormationId, since: presenceOnSince})); }catch(e){}
  leavePresence();
});

function syncPresenceFormation(){
  if(playing) return; // playback runs through every Bild — keep claiming the one it started on
  var f = state.formations[state.activeIndex];
  var fid = f ? f.id : '';
  if(fid !== presenceFormationId){ presenceFormationId = fid; presenceOnSince = Date.now(); }
}

function presenceForm(id, token){
  var fd = new FormData();
  fd.append('id', id);
  fd.append('edit_token', token || '');
  fd.append('client_id', presenceClientId);
  fd.append('author', shareAuthor());
  return fd;
}

function sendPresence(){
  if(!state.sharedId || state.shareReadOnly) return;
  syncPresenceFormation();
  var id = state.sharedId, now = Date.now();
  presenceSent = {id: id, token: state.shareEditToken};
  var fd = presenceForm(id, state.shareEditToken);
  fd.append('formation_id', presenceFormationId || '');
  fd.append('on_ms', String(now - presenceOnSince));
  fd.append('idle_ms', String(now - lastActivityAt));
  fetch('api/share/presence.php', {method: 'POST', body: fd})
    .then(function(res){ return res.ok ? res.json() : null; })
    .then(function(d){
      if(!d || state.sharedId !== id) return;
      var at = Date.now();
      presenceOthers = (d.clients || []).map(function(c){
        return {client_id: c.client_id, author: c.author, formation_id: c.formation_id,
          since: at - c.on_ms, active: at - c.idle_ms, seen: at - c.seen_ms};
      });
      updateBildLocks();
      if(d.head_commit && shareBaseCommit && d.head_commit !== shareHeadCommit) pollSharedUpdate(); // live instead of the 8 s tick
    })
    .catch(function(){});
}

function leavePresence(){
  if(presenceSent){
    var fd = presenceForm(presenceSent.id, presenceSent.token);
    fd.append('leave', '1');
    try{ navigator.sendBeacon('api/share/presence.php', fd); }catch(e){}
    presenceSent = null;
  }
  presenceOthers = [];
  updateBildLocks();
}

// The other tab holding Bild `fid`, or null when it's free or ours.
function bildLockHolder(fid){
  var now = Date.now(), best = null;
  presenceOthers.forEach(function(c){
    if(c.formation_id !== fid || now - c.active > PRESENCE_IDLE_MS || now - c.seen > PRESENCE_ALIVE_MS) return;
    if(!best || c.since < best.since || (c.since === best.since && c.client_id < best.client_id)) best = c;
  });
  if(!best) return null;
  var mine = presenceFormationId === fid && now - lastActivityAt <= PRESENCE_IDLE_MS;
  if(mine && (presenceOnSince < best.since || (presenceOnSince === best.since && presenceClientId < best.client_id))) return null;
  return best;
}

function isBildLocked(){
  var f = state.formations[state.activeIndex];
  return !!(f && bildLockHolder(f.id));
}

// Banner on the stage + lock badge on every held Bild's card (also called by renderFilmstrip, force).
function updateBildLocks(force){
  syncPresenceFormation();
  var held = {};
  state.formations.forEach(function(f){ var h = bildLockHolder(f.id); if(h) held[f.id] = h.author || 'Jemand'; });
  var cur = state.formations[state.activeIndex];
  var who = cur ? held[cur.id] : null;
  var sig = JSON.stringify(held) + '|' + (who || '');
  if(sig === bildLockSig && !force) return;
  if(sig !== bildLockSig && typeof updateMarkerWarnings === 'function') updateMarkerWarnings(); // its Zwischenzeiten follow the locks
  bildLockSig = sig;
  document.body.classList.toggle('bild-locked', !!who);
  if(bildLockBanner){
    bildLockBanner.hidden = !who;
    bildLockBanner.textContent = bildLockBanner.title = who ? who + ' bearbeitet gerade dieses Bild – du kannst zusehen.' : '';
  }
  Array.prototype.forEach.call(document.querySelectorAll('.film-card'), function(card){
    var by = held[card.dataset.id];
    var badge = card.querySelector('.film-lock-badge');
    card.classList.toggle('film-card--locked', !!by);
    if(!by){ if(badge) badge.remove(); return; }
    if(!badge){
      badge = document.createElement('span');
      badge.className = 'film-lock-badge';
      card.querySelector('.film-preview').appendChild(badge);
    }
    badge.textContent = by;
    badge.title = by + ' bearbeitet gerade dieses Bild';
  });
  Array.prototype.forEach.call(document.querySelectorAll('.film-connector'), function(c){
    var f = state.formations[+c.dataset.f];
    c.classList.toggle('film-connector--locked', !!(f && held[f.id]));
  });
}

// An error body must never be applied as the project — the next edit would commit it over the head.
function pullJson(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }

function haveLocalPendingEdits(){ return pushInFlight || !!pushDebounceTimer || pushQueuedAgain || pushUnsaved || pushWaitingForBase || rebasePending; }

// Swapping state under the user (a pull or a rebase) waits while they are in the middle of
// something: playing (it reloads the song, #2038), dragging, typing, or in a dialog.
var pointerHeld = false;
document.addEventListener('pointerdown', function(){ pointerHeld = true; }, true);
['pointerup', 'pointercancel'].forEach(function(t){ document.addEventListener(t, function(){ pointerHeld = false; }, true); });
function applyBlockedByUi(){
  if(playing || pointerHeld) return true;
  var ae = document.activeElement;
  if(ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) return true;
  var m = [shareBackdrop, markerBackdrop, exportBackdrop, videoBackdrop, addBildBackdrop, historyBackdrop, document.getElementById('resetBackdrop')];
  for(var i=0;i<m.length;i++){ if(m[i] && !m[i].hidden) return true; }
  return false;
}
// The graph is fetched every tick; this only gates the fast-forward pull — never the fetch itself.
function pollApplyBlocked(){ return haveLocalPendingEdits() || applyBlockedByUi(); }

function pollSharedUpdate(){
  if(!state.sharedId || document.visibilityState !== 'visible') return;
  var id = state.sharedId;
  fetch('api/share/history.php?' + shareQuery(id))
    .then(function(res){
      if(res.status === 404 || res.status === 403) throw {notFound:true}; // deleted, or the link was switched off
      if(!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then(function(graph){
      if(state.sharedId !== id) return;
      applyShareAccess(graph.access);
      var newHead = graph.head_commit;

      if(!shareBaseCommit){
        shareHeadCommit = newHead;
        if(shareNeedsInitialPull){
          return fetch('api/share/get.php?' + shareQuery(id))
            .then(pullJson)
            .then(function(payload){
              return reconstructSharedState(payload).then(function(newState){
                if(state.sharedId !== id || !shareNeedsInitialPull) return;
                suppressSharePush = true;
                applyState(newState, {keepBinding: true, keepBlobs: false});
                suppressSharePush = false;
                lastPushedLogoRef = newState.logo;
                lastPushedSongRef = newState.song;
                lastKnownRev = payload.rev || lastKnownRev;
                shareBaseCommit = newHead;
                shareNeedsInitialPull = false;
                pushWaitingForBase = false; // made on the stale copy — it stays in this device's Verlauf
                rememberShareSync();
              });
            });
        }
        shareBaseCommit = newHead; // freshly created/loaded — local state already equals head
        rememberShareSync();
        if(pushWaitingForBase){ pushWaitingForBase = false; pushSharedUpdateNow(); }
        return;
      }

      var moved = newHead && newHead !== shareHeadCommit;
      shareHeadCommit = newHead || shareHeadCommit;

      // The head moved on while an edit here waits for a retry (offline, server error): send it
      // now — it comes back diverged and gets rebased onto the new head.
      if(moved && pushUnsaved && newHead !== shareBaseCommit) retryPushNow();

      // Behind the head with nothing of our own pending — also on a later tick, when the head moved
      // while applying was blocked (typing, a dialog open …).
      if(newHead && shareBaseCommit !== newHead && !pollApplyBlocked()){
        return fetch('api/share/get.php?' + shareQuery(id))
          .then(pullJson)
          .then(function(payload){
            if(state.sharedId !== id || haveLocalPendingEdits()) return;
            return reconstructSharedState(payload).then(function(newState){
              if(state.sharedId !== id || haveLocalPendingEdits()) return;
              suppressSharePush = true;
              applyState(newState, {keepBinding: true, keepBlobs: false, keepView: true});
              lastPushedLogoRef = newState.logo;
              lastPushedSongRef = newState.song;
              lastKnownRev = payload.rev || lastKnownRev;
              shareBaseCommit = newHead;
              suppressSharePush = false;
              rememberShareSync();
            });
          });
      }
    })
    .catch(function(err){
      if(err && err.notFound) detachShare();
    });
}

/* ---------- commit graph helpers ---------- */

function relTimeStr(iso){
  var t = Date.parse(iso);
  if(isNaN(t)) return '';
  var s = Math.round((Date.now() - t) / 1000);
  if(s < 60) return 'vor ' + Math.max(0, s) + ' s';
  if(s < 3600) return 'vor ' + Math.round(s / 60) + ' min';
  if(s < 86400) return 'vor ' + Math.round(s / 3600) + ' h';
  return 'vor ' + Math.round(s / 86400) + ' Tagen';
}

function commitParents(byId, id){ var c = byId[id]; return c ? String(c.parent_ids || '').split(',').filter(Boolean) : []; }

// Nearest common ancestor of commits a and b (the merge base), or null.
function findLCA(commits, a, b){
  var byId = {};
  commits.forEach(function(c){ byId[c.commit_id] = c; });
  function parents(id){ return commitParents(byId, id); }
  var ancA = {}, stack = [a];
  while(stack.length){
    var id = stack.pop();
    if(!id || ancA[id]) continue;
    ancA[id] = true;
    parents(id).forEach(function(p){ stack.push(p); });
  }
  var q = [b], seen = {};
  while(q.length){
    var id2 = q.shift();
    if(!id2 || seen[id2]) continue;
    seen[id2] = true;
    if(ancA[id2]) return id2;
    parents(id2).forEach(function(p){ q.push(p); });
  }
  return null;
}

function fetchCommitPayload(commitId){
  return fetch('api/share/get.php?' + shareQuery(state.sharedId) + '&commit=' + encodeURIComponent(commitId))
    .then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}

/* ---------- loading a shared project (?share=<id> on page load, or a returning bound tab) ---------- */

function fetchAsBlobMeta(url, meta){
  return fetch(url).then(function(res){
    if(!res.ok) throw new Error('Datei nicht erreichbar (' + res.status + '): ' + url);
    return res.blob();
  }).then(function(blob){
    return {
      name: (meta && meta.name) || url.split('/').pop(),
      mime: blob.type || (meta && meta.mime) || 'application/octet-stream',
      opacity: (meta && meta.opacity) || 18,
      blob: blob,
      url: URL.createObjectURL(blob)
    };
  });
}

function reconstructSharedState(payload){
  var formations = (payload.formations || []).map(function(f){
    var pos = {};
    Object.keys(f.pos || {}).forEach(function(id){
      var p = f.pos[id];
      pos[id] = {x: clampGrid(p.x||0), y: clampGrid(p.y||0), rot: normAngle(p.rot||0)};
    });
    var localAxes = (Array.isArray(f.localAxes) ? f.localAxes : []).map(function(ax){
      return {id: ax.id || uid('ax'), x1:clampGrid(ax.x1||0), y1:clampGrid(ax.y1||0), x2:clampGrid(ax.x2||0), y2:clampGrid(ax.y2||0), label:ax.label||''};
    });
    var startPos = {};
    if(f.startPos && typeof f.startPos === 'object'){
      Object.keys(f.startPos).forEach(function(id){
        var p = f.startPos[id];
        if(p) startPos[id] = {x: clampGrid(p.x||0), y: clampGrid(p.y||0)};
      });
    }else{
      // payload predates the field — seed from this Bild's own pos so nothing shows until a
      // dancer is dragged, rather than leaving the onion-skin gray dot permanently disabled.
      Object.keys(pos).forEach(function(id){ startPos[id] = {x: pos[id].x, y: pos[id].y}; });
    }
    var out = {id:f.id, name:f.name||'Bild', pos:pos, showAxes: f.showAxes !== false, localAxes: localAxes, category: typeof f.category === 'string' ? f.category : '', startPos: startPos, betweens: sanitizeBetweens(f.betweens, payload.dancers), speedCurve: sanitizeSpeedCurve(f.speedCurve), move: sanitizeMoveName(f.move), coupleTurns: sanitizeCoupleTurns(f.coupleTurns), spins: sanitizeSpins(f.spins), orbits: sanitizeOrbits(f.orbits), paths: sanitizePaths(f.paths), note: sanitizeNote(f.note), splitPairs: sanitizeSplitPairs(f.splitPairs)};
    if(typeof f.time === 'number' && isFinite(f.time) && f.time >= 0) out.time = f.time;
    return out;
  });

  var mu = sanitizeMusic(payload); // payloads from before have bars instead: converted
  var base = {
    projectName: payload.projectName || 'Meine Formation',
    dancers: payload.dancers || [],
    formations: formations,
    axes: Array.isArray(payload.axes) ? payload.axes : [],
    showAxes: payload.showAxes !== false,
    showFacing: payload.showFacing !== false,
    roomLabels: {
      top: (payload.roomLabels && typeof payload.roomLabels.top === 'string') ? payload.roomLabels.top : 'WAND',
      right: (payload.roomLabels && typeof payload.roomLabels.right === 'string') ? payload.roomLabels.right : 'SPIEGEL',
      bottom: (payload.roomLabels && typeof payload.roomLabels.bottom === 'string') ? payload.roomLabels.bottom : 'EINGANG',
      left: (payload.roomLabels && typeof payload.roomLabels.left === 'string') ? payload.roomLabels.left : 'FENSTER'
    },
    stage: sanitizeStage(payload.stage),
    coords: sanitizeCoords(payload.coords),
    beats: mu.beats,
    music: mu.music,
    videoLayout: sanitizeVideoLayout(payload.videoLayout),
    pairs: (Array.isArray(payload.pairs) ? payload.pairs : []).map(function(p){
      return {id:p.id, memberIds:p.memberIds, name:p.name||'', collapsed:!!p.collapsed};
    }),
    customFigures: Array.isArray(payload.customFigures) ? payload.customFigures : [],
    activeIndex: typeof payload.activeIndex === 'number' ? payload.activeIndex : 0,
    tempo: typeof payload.tempo === 'number' ? payload.tempo : 50,
    logo: null,
    song: null
  };

  var logoPromise = (payload.logo && payload.logo.url) ? fetchAsBlobMeta(payload.logo.url, payload.logo) : Promise.resolve(null);
  var songPromise = (payload.song && payload.song.url) ? fetchAsBlobMeta(payload.song.url, payload.song) : Promise.resolve(null);

  return Promise.all([logoPromise, songPromise]).then(function(results){
    base.logo = results[0];
    base.song = results[1];
    return base;
  });
}

function loadSharedProjectFromUrl(){
  var params = new URLSearchParams(location.search);
  var id = params.get('share');
  if(!id){
    // No ?share= this time — a returning tab that's already bound to a link still needs its
    // binding honored: pick up right where the last visit left off (poll the graph once, then
    // keep polling) without needing the id in the URL again.
    if(state.sharedId){
      lastKnownRev = null;
      var sync = readShareSync(state.sharedId);
      if(sync){
        // The poll fast-forwards a clean copy; unsaved edits go out on their base (and are rebased
        // if the head moved on). Pending until then, so no poll pulls over them, and only once
        // logo/song are back from IndexedDB — the commit would drop them otherwise. Edits left on a
        // side branch from before #2260 never reached the head: they count as unsaved too.
        shareBaseCommit = sync.base;
        if(sync.dirty || sync.branch){ pushUnsaved = true; blobsHydrated.then(retryPushNow, retryPushNow); }
      }else shareNeedsInitialPull = true;
      applyShareReadonlyUi(); startSharePolling(); if(typeof initHistory === 'function') initHistory();
      askAuthorName();
    }
    return;
  }
  // ?t=<edit_token> im Link => Bearbeiten erlaubt; ohne t => reiner Nur-Ansehen-Link.
  var editToken = params.get('t') || null;
  var access = null;
  fetch('api/share/get.php?' + shareQuery(id, editToken))
    .then(function(res){
      if(!res.ok){
        return res.json().catch(function(){ return {}; }).then(function(err){
          var e = new Error(err.error || ('HTTP ' + res.status)); e.fromServer = true; throw e;
        });
      }
      return res.json();
    })
    .then(function(payload){
      lastKnownRev = payload.rev || null;
      access = payload.access;
      return reconstructSharedState(payload);
    })
    .then(function(newState){
      newState.sharedId = id;
      newState.shareEditToken = editToken;
      newState.shareReadOnly = !editToken;
      newState.localId = localProjectForShare(id);
      suppressSharePush = true;     // loading the link must not turn around and commit it back
      applyImportedState(newState);
      suppressSharePush = false;
      pushWaitingForBase = false;   // an edit held from before belonged to the replaced local project
      applyShareAccess(access);
      applyShareReadonlyUi();
      lastPushedLogoRef = newState.logo;
      lastPushedSongRef = newState.song;
      syncBlobsToIdb();
      // Drop ?share= (und ?t=) aus der sichtbaren URL — die Bindung liegt jetzt in
      // state.sharedId / state.shareEditToken (localStorage) und braucht die Query nicht mehr.
      history.replaceState(history.state, '', location.pathname); // keeps the entry's project (js/state.js markTabProject)
      startSharePolling();          // first poll bootstraps shareBaseCommit from the graph head
      if(typeof initHistory === 'function') initHistory();
      askWhoHasTabProject();        // the reused local copy may already be open in another tab
      shareLinkPending = false;
      applyDemoUi();
      askAuthorName();
    })
    .catch(function(err){
      console.error('Konnte geteilten Link nicht laden:', err);
      showImportError(err.fromServer ? err.message : null);
      shareLinkPending = false;
      applyDemoUi();              // the tab stays on what it had: mostly the demo
      if(typeof initHistory === 'function') initHistory();
    });
}
