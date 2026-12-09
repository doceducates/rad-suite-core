/**
 * Transport & Multimodal Payload Helpers for Clinical Tool-Calling Agent
 * Layer 2 (Domain/Services) - Under 250 lines invariant.
 */
import fs from 'fs';
import type { AIProviderProfile } from '@/types/ai-profiles';

export interface ModelTurnOptions {
  numCtx?: number;
  think?: boolean;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
}

/** Unload Ollama model from VRAM so 6GB GPUs can run MONAI / SpineNet / TotalSegmentator cleanly. */
export async function unloadOllamaModel(baseUrl: string, model: string): Promise<void> {
  const root = baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  try {
    await fetch(`${root}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, keep_alive: 0 }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    // Non-fatal
  }
}

export function collectToolImagePaths(parsed: any): string[] {
  const paths: string[] = [];
  if (!parsed || typeof parsed !== 'object') return paths;
  if (typeof parsed.midSagittalPath === 'string') paths.push(parsed.midSagittalPath);
  if (typeof parsed.cropPath === 'string') paths.push(parsed.cropPath);
  if (Array.isArray(parsed.axialStacks)) {
    for (const s of [...parsed.axialStacks].reverse()) {
      if (typeof s?.cropPath === 'string') paths.push(s.cropPath);
    }
  }
  if (typeof parsed.scoutPath === 'string') paths.push(parsed.scoutPath);
  if (Array.isArray(parsed.montages)) {
    for (const m of parsed.montages) {
      if (typeof m?.imagePath === 'string') paths.push(m.imagePath);
    }
  }
  return paths.filter((p) => fs.existsSync(p));
}

function stripDataUri(b64: string): string {
  return b64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
}

export function buildUserMessage(isOllama: boolean, text: string, imagesBase64?: string[]) {
  if (!imagesBase64?.length) return { role: 'user', content: text };
  if (isOllama) return { role: 'user', content: text, images: imagesBase64.map(stripDataUri) };
  return {
    role: 'user',
    content: [
      { type: 'text', text },
      ...imagesBase64.map((img) => ({
        type: 'image_url',
        image_url: { url: img.startsWith('data:') ? img : `data:image/png;base64,${img}` },
      })),
    ],
  };
}

export async function callModelTurn(
  profile: AIProviderProfile,
  messages: any[],
  tools: any[],
  options: ModelTurnOptions,
  thinkOverride?: boolean
): Promise<{ message: any; doneReason?: string; error?: string }> {
  const isOllama = profile.providerType === 'ollama';
  const root = profile.baseUrl.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  const compatBase = profile.baseUrl.replace(/\/+$/, '');
  const url = isOllama
    ? `${root}/api/chat`
    : (compatBase.endsWith('/v1') ? `${compatBase}/chat/completions` : `${compatBase}/v1/chat/completions`);

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (!isOllama && profile.apiKey && profile.apiKey !== 'none' && profile.apiKey !== 'local') {
    headers.Authorization = `Bearer ${profile.apiKey}`;
  }

  const effectiveThink = thinkOverride !== undefined ? thinkOverride : options.think;
  const useJsonFormat = tools.length === 0 && options.jsonMode && !effectiveThink;
  const body = isOllama
    ? {
        model: profile.model,
        messages,
        ...(tools.length ? { tools } : {}),
        ...(effectiveThink !== undefined ? { think: effectiveThink } : {}),
        ...(useJsonFormat ? { format: 'json' } : {}),
        stream: false,
        options: {
          num_ctx: options.numCtx ?? 12288,
          temperature: options.temperature ?? 0.1,
          num_predict: options.maxTokens ?? 2500,
        },
      }
    : {
        model: profile.model,
        messages,
        ...(tools.length ? { tools, tool_choice: 'auto' } : {}),
        ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
        temperature: options.temperature ?? 0.1,
        max_tokens: options.maxTokens ?? 2500,
      };

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(profile.isLocal ? 240000 : 90000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    return { message: null, error: `HTTP ${res.status}: ${errText.slice(0, 300)}` };
  }

  const data = await res.json();
  return {
    message: isOllama ? data.message : data.choices?.[0]?.message,
    doneReason: data.done_reason || data.choices?.[0]?.finish_reason,
  };
}
