import { AccountBlockedError } from '../_shared/auth';
import { verifyAuth, ensureUser } from '../_shared/auth';
import { releaseQuota, reserveQuota } from './quota';
import { corsHeaders, handleCors } from '../_shared/cors';

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || process.env.OPEN_ROUTES_API_KEY || '';
const OPENROUTER_API_URL = process.env.OPENROUTER_API_URL || 'https://openrouter.ai/api/v1/chat/completions';
const DEFAULT_ALLOWED_MODELS =
  'openai/gpt-4o-mini,openai/gpt-4o,google/gemini-flash-1.5,google/gemini-3-flash-preview,anthropic/claude-3-haiku';
const ALLOWED_MODELS = (process.env.AI_PROXY_ALLOWED_MODELS || DEFAULT_ALLOWED_MODELS)
  .split(',')
  .map((model) => model.trim())
  .filter(Boolean);
const DEFAULT_MODEL = process.env.AI_PROXY_DEFAULT_MODEL || ALLOWED_MODELS[0] || 'openai/gpt-4o-mini';
const MAX_OUTPUT_TOKENS = Number(process.env.AI_PROXY_MAX_TOKENS || '16000');
const MAX_PROMPT_CHARS = Number(process.env.AI_PROXY_MAX_PROMPT_CHARS || '24000');

type OpenRouterResponse = {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
};

export async function handler(event: any) {
  const { httpMethod, body } = event;

  if (httpMethod === 'OPTIONS') return handleCors(event);

  if (httpMethod !== 'POST') {
    return { statusCode: 405, headers: corsHeaders(), body: 'Method not allowed' };
  }

  let reservation: { id: string; userId: string } | null = null;
  let completed = false;
  try {
    const user = await verifyAuth(event);
    if (!user) return unauthorized();

    await ensureUser(user.id, user.email);

    let requestBody;
    try { requestBody = JSON.parse(body || '{}'); } catch { return badRequest('Invalid JSON'); }
    const prompt = requestBody?.prompt;
    if (typeof prompt !== 'string' || prompt.trim().length === 0) {
      return badRequest('prompt is required');
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
      return badRequest('prompt is too long');
    }
    if (!OPENROUTER_API_KEY) {
      return serverError('OPENROUTER_API_KEY is not configured');
    }

    const quota = await reserveQuota(user.id);
    if (!quota.allowed) {
      return {
        statusCode: 429,
        headers: corsHeaders(),
        body: JSON.stringify({ error: 'AI generation limit reached', used: quota.used, limit: quota.limit }),
      };
    }
    reservation = { id: quota.id, userId: user.id };

    const requestedModel = typeof requestBody.model === 'string' ? requestBody.model : '';
    const model = ALLOWED_MODELS.includes(requestedModel) ? requestedModel : DEFAULT_MODEL;
    const wantsJson = Boolean(requestBody.expectJson) || requestBody.type === 'json';

    const messages = [
      {
        role: 'system',
        content: wantsJson
          ? 'You are an assistant for building quizzes. Return only valid JSON, without Markdown fences or explanations.'
          : 'You are an assistant for building quizzes. Be concise and practical.',
      },
      { role: 'user', content: prompt },
    ];

    const upstreamBody: Record<string, unknown> = {
      model,
      messages,
      max_tokens: MAX_OUTPUT_TOKENS,
      stream: false,
    };

    if (typeof requestBody.temperature === 'number' && Number.isFinite(requestBody.temperature)) {
      upstreamBody.temperature = Math.max(0, Math.min(2, requestBody.temperature));
    }

    const response = await fetch(OPENROUTER_API_URL, {
      signal: AbortSignal.timeout(45000),
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.AI_PROXY_REFERER || process.env.FRONTEND_URL || 'https://mykviz.ru',
        'X-Title': process.env.AI_PROXY_TITLE || 'Potok',
      },
      body: JSON.stringify(upstreamBody),
    });

    if (!response.ok) {
      console.error('[ai] OpenRouter error:', response.status);
      return serverError('AI generation failed');
    }

    const result = (await response.json()) as OpenRouterResponse;
    const content = result?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) return serverError('Empty AI response');

    completed = true;
    return ok({
      result: content,
      used: quota.used,
      limit: quota.limit,
      model,
    });
  } catch (error) {
    if (error instanceof AccountBlockedError) return { statusCode: 403, headers: corsHeaders(), body: JSON.stringify({ error: error.code }) };
    console.error('[ai] proxy error:', error instanceof Error ? error.name : 'unknown');
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({ error: 'Internal server error' }),
    };
  } finally {
    if (reservation && !completed) {
      await releaseQuota(reservation.userId, reservation.id).catch((error) => {
        console.error('[ai] Could not release quota reservation:', error);
      });
    }
  }
}

function ok(data: any, status = 200) {
  return {
    statusCode: status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
}

function unauthorized() {
  return { statusCode: 401, headers: corsHeaders(), body: JSON.stringify({ error: 'Unauthorized' }) };
}

function badRequest(message: string) {
  return { statusCode: 400, headers: corsHeaders(), body: JSON.stringify({ error: message }) };
}

function serverError(message: string) {
  return { statusCode: 500, headers: corsHeaders(), body: JSON.stringify({ error: message }) };
}
