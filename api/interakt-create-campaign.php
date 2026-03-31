<?php
/**
 * Standalone create-campaign endpoint (optional). Admin uses interakt-send-template.php with action=create_api_campaign so one file deploy is enough.
 *
 * Create an Interakt API campaign (Growth+). POST JSON:
 *   campaign_name, template_name (default dosh_alert_day0), language_code (default en)
 * Same auth as interakt-send-template.php (X-Interakt-Secret if INTERAKT_ENDPOINT_SECRET set).
 *
 * Success: { "success": true, "campaign_id": "uuid", "name": "...", "raw": {...} }
 * Failure: { "success": false, "error": "...", "duplicate": true? }
 */
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, X-Interakt-Secret');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
    exit;
}

require_once __DIR__ . '/interakt-client.php';

$config = require __DIR__ . '/interakt-config.php';
$apiKey = (string) ($config['api_key'] ?? '');
$endpointSecret = (string) ($config['endpoint_secret'] ?? '');

if ($apiKey === '') {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Interakt API key not configured.']);
    exit;
}

if ($endpointSecret !== '') {
    $sent = $_SERVER['HTTP_X_INTERAKT_SECRET'] ?? '';
    if (!hash_equals($endpointSecret, $sent)) {
        http_response_code(403);
        echo json_encode(['success' => false, 'error' => 'Forbidden']);
        exit;
    }
}

$raw = file_get_contents('php://input');
$input = json_decode($raw, true);
if (!is_array($input)) {
    echo json_encode(['success' => false, 'error' => 'Invalid JSON body']);
    exit;
}

$campaignName = trim((string) ($input['campaign_name'] ?? ''));
$templateName = trim((string) ($input['template_name'] ?? 'dosh_alert_day0'));
$languageCode = trim((string) ($input['language_code'] ?? 'en'));

if ($campaignName === '') {
    echo json_encode(['success' => false, 'error' => 'campaign_name is required']);
    exit;
}

$result = interakt_post_create_campaign($config, $campaignName, $templateName, $languageCode);

if ($result['ok']) {
    $decoded = $result['decoded'];
    $data = is_array($decoded) && isset($decoded['data']) && is_array($decoded['data']) ? $decoded['data'] : [];
    $cid = $data['campaign_id'] ?? $data['campaignId'] ?? null;
    echo json_encode([
        'success' => true,
        'campaign_id' => $cid,
        'name' => $data['name'] ?? null,
        'type' => $data['type'] ?? null,
        'raw' => $decoded,
    ]);
    exit;
}

$decoded = $result['decoded'];
$msg = is_array($decoded) ? ($decoded['message'] ?? '') : '';
$bodyStr = is_string($result['body']) ? $result['body'] : '';
$duplicate = (stripos($msg, 'already exists') !== false || stripos($bodyStr, 'already exists') !== false);

if (!empty($result['error'])) {
    http_response_code(502);
    echo json_encode(['success' => false, 'error' => 'Request failed: ' . $result['error'], 'duplicate' => $duplicate]);
    exit;
}

$httpCode = $result['http_code'];
http_response_code($httpCode >= 400 ? $httpCode : 502);
echo json_encode([
    'success' => false,
    'error' => is_array($decoded) ? ($decoded['message'] ?? $bodyStr) : $bodyStr,
    'duplicate' => $duplicate,
    'raw' => is_array($decoded) ? $decoded : null,
]);
