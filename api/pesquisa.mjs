// POST /api/pesquisa — thank-you page survey (L2701). Sends to Manin CRM first, then n8n.
// Unlike /api/inscricao, the CRM answer decides the response, so the page can ask the
// person to fix a rejected e-mail/phone.
import { readPayload, CRM_BASE } from './_lib/forward.mjs';

const TAG = 'pesquisa';
const PROJECT_SLUG = 'ac-l2701';
const FUNIL_TAG = 'L2701';
const TAG_EVENTO = 'L2701';
const EXPERT = 'ana_clara';
const VERSAO_PESQUISA = 'pesquisa_leads_l2701_v2';
const DEFAULT_N8N_URL = 'https://workflows.manin.com.br/webhook/pesquisa-vibecoding-2608';
const CRM_TIMEOUT_MS = 5000;
const N8N_TIMEOUT_MS = 3000;
const CAMPOS_RECUSAVEIS = ['email', 'telefone'];

// Fields built by buildPayload() on /cadastro-realizado-2701/ (QUESTIONS[].field + lead).
const ALLOWED_FIELDS = [
  'nome', 'email', 'telefone',
  'faixa_etaria', 'nivel_experiencia', 'tempo_conhece_ana_clara', 'renda_mensal',
  'plano_investir_carreira', 'intencao_principal_luto', 'dificuldade_clinica_aberta',
  'email_pesquisa',
];

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

// POSTs JSON with a timeout. Resolves { status, body } (body = parsed JSON or null); throws on timeout/network.
async function postJson(url, payload, headers, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  } finally {
    clearTimeout(timer);
  }
}

function motivoFalha(error, timeoutMs) {
  return error.name === 'AbortError' ? `timeout após ${timeoutMs}ms` : 'falha de rede';
}

// Failures only go to the log (status only — the payload carries e-mail and phone).
async function enviarN8n(payload) {
  try {
    const { status } = await postJson(process.env.N8N_PESQUISA_URL || DEFAULT_N8N_URL, payload, {}, N8N_TIMEOUT_MS);
    console.log(`[${TAG}] n8n → ${status}`);
  } catch (error) {
    console.error(`[${TAG}] n8n falhou: ${motivoFalha(error, N8N_TIMEOUT_MS)}`);
  }
}

// Which of the fields the page can fix was rejected, from the CRM's details.fieldErrors.
function campoRecusado(body) {
  const fieldErrors = body?.details?.fieldErrors;
  if (!fieldErrors || typeof fieldErrors !== 'object') return null;
  return CAMPOS_RECUSAVEIS.find((campo) => {
    const erros = fieldErrors[campo];
    return Array.isArray(erros) ? erros.length > 0 : Boolean(erros);
  }) || null;
}

export default {
  async fetch(request) {
    const { data, response } = await readPayload(request, ALLOWED_FIELDS, TAG);
    if (response) return response;

    const payload = {
      project_slug: PROJECT_SLUG,
      funil_tag: FUNIL_TAG,
      versao_pesquisa: VERSAO_PESQUISA,
      tag_evento: TAG_EVENTO,
      expert: EXPERT,
      ...data,
    };

    let crm = null;
    const token = process.env.MANIN_CRM_WEBHOOK_TOKEN;
    if (!token) {
      console.error(`[${TAG}] MANIN_CRM_WEBHOOK_TOKEN não configurado — envio ao Manin CRM ignorado`);
    } else {
      try {
        crm = await postJson(`${CRM_BASE}/pesquisa`, payload, { 'x-webhook-token': token }, CRM_TIMEOUT_MS);
      } catch (error) {
        console.error(`[${TAG}] crm falhou: ${motivoFalha(error, CRM_TIMEOUT_MS)}`);
      }
    }

    // Accepted: n8n only gets new answers.
    if (crm && crm.status >= 200 && crm.status < 300) {
      const duplicado = crm.body?.duplicado === true;
      console.log(`[${TAG}] crm → ${crm.status}${duplicado ? ' (duplicado)' : ''}`);
      if (!duplicado) await enviarN8n(payload);
      return json(200, { ok: true });
    }

    // Rejected data: nothing goes to n8n; the page may ask for a fix.
    if (crm && crm.status === 400) {
      const campo = campoRecusado(crm.body);
      console.warn(`[${TAG}] crm → 400 (campo: ${campo})`);
      return json(400, { ok: false, campo });
    }

    // CRM unavailable or misconfigured: keep the answer in n8n anyway.
    if (crm) console.error(`[${TAG}] crm → ${crm.status}`);
    await enviarN8n(payload);
    return json(502, { ok: false, error: 'crm_indisponivel' });
  },
};
