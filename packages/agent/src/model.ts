import type { AgentMessage, AgentModel, AgentModelResponse, AgentTool, AgentToolCall, AgentUsage } from "./types";
import { TOOL_LOADER_NAME } from "./tool-groups";

export interface CloudflareModelOptions {
  ai: { run(model: string, input: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown> };
  model: string;
  gatewayId?: string | null;
  metadata?: Record<string, string | number | boolean>;
  maxOutputTokens?: number;
  pricing?: { input: number; output: number; cachedInput?: number; cacheWriteInput?: number };
  /** Overrides the per-model reasoning effort table, for evaluations. */
  reasoningEffort?: string;
  /** Tried first for anthropic/ models; any failure hands the step to Unified Billing. */
  anthropicByok?: AnthropicByokOptions;
  /** Tried first for Workers AI DeepSeek V4.1 Flash: the same model on DeepSeek's own API, past Workers AI's per-minute cap. */
  deepseekByok?: ProviderByokOptions;
  recordUsage?(usage: AgentUsage): Promise<void> | void;
}

/** A provider key stored on the gateway: base is https://gateway.ai.cloudflare.com/v1/{account}/{gateway}/{provider} */
export type ProviderByokOptions = Omit<AnthropicByokOptions, "baseUrl"> & { baseUrl: string };

export interface AnthropicByokOptions {
  /** Provider-native gateway base: https://gateway.ai.cloudflare.com/v1/{account}/{gateway}/anthropic */
  baseUrl: string;
  /** cf-aig-authorization token; stored keys only work on an authenticated gateway. */
  token: string;
  /** Name of the Anthropic key stored in the gateway. */
  alias: string;
  fetch?: typeof fetch;
}

// Catalog prices per million tokens, excluding infrastructure and Gateway fees.
// https://developers.cloudflare.com/ai/models/openai/gpt-6-astra/
// https://developers.cloudflare.com/ai/models/anthropic/claude-sonnet-5.5/
// https://developers.cloudflare.com/ai/models/anthropic/claude-haiku-5.5/
// https://developers.cloudflare.com/ai/models/anthropic/claude-sonnet-5/
// https://developers.cloudflare.com/ai/models/anthropic/claude-sonnet-4.6/
// https://developers.cloudflare.com/ai/models/moonshotai/kimi-k3/
// https://developers.cloudflare.com/workers-ai/models/glm-5.3-flash/
const PRICING: Record<string, {input:number;output:number;cachedInput?:number;cacheWriteInput?:number}> = {
  "openai/gpt-5.4-mini": {input:0.75,output:4.5,cachedInput:0.075},
  "openai/gpt-5.4-nano": {input:0.2,output:1.25,cachedInput:0.02},
  "@cf/zai-org/glm-4.7-flash": {input:0.0605,output:0.4},
  "moonshotai/kimi-k3": {input:3,output:15,cachedInput:0.3},
  "anthropic/claude-sonnet-4.6": {input:3,output:15,cachedInput:0.3,cacheWriteInput:3.75},
  "anthropic/claude-sonnet-5": {input:2,output:10,cachedInput:0.2,cacheWriteInput:2.5},
  "openai/gpt-6-astra": {input:10,output:50,cachedInput:1,cacheWriteInput:12},
  "openai/gpt-6.1-sol": {input:2,output:10,cachedInput:0.1,cacheWriteInput:2.5},
  "openai/gpt-5.5": {input:5,output:30,cachedInput:0.5},
  "anthropic/claude-opus-5.5": {input:4,output:20,cachedInput:0.2,cacheWriteInput:5},
  "anthropic/claude-sonnet-5.5": {input:2,output:10,cachedInput:0.2,cacheWriteInput:2.5},
  // Cache rates follow Anthropic's standard 0.1x read / 1.25x write multipliers.
  "anthropic/claude-haiku-5.5": {input:0.1,output:0.5,cachedInput:0.01,cacheWriteInput:0.125},
  "@cf/zai-org/glm-5.3-flash": {input:0.15,output:0.5,cachedInput:0.03},
  // https://developers.cloudflare.com/workers-ai/models/deepseek-v4-flash-0731/
  "@cf/deepseek-ai/deepseek-v4-flash-0731": {input:0.44,output:1.32,cachedInput:0.014},
  // https://developers.cloudflare.com/workers-ai/models/kimi-k2.7-code/
  "@cf/moonshotai/kimi-k2.7-code": {input:0.95,output:4,cachedInput:0.19},
  // https://developers.cloudflare.com/workers-ai/models/deepseek-v4.1-flash-1017/
  "@cf/deepseek-ai/deepseek-v4.1-flash-1017": {input:0.3,output:1.2,cachedInput:0.006},
  // https://developers.cloudflare.com/ai/models/anthropic/claude-fable-5.2/
  "anthropic/claude-fable-5.2": {input:8,output:40,cachedInput:0.2,cacheWriteInput:10},
  // Short-context rates; ME3 keeps history well under the long-context tiers.
  // https://developers.cloudflare.com/ai/models/openai/gpt-6.1-terra/
  "openai/gpt-6.1-terra": {input:1,output:5,cachedInput:0.05,cacheWriteInput:1.25},
  // https://developers.cloudflare.com/ai/models/google/gemini-4-carbon/
  "google/gemini-4-carbon": {input:2,output:10,cachedInput:0.1},
  // https://developers.cloudflare.com/ai/models/google/gemini-3.8-flash/
  "google/gemini-3.8-flash": {input:0.75,output:3.75,cachedInput:0.075},
  // https://developers.cloudflare.com/ai/models/google/gemini-4-hydrogen/
  "google/gemini-4-hydrogen": {input:1.5,output:7.5,cachedInput:0.075},
  // https://developers.cloudflare.com/ai/models/xai/grok-4.7/
  "xai/grok-4.7": {input:2,output:6,cachedInput:0.5},
};

/** Catalog price per million tokens, or null when the model has no known price. */
export function modelPricing(model: string): {input:number;output:number;cachedInput?:number;cacheWriteInput?:number} | null {return PRICING[model] ?? null;}

// Reasoning effort each provider receives. Providers default very differently
// (DeepSeek V4 and V4.1 think at "high" unless told otherwise), so agent latency stays
// comparable only when every reasoning model is set explicitly.
const REASONING_EFFORT: Array<[RegExp, string]> = [
  [/^openai\/(?:gpt-[5-9]|o\d)/, "low"],
  [/^@cf\/deepseek-ai\/deepseek-v4/, "low"],
  // Claude 5.5 thinks adaptively at "high" (Sonnet) or "medium" (Opus) by default.
  // At "low" the 20 Oct 2026 effort A/B kept pass rates and cut tool-turn p50 15-25%.
  [/^anthropic\/claude-(?:sonnet|opus)-5\.5/, "low"],
  [/^xai\/grok-4/, "low"],
  // Hydrogen thinks ~200 tokens even for a greeting at its default; "low" keeps short turns short (1 Dec 2026 smoke test).
  [/^google\/gemini-4-hydrogen/, "low"],
];
// These reject forced tool_choice ("tool"/"any") with a 400; callers must
// accept prose beside the one call they asked for.
const FORCED_TOOL_UNSUPPORTED = [/^anthropic\/claude-(?:opus|sonnet)-5\.5/, /^anthropic\/claude-fable/];
function reasoningEffort(model: string, override?: string): string | undefined {
  return override ?? REASONING_EFFORT.find(([pattern]) => pattern.test(model))?.[1];
}

/**
 * The gateway or provider refused the request before streaming anything (no balance, bad request, model
 * unavailable), so nothing was generated or billed. Transport failures, 5xx and timeouts are not: the provider
 * may have started, so their cost stays unknown.
 */
export class ModelRequestRejectedError extends Error {
  override readonly name = "ModelRequestRejectedError";
  readonly rejectedBeforeGeneration = true;
}
const REJECTION = /\b4(?:0[0-4]|09|13|22|29)\b|insufficient balance|permission_error|invalid_request|authentication_error|not_found_error|rate_limit|quota|credit balance/i;
function rejectedBeforeGeneration(error: unknown): unknown {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof Error && /^(AbortError|TimeoutError)$/.test(error.name) || /time(?:d)?\s*out|timeout/i.test(message) || !REJECTION.test(message)) return error;
  return new ModelRequestRejectedError(message, {cause: error});
}
export function isModelRequestRejected(error: unknown): error is ModelRequestRejectedError {
  return error instanceof Error && (error as {rejectedBeforeGeneration?: unknown}).rejectedBeforeGeneration === true;
}

