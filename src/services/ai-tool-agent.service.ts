/**
 * Clinical Tool-Calling Agent Service (Layer 2 - Domain/Services)
 * Connects OpenAI-compatible & Ollama native tool-calling models (e.g. MedGemma 2 E4B)
 * directly to Rad Suite's McpToolRegistry with RBAC, 6GB VRAM handoff, and audit safety.
 * Strictly under 250 lines invariant.
 */
import fs from 'fs';
import type { AIProviderProfile } from '@/types/ai-profiles';
import type { McpRequestContext, McpToolDefinition } from '@/mcp/types';
import { initializeMcpRegistry, McpToolRegistry } from '@/mcp/tools';
import { zodObjectToJsonSchema } from '@/mcp/schema-utils';
import { resolveProfileForTask } from './ai-router.service';

const HEAVY_CUDA_TOOLS = new Set([
  'radsuite_dicom_run_monai',
  'radsuite_dicom_segment_anatomy',
  'radsuite_dicom_segment_lesion',
  'radsuite_dicom_grade_spine',
]);

export interface ToolTraceEntry {
  turn: number;
  toolName: string;
  args: Record<string, unknown>;
  durationMs: number;
  ok: boolean;
  resultPreview: string;
}

export interface ClinicalToolAgentOptions {
  profile?: AIProviderProfile;
  systemPrompt: string;
  userPrompt: string;
  imagesBase64?: string[];
  mcpContext: McpRequestContext;
  allowedToolNames?: string[];
  allowMutating?: boolean;
  attachToolImages?: boolean;
  maxToolImages?: number;
  maxTurns?: number;
  numCtx?: number;
  think?: boolean;
  visualThink?: boolean;
  jsonMode?: boolean;
  temperature?: number;
  maxTokens?: number;
  unloadBeforeCudaTools?: boolean;
}

export interface ClinicalToolAgentResult {
  ok: boolean;
  model: string;
  content: string;
  thinking?: string;
  toolTrace: ToolTraceEntry[];
  turns: number;
  totalMs: number;
  error?: string;
}

