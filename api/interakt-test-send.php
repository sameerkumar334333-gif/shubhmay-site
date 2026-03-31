<?php
/**
 * One-shot test: sends Interakt template to test_default_phone (+91 9241023883).
 * POST JSON: { "test_secret": "<same as test_ping_secret in interakt-config>" }
 * Optional: template { name, languageCode, bodyValues }, countryCode, phoneNumber
 */
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'POST only. Body: {"test_secret":"..."}']);
    exit;
}

require_once __DIR__ . '/interakt-client.php';

$config = require __DIR__ . '/interakt-config.php';
$apiKey = (string) ($config['api_key'] ?? '');
$pingSecret = (string) ($config['test_ping_secret'] ?? '');

if ($apiKey === '' || $apiKey === 'YOUR_INTERAKT_API_KEY') {
    http_response_code(500);
    echo json_encode(['success' => false, 'error' => 'Interakt API key not configured.']);
    exit;
}

$raw = file_get_contents('php://input');
$input = json_decode($raw, true);
if (!is_array($input)) {
    echo json_encode(['success' => false, 'error' => 'Invalid JSON']);
    exit;
}

$got = (string) ($input['test_secret'] ?? '');
if ($pingSecret === '' || !hash_equals($pingSecret, $got)) {
    http_response_code(403);
    echo json_encode(['success' => false, 'error' => 'Invalid test_secret']);
    exit;
}

$country = trim((string) ($input['countryCode'] ?? $config['test_default_country'] ?? '+91'));
$phone = trim((string) ($input['phoneNumber'] ?? $config['test_default_phone'] ?? ''));
$phone = preg_replace('/^0+/', '', preg_replace('/\D/', '', $phone));

$templateIn = $input['template'] ?? null;
if (is_array($templateIn) && isset($templateIn['name'])) {
    $template = $templateIn;
} else {
    $template = [
        'name' => (string) ($config['test_template_name'] ?? 'hello_world'),
        'languageCode' => (string) ($config['test_template_language'] ?? 'en'),
    ];
    if (isset($input['bodyValues']) && is_array($input['bodyValues'])) {
        $template['bodyValues'] = $input['bodyValues'];
    } elseif (!empty($config['test_template_body_values']) && is_array($config['test_template_body_values'])) {
        $template['bodyValues'] = $config['test_template_body_values'];
    }
}

$payload = [
    'countryCode' => $country,
    'phoneNumber' => $phone,
    'type' => 'Template',
    'template' => $template,
    'callbackData' => 'interakt-test-send',
];

$result = interakt_post_message($config, $payload);

if ($result['ok']) {
    $d = $result['decoded'];
    echo json_encode([
        'success' => true,
        'to' => $country . ' ' . $phone,
        'template' => $template,
        'id' => $d['id'] ?? null,
        'raw' => $d,
    ]);
    exit;
}

$decoded = $result['decoded'];
$err = $result['error'] ?? (is_array($decoded) ? ($decoded['message'] ?? $decoded['error'] ?? $result['body']) : $result['body']);

http_response_code($result['http_code'] >= 400 ? $result['http_code'] : 502);
echo json_encode([
    'success' => false,
    'to' => $country . ' ' . $phone,
    'template' => $template,
    'error' => $err,
    'http_code' => $result['http_code'],
    'hint' => 'If template not found, set INTERAKT_TEST_TEMPLATE_NAME or POST full template object with your approved template code name.',
    'raw' => $decoded,
]);
