// POST /api/pesquisa — thank-you page survey (L2701). Forwards to Manin CRM (pesquisa) and n8n.
import { readPayload, forward } from './_lib/forward.mjs';

const TAG = 'pesquisa';
const PROJECT_SLUG = 'ac-l2701';
const FUNIL_TAG = 'L2701';
const TAG_EVENTO = 'L2701';
const EXPERT = 'ana_clara';
const VERSAO_PESQUISA = 'pesquisa_leads_l2701_v1';
const DEFAULT_N8N_URL = 'https://workflows.manin.com.br/webhook/pesquisa-vibecoding-2608';

// Fields built by buildPayload() on /cadastro-realizado-2701/ (QUESTIONS[].field + lead + scores).
const ALLOWED_FIELDS = [
  'nome', 'email', 'telefone',
  'score_icp', 'score_prontidao', 'score_total',
  'momento_profissional', 'faixa_etaria', 'relacao_atual_com_luto', 'intencao_principal_luto',
  'formacao_anterior_luto', 'prontidao_investimento_90_dias', 'dificuldade_clinica_aberta',
  'email_pesquisa', 'profissao_outro',
];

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

    return forward({
      tag: TAG,
      crmPath: 'pesquisa',
      crmPayload: payload,
      n8nUrl: process.env.N8N_PESQUISA_URL || DEFAULT_N8N_URL,
      n8nPayload: payload,
    });
  },
};