function toToolSpec(tool: McpToolDefinition) {
  return {
    type: 'function',
    function: { name: tool.name, description: tool.description, parameters: zodObjectToJsonSchema(tool.parameters) },
  };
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

function collectToolImagePaths(parsed: any): string[] {
  const paths: string[] = [];
  if (!parsed || typeof parsed !== 'object') return paths;
  if (typeof parsed.midSagittalPath === 'string') paths.push(parsed.midSagittalPath);
  if (typeof parsed.cropPath === 'string') paths.push(parsed.cropPath);
  if (Array.isArray(parsed.axialStacks)) {
    // Prioritize lower-level stacks (most common lumbar pathology) while keeping order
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

function buildUserMessage(isOllama: boolean, text: string, imagesBase64?: string[]) {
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

async function callModelTurn(
  profile: AIProviderProfile,
  messages: any[],
  tools: any[],
  options: ClinicalToolAgentOptions,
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
  const useJsonFormat = tools.length === 0 && options.jsonMode;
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

export async function runClinicalToolAgent(options: ClinicalToolAgentOptions): Promise<ClinicalToolAgentResult> {
  const startedAt = Date.now();
  const profile = options.profile || resolveProfileForTask('copilot');
  const isOllama = profile.providerType === 'ollama';

  initializeMcpRegistry();
  const visible = McpToolRegistry.getVisibleTools(options.mcpContext).filter((t) => {
    if (!options.allowMutating && t.isMutating) return false;
    if (options.allowedToolNames && !options.allowedToolNames.includes(t.name)) return false;
    return true;
  });

  const tools = visible.map(toToolSpec);
  const messages: any[] = [
    { role: 'system', content: options.systemPrompt },
    buildUserMessage(isOllama, options.userPrompt, options.imagesBase64),
  ];
  const toolTrace: ToolTraceEntry[] = [];
  const collectedOutputs: string[] = [];
  const collectedImages: string[] = [];
  const maxTurns = options.maxTurns ?? 6;
  const maxToolImages = options.maxToolImages ?? 5;

  for (let turn = 1; turn <= maxTurns; turn++) {
    const { message: msg, doneReason, error } = await callModelTurn(profile, messages, tools, options);
    if (error) {
      return { ok: false, model: profile.model, content: '', toolTrace, turns: turn, totalMs: Date.now() - startedAt, error };
    }

    const toolCalls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
    if (toolCalls.length === 0) {
      // Phase 2 Visual Synthesis when tools produced images (avoids tool->user Gemma4 template stall)
      if (options.attachToolImages && collectedImages.length > 0) {
        const uniqImgs = Array.from(new Set(collectedImages)).slice(0, maxToolImages);
        const b64List = uniqImgs.map((p) => fs.readFileSync(p).toString('base64'));
        const imgNames = uniqImgs.map((p, i) => `(${i + 1}) ${p.split(/[\\/]/).pop()}`).join(', ');
        const synthPrompt = `${options.userPrompt}\n\nVERIFIED TOOL RESULTS:\n${collectedOutputs.join('\n\n')}\n\nAttached DICOM images in order: ${imgNames}.\nInspect them carefully and return ONLY the final JSON report.`;
        const synthMsgs = [
          { role: 'system', content: options.systemPrompt },
          buildUserMessage(isOllama, synthPrompt, b64List),
        ];
        const synthRes = await callModelTurn(profile, synthMsgs, [], options, options.visualThink ?? true);
        if (synthRes.error) {
          return { ok: false, model: profile.model, content: '', toolTrace, turns: turn + 1, totalMs: Date.now() - startedAt, error: synthRes.error };
        }
        const synthContent = String(synthRes.message?.content || '').trim();
        return {
          ok: Boolean(synthContent),
          model: profile.model,
          content: synthContent,
          thinking: typeof synthRes.message?.thinking === 'string' ? synthRes.message.thinking : undefined,
          toolTrace,
          turns: turn + 1,
          totalMs: Date.now() - startedAt,
          ...(!synthContent ? { error: `Empty visual synthesis (done_reason=${synthRes.doneReason || 'unknown'})` } : {}),
        };
      }

      const content = String(msg?.content || '').trim();
      return {
        ok: Boolean(content),
        model: profile.model,
        content,
        thinking: typeof msg?.thinking === 'string' ? msg.thinking : undefined,
        toolTrace,
        turns: turn,
        totalMs: Date.now() - startedAt,
        ...(!content ? { error: `Empty content (done_reason=${doneReason || 'unknown'})` } : {}),
      };
    }

    messages.push(msg);

    const needsVramFree = (options.unloadBeforeCudaTools ?? true) && profile.isLocal &&
      toolCalls.some((tc: any) => HEAVY_CUDA_TOOLS.has(tc?.function?.name));
    if (needsVramFree) await unloadOllamaModel(profile.baseUrl, profile.model);

    for (const tc of toolCalls) {
      const name = tc?.function?.name || '';
      const rawArgs = tc?.function?.arguments;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {});
      } catch {
        parsedArgs = {};
      }

      const t0 = Date.now();
      const execResult = await McpToolRegistry.executeTool(name, parsedArgs, options.mcpContext);
      const rawText = execResult.content?.map((c) => c.text || '').join('\n') || '';
      collectedOutputs.push(`[${name}] ${rawText.slice(0, 4000)}`);

      if (options.attachToolImages) {
        try {
          collectedImages.push(...collectToolImagePaths(JSON.parse(rawText)));
        } catch {
          // Non-JSON tool output
        }
      }

      toolTrace.push({
        turn,
        toolName: name,
        args: parsedArgs,
        durationMs: Date.now() - t0,
        ok: !execResult.isError,
        resultPreview: rawText.slice(0, 500),
      });

      messages.push(
        isOllama
          ? { role: 'tool', tool_name: name, content: rawText.slice(0, 8000) }
          : { role: 'tool', tool_call_id: tc.id || `call_${turn}_${name}`, name, content: rawText.slice(0, 8000) }
      );
    }
  }

  return {
    ok: false,
    model: profile.model,
    content: '',
    toolTrace,
    turns: maxTurns,
    totalMs: Date.now() - startedAt,
    error: `Reached maxTurns (${maxTurns}) without final response.`,
  };
}
