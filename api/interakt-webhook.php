<?php
/**
 * Interakt outbound webhooks → Supabase kundli_autowa_sends (sent / delivered / read / click / failed).
 * URL: https://YOURDOMAIN.com/api/interakt-webhook.php
 * Interakt → Developer Settings: subscribe at least:
 *   message_api_sent, message_api_delivered, message_api_read, message_api_clicked, message_api_failed
 *
 * Env (Hostinger): INTERAKT_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * Matching: primary = data.message.id ↔ interakt_message_id (saved when admin sends template).
 * Fallback: last 10 digits of data.customer.channel_phone_number ↔ phone ilike.
 */
header('Content-Type: application/json; charset=utf-8');

$config = require __DIR__ . '/interakt-config.php';
$webhookSecret = (string) ($config['webhook_secret'] ?? '');
$sbUrl = rtrim((string) ($config['supabase_url'] ?? ''), '/');
$sbKey = (string) ($config['supabase_service_role_key'] ?? '');

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    echo json_encode([
        'ok' => true,
        'service' => 'interakt-webhook',
        'verify' => $webhookSecret !== '' ? 'signature_required' : 'signature_skipped_set_INTERAKT_WEBHOOK_SECRET',
        'supabase_patch' => ($sbUrl !== '' && $sbKey !== '') ? 'enabled' : 'set_SUPABASE_URL_and_SUPABASE_SERVICE_ROLE_KEY',
        'handles' => ['message_api_sent', 'message_api_delivered', 'message_api_read', 'message_api_clicked', 'message_api_failed'],
    ]);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
    exit;
}

$raw = file_get_contents('php://input');
if ($raw === false) {
    $raw = '';
}

function interakt_get_signature_header(): string
{
    $key = 'HTTP_INTERAKT_SIGNATURE';
    if (!empty($_SERVER[$key])) {
        return (string) $_SERVER[$key];
    }
    if (function_exists('getallheaders')) {
        foreach (getallheaders() as $name => $value) {
            if (strcasecmp($name, 'Interakt-Signature') === 0) {
                return (string) $value;
            }
        }
    }
    return '';
}

function interakt_signature_valid(string $secret, string $payload, string $received): bool
{
    if ($received === '' || $secret === '') {
        return false;
    }
    $computed = 'sha256=' . hash_hmac('sha256', $payload, $secret);
    return hash_equals($computed, $received);
}

if ($webhookSecret !== '') {
    $sig = interakt_get_signature_header();
    if (!interakt_signature_valid($webhookSecret, $raw, $sig)) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'error' => 'Invalid or missing Interakt-Signature']);
        exit;
    }
}

function interakt_normalize_phone_digits(?string $channel): string
{
    $d = preg_replace('/\D/', '', (string) $channel);
    if (strlen($d) >= 12 && substr($d, 0, 2) === '91') {
        $d = substr($d, -10);
    } elseif (strlen($d) > 10) {
        $d = substr($d, -10);
    }
    return strlen($d) === 10 ? $d : '';
}

/** Interakt timestamps: "2022-06-03T05:43:33.133000" or "2024-06-10 08:47:26.948896" */
function interakt_ts_to_iso(?string $ts): ?string
{
    if ($ts === null || $ts === '') {
        return null;
    }
    $t = trim($ts);
    foreach (['Y-m-d\TH:i:s.u', 'Y-m-d\TH:i:s', 'Y-m-d H:i:s.u', 'Y-m-d H:i:s'] as $fmt) {
        $dt = DateTime::createFromFormat($fmt, $t);
        if ($dt instanceof DateTime) {
            return $dt->format('c');
        }
    }
    $u = strtotime($t);
    if ($u !== false) {
        return gmdate('c', $u);
    }
    return gmdate('c');
}

function supabase_rest(string $method, string $fullUrl, string $serviceKey, ?string $jsonBody = null): array
{
    $headers = [
        'apikey: ' . $serviceKey,
        'Authorization: Bearer ' . $serviceKey,
        'Content-Type: application/json',
    ];
    if ($method === 'PATCH' || $method === 'POST') {
        $headers[] = 'Prefer: return=minimal';
    }
    $ch = curl_init($fullUrl);
    $opts = [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => 20,
    ];
    if ($jsonBody !== null && $method !== 'GET') {
        $opts[CURLOPT_POSTFIELDS] = $jsonBody;
    }
    curl_setopt_array($ch, $opts);
    $resp = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['code' => $code, 'body' => is_string($resp) ? $resp : ''];
}

