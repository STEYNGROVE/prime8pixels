import { json, readJson, takeQuota } from '../lib/http.mjs';

const endpoint = 'https://api.groq.com/openai/v1/chat/completions';
const enabled = env => Boolean(env.PRIME_ENABLED === 'true' && env.GROQ_API_KEY &&
  env.GROQ_MODEL && env.STUDIO_DB && env.QUOTA_SECRET);

export const onRequestGet = ({ env }) => json({ enabled: enabled(env) });

export async function onRequestPost({ request, env }) {
  if (!enabled(env)) return json({ error: 'unavailable' }, 503);
  const data = await readJson(request, 4096);
  const prompt = typeof data?.prompt === 'string' ? data.prompt.trim() : '';
  if (data?.consent !== true || prompt.length < 10 || prompt.length > 800 ||
      !['advice', 'content', 'concept', 'proposal'].includes(data.task) || !['en', 'af'].includes(data.lang)) {
    return json({ error: 'invalid request' }, 400);
  }
  try {
    const ip = request.headers.get('CF-Connecting-IP');
    const now = Math.floor(Date.now() / 1000);
    if (!await takeQuota(env.STUDIO_DB, 'prime', now, 100, 86400, ip, env.QUOTA_SECRET, 5)) {
      return json({ error: 'usage limit' }, 429);
    }

    const language = data.lang === 'af' ? 'Afrikaans' : 'English';
    const objective = {
      advice: 'Give short, practical recommendations for a small business.',
      content: 'Draft marketing copy. Mark facts that the customer must verify.',
      concept: 'Draft a website concept using only supplied business facts. Label design ideas as proposals.',
      proposal: 'Draft scope and review questions based on supplied evidence. Do not quote or calculate a price; the quote calculator handles pricing.',
    }[data.task];
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: 'Bearer ' + env.GROQ_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env.GROQ_MODEL,
        max_completion_tokens: 420,
        messages: [
          { role: 'system', content: `You are PRIME, the prime8pixels business advisor. Respond in ${language}. ${objective} Never invent results, testimonials, business statistics or audits. No web browsing or tool access. Label assumptions and distinguish ideas from observed evidence.` },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (response.status === 429) return json({ error: 'usage limit' }, 429);
    if (!response.ok) return json({ error: 'inference unavailable' }, 502);
    const answer = (await response.json()).choices?.[0]?.message?.content;
    if (typeof answer !== 'string' || !answer.trim()) return json({ error: 'inference unavailable' }, 502);
    return json({ answer: answer.trim().slice(0, 4500) });
  } catch {
    return json({ error: 'inference unavailable' }, 502);
  }
}
