<?php
/**
 * Shared Interakt POST to /v1/public/message/
 *
 * @param array $config interakt-config.php return value
 * @param array $payload Interakt JSON body
 * @return array{ok:bool,http_code:int,decoded:?array,body:string,error?:string}
 */
function interakt_post_message(array $config, array $payload): array
{
    $apiKey = (string) ($config['api_key'] ?? '');
    $url = rtrim((string) ($config['api_base'] ?? 'https://api.interakt.ai'), '/') . '/v1/public/message/';

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Authorization: Basic ' . $apiKey,
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        CURLOPT_TIMEOUT => 30,
    ]);

    $responseBody = curl_exec($ch);
    $curlErr = curl_error($ch);
    $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($responseBody === false) {
        return ['ok' => false, 'http_code' => 0, 'decoded' => null, 'body' => '', 'error' => $curlErr];
    }

    $decoded = json_decode($responseBody, true);
    $ok = $httpCode >= 200 && $httpCode < 300 && is_array($decoded) && !empty($decoded['result']);

    return [
        'ok' => $ok,
        'http_code' => $httpCode,
        'decoded' => is_array($decoded) ? $decoded : null,
        'body' => $responseBody,
    ];
}

/**
 * Interakt Send API success JSON shape varies — extract WhatsApp message UUID for webhooks.
 */
function interakt_extract_send_message_id(?array $decoded): ?string
{
    if (!is_array($decoded)) {
        return null;
    }
    foreach (['id', 'message_id'] as $k) {
        if (!empty($decoded[$k]) && is_string($decoded[$k])) {
            return $decoded[$k];
        }
    }
    if (!empty($decoded['data']) && is_array($decoded['data'])) {
        $d = $decoded['data'];
        if (!empty($d['id'])) {
            return (string) $d['id'];
        }
        if (!empty($d['message_id'])) {
            return (string) $d['message_id'];
        }
    }
    if (!empty($decoded['message']) && is_array($decoded['message']) && !empty($decoded['message']['id'])) {
        return (string) $decoded['message']['id'];
    }
    return null;
}

/**
 * Create an Interakt API campaign (PublicAPI). Analytics for template sends use returned campaign_id.
 *
 * @return array{ok:bool,http_code:int,decoded:?array,body:string,error?:string}
 */
function interakt_post_create_campaign(array $config, string $campaignName, string $templateName, string $languageCode): array
{
    $apiKey = (string) ($config['api_key'] ?? '');
    $url = rtrim((string) ($config['api_base'] ?? 'https://api.interakt.ai'), '/') . '/v1/public/create-campaign/';

    $payload = [
        'campaign_name' => $campaignName,
        'campaign_type' => 'PublicAPI',
        'template_name' => $templateName,
        'language_code' => $languageCode,
    ];

    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Authorization: Basic ' . $apiKey,
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        CURLOPT_TIMEOUT => 30,
    ]);

    $responseBody = curl_exec($ch);
    $curlErr = curl_error($ch);
    $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($responseBody === false) {
        return ['ok' => false, 'http_code' => 0, 'decoded' => null, 'body' => '', 'error' => $curlErr];
    }

    $decoded = json_decode($responseBody, true);
    $ok = $httpCode >= 200 && $httpCode < 300 && is_array($decoded) && !empty($decoded['result']);

    return [
        'ok' => $ok,
        'http_code' => $httpCode,
        'decoded' => is_array($decoded) ? $decoded : null,
        'body' => $responseBody,
    ];
}
