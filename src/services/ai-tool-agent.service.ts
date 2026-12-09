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
import {
  buildUserMessage,
  callModelTurn,
  collectToolImagePaths,
  unloadOllamaModel,
} from './ai-tool-transport';

export { unloadOllamaModel };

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
  parsedResult?: any;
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

async function runVisualSynthesisPhase(
  profile: AIProviderProfile,
  isOllama: boolean,
  options: ClinicalToolAgentOptions,
  factBlock: string,
  imagePaths: string[],
  toolTrace: ToolTraceEntry[],
  turn: number,
  startedAt: number
): Promise<ClinicalToolAgentResult> {
  const b64List = imagePaths.map((p) => fs.readFileSync(p).toString('base64'));
  const imgNames = imagePaths.map((p, i) => `(${i + 1}) ${p.split(/[\\/]/).pop()}`).join(', ');

  if (options.visualThink && options.jsonMode) {
    const visPrompt = `${options.userPrompt}\n\nVERIFIED TOOL RESULTS:\n${factBlock}\n\nAttached DICOM images in order: ${imgNames}.\nExamine the images carefully (no HTML/JSON formatting needed yet) and state concise clinical Findings (mapped to exact disc levels) and Impression.`;
    const visRes = await callModelTurn(
      profile,
      [
        { role: 'system', content: 'You are an expert musculoskeletal & neuroradiologist. Describe exact imaging findings concisely and accurately.' },
        buildUserMessage(isOllama, visPrompt, b64List),
      ],
      [],
      { ...options, jsonMode: false, maxTokens: 2048 },
      true
    );
    if (visRes.error) {
      return { ok: false, model: profile.model, content: '', toolTrace, turns: turn + 1, totalMs: Date.now() - startedAt, error: visRes.error };
    }
    const clinicalNotes = String(visRes.message?.content || '').trim();
    const fmtPrompt = `Format these verified clinical findings and tool metadata into the required LGH JSON schema.\n\nTOOL METADATA:\n${factBlock.slice(0, 3500)}\n\nRADIOLOGIST VISUAL FINDINGS:\n${clinicalNotes}`;
    const fmtRes = await callModelTurn(
      profile,
      [{ role: 'system', content: options.systemPrompt }, { role: 'user', content: fmtPrompt }],
      [],
      { ...options, jsonMode: true, maxTokens: 1800 },
      false
    );
    if (fmtRes.error) {
      return { ok: false, model: profile.model, content: clinicalNotes, toolTrace, turns: turn + 2, totalMs: Date.now() - startedAt, error: fmtRes.error };
    }
    const fmtContent = String(fmtRes.message?.content || '').trim();
    return {
      ok: Boolean(fmtContent),
      model: profile.model,
      content: fmtContent,
      thinking: typeof visRes.message?.thinking === 'string' ? visRes.message.thinking : undefined,
      toolTrace,
      turns: turn + 2,
      totalMs: Date.now() - startedAt,
      ...(!fmtContent ? { error: `Empty formatted JSON (done_reason=${fmtRes.doneReason || 'unknown'})` } : {}),
    };
  }

  const synthPrompt = `${options.userPrompt}\n\nVERIFIED TOOL RESULTS:\n${factBlock}\n\nAttached DICOM images in order: ${imgNames}.\nInspect them carefully and return ONLY the final JSON report.`;
  const synthRes = await callModelTurn(
    profile,
    [{ role: 'system', content: options.systemPrompt }, buildUserMessage(isOllama, synthPrompt, b64List)],
    [],
    options,
    options.visualThink ?? false
  );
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
      if (options.attachToolImages && collectedImages.length > 0) {
        const uniqImgs = Array.from(new Set(collectedImages)).slice(0, maxToolImages);
        return runVisualSynthesisPhase(profile, isOllama, options, collectedOutputs.join('\n\n'), uniqImgs, toolTrace, turn, startedAt);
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
      let compactText = rawText;
      let parsedJson: any = undefined;
      try {
        const parsed = JSON.parse(rawText);
        parsedJson = parsed;
        if (options.attachToolImages) collectedImages.push(...collectToolImagePaths(parsed));
        if (parsed && Array.isArray(parsed.axialStacks) && Array.isArray(parsed.axialSlices)) {
          const { axialSlices: _omit, ...rest } = parsed;
          compactText = JSON.stringify(rest);
        }
      } catch {
        // Non-JSON tool output
      }
      collectedOutputs.push(`[${name}] ${compactText.slice(0, 4000)}`);

      toolTrace.push({
        turn,
        toolName: name,
        args: parsedArgs,
        durationMs: Date.now() - t0,
        ok: !execResult.isError,
        resultPreview: rawText.slice(0, 500),
        ...(parsedJson ? { parsedResult: parsedJson } : {}),
      });
      messages.push(
        isOllama
          ? { role: 'tool', tool_name: name, content: rawText.slice(0, 8000) }
          : { role: 'tool', tool_call_id: tc.id || `call_${turn}_${name}`, name, content: rawText.slice(0, 8000) }
      );
    }
  }

  return { ok: false, model: profile.model, content: '', toolTrace, turns: maxTurns, totalMs: Date.now() - startedAt, error: `Reached maxTurns (${maxTurns}) without final response.` };
}
