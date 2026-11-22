<?php
/** Small shared helpers for the JSON API endpoints. */

// Converts any uncaught exception (a DB connection failure being the most likely case — e.g.
// before .env is filled in or during a DB outage) into a clean JSON 500 instead of PHP dumping a
// raw HTML stack trace with a 200 status. The real error still goes to the server's error log,
// just not to the client — PDOException messages can include schema/query details worth keeping
// out of client-facing output even though PHP 8.2 already redacts the password itself.
set_exception_handler(function (Throwable $e): void {
    error_log($e->getMessage());
    if (!headers_sent()) {
        http_response_code(500);
        header('Content-Type: application/json; charset=utf-8');
    }
    echo json_encode(['error' => 'Interner Serverfehler'], JSON_UNESCAPED_UNICODE);
    exit;
});

function json_response($data, int $status = 200): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function json_error(string $message, int $status = 400): void {
    json_response(['error' => $message], $status);
}

function require_method(string $method): void {
    if (($_SERVER['REQUEST_METHOD'] ?? '') !== $method) {
        json_error('Method not allowed', 405);
    }
}

/** Reads and JSON-decodes the request body, or errors out with a 400. */
function read_json_body(): array {
    $raw = file_get_contents('php://input');
    $data = json_decode($raw ?: '', true);
    if (!is_array($data)) json_error('Ungültiger JSON-Body');
    return $data;
}

/** Opaque, non-sequential id (base62, default 22 chars ≈ 131 bits — plenty to resist guessing). */
function random_id(int $length = 22): string {
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    $out = '';
    $bytes = random_bytes($length);
    for ($i = 0; $i < $length; $i++) {
        $out .= $alphabet[ord($bytes[$i]) % strlen($alphabet)];
    }
    return $out;
}

/** The visitor's IP. Requests arrive via Cloudflare tunnel → nginx, so the peer is a private
 *  proxy address and Cloudflare's CF-Connecting-IP is the real client (only the tunnel is public,
 *  and Cloudflare overwrites that header). A request from a public peer keeps its own address. */
function client_ip(): string {
    $peer = (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    $cf = (string) ($_SERVER['HTTP_CF_CONNECTING_IP'] ?? '');
    $viaProxy = !filter_var($peer, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE);
    return $viaProxy && filter_var($cf, FILTER_VALIDATE_IP) ? $cf : $peer;
}

/** Allows $max calls per $window seconds per IP and bucket, else answers 429. One small counter
 *  file per IP and bucket in the temp dir, locked while it's updated (a fixed window). Files
 *  untouched for a day are deleted (the privacy page promises that). */
function rate_limit(string $bucket, int $max, int $window): void {
    $dir = sys_get_temp_dir() . '/rwk-rate';
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    if (mt_rand(1, 100) === 1) {
        foreach (glob($dir . '/*') ?: [] as $f) if (filemtime($f) < time() - 86400) @unlink($f);
    }
    $fh = @fopen($dir . '/' . hash('sha256', $bucket . '|' . client_ip()), 'c+');
    if (!$fh) return; // an unwritable temp dir must not lock everyone out
    flock($fh, LOCK_EX);
    [$start, $count] = array_map('intval', explode(' ', (string) stream_get_contents($fh)) + [0, 0]);
    $now = time();
    if ($now - $start >= $window) { $start = $now; $count = 0; }
    $count++;
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, $start . ' ' . $count);
    flock($fh, LOCK_UN);
    fclose($fh);
    if ($count > $max) {
        header('Retry-After: ' . max(1, $start + $window - $now));
        json_error('Zu viele Anfragen – bitte warte kurz und versuch es dann noch einmal.', 429);
    }
}
