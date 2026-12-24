import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AI_SETTINGS_CHANGED_EVENT,
  getAiSettings,
  listModels,
  saveAiSettings,
  testConnection,
  type AiSettings,
  type TestConnectionResult,
} from "../features/ai/api";
import { getErrorMessage } from "../features/notes/api";
import { showToast } from "./Toast";

export const AI_CONFIG_SECTION_ID = "settings-ai-config";

const DEFAULT_MODELS = ["deepseek-chat", "deepseek-reasoner"];
const MODEL_CACHE_KEY = "floral-notepaper.ai-models.v1";

interface ModelCache {
  baseUrl: string;
  models: string[];
  fetchedAt: number;
}

const normalizeUrl = (url: string) => url.trim().replace(/\/+$/, "");

function loadModelCache(): ModelCache | null {
  try {
    const raw = localStorage.getItem(MODEL_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ModelCache;
    return Array.isArray(parsed.models) && typeof parsed.baseUrl === "string" ? parsed : null;
  } catch {
    return null;
  }
}

type TestState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "ok"; result: TestConnectionResult }
  | { status: "error"; message: string };

/** 设置页中的「AI 配置」：AI 优化与 AI 整理分类共用 */
export function AiConfigSection() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("deepseek-chat");
  const [baseUrl, setBaseUrl] = useState("https://api.deepseek.com");
  const [saving, setSaving] = useState(false);
  const [modelCache, setModelCache] = useState<ModelCache | null>(loadModelCache);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testState, setTestState] = useState<TestState>({ status: "idle" });
  const [switchingModel, setSwitchingModel] = useState<string | null>(null);

  // 拉取的模型列表只对拉取时的接口地址有效
  const fetchedModels =
    modelCache && normalizeUrl(modelCache.baseUrl) === normalizeUrl(baseUrl)
      ? modelCache.models
      : null;
  const modelOptions = fetchedModels ?? DEFAULT_MODELS;

  const probeInput = () => ({
    baseUrl: baseUrl.trim() || undefined,
    model: model.trim() || undefined,
    apiKey: apiKey.trim() || undefined,
  });

  const handleFetchModels = async () => {
    setFetchingModels(true);
    try {
      const models = await listModels(probeInput());
      const cache = { baseUrl: normalizeUrl(baseUrl), models, fetchedAt: Date.now() };
      localStorage.setItem(MODEL_CACHE_KEY, JSON.stringify(cache));
      setModelCache(cache);
      showToast(
        t("ai.config.modelsFetched", {
          defaultValue: "已获取 {{count}} 个可用模型",
          count: models.length,
        }),
        "info",
      );
    } catch (error) {
      showToast(getErrorMessage(error));
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTest = async () => {
    setTestState({ status: "running" });
    try {
      const result = await testConnection(probeInput());
      setTestState({ status: "ok", result });
    } catch (error) {
      setTestState({ status: "error", message: getErrorMessage(error) });
    }
  };

  // 表单变动后，旧的测试结果不再可信
  useEffect(() => {
    setTestState((prev) => (prev.status === "running" ? prev : { status: "idle" }));
  }, [apiKey, model, baseUrl]);

  useEffect(() => {
    const apply = (next: AiSettings) => {
      setSettings(next);
      setModel(next.model);
      setBaseUrl(next.baseUrl);
    };
    getAiSettings()
      .then(apply)
      .catch(() => {});
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<AiSettings>).detail;
      if (detail) setSettings(detail);
    };
    window.addEventListener(AI_SETTINGS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AI_SETTINGS_CHANGED_EVENT, onChanged);
  }, []);

  const dirty =
    apiKey.trim() !== "" ||
    (settings !== null && (model.trim() !== settings.model || baseUrl.trim() !== settings.baseUrl));

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await saveAiSettings({
        model,
        baseUrl,
        apiKey: apiKey.trim() ? apiKey.trim() : undefined,
      });
      setSettings(saved);
      setModel(saved.model);
      setBaseUrl(saved.baseUrl);
      setApiKey("");
      showToast(t("ai.config.saved", { defaultValue: "AI 配置已保存" }), "info");
    } catch (error) {
      showToast(getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  /** 点选模型：立即保存并生效（只改模型，不动其他未保存的表单项） */
  const handleSelectModel = async (option: string) => {
    if (option === settings?.model) {
      setModel(option);
      return;
    }
    setSwitchingModel(option);
    try {
      const saved = await saveAiSettings({ model: option });
      setSettings(saved);
      setModel(saved.model);
      showToast(
        t("ai.config.modelSwitched", {
          defaultValue: "已切换到 {{model}}",
          model: saved.model,
        }),
        "info",
      );
    } catch (error) {
      showToast(getErrorMessage(error));
    } finally {
      setSwitchingModel(null);
    }
  };

  const handleClearKey = async () => {
    try {
      const saved = await saveAiSettings({ apiKey: "" });
      setSettings(saved);
      setApiKey("");
      showToast(t("ai.config.keyCleared", { defaultValue: "已清除 API Key" }), "info");
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  };

  const inputCls =
    "min-w-0 w-full h-8 px-2.5 rounded-lg bg-paper-warm/70 border border-paper-deep/40 text-[11.5px] text-ink-soft placeholder:text-ink-ghost/60 focus:border-bamboo/40 outline-none";
  const secondaryBtnCls =
    "h-8 px-3 shrink-0 whitespace-nowrap rounded-lg border border-paper-deep/45 text-[11px] text-ink-soft hover:text-bamboo hover:border-bamboo/40 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-wait";

  return (
    <section id={AI_CONFIG_SECTION_ID} className="space-y-2.5 scroll-mt-4">
      <div className="flex items-center justify-between">
        <label className="block text-[11px] font-body text-ink-faint">
          {t("ai.config.title", { defaultValue: "AI 配置" })}
        </label>
        <span
          className={`text-[10.5px] ${settings?.hasApiKey ? "text-bamboo/80" : "text-amber-600/80"}`}
        >
          {settings?.hasApiKey
            ? t("ai.config.ready", { defaultValue: "已配置" })
            : t("ai.config.missing", { defaultValue: "未配置 API Key" })}
        </span>
      </div>

      <div className="space-y-1">
        <span className="block text-[10.5px] text-ink-ghost">DeepSeek API Key</span>
        <div className="flex gap-2">
          <input
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder={
              settings?.hasApiKey
                ? t("ai.config.keyKeep", { defaultValue: "已保存在系统凭据中，留空则不修改" })
                : "sk-..."
            }
            className={inputCls}
            autoComplete="off"
            spellCheck={false}
          />
          {settings?.hasApiKey && (
            <button
              type="button"
              onClick={() => void handleClearKey()}
              className="h-8 px-3 shrink-0 rounded-lg border border-paper-deep/45 text-[11px] text-ink-faint hover:text-red-400 hover:bg-danger-bg transition-colors cursor-pointer"
            >
              {t("ai.config.clearKey", { defaultValue: "清除" })}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-1">
        <span className="block text-[10.5px] text-ink-ghost">
          {t("ai.config.model", { defaultValue: "模型" })}
        </span>
        <div className="flex gap-2">
          <input
            value={model}
            placeholder={t("ai.config.modelPlaceholder", { defaultValue: "也可手动输入模型名" })}
            onChange={(event) => setModel(event.target.value)}
            className={inputCls}
            spellCheck={false}
          />
          <button
            type="button"
            onClick={() => void handleFetchModels()}
            disabled={fetchingModels}
            title={t("ai.config.fetchModelsHint", {
              defaultValue: "从接口获取当前 Key 可用的最新模型列表",
            })}
            className={secondaryBtnCls}
          >
            {fetchingModels
              ? t("ai.config.fetchingModels", { defaultValue: "拉取中…" })
              : t("ai.config.fetchModels", { defaultValue: "拉取模型" })}
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-0.5" role="radiogroup">
          {modelOptions.map((option) => {
            const active = option === (settings?.model ?? model.trim());
            return (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={switchingModel !== null}
                onClick={() => void handleSelectModel(option)}
                className={`h-7 px-2.5 rounded-full border text-[11px] font-mono transition-colors cursor-pointer disabled:cursor-wait ${
                  active
                    ? "border-bamboo/60 bg-bamboo/12 text-bamboo"
                    : "border-paper-deep/45 text-ink-soft hover:border-bamboo/40 hover:text-bamboo"
                }`}
              >
                {active && "✓ "}
                {switchingModel === option ? "…" : option}
              </button>
            );
          })}
        </div>
        <span className="block text-[10px] text-ink-ghost">
          {fetchedModels && modelCache
            ? t("ai.config.modelsInfo", {
                defaultValue: "已从接口获取 {{count}} 个可用模型（{{time}}），点击即可切换并生效",
                count: fetchedModels.length,
                time: new Date(modelCache.fetchedAt).toLocaleString(),
              })
            : t("ai.config.modelsDefault", {
                defaultValue: "点击即可切换模型；点「拉取模型」获取当前 Key 可用的最新列表",
              })}
        </span>
      </div>

      <div className="space-y-1">
        <span className="block text-[10.5px] text-ink-ghost">
          {t("ai.config.baseUrl", { defaultValue: "接口地址" })}
        </span>
        <input
          value={baseUrl}
          onChange={(event) => setBaseUrl(event.target.value)}
          className={inputCls}
          spellCheck={false}
        />
      </div>

      <div className="flex items-start justify-between gap-3">
        <p className="text-[10px] text-ink-ghost leading-relaxed">
          {t("ai.config.hint", {
            defaultValue:
              "AI 优化与 AI 整理分类共用此配置。Key 在 platform.deepseek.com 申请；deepseek-chat 速度快，deepseek-reasoner 更细致但较慢。",
          })}
        </p>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={() => void handleTest()}
            disabled={testState.status === "running"}
            className={secondaryBtnCls}
          >
            {testState.status === "running"
              ? t("ai.config.testing", { defaultValue: "测试中…" })
              : t("ai.config.test", { defaultValue: "测试连接" })}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!dirty || saving}
            className="h-8 px-4 shrink-0 rounded-lg text-[11px] text-cloud bg-bamboo hover:bg-bamboo-light transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {saving
              ? t("ai.config.saving", { defaultValue: "保存中…" })
              : t("common.save", { defaultValue: "保存" })}
          </button>
        </div>
      </div>

      {testState.status === "ok" && (
        <p className="text-[10.5px] text-bamboo leading-relaxed">
          {[
            t("ai.config.testOk", { defaultValue: "✓ 连接成功" }),
            testState.result.model,
            `${testState.result.latencyMs} ms`,
            testState.result.balance &&
              t("ai.config.balance", {
                defaultValue: "余额 {{balance}}",
                balance: testState.result.balance,
              }),
          ]
            .filter(Boolean)
            .join(" · ")}
          {dirty && (
            <span className="text-ink-ghost">
              {t("ai.config.testUnsaved", { defaultValue: "（当前修改尚未保存）" })}
            </span>
          )}
        </p>
      )}
      {testState.status === "error" && (
        <p className="text-[10.5px] text-red-400 leading-relaxed break-all">
          {t("ai.config.testFailed", { defaultValue: "✗ 连接失败：" })}
          {testState.message}
        </p>
      )}
    </section>
  );
}
