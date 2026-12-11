// Shared helpers for the form-forwarding functions (/api/inscricao, /api/pesquisa).
// Files under api/_lib are not exposed as routes by Vercel.

export const CRM_BASE = 'https://crm.manin.com.br/api/webhooks';
export const MAX_BODY_BYTES = 10 * 1024;
export const HONEYPOT_FIELD = '_hp';
const DEST_TIMEOUT_MS = 8000;
const LOG_SNIPPET_CHARS = 200;
const MAX_VALUE_CHARS = 2000;

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// Reads and validates the request. Returns { data } or { response } (early exit).
export async function readPayload(request, allowedFields, tag) {
  if (request.method !== 'POST') {
    return { response: new Response(null, { status: 405, headers: { Allow: 'POST' } }) };
  }

  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY_BYTES) return { response: json(413, { ok: false, error: 'payload_too_large' }) };

  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
    return { response: json(413, { ok: false, error: 'payload_too_large' }) };
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return { response: json(400, { ok: false, error: 'invalid_json' }) };
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { response: json(400, { ok: false, error: 'invalid_json' }) };
  }

  // Honeypot filled → pretend success, forward nothing.
  if (typeof body[HONEYPOT_FIELD] === 'string' && body[HONEYPOT_FIELD].trim() !== '') {
    console.warn(`[${tag}] honeypot preenchido — envio descartado`);
    return { response: json(200, { ok: true }) };
  }

  // Keep only whitelisted fields with primitive values.
  const data = {};
  for (const field of allowedFields) {
    const value = body[field];
    if (typeof value === 'string') data[field] = value.trim().slice(0, MAX_VALUE_CHARS);
    else if (typeof value === 'number' && Number.isFinite(value)) data[field] = value;
  }
  return { data };
}

async function postJson(name, url, payload, headers, tag) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const text = await res.text().catch(() => '');
    console.log(`[${tag}] ${name} → ${res.status} ${text.slice(0, LOG_SNIPPET_CHARS)}`);
    if (!res.ok) throw new Error(`${name} respondeu ${res.status}`);
    return res.status;
  } catch (error) {
    const reason = error.name === 'AbortError' ? `timeout após ${DEST_TIMEOUT_MS}ms` : error.message;
    console.error(`[${tag}] ${name} falhou: ${reason}`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Sends to Manin CRM and n8n in parallel; 200 when at least one accepted.
export async function forward({ tag, crmPath, crmPayload, n8nUrl, n8nPayload }) {
  const token = process.env.MANIN_CRM_WEBHOOK_TOKEN;
  const jobs = [postJson('n8n', n8nUrl, n8nPayload, {}, tag)];
  if (token) {
    jobs.push(postJson('crm', `${CRM_BASE}/${crmPath}`, crmPayload, { 'x-webhook-token': token }, tag));
  } else {
    console.error(`[${tag}] MANIN_CRM_WEBHOOK_TOKEN não configurado — envio ao Manin CRM ignorado; seguindo só com o n8n`);
  }

  const results = await Promise.allSettled(jobs);
  const accepted = results.some((r) => r.status === 'fulfilled');
  return accepted ? json(200, { ok: true }) : json(502, { ok: false, error: 'all_destinations_failed' });
}