export function createCloudflareModel(options: CloudflareModelOptions): AgentModel {
  const model = options.model;
  const anthropic = model.startsWith("anthropic/");
  // OpenAI reasoning models reject function tools with reasoning_effort on
  // /chat/completions (Cloudflare code 7003), so tool steps use Responses.
  const reasoningOpenAi = /^openai\/(?:gpt-[5-9]|o\d)/.test(model);
  // Every model outside Workers AI (@cf/) is a third-party provider reached through the gateway.
  if (!model.startsWith("@cf/") && !options.gatewayId) throw new Error("External models require the installation's AI Gateway");
  return {
    id: model,
    async step({messages,tools,signal,onDelta,toolChoice}): Promise<AgentModelResponse> {
      signal.throwIfAborted();
      const responses = model.startsWith("openai/gpt-6") || (reasoningOpenAi && tools.length > 0);
      const request = anthropic ? anthropicRequest(messages, tools, options.maxOutputTokens ?? 4096, reasoningEffort(model, options.reasoningEffort)) : responses ? responsesRequest(messages,tools,options.maxOutputTokens??4096,model,options.reasoningEffort) : openAiRequest(messages, tools, options.maxOutputTokens ?? 4096, model, options.reasoningEffort);
      // Each protocol names a forced tool differently; all of them suppress prose.
      if (toolChoice && !FORCED_TOOL_UNSUPPORTED.some(pattern => pattern.test(model))) request.tool_choice = anthropic ? {type:"tool",name:toolChoice} : responses ? {type:"function",name:toolChoice} : {type:"function",function:{name:toolChoice}};
      const byok = anthropic && options.anthropicByok ? await runAnthropicByok(options.anthropicByok, model, {...request,stream:true}, options.metadata, signal) : null;
      const deepseek = !byok && options.deepseekByok && DEEPSEEK_API_MODEL.test(model) ? await runDeepseekByok(options.deepseekByok, request, options.metadata, signal) : null;
      let result: unknown = byok ?? deepseek;
      if (!result) {
        try {
          result = await options.ai.run(model, {...request,stream:true}, options.gatewayId ?{gateway:{id:options.gatewayId,metadata:options.metadata ?? {},requestTimeoutMs:60_000,retries:{maxAttempts:1}}} : undefined);
        } catch (error) {
          signal.throwIfAborted();
          throw rejectedBeforeGeneration(error);
        }
      }
      signal.throwIfAborted();
      const response = isStream(result) ? await consumeStream(result, anthropic, onDelta, signal) : parseResponse(result, anthropic);
      if (anthropic) response.toolCalls = unwrapAnthropicToolCalls(response.toolCalls, tools);
      if (!isStream(result) && response.text) await onDelta(response.text);
      if (response.usage) {
        response.usage.estimatedCostUsd = estimateCost(model, response.usage, options.pricing);
        if (deepseek) response.usage.provider = "deepseek";
        await options.recordUsage?.(response.usage);
      }
      return response;
    },
  };
}

