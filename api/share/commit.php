<?php
/**
 * POST /api/share/commit.php — records one edit as a commit in the share's history graph
 * (js/history.js / js/share.js). Replaces the old blind overwrite of update.php:
 *
 *   - client sends `base_commit` = the commit it last synced to.
 *   - base_commit == current head -> fast-forward: append commit, advance head, mirror payload onto
 *     the `shares` row (+ handle logo/song like update.php).
 *   - otherwise                   -> nothing is stored; 409 {diverged:true, head_commit}. The client
 *     rebases its edit onto that head (js/share.js rebaseOntoHead) and commits again. Such commits
 *     used to land on a side branch that someone then had to merge by hand (#2260).
 *
 * multipart/form-data body:
 *   id            : share id (required)
 *   base_commit   : last synced commit id (required; empty or unknown -> 409 without `diverged`,
 *                   never a blind fast-forward)
 *   payload       : JSON project state (same shape create.php/update.php accept)
 *   author        : nickname for the history entry (optional; signed in, the username replaces it)
 *   note          : short summary of the change (optional)
 *   logo_present, song_present, logo, song : as update.php
 *   logo_upload_id, song_upload_id, logo_filename, song_filename
 *                 : the alternative to logo/song for media too big for one request — see
 *                   media_chunk.php and _media.php's share_resolve_incoming().
 */

require_once __DIR__ . '/../lib/db.php';
require_once __DIR__ . '/../lib/http.php';
require_once __DIR__ . '/../lib/account.php';
require_once __DIR__ . '/../lib/commits.php';
require_once __DIR__ . '/_media.php';

require_method('POST');
db_ensure_schema();

$id = (string) ($_POST['id'] ?? '');
if (!preg_match('/^[A-Za-z0-9]{6,32}$/', $id)) json_error('Ungültige Link-ID', 400);

$shareStmt = db()->prepare('SELECT * FROM shares WHERE id = :id');
$shareStmt->execute([':id' => $id]);
$share = $shareStmt->fetch();
if (!$share) json_error('Dieser Link wurde nicht gefunden oder ist nicht mehr gültig', 404);
$access = share_assert_can_write($share);

$payloadRaw = $_POST['payload'] ?? '';
$payload = json_decode($payloadRaw, true);
if (!commit_valid_payload($payload)) json_error('Ungültige oder fehlende payload');

$maxBytes = (int) env_get('SHARE_MAX_BYTES', 104857600);
$logoFile = (!empty($_FILES['logo']['tmp_name']) && $_FILES['logo']['error'] === UPLOAD_ERR_OK) ? $_FILES['logo'] : null;
$songFile = (!empty($_FILES['song']['tmp_name']) && $_FILES['song']['error'] === UPLOAD_ERR_OK) ? $_FILES['song'] : null;
$logoUploadId = $logoFile ? null : share_post_upload_id('logo_upload_id');
$songUploadId = $songFile ? null : share_post_upload_id('song_upload_id');
$totalBytes = strlen($payloadRaw) + share_incoming_size($logoFile, $logoUploadId) + share_incoming_size($songFile, $songUploadId);
if ($totalBytes > $maxBytes) {
    share_discard_incoming_upload($logoUploadId);
    share_discard_incoming_upload($songUploadId);
    json_error('Datei zu groß (' . round($totalBytes / 1048576, 1) . ' MB)', 413);
}

$author = share_post_author();
$note   = trim((string) ($_POST['note'] ?? ''));
$payloadJson = json_encode($payload, JSON_UNESCAPED_UNICODE);

$head = commits_ensure_root($share);

$base = (string) ($_POST['base_commit'] ?? '');
if ($base === '' || !commit_fetch($id, $base)) {
    // Without a known base this used to fast-forward from head, so a device holding an old copy
    // overwrote the newer state. The client waits for its first poll before committing (js/share.js).
    share_discard_incoming_upload($logoUploadId);
    share_discard_incoming_upload($songUploadId);
    json_error('Stand noch nicht mit dem Server abgeglichen – bitte die Seite neu laden', 409);
}

// Someone else committed since this client's base: store nothing, the client rebases and comes back.
$diverged = function () use ($id, $logoUploadId, $songUploadId) {
    share_discard_incoming_upload($logoUploadId);
    share_discard_incoming_upload($songUploadId);
    $st = db()->prepare('SELECT head_commit FROM shares WHERE id = :id');
    $st->execute([':id' => $id]);
    json_response(['error' => 'Inzwischen wurde anderswo gespeichert', 'diverged' => true, 'head_commit' => (string) $st->fetchColumn()], 409);
};
if ($base !== $head) $diverged();

$headRow = commit_fetch($id, $head);
share_assert_payload_rights($access, $headRow ? json_decode((string) $headRow['payload_json'], true) : null, $payload);
share_assert_media_rights($access, $share, ($_POST['logo_present'] ?? '0') === '1', ($_POST['song_present'] ?? '0') === '1',
    $logoFile || $logoUploadId, $songFile || $songUploadId);

$newCommit = commit_insert($id, $head, $author, $note, $payloadJson);

// Mirror onto the shares row + carry logo/song forward (same present/file semantics as update.php).
[$logoPath, $songPath, $touchLogo, $touchSong] = share_apply_media(
    $id, $share['logo_path'], $share['song_path'],
    ($_POST['logo_present'] ?? '0') === '1', ($_POST['song_present'] ?? '0') === '1',
    $logoFile, $songFile, $logoUploadId, $songUploadId,
    (string) ($_POST['logo_filename'] ?? ''), (string) ($_POST['song_filename'] ?? '')
);
$version = random_id(16);
$sets = ['project_name = :pn', 'payload_json = :pj', 'updated_at = :ua', 'version = :v', 'head_commit = :hc'];
$params = [
    ':id'  => $id,
    ':old' => $head,
    ':pn'  => substr((string) ($payload['projectName'] ?? ''), 0, 120),
    ':pj'  => $payloadJson,
    ':ua'  => gmdate('Y-m-d H:i:s'),
    ':v'   => $version,
    ':hc'  => $newCommit,
];
if ($touchLogo) { $sets[] = 'logo_path = :lp'; $params[':lp'] = $logoPath; }
if ($touchSong) { $sets[] = 'song_path = :sp'; $params[':sp'] = $songPath; }
// Only while the head is still the one we built on: two commits racing from the same base would
// otherwise both "fast-forward", and the first would silently drop out of the history.
$upd = db()->prepare('UPDATE shares SET ' . implode(', ', $sets) . ' WHERE id = :id AND head_commit = :old');
$upd->execute($params);
if ($upd->rowCount() === 0) {
    db()->prepare('DELETE FROM share_commits WHERE commit_id = :c AND share_id = :s')->execute([':c' => $newCommit, ':s' => $id]);
    $diverged();
}

json_response(['commit_id' => $newCommit, 'head_commit' => $newCommit, 'rev' => $version]);
