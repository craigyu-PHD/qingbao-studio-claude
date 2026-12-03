// Model identifiers checked against each provider's official catalog on 2026-09-23.
// Availability still depends on the user's account. No API key is persisted here.
export const CATALOG_DATE = '2026-09-23';
const models = entries => entries.map(([id, label]) => ({ id, label }));
export const PROVIDERS = [
  { id: 'codex', name: 'OpenAI · 本機 Codex', description: '使用這台 Mac 已登入的 ChatGPT／Codex；結果直接回填工作台。', search: true, key: false,
    models: models([['auto', 'Codex 自動選擇可用模型']]), docs: 'https://developers.openai.com/codex/noninteractive' },
  { id: 'openai', name: 'OpenAI · API', description: 'Responses API，研究與查核使用原生網路搜尋。', search: true, key: true, env: 'OPENAI_API_KEY',
    models: models([['gpt-6-sol', 'GPT-6 Sol'], ['gpt-6-astra', 'GPT-6 Astra'], ['gpt-6-luna', 'GPT-6 Luna']]), docs: 'https://developers.openai.com/api/docs/models' },
  { id: 'anthropic', name: 'Anthropic · Claude', description: 'Messages API，使用伺服器端 web search。', search: true, key: true, env: 'ANTHROPIC_API_KEY',
    models: models([['claude-sonnet-5', 'Claude Sonnet 5'], ['claude-fable-5-1', 'Claude Fable 5.1'], ['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-haiku-4-5-20251001', 'Claude Haiku 4.5']]), docs: 'https://platform.claude.com/docs/en/models/overview' },
  { id: 'google', name: 'Google · Gemini', description: 'Interactions API，使用 Google Search grounding。', search: true, key: true, env: 'GEMINI_API_KEY',
    models: models([['gemini-3.8-flash', 'Gemini 3.8 Flash'], ['gemini-3.5-flash-lite', 'Gemini 3.5 Flash-Lite'], ['gemini-3.1-pro-preview', 'Gemini 3.1 Pro · Preview']]), docs: 'https://ai.google.dev/gemini-api/docs/models' },
  { id: 'xai', name: 'xAI · Grok', description: 'Responses API，使用原生網路搜尋。', search: true, key: true, env: 'XAI_API_KEY',
    models: models([['grok-4.7', 'Grok 4.7']]), docs: 'https://docs.x.ai/developers/models' },
  { id: 'deepseek', name: 'DeepSeek', description: '可依現有證據撰寫與整理大綱；此連線未提供原生搜尋，研究／查核請切換其他廠商。', search: false, key: true, env: 'DEEPSEEK_API_KEY',
    models: models([['deepseek-flash', 'DeepSeek Flash'], ['deepseek-v4-pro', 'DeepSeek V4 Pro']]), docs: 'https://api-docs.deepseek.com/quick_start/pricing-details-usd' },
  { id: 'perplexity', name: 'Perplexity · Sonar', description: '搜尋型 Chat Completions API，保留檢索来源與引用。', search: true, key: true, env: 'PERPLEXITY_API_KEY',
    models: models([['sonar-pro', 'Sonar Pro'], ['sonar', 'Sonar'], ['sonar-reasoning-pro', 'Sonar Reasoning Pro']]), docs: 'https://docs.perplexity.ai/docs/sonar/models' },
];
export function providerById(id) { return PROVIDERS.find(p => p.id === id); }
export function validateProvider(id, model, search = false) {
  const p = providerById(id);
  if (!p || !p.models.some(m => m.id === model)) throw new Error('請從廠商與模型選單選擇有效組合。');
  if (search && !p.search) throw new Error('此連線沒有提供網路搜尋；研究與查核請選 Codex、OpenAI、Claude、Gemini、Grok 或 Sonar。');
  return p;
}