// The owner's stored Anthropic key pays first. A missing, rejected or exhausted
// key pauses BYOK so later steps skip the failing round trip; any other failure
// falls back for this step only. Unified Billing then pays from Cloudflare credits.
const BYOK_PAUSE_MS = 10 * 60_000;
const byokPausedUntil = new Map<string, number>();
export function resetAnthropicByokPause(): void {byokPausedUntil.clear();}
async function runAnthropicByok(byok: AnthropicByokOptions, model: string, body: Record<string, unknown>, metadata: CloudflareModelOptions["metadata"], signal: AbortSignal): Promise<ReadableStream<Uint8Array>|null> {
  if ((byokPausedUntil.get(byok.alias) ?? 0) > Date.now()) return null;
  let response: Response;
  try {
    response = await (byok.fetch ?? fetch)(`${byok.baseUrl}/v1/messages`, {method:"POST",signal,headers:{"content-type":"application/json","anthropic-version":"2023-06-01","cf-aig-authorization":`Bearer ${byok.token}`,"cf-aig-byok-alias":byok.alias,"cf-aig-metadata":JSON.stringify(metadata ?? {})},
      // The gateway catalog names claude-sonnet-5.5; Anthropic names claude-sonnet-5-5.
      body:JSON.stringify({...body,model:model.slice("anthropic/".length).replace(/\./g,"-")})});
  } catch {
    signal.throwIfAborted();
    return null;
  }
  if (response.ok && response.body) return response.body;
  const detail = await response.text().catch(() => "");
  if ([401,402,403].includes(response.status) || /credit|billing|api[ _-]?key|byok/i.test(detail)) byokPausedUntil.set(byok.alias, Date.now() + BYOK_PAUSE_MS);
  return null;
}

