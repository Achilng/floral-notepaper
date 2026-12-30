import { invoke } from "@tauri-apps/api/core";

export interface AiSettings {
  baseUrl: string;
  model: string;
  stylePrompt: string;
  optimizeTitle: boolean;
  hasApiKey: boolean;
}

/** 局部更新：只提交需要修改的字段 */
export interface AiSettingsInput {
  baseUrl?: string;
  model?: string;
  stylePrompt?: string;
  optimizeTitle?: boolean;
  /** undefined = 不修改；"" = 清除；其他 = 设置新 Key */
  apiKey?: string;
}

export interface OptimizeResult {
  /** null 表示本次未优化标题 */
  title: string | null;
  content: string;
}

export interface ClassifySuggestion {
  noteId: string;
  title: string;
  /** 当前分类，"" 表示未分类 */
  from: string;
  to: string;
  isNewCategory: boolean;
}

/** AI 配置变更时广播，让各处（设置页、优化面板）同步 */
export const AI_SETTINGS_CHANGED_EVENT = "floral-ai-settings-changed";

export function getAiSettings(): Promise<AiSettings> {
  return invoke("ai_settings_get");
}

export async function saveAiSettings(input: AiSettingsInput): Promise<AiSettings> {
  const saved = await invoke<AiSettings>("ai_settings_save", { input });
  window.dispatchEvent(new CustomEvent<AiSettings>(AI_SETTINGS_CHANGED_EVENT, { detail: saved }));
  return saved;
}

/** title 传 null 表示该对象没有可优化的标题（如外部文件） */
export function optimizeNote(
  content: string,
  title: string | null,
  stylePrompt?: string,
): Promise<OptimizeResult> {
  return invoke("ai_optimize_note", { content, title, stylePrompt });
}

/** 设置页的探测参数：传入表单中尚未保存的值，留空则使用已保存的配置 */
export interface AiProbeInput {
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

export interface TestConnectionResult {
  model: string;
  latencyMs: number;
  /** 仅 DeepSeek 官方接口会返回余额，如「¥110.00」 */
  balance: string | null;
}

export function listModels(input: AiProbeInput): Promise<string[]> {
  return invoke("ai_list_models", { baseUrl: input.baseUrl, apiKey: input.apiKey });
}

export function testConnection(input: AiProbeInput): Promise<TestConnectionResult> {
  return invoke("ai_test_connection", {
    baseUrl: input.baseUrl,
    model: input.model,
    apiKey: input.apiKey,
  });
}

export function classifyNotes(onlyUncategorized: boolean): Promise<ClassifySuggestion[]> {
  return invoke("ai_classify_notes", { onlyUncategorized });
}
