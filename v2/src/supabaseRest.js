/**
 * Minimal PostgREST client for server-side calls (service role bypasses RLS).
 * Uses schema from SUPABASE_SCHEMA (default v2) via Accept-Profile / Content-Profile.
 */

const config = require('./config');

const DEFAULT_TIMEOUT_MS = 20000;

/**
 * @param {string} method
 * @param {string} fullUrl full URL including /rest/v1/...
 * @param {string} serviceKey
 * @param {string|null} [jsonBody]
 * @param {string} [prefer] e.g. return=minimal, resolution=merge-duplicates
 * @param {{ range?: string, countExact?: boolean }} [rangeOpts] PostgREST row Range + count=exact
 * @returns {Promise<{ code: number, body: string, contentRange: string | null }>}
 */
async function supabaseRest(method, fullUrl, serviceKey, jsonBody = null, prefer, rangeOpts) {
  const schema = (config.supabase && config.supabase.schema) || 'public';
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
  };
  if (schema && schema !== 'public') {
    headers['Accept-Profile'] = schema;
    headers['Content-Profile'] = schema;
  }
  let preferFinal = prefer;
  if (rangeOpts && rangeOpts.countExact) {
    preferFinal = preferFinal ? `${preferFinal},count=exact` : 'count=exact';
  }
  if (preferFinal) headers.Prefer = preferFinal;
  if (method === 'PATCH' || method === 'POST') {
    if (!headers.Prefer) headers.Prefer = 'return=minimal';
  }
  if (rangeOpts && rangeOpts.range) {
    headers.Range = rangeOpts.range;
  }
  const init = {
    method,
    headers,
    signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
  };
  if (jsonBody != null && method !== 'GET' && method !== 'HEAD') {
    init.body = jsonBody;
  }
  const res = await fetch(fullUrl, init);
  const body = await res.text();
  const contentRange = res.headers.get('content-range');
  return { code: res.status, body, contentRange };
}

module.exports = { supabaseRest };