// DeepSeek's API serves V4.1 Flash as deepseek-flash at Workers AI's peak price (half off-peak), with a
// 2,500-request concurrency limit and no per-minute cap. Thinking is off: with tools on, thinking mode needs
// every earlier turn's reasoning_content sent back, which a turn started on another model does not have.
// https://api-docs.deepseek.com/quick_start/pricing https://api-docs.deepseek.com/quick_start/rate_limit
const DEEPSEEK_API_MODEL = /^@cf\/deepseek-ai\/deepseek-v4\.1-flash/;
async function runDeepseekByok(byok: ProviderByokOptions, request: Record<string, unknown>, metadata: CloudflareModelOptions["metadata"], signal: AbortSignal): Promise<ReadableStream<Uint8Array>|null> {
  if ((byokPausedUntil.get(byok.alias) ?? 0) > Date.now()) return null;
  const {reasoning_effort: _effort, ...body} = request;
  let response: Response;
  try {
    response = await (byok.fetch ?? fetch)(`${byok.baseUrl}/chat/completions`, {method:"POST",signal,headers:{"content-type":"application/json","cf-aig-authorization":`Bearer ${byok.token}`,"cf-aig-byok-alias":byok.alias,"cf-aig-metadata":JSON.stringify(metadata ?? {})},
      body:JSON.stringify({...body,model:"deepseek-flash",thinking:{type:"disabled"},stream:true})});
  } catch {
    signal.throwIfAborted();
    return null;
  }
  if (response.ok && response.body) return response.body;
  const detail = await response.text().catch(() => "");
  if ([401,402,403].includes(response.status) || /insufficient balance|api[ _-]?key|byok/i.test(detail)) byokPausedUntil.set(byok.alias, Date.now() + BYOK_PAUSE_MS);
  return null;
}

function responsesRequest(messages:readonly AgentMessage[],tools:readonly AgentTool[],maxTokens:number,model:string,effortOverride?:string):Record<string,unknown> {
  const input:unknown[]=[];
  for(const message of messages.filter(message=>message.role!=="system")) {
    if(message.role==="tool") {input.push({type:"function_call_output",call_id:message.toolCallId,output:message.content});continue;}
    if(message.content||message.images?.length) input.push({role:message.role,content:[...(message.content?[{type:message.role==="assistant"?"output_text":"input_text",text:message.content}]:[]),...(message.images?.map(image=>({type:"input_image",image_url:image.url}))??[])]});
    for(const call of message.toolCalls??[])input.push({type:"function_call",call_id:call.id,name:call.name,arguments:JSON.stringify(call.arguments)});
  }
  return {input,instructions:messages.filter(message=>message.role==="system").map(message=>message.content).join("\n\n"),tools:tools.map(tool=>({type:"function",name:tool.name,description:tool.description,parameters:tool.parameters,strict:false})),max_output_tokens:maxTokens,reasoning:{effort:reasoningEffort(model,effortOverride) ?? "low"},store:false};
}

function openAiRequest(messages: readonly AgentMessage[], tools: readonly AgentTool[], maxTokens: number, model: string, effortOverride?: string): Record<string, unknown> {
  const openAiReasoning = /^openai\/(?:gpt-[5-9]|o\d)/.test(model);
  const effort = reasoningEffort(model, effortOverride);
  return {
    messages: messages.map(message => ({role:message.role,content:message.images?.length ? [{type:"text",text:message.content},...message.images.map(image=>({type:"image_url",image_url:{url:image.url}}))] : message.content,
      ...(message.toolCallId?{tool_call_id:message.toolCallId}:{}),
      ...(message.toolCalls?.length?{tool_calls:message.toolCalls.map(call=>({id:call.id,type:"function",function:{name:call.name,arguments:JSON.stringify(call.arguments)},...toolCallExtra(model,call)}))}:{}),
    })),
    ...(tools.length?{tools:tools.map(tool=>({type:"function",function:{name:tool.name,description:tool.description,parameters:tool.parameters,strict:false}}))}:{}),
    ...(openAiReasoning?{max_completion_tokens:maxTokens}:{max_tokens:maxTokens}),
    ...(effort?{reasoning_effort:effort}:{}),
    stream_options: {include_usage:true},
  };
}

