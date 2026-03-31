<?php
/**
 * Outbound hook for "Deliver Kundli" from admin: accepts JSON and optionally forwards
 * to Make (email automation). Forward target:
 *   - JSON body field "webhook_url" if it is a valid https://hook.*.make.com/ URL (admin panel), else
 *   - KUNDLI_DELIVER_WEBHOOK_URL env (optional)
 *
 * Hostinger env:
 *   KUNDLI_DELIVER_WEBHOOK_URL — fallback URL if request does not send webhook_url
 *   KUNDLI_DELIVER_SECRET — if set, require header X-Kundli-Deliver-Secret with the same value
 *
 * Body: { "type": "kundli_deliver", "data": { ... }, "webhook_url": "optional Make URL" }
 * Only { "type", "data" } is forwarded to the webhook (webhook_url stripped).
 */
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Kundli-Deliver-Secret');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
    exit;
}

/** Only Make hook URLs — avoids open-proxy abuse */
function kundli_deliver_valid_make_webhook_url(string $url): bool
{
    if (!filter_var($url, FILTER_VALIDATE_URL)) {
        return false;
    }
    if (strpos($url, 'https://') !== 0) {
        return false;
    }
    return (bool) preg_match('#^https://hook\.[a-z0-9]+\.make\.com/#i', $url);
}

$secret = getenv('KUNDLI_DELIVER_SECRET');
if ($secret !== false && $secret !== '') {
    $sent = $_SERVER['HTTP_X_KUNDLI_DELIVER_SECRET'] ?? '';
    if (!hash_equals($secret, $sent)) {
        http_response_code(401);
        echo json_encode(['ok' => false, 'error' => 'Invalid or missing X-Kundli-Deliver-Secret']);
        exit;
    }
}

$raw = file_get_contents('php://input');
if ($raw === false) {
    $raw = '';
}

$data = json_decode($raw, true);
if (!is_array($data) || ($data['type'] ?? '') !== 'kundli_deliver') {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Expected type kundli_deliver']);
    exit;
}

$forward = getenv('KUNDLI_DELIVER_WEBHOOK_URL');
if ($forward === false) {
    $forward = '';
}
$bodyWebhook = $data['webhook_url'] ?? null;
if (is_string($bodyWebhook) && kundli_deliver_valid_make_webhook_url($bodyWebhook)) {
    $forward = $bodyWebhook;
}

unset($data['webhook_url']);

// Make / many email tools map "name" + "email" on the root JSON object — we also use data.customer_name
$inner = $data['data'] ?? null;
if (is_array($inner)) {
    $email = isset($inner['email']) ? (string) $inner['email'] : '';
    $name = isset($inner['name']) && $inner['name'] !== ''
        ? (string) $inner['name']
        : (string) ($inner['customer_name'] ?? '');
    $data['email'] = $email;
    $data['name'] = $name;
    if (isset($inner['kundli_report_url'])) {
        $data['kundli_report_url'] = (string) $inner['kundli_report_url'];
    }
    if (isset($inner['phone'])) {
        $data['phone'] = (string) $inner['phone'];
    }
}

$payloadForward = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

$forwarded = false;
$forwardHttp = null;

if ($forward !== '') {
    $ch = curl_init($forward);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
        CURLOPT_POSTFIELDS => $payloadForward,
        CURLOPT_TIMEOUT => 20,
    ]);
    curl_exec($ch);
    $forwardHttp = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    $forwarded = $forwardHttp >= 200 && $forwardHttp < 300;
}

http_response_code(200);
echo json_encode([
    'ok' => true,
    'forwarded_to_automation' => $forwarded,
    'forward_status' => $forwardHttp,
]);
