const OpenAI = require('openai');

/**
 * Thin wrapper around an OpenAI-compatible chat completions API.
 * Provider-agnostic: swap providers by changing LLM_BASE_URL/LLM_MODEL,
 * since the `openai` SDK works against any OpenAI-compatible endpoint.
 */
function getClient() {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) {
    const err = new Error('LLM_API_KEY is not configured. Add LLM_API_KEY to the server .env file.');
    err.code = 'LLM_NOT_CONFIGURED';
    throw err;
  }
  return new OpenAI({
    apiKey,
    baseURL: process.env.LLM_BASE_URL || undefined
  });
}

const SYSTEM_PROMPT = `You are an API documentation assistant. You will be given structured, statically-extracted
information about Express.js endpoints (route, method, statically detected validation fields, and statically
detected controller response shapes). Your job is to fill in the gaps a static analyzer cannot determine:
human-readable summaries/descriptions, plausible example values, and response descriptions for fields whose
type was reported as "unknown".

Rules:
- Respond with STRICT JSON only. No markdown code fences, no prose before or after.
- Never invent fields that were not present in the input's requestBody or responses.
- If you are not confident about something, keep it generic rather than fabricating specifics (e.g. do not
  invent a fake email address as a "real" example — clearly-fake placeholders like "user@example.com" are fine).
- Output shape must exactly match this TypeScript type:

type LlmEnrichment = {
  endpoints: Array<{
    method: string;
    path: string;
    summary: string;
    description: string;
    requestBodyExample: Record<string, unknown> | null;
    responseDescriptions: Record<string, string>; // keyed by status code as string
  }>;
};`;

function buildUserPrompt(endpointBatch) {
  return `Here is the statically-extracted endpoint data. Return the LlmEnrichment JSON described in the system prompt.\n\n${JSON.stringify(
    endpointBatch,
    null,
    2
  )}`;
}

function extractJson(text) {
  // Strip markdown fences if the model added them despite instructions
  const cleaned = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
  return JSON.parse(cleaned);
}

/**
 * Send a batch of statically-extracted endpoints to the LLM and get back
 * enrichment (summaries, descriptions, examples). Implements one retry with
 * a "your last response was invalid JSON, fix it" repair message if the
 * first response doesn't parse or doesn't match the expected shape.
 */
async function enrichEndpoints(endpointBatch) {
  const client = getClient();
  const model = process.env.LLM_MODEL || 'gpt-4o-mini';

  const messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(endpointBatch) }
  ];

  let lastError = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt === 1) {
      messages.push({
        role: 'user',
        content: `Your previous response could not be parsed as JSON matching the required shape (error: ${lastError}). Return ONLY valid JSON matching the LlmEnrichment type, with no other text.`
      });
    }

    let completion;
    try {
      completion = await client.chat.completions.create({
        model,
        messages,
        temperature: 0.2,
        response_format: { type: 'json_object' }
      });
    } catch (err) {
      // response_format may not be supported by every provider; retry without it once
      if (attempt === 0) {
        try {
          completion = await client.chat.completions.create({ model, messages, temperature: 0.2 });
        } catch (err2) {
          throw new Error(`LLM request failed: ${err2.message}`);
        }
      } else {
        throw new Error(`LLM request failed: ${err.message}`);
      }
    }

    const text = completion.choices[0]?.message?.content || '';
    try {
      const parsed = extractJson(text);
      if (!parsed || !Array.isArray(parsed.endpoints)) {
        throw new Error('Response JSON missing "endpoints" array');
      }
      return parsed;
    } catch (err) {
      lastError = err.message;
      // loop again for the repair attempt
    }
  }

  throw new Error(`LLM returned invalid JSON after retry: ${lastError}`);
}

module.exports = { enrichEndpoints, getClient };