// Gemini rejects a tool result unless its call carries the thought signature it
// streamed in extra_content. Calls made by another model (an earlier step or a
// fallback) use the validator bypass Google documents for its OpenAI-compatible API.
// https://ai.google.dev/gemini-api/docs/thought-signatures
const GEMINI_SIGNATURE_BYPASS = {google:{thought_signature:"skip_thought_signature_validator"}};
function toolCallExtra(model: string, call: AgentToolCall): Record<string, unknown> {
  if (call.providerData) return {extra_content:call.providerData};
  return model.startsWith("google/") ? {extra_content:GEMINI_SIGNATURE_BYPASS} : {};
}

// Anthropic rejects tool input schemas with anyOf/oneOf/allOf at the top level,
// so those schemas (the intent verdicts) travel wrapped in one object property.
const ANTHROPIC_WRAPPED_INPUT = "value";
function needsAnthropicWrap(schema: unknown): boolean {
  const value = record(schema);
  return ["anyOf", "oneOf", "allOf"].some(key => key in value);
}
function anthropicInputSchema(tool: AgentTool): unknown {
  return needsAnthropicWrap(tool.parameters)
    ? {type:"object",additionalProperties:false,required:[ANTHROPIC_WRAPPED_INPUT],properties:{[ANTHROPIC_WRAPPED_INPUT]:tool.parameters}}
    : tool.parameters;
}
function unwrapAnthropicToolCalls(calls: AgentToolCall[], tools: readonly AgentTool[]): AgentToolCall[] {
  const wrapped = new Set(tools.filter(tool=>needsAnthropicWrap(tool.parameters)).map(tool=>tool.name));
  return calls.map(call => wrapped.has(call.name) ? {...call, arguments: record(record(call.arguments)[ANTHROPIC_WRAPPED_INPUT])} : call);
}

function anthropicRequest(messages: readonly AgentMessage[], tools: readonly AgentTool[], maxTokens: number, effort?: string): Record<string, unknown> {
  const wrapped = new Set(tools.filter(tool=>needsAnthropicWrap(tool.parameters)).map(tool=>tool.name));
  const history: Array<{role:"user"|"assistant";content:unknown[]}> = [];
  for (const message of messages.filter(message=>message.role!=="system")) {
    const role = message.role === "assistant" ? "assistant" : "user";
    const content: unknown[] = message.role === "tool" ? [{type:"tool_result",tool_use_id:message.toolCallId,content:message.content}] : [
      ...(message.content ? [{type:"text",text:message.content}] : []),
      ...(message.images?.map(image => {
        const match = /^data:([^;]+);base64,(.*)$/.exec(image.url);
        return {type:"image",source:match?{type:"base64",media_type:match[1],data:match[2]}:{type:"url",url:image.url}};
      }) ?? []),
      ...(message.toolCalls?.map(call=>({type:"tool_use",id:call.id,name:call.name,input:wrapped.has(call.name)?{[ANTHROPIC_WRAPPED_INPUT]:call.arguments}:call.arguments})) ?? []),
    ];
    if (!content.length) continue;
    if (history.at(-1)?.role === role) history.at(-1)!.content.push(...content);
    else history.push({role,content});
  }
  // Tools, system and the newest message each end a cache breakpoint, so every
  // tool step in a turn rereads the earlier prefix from Anthropic's cache.
  const lastBlock = history.at(-1)?.content.at(-1);
  if (lastBlock && typeof lastBlock === "object") (lastBlock as Record<string, unknown>).cache_control = {type:"ephemeral"};
  // Each system message is its own block. With several, every block but the last (the clock) ends a
  // breakpoint, so the part shared by every owner is cached once for all of them (me3-bybb.15).
  const systems = messages.filter(message=>message.role==="system"&&message.content).map(message=>message.content);
  // The tools and the first system block are the same for every owner of a runtime (and every follow-up or
  // memory call), so they stay cached for an hour: a quiet spell costs one rewrite, not every owner's first message.
  const shared = {cache_control:{type:"ephemeral",ttl:"1h"}}, recent = {cache_control:{type:"ephemeral"}};
  const system = systems.map((text,index)=>({type:"text",text,...(index===0?shared:index===1&&systems.length>2?recent:{})}));
  // Always-on tools go first and end the tools breakpoint, so loading a tool group (which also changes
  // the loader's text) leaves that prefix cached. At most four breakpoints: tools, two system, newest message.
  const ordered = [...tools.filter(tool=>!tool.group&&tool.name!==TOOL_LOADER_NAME),...tools.filter(tool=>tool.group||tool.name===TOOL_LOADER_NAME)];
  const stableEnd = ordered.findIndex(tool=>tool.group||tool.name===TOOL_LOADER_NAME);
  const toolBreakpoint = stableEnd>0 ? stableEnd-1 : ordered.length-1;
  return {
    ...(system.length?{system}:{}),
    messages:history,
    ...(ordered.length?{tools:ordered.map((tool,index)=>({name:tool.name,description:tool.description,input_schema:anthropicInputSchema(tool),...(index===toolBreakpoint?shared:{})}))}:{}),
    max_tokens:maxTokens,
    // Claude 5.5 models think adaptively by default; effort is the depth control.
    ...(effort?{output_config:{effort}}:{}),
  };
}

