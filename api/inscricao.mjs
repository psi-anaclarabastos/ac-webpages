// POST /api/inscricao — capture form (L2701). Forwards to Manin CRM (leads) and n8n.
import { readPayload, forward } from './_lib/forward.mjs';

const TAG = 'inscricao';
const PROJECT_SLUG = 'ac-l2701';
const FUNIL_TAG = 'L2701';
const TAG_EVENTO = 'L2701';
const EXPERT = 'ana_clara';
const DEFAULT_N8N_URL = 'https://workflows.manin.com.br/webhook/captacao-vibecoding-2608';

const UTM_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];
const ALLOWED_FIELDS = ['nome', 'email', 'telefone', 'profissao', 'origem', 'pagina_captura', 'timestamp', ...UTM_FIELDS];

const PROFISSAO_SLUG = {
  'Psicóloga(o)': 'psicologa_o',
  'Estudante de Psicologia': 'estudante_psicologia',
  Outros: 'outros',
};

export default {
  async fetch(request) {
    const { data, response } = await readPayload(request, ALLOWED_FIELDS, TAG);
    if (response) return response;

    const utms = Object.fromEntries(UTM_FIELDS.map((k) => [k, data[k] || '']));

    // Same shape the page used to send straight to n8n.
    const n8nPayload = {
      nome: data.nome || '',
      email: data.email || '',
      telefone: data.telefone || '',
      profissao: data.profissao || '',
      origem: data.origem || '',
      pagina_captura: data.pagina_captura || '',
      ...utms,
      timestamp: data.timestamp || new Date().toISOString(),
      tag_evento: TAG_EVENTO,
      expert: EXPERT,
    };

    // Same shape the page used to send to the dashboard, with funnel fixed server-side.
    const crmPayload = {
      project_slug: PROJECT_SLUG,
      funil_tag: FUNIL_TAG,
      tag_evento: TAG_EVENTO,
      expert: EXPERT,
      nome: n8nPayload.nome,
      email: n8nPayload.email,
      telefone: n8nPayload.telefone,
      profissao: PROFISSAO_SLUG[n8nPayload.profissao] || n8nPayload.profissao,
      pagina_captura: n8nPayload.pagina_captura,
      ...utms,
    };

    return forward({
      tag: TAG,
      crmPath: 'leads',
      crmPayload,
      n8nUrl: process.env.N8N_CAPTACAO_URL || DEFAULT_N8N_URL,
      n8nPayload,
    });
  },
};