/** @return ?string row UUID */
function supabase_find_kundli_autowa_row_id(string $baseUrl, string $key, string $messageId, string $phoneDigits): ?string
{
    if ($messageId !== '') {
        $u = $baseUrl . '/rest/v1/kundli_autowa_sends?select=id&interakt_message_id=eq.' . rawurlencode($messageId) . '&limit=1';
        $r = supabase_rest('GET', $u, $key);
        if ($r['code'] >= 200 && $r['code'] < 300) {
            $j = json_decode($r['body'], true);
            if (is_array($j) && isset($j[0]['id'])) {
                return (string) $j[0]['id'];
            }
        }
    }
    if ($phoneDigits === '') {
        return null;
    }
    $pat = '*' . $phoneDigits . '*';
    $u2 = $baseUrl . '/rest/v1/kundli_autowa_sends?select=id&phone=ilike.' . rawurlencode($pat) . '&order=created_at.desc&limit=1';
    $r2 = supabase_rest('GET', $u2, $key);
    if ($r2['code'] >= 200 && $r2['code'] < 300) {
        $j2 = json_decode($r2['body'], true);
        if (is_array($j2) && isset($j2[0]['id'])) {
            return (string) $j2[0]['id'];
        }
    }
    $u3 = $baseUrl . '/rest/v1/kundli_autowa_sends?select=id&phone=ilike.' . rawurlencode($pat) . '&interakt_message_id=is.null&order=created_at.desc&limit=1';
    $r3 = supabase_rest('GET', $u3, $key);
    if ($r3['code'] >= 200 && $r3['code'] < 300) {
        $j3 = json_decode($r3['body'], true);
        if (is_array($j3) && isset($j3[0]['id'])) {
            return (string) $j3[0]['id'];
        }
    }
    return null;
}

function supabase_patch_kundli_autowa_by_id(string $baseUrl, string $key, string $rowId, array $fields): void
{
    if ($fields === []) {
        return;
    }
    $u = $baseUrl . '/rest/v1/kundli_autowa_sends?id=eq.' . rawurlencode($rowId);
    $body = json_encode($fields, JSON_UNESCAPED_UNICODE);
    supabase_rest('PATCH', $u, $key, $body);
}

$payload = json_decode($raw, true);
if (!is_array($payload) || $sbUrl === '' || $sbKey === '') {
    http_response_code(200);
    echo json_encode(['ok' => true]);
    exit;
}

$type = (string) ($payload['type'] ?? '');
$data = $payload['data'] ?? [];
if (!is_array($data)) {
    $data = [];
}
$customer = is_array($data['customer'] ?? null) ? $data['customer'] : [];
$msg = is_array($data['message'] ?? null) ? $data['message'] : [];
$messageId = isset($msg['id']) ? (string) $msg['id'] : '';
$phoneDigits = interakt_normalize_phone_digits($customer['channel_phone_number'] ?? '');

$rowId = supabase_find_kundli_autowa_row_id($sbUrl, $sbKey, $messageId, $phoneDigits);
if ($rowId === null) {
    http_response_code(200);
    echo json_encode(['ok' => true, 'skipped' => 'no_matching_row']);
    exit;
}

$patch = [];

switch ($type) {
    case 'message_api_sent':
        $t = $msg['received_at_utc'] ?? $payload['timestamp'] ?? null;
        $iso = interakt_ts_to_iso(is_string($t) ? $t : null);
        if ($iso) {
            $patch['wa_sent_at'] = $iso;
        }
        $patch['interakt_message_id'] = $messageId;
        break;
    case 'message_api_delivered':
        $t = $msg['delivered_at_utc'] ?? null;
        $iso = interakt_ts_to_iso(is_string($t) ? $t : null);
        if ($iso) {
            $patch['wa_delivered_at'] = $iso;
        }
        $patch['interakt_message_id'] = $messageId;
        break;
    case 'message_api_read':
        $t = $msg['seen_at_utc'] ?? null;
        $iso = interakt_ts_to_iso(is_string($t) ? $t : null);
        if ($iso) {
            $patch['wa_read_at'] = $iso;
        }
        $patch['interakt_message_id'] = $messageId;
        break;
    case 'message_api_clicked':
        $clickTs = $msg['click_timestamp'] ?? $payload['timestamp'] ?? '';
        $iso = interakt_ts_to_iso(is_string($clickTs) ? $clickTs : null);
        if ($iso) {
            $patch['clicked_at'] = $iso;
        }
        $patch['click_type'] = isset($msg['click_type']) ? (string) $msg['click_type'] : '';
        $lbl = '';
        if (isset($msg['button_text']) && is_string($msg['button_text'])) {
            $lbl = $msg['button_text'];
        }
        $patch['click_button_label'] = $lbl;
        $patch['interakt_message_id'] = $messageId;
        break;
    case 'message_api_failed':
        $reason = isset($msg['channel_failure_reason']) ? (string) $msg['channel_failure_reason'] : 'failed';
        $patch['wa_failed_reason'] = $reason;
        $patch['interakt_message_id'] = $messageId;
        break;
    default:
        break;
}

if ($patch !== []) {
    supabase_patch_kundli_autowa_by_id($sbUrl, $sbKey, $rowId, $patch);
}

http_response_code(200);
echo json_encode(['ok' => true]);