async function consumeStream(stream: ReadableStream<Uint8Array>, anthropic: boolean, onDelta: (text: string)=>Promise<void>, signal: AbortSignal): Promise<AgentModelResponse> {
  const reader=stream.getReader();const decoder=new TextDecoder();let buffer="";let text="";
  let completed=false,nativeProtocol=anthropic;
  let usage: AgentUsage | undefined;
  let finalAnthropicUsage=false;
  const calls=new Map<number,{id:string;name:string;json:string;input?:Record<string,unknown>;extra?:Record<string,unknown>}>();
  const abort=()=>void reader.cancel("cancelled");signal.addEventListener("abort",abort,{once:true});
  async function consume(frame:string) {
    const data=frame.split("\n").filter(line=>line.startsWith("data:")).map(line=>line.slice(5).trimStart()).join("\n");
    if (!data) return;
    if (data==="[DONE]") {if(!nativeProtocol)completed=true;return;}
    const raw=record(JSON.parse(data));const event=record(raw.result ?? raw);
    if(event.error || event.type==="error" || event.type==="response.failed" || event.type==="response.incomplete") throw new Error(String(record(event.error).message ?? "Model stream failed or was truncated"));
    if(typeof event.type==="string" && event.type.startsWith("response.")) {
      nativeProtocol=true;
      const index=Number(event.output_index??0);const item=record(event.item);
      if(event.type==="response.output_text.delta") {const part=String(event.delta??"");text+=part;await onDelta(part);}
      if(event.type==="response.output_item.added" && item.type==="function_call")calls.set(index,{id:String(item.call_id),name:String(item.name),json:String(item.arguments??"")});
      if(event.type==="response.function_call_arguments.delta") {const call=calls.get(index);if(!call)throw new Error("Missing Responses tool block");call.json+=String(event.delta??"");}
      if(event.type==="response.function_call_arguments.done") {const call=calls.get(index);if(call&&typeof event.arguments==="string")call.json=event.arguments;}
      if(event.type==="response.output_item.done" && item.type==="function_call")calls.set(index,{id:String(item.call_id),name:String(item.name),json:String(item.arguments??calls.get(index)?.json??"")});
      if(event.type==="response.completed") {const response=record(event.response);if(response.status==="failed"||response.status==="incomplete")throw new Error("Responses request did not complete");completed=true;if(response.usage)usage=readUsage(response.usage,false,usage);}
    } else if(anthropic) {
      if(event.type==="message_stop")completed=true;
      if(event.type==="message_start") usage=readUsage(record(event.message).usage,true,usage);
      if(event.type==="message_delta") {
        usage=readUsage(event.usage,true,usage);
        finalAnthropicUsage=Boolean(usage && record(event.usage).output_tokens!==undefined);
        if(record(event.delta).stop_reason==="max_tokens") throw new Error("Model response was truncated");
      }
      const index=Number(event.index ?? 0);const block=record(event.content_block);const delta=record(event.delta);
      if(event.type==="content_block_start" && block.type==="tool_use") calls.set(index,{id:String(block.id),name:String(block.name),json:"",input:record(block.input)});
      if(event.type==="content_block_delta" && delta.type==="text_delta") {const part=String(delta.text ?? "");text+=part;await onDelta(part);}
      if(event.type==="content_block_delta" && delta.type==="input_json_delta") {const call=calls.get(index);if(!call)throw new Error("Missing Anthropic tool block");call.json+=String(delta.partial_json ?? "");}
    } else {
      if(event.usage) usage=readUsage(event.usage,false,usage);
      if(typeof event.response==="string") {text+=event.response;await onDelta(event.response);}
      const choices=Array.isArray(event.choices)?event.choices:[];
      const choice=record(choices[0]);const delta=record(choice.delta);
      if(choice.finish_reason==="length") throw new Error("Model response was truncated");
      if(choice.finish_reason)completed=true;
      const part=typeof delta.content==="string"?delta.content:typeof delta.refusal==="string"?delta.refusal:"";
      if(part){text+=part;await onDelta(part);}
      for(const value of Array.isArray(delta.tool_calls)?delta.tool_calls:[]) {
        const valueRecord=record(value);const index=Number(valueRecord.index ?? 0);const fn=record(valueRecord.function);
        const call=calls.get(index)??{id:"",name:"",json:""};
        if(valueRecord.id)call.id=String(valueRecord.id);if(fn.name)call.name+=String(fn.name);if(fn.arguments)call.json+=String(fn.arguments);
        if(valueRecord.extra_content&&typeof valueRecord.extra_content==="object")call.extra=record(valueRecord.extra_content);
        calls.set(index,call);
      }
    }
  }
  try {
    while(true) {
      signal.throwIfAborted();const chunk=await reader.read();if(chunk.done)break;
      buffer+=decoder.decode(chunk.value,{stream:true});
      // Normalize after accumulation so CRLF split across chunks stays intact.
      let match=/\r?\n\r?\n/.exec(buffer);
      while(match){await consume(buffer.slice(0,match.index).replace(/\r\n/g,"\n"));buffer=buffer.slice(match.index+match[0].length);match=/\r?\n\r?\n/.exec(buffer);}
    }
    signal.throwIfAborted();buffer+=decoder.decode();if(buffer.trim())await consume(buffer.replace(/\r\n/g,"\n"));
    if(!completed)throw new Error("Model stream did not complete; no tool calls are accepted");
  } catch(error) {await reader.cancel().catch(()=>{});throw error;}
  finally {signal.removeEventListener("abort",abort);reader.releaseLock();}
  return {text,toolCalls:[...calls.entries()].sort(([a],[b])=>a-b).map(([,call])=>({id:call.id || crypto.randomUUID(),name:call.name,arguments:parseArguments(call.json || JSON.stringify(call.input ?? {})),...(call.extra?{providerData:call.extra}:{})})),...(usage && (!anthropic || finalAnthropicUsage)?{usage}:{})};
}

