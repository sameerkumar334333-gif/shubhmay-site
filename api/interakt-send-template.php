<?php
/**
 * Send a WhatsApp template via Interakt Public API.
 * POST JSON body (see Interakt docs): countryCode, phoneNumber, template { name, languageCode, bodyValues?, ... }, optional campaignId, callbackData
 *
 * Also: action "create_api_campaign" + campaign_name, template_name, language_code — creates Interakt API campaign (admin panel; avoids extra PHP file on host).
 *
 * Response: { "success": true, "id": "...", "raw": {...} } or { "success": false, "error": "..." }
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
    echo json_encode(['success' => false, 'error' => 'Interakt API key not configured. Set INTERAKT_API_KEY or edit interakt-config.php.']);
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

/* Create API campaign — same endpoint so hosts only need this one file (avoids 404 if interakt-create-campaign.php not uploaded). */
if (isset($input['action']) && $input['action'] === 'create_api_campaign') {
    $campaignName = trim((string) ($input['campaign_name'] ?? ''));
    $templateName = trim((string) ($input['template_name'] ?? 'dosh_alert_day0'));
    $languageCode = trim((string) ($input['language_code'] ?? 'en'));

    if ($campaignName === '') {
        echo json_encode(['success' => false, 'error' => 'campaign_name is required']);
        exit;
    }

    $cr = interakt_post_create_campaign($config, $campaignName, $templateName, $languageCode);

    if ($cr['ok']) {
        $dec = $cr['decoded'];
        $data = is_array($dec) && isset($dec['data']) && is_array($dec['data']) ? $dec['data'] : [];
        $cid = $data['campaign_id'] ?? $data['campaignId'] ?? null;
        echo json_encode([
            'success' => true,
            'campaign_id' => $cid,
            'name' => $data['name'] ?? null,
            'type' => $data['type'] ?? null,
            'raw' => $dec,
        ]);
        exit;
    }

    $dec = $cr['decoded'];
    $msg = is_array($dec) ? (string) ($dec['message'] ?? '') : '';
    $bodyStr = is_string($cr['body']) ? $cr['body'] : '';
    $duplicate = (stripos($msg, 'already exists') !== false || stripos($bodyStr, 'already exists') !== false);

    if (!empty($cr['error'])) {
        http_response_code(502);
        echo json_encode(['success' => false, 'error' => 'Request failed: ' . $cr['error'], 'duplicate' => $duplicate]);
        exit;
    }

    $httpCode = $cr['http_code'];
    http_response_code($httpCode >= 400 ? $httpCode : 502);
    echo json_encode([
        'success' => false,
        'error' => is_array($dec) ? ($dec['message'] ?? $cr['body']) : $cr['body'],
        'duplicate' => $duplicate,
        'raw' => is_array($dec) ? $dec : null,
    ]);
    exit;
}

$countryCode = trim((string) ($input['countryCode'] ?? ''));
$phoneNumber = trim((string) ($input['phoneNumber'] ?? ''));
$type = trim((string) ($input['type'] ?? 'Template'));
$template = $input['template'] ?? null;

if ($countryCode === '' || $phoneNumber === '' || !is_array($template)) {
    echo json_encode(['success' => false, 'error' => 'Required: countryCode, phoneNumber, template (object)']);
    exit;
}

$phoneNumber = preg_replace('/^0+/', '', preg_replace('/\D/', '', $phoneNumber));

$payload = [
    'countryCode' => $countryCode,
    'phoneNumber' => $phoneNumber,
    'type' => $type !== '' ? $type : 'Template',
    'template' => $template,
];

if (!empty($input['callbackData'])) {
    $payload['callbackData'] = (string) $input['callbackData'];
}
if (!empty($input['campaignId'])) {
    $payload['campaignId'] = (string) $input['campaignId'];
}

$result = interakt_post_message($config, $payload);

if ($result['ok']) {
    $decoded = $result['decoded'];
    $msgId = interakt_extract_send_message_id($decoded);
    echo json_encode([
        'success' => true,
        'id' => $msgId,
        'message' => $decoded['message'] ?? null,
        'raw' => $decoded,
    ]);
    exit;
}

if (!empty($result['error'])) {
    http_response_code(502);
    echo json_encode(['success' => false, 'error' => 'Request failed: ' . $result['error']]);
    exit;
}

$httpCode = $result['http_code'];
$decoded = $result['decoded'];
$responseBody = $result['body'];

http_response_code($httpCode >= 400 ? $httpCode : 502);
echo json_encode([
    'success' => false,
    'error' => is_array($decoded) ? ($decoded['message'] ?? $decoded['error'] ?? $responseBody) : $responseBody,
    'http_code' => $httpCode,
    'raw' => is_array($decoded) ? $decoded : null,
]);
