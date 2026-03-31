<?php
/**
 * Interakt API credentials.
 * On Hostinger: prefer env INTERAKT_API_KEY in hPanel → Advanced → Environment Variables.
 * Protect this file: see api/.htaccess
 *
 * Recipients must be opted-in in Interakt (WhatsApp Opted = true) or template sends return 400.
 */
if (!defined('INTERAKT_CONFIG_LOADED')) {
    define('INTERAKT_CONFIG_LOADED', true);
}

$apiKey = getenv('INTERAKT_API_KEY');
if ($apiKey === false || $apiKey === '') {
    // Developer Setting API key (Basic auth — value exactly as in Interakt dashboard / Postman)
    $apiKey = 'd2I2dXJqRkJ0YmFvbTlpVDU0VjlMaGYtcF9pZlZkMzdzWTdKYmtONkRHRTo=';
}

$endpointSecret = getenv('INTERAKT_ENDPOINT_SECRET');
if ($endpointSecret === false) {
    $endpointSecret = '';
}

$testPingSecret = getenv('INTERAKT_TEST_PING_SECRET');
if ($testPingSecret === false || $testPingSecret === '') {
    // POST interakt-test-send.php with same value in JSON key "test_secret". Change after testing.
    $testPingSecret = 'shubhmay-interakt-ping-change-me';
}

$webhookSecret = getenv('INTERAKT_WEBHOOK_SECRET');
if ($webhookSecret === false) {
    $webhookSecret = '';
}

$testTemplateName = getenv('INTERAKT_TEST_TEMPLATE_NAME');
if ($testTemplateName === false || $testTemplateName === '') {
    // Template code name from https://app.interakt.ai/templates/list (URL: .../template/CODENAME/view)
    $testTemplateName = 'dosh_alert_day0';
}

$testTemplateLang = getenv('INTERAKT_TEST_TEMPLATE_LANG');
if ($testTemplateLang === false || $testTemplateLang === '') {
    $testTemplateLang = 'en';
}

// dosh_alert_day0 has one {{1}} in body — change copy via env or edit (not env-friendly; override in POST bodyValues).
$testTemplateBodyValues = ['ShubhMay'];

$supabaseUrl = getenv('SUPABASE_URL');
if ($supabaseUrl === false) {
    $supabaseUrl = '';
}
$supabaseServiceRole = getenv('SUPABASE_SERVICE_ROLE_KEY');
if ($supabaseServiceRole === false) {
    $supabaseServiceRole = '';
}

/** Optional server-only file (no Hostinger env needed). Copy supabase-server.local.php.example → supabase-server.local.php — do not commit real keys. */
$localSecrets = __DIR__ . '/supabase-server.local.php';
if (is_file($localSecrets)) {
    $local = require $localSecrets;
    if (is_array($local)) {
        if ($supabaseUrl === '' && !empty($local['supabase_url'])) {
            $supabaseUrl = (string) $local['supabase_url'];
        }
        if ($supabaseServiceRole === '' && !empty($local['supabase_service_role_key'])) {
            $supabaseServiceRole = (string) $local['supabase_service_role_key'];
        }
        if ($webhookSecret === '' && !empty($local['interakt_webhook_secret'])) {
            $webhookSecret = (string) $local['interakt_webhook_secret'];
        }
    }
}

return [
    'api_key' => $apiKey,
    'endpoint_secret' => $endpointSecret,
    // Same secret you enter in Interakt Developer Settings for webhooks (not the Send API Basic key).
    'webhook_secret' => $webhookSecret,
    'api_base' => 'https://api.interakt.ai',
    'test_ping_secret' => $testPingSecret,
    'test_template_name' => $testTemplateName,
    'test_template_language' => $testTemplateLang,
    'test_default_country' => '+91',
    'test_default_phone' => '9241023883',
    'test_template_body_values' => $testTemplateBodyValues,
    /** For interakt-webhook.php to PATCH kundli_autowa_sends on button clicks (server-side only — never expose in frontend). */
    'supabase_url' => $supabaseUrl,
    'supabase_service_role_key' => $supabaseServiceRole,
];