function parseResponse(raw: unknown, anthropic: boolean): AgentModelResponse {
  let event=record(raw);if(event.success===false || event.error)throw new Error(String(record(event.error).message ?? "Cloudflare model failed"));
  event=record(event.result ?? event);
  if(event.object==="response" || Array.isArray(event.output)) {
    if(event.status==="incomplete"||event.status==="failed")throw new Error("Responses request did not complete");
    const output=Array.isArray(event.output)?event.output:[];
    return {text:typeof event.output_text==="string"?event.output_text:output.filter(item=>record(item).type==="message").flatMap(item=>Array.isArray(record(item).content)?record(item).content as unknown[]:[]).filter(item=>record(item).type==="output_text").map(item=>String(record(item).text??"")).join(""),toolCalls:output.filter(item=>record(item).type==="function_call").map(item=>{const call=record(item);return{id:String(call.call_id),name:String(call.name),arguments:parseArguments(String(call.arguments))};}),...(event.usage?{usage:readUsage(event.usage,false)}:{})};
  }
  const content=Array.isArray(event.content)?event.content:[];const choice=record(Array.isArray(event.choices)?event.choices[0]:null);const message=record(choice.message);
  if(choice.finish_reason==="length" || event.stop_reason==="max_tokens")throw new Error("Model response was truncated");
  const text=typeof event.response==="string"?event.response:typeof message.content==="string"?message.content:content.filter(item=>record(item).type==="text").map(item=>record(item).text ?? "").join("");
  const toolCalls: AgentToolCall[] = anthropic ? content.filter(item=>record(item).type==="tool_use").map(item=>{const block=record(item);return{id:String(block.id),name:String(block.name),arguments:record(block.input)};}) : (Array.isArray(message.tool_calls)?message.tool_calls:Array.isArray(event.tool_calls)?event.tool_calls:[]).map(item=>{const call=record(item);const fn=record(call.function ?? call);return{id:String(call.id ?? crypto.randomUUID()),name:String(fn.name),arguments:typeof fn.arguments==="string"?parseArguments(fn.arguments):record(fn.arguments),...(call.extra_content&&typeof call.extra_content==="object"?{providerData:record(call.extra_content)}:{})};});
  const usage=event.usage?readUsage(event.usage,anthropic):undefined;
  return {text,toolCalls,...(usage?{usage}:{})};
}

function readUsage(value:unknown,anthropic:boolean,previous?:AgentUsage):AgentUsage|undefined {
  const usage=record(value);
  const details=record(usage.prompt_tokens_details??usage.input_tokens_details);
  const reported=[usage.prompt_tokens,usage.input_tokens,usage.output_tokens,usage.completion_tokens,usage.cache_read_input_tokens,usage.cache_creation_input_tokens,details.cached_tokens,details.cache_write_tokens].filter(count=>count!==undefined);
  if (!reported.every(count=>typeof count==="number" && Number.isSafeInteger(count) && count>=0)) return undefined;
  const cached=anthropic?usage.cache_read_input_tokens ?? previous?.cachedInputTokens ?? 0:details.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0;
  const cacheWrite=anthropic?usage.cache_creation_input_tokens??previous?.cacheWriteInputTokens??0:details.cache_write_tokens??0;
  const input=anthropic
    ? usage.input_tokens===undefined && previous ? previous.inputTokens-previous.cachedInputTokens-(previous.cacheWriteInputTokens??0) : usage.input_tokens
    : usage.prompt_tokens ?? usage.input_tokens;
  // OpenAI counts reasoning inside completion_tokens; Gemini reports it beside them
  // (prompt + completion + reasoning = total) and bills it as output.
  const reasoning=record(usage.completion_tokens_details).reasoning_tokens;
  const separateReasoning=!anthropic&&typeof reasoning==="number"&&reasoning>0&&typeof usage.prompt_tokens==="number"&&typeof usage.completion_tokens==="number"&&usage.total_tokens===usage.prompt_tokens+usage.completion_tokens+reasoning?reasoning:0;
  const output=usage.output_tokens!==undefined?usage.output_tokens:usage.completion_tokens!==undefined?(usage.completion_tokens as number)+separateReasoning:previous?.outputTokens;
  if (![input,output,cached,cacheWrite].every(count=>typeof count==="number" && Number.isSafeInteger(count) && count>=0)) return undefined;
  const totalInput=(input as number)+(anthropic?(cached as number)+(cacheWrite as number):0);
  if (!Number.isSafeInteger(totalInput) || (cached as number)+(cacheWrite as number)>totalInput) return undefined;
  return {inputTokens:totalInput,outputTokens:output as number,cachedInputTokens:cached as number,cacheWriteInputTokens:cacheWrite as number,estimatedCostUsd:null};
}
function estimateCost(model:string,usage:AgentUsage,pricing?:CloudflareModelOptions["pricing"]):number|null {
  const price=pricing ?? PRICING[model];if(!price)return null;
  const cached=Math.min(usage.cachedInputTokens,usage.inputTokens);const cacheWrite=Math.min(usage.cacheWriteInputTokens??0,usage.inputTokens-cached);
  return ((usage.inputTokens-cached-cacheWrite)*price.input+cached*(price.cachedInput ?? price.input)+cacheWrite*(price.cacheWriteInput ?? price.input)+usage.outputTokens*price.output)/1_000_000;
}
function record(value:unknown):Record<string,unknown>{return value && typeof value==="object" && !Array.isArray(value)?value as Record<string,unknown>:{};}
function parseArguments(json:string):Record<string,unknown>{const value:unknown=JSON.parse(json);if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Tool arguments must be an object");return value as Record<string,unknown>;}
function isStream(value:unknown):value is ReadableStream<Uint8Array>{return Boolean(value&&typeof (value as ReadableStream).getReader==="function");}
