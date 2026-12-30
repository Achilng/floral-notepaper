//! AI 功能：一键优化笔记排版、AI 整理分类。统一调用 DeepSeek（OpenAI 兼容）
//! Chat Completions 接口。API Key 存放在系统凭据管理器（keyring），
//! 其余偏好（模型、接口地址、风格描述等）存放在配置目录下的 ai.json。

use crate::json_io::write_json_atomic;
use crate::services::notes::{default_store, AppError};
use keyring::{Entry, Error as KeyringError};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    fs,
    path::PathBuf,
    time::Duration,
};

const SERVICE_NAME: &str = "floral-notepaper";
const API_KEY_ACCOUNT: &str = "deepseek-api-key";
const DEFAULT_BASE_URL: &str = "https://api.deepseek.com";
const DEFAULT_MODEL: &str = "deepseek-chat";
const REQUEST_TIMEOUT_SECS: u64 = 300;

const SYSTEM_PROMPT: &str = r#"你是一名专业的 Markdown 笔记排版编辑。用户会给你一篇随手记录的笔记，你的任务是在【不丢失任何信息】的前提下，把它整理成结构清晰、排版美观的 Markdown。

必须遵守的规则：
1. 保留原文的全部信息：所有文字、数字、链接、账号、密码、命令、代码、路径、图片引用（如 ![](...)）都必须原样保留，不得删改、不得编造、不得省略。
2. 可以做的事：添加合适的标题层级、使用列表/有序列表/表格/引用/代码块整理内容、修正明显的错别字和标点、统一中英文之间的空格、合并或拆分段落、给命令和代码加上代码块及语言标注。
3. 代码块、行内代码、数学公式（$...$、$$...$$）内部的内容保持原样，不要修改。
4. 不要添加原文没有的总结、评论、前言或结尾客套话。
5. 只输出整理后的 Markdown 正文本身，不要用 ```markdown 代码围栏包裹整篇内容，不要输出任何解释。"#;

const TITLE_PROMPT: &str = r#"

此外还需要优化笔记标题。用户会同时提供原标题（可能为空）。输出格式必须严格如下：
第一行：「标题：」后接优化后的标题
第二行：空行
第三行起：整理后的 Markdown 正文

标题要求：简洁准确地概括笔记主题，一般不超过 20 个字；不含 Markdown 符号、引号、书名号和句末标点；若原标题已经准确恰当，可原样保留或只做轻微润色；原标题为空时根据正文内容拟定。"#;

const CLASSIFY_PROMPT: &str = r#"你是一名笔记整理助手，负责把用户的笔记归入合适的分类（文件夹）。

规则：
1. 优先使用「现有分类」；只有当现有分类都明显不合适时，才新建分类。
2. 新建的分类名要简短概括（2~8 个字），同类笔记共用一个分类，避免分类过细；新建分类总数尽量少。
3. 分类名不得包含 / \ : * ? " < > | 等字符。
4. 每篇笔记必须且只能归入一个分类，不要遗漏任何笔记。
5. 只输出 JSON，格式为：{"assignments":[{"id":"笔记id","category":"分类名"}]}，不要输出任何其他文字。"#;

const TITLE_PREFIXES: [&str; 4] = ["标题：", "标题:", "Title:", "title:"];
/// 每次请求最多发送的笔记数；笔记较多时分批
const CLASSIFY_BATCH: usize = 40;
/// 每篇笔记发送给 AI 的正文摘要长度（字符）
const CLASSIFY_EXCERPT_CHARS: usize = 300;

// ───────────────────────────── 设置 ─────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettings {
    #[serde(default = "default_base_url")]
    pub base_url: String,
    #[serde(default = "default_model")]
    pub model: String,
    /// 用户描述的优化风格
    #[serde(default)]
    pub style_prompt: String,
    /// 是否同时优化笔记标题
    #[serde(default = "default_true")]
    pub optimize_title: bool,
    /// 仅用于返回给前端：是否已配置 API Key（Key 本身永不回传）
    #[serde(default, skip_deserializing)]
    pub has_api_key: bool,
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            base_url: default_base_url(),
            model: default_model(),
            style_prompt: String::new(),
            optimize_title: true,
            has_api_key: false,
        }
    }
}

fn default_true() -> bool {
    true
}

fn default_base_url() -> String {
    DEFAULT_BASE_URL.to_string()
}

fn default_model() -> String {
    DEFAULT_MODEL.to_string()
}

fn ai_error(code: &str, message: impl Into<String>) -> AppError {
    AppError {
        code: code.into(),
        message: message.into(),
        details: BTreeMap::new(),
    }
}

fn settings_path() -> Result<PathBuf, AppError> {
    Ok(default_store()?.config_dir().join("ai.json"))
}

fn key_entry() -> Result<Entry, AppError> {
    Entry::new(SERVICE_NAME, API_KEY_ACCOUNT).map_err(|e| {
        ai_error(
            "secureStoreUnavailable",
            format!("无法访问系统凭据管理器：{e}"),
        )
    })
}

fn read_api_key() -> Result<Option<String>, AppError> {
    match key_entry()?.get_password() {
        Ok(key) => {
            let key = key.trim().to_string();
            Ok(if key.is_empty() { None } else { Some(key) })
        }
        Err(KeyringError::NoEntry) => Ok(None),
        Err(e) => Err(ai_error(
            "secureStoreUnavailable",
            format!("读取 API Key 失败：{e}"),
        )),
    }
}

fn load_settings() -> Result<AiSettings, AppError> {
    let path = settings_path()?;
    let mut settings = if path.exists() {
        serde_json::from_str::<AiSettings>(&fs::read_to_string(&path)?).unwrap_or_default()
    } else {
        AiSettings::default()
    };
    if settings.base_url.trim().is_empty() {
        settings.base_url = default_base_url();
    }
    if settings.model.trim().is_empty() {
        settings.model = default_model();
    }
    settings.has_api_key = read_api_key()?.is_some();
    Ok(settings)
}

/// 局部更新：未提供的字段保持不变。设置页与「AI 优化」面板各自只提交自己的字段
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsInput {
    #[serde(default)]
    pub base_url: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub style_prompt: Option<String>,
    #[serde(default)]
    pub optimize_title: Option<bool>,
    /// None = 不修改；Some("") = 清除；Some(key) = 设置新 Key
    #[serde(default)]
    pub api_key: Option<String>,
}

#[tauri::command]
pub fn ai_settings_get() -> Result<AiSettings, AppError> {
    load_settings()
}

#[tauri::command]
pub fn ai_settings_save(input: AiSettingsInput) -> Result<AiSettings, AppError> {
    if let Some(key) = input.api_key.as_deref() {
        let key = key.trim();
        if key.is_empty() {
            match key_entry()?.delete_credential() {
                Ok(()) | Err(KeyringError::NoEntry) => {}
                Err(e) => {
                    return Err(ai_error(
                        "secureStoreUnavailable",
                        format!("清除 API Key 失败：{e}"),
                    ))
                }
            }
        } else {
            key_entry()?.set_password(key).map_err(|e| {
                ai_error("secureStoreUnavailable", format!("保存 API Key 失败：{e}"))
            })?;
        }
    }

    let mut settings = load_settings()?;
    if let Some(base_url) = input.base_url {
        let base_url = base_url.trim().trim_end_matches('/');
        settings.base_url = if base_url.is_empty() {
            default_base_url()
        } else {
            base_url.to_string()
        };
    }
    if let Some(model) = input.model {
        let model = model.trim();
        settings.model = if model.is_empty() {
            default_model()
        } else {
            model.to_string()
        };
    }
    if let Some(style) = input.style_prompt {
        settings.style_prompt = style;
    }
    if let Some(optimize_title) = input.optimize_title {
        settings.optimize_title = optimize_title;
    }
    write_json_atomic(&settings_path()?, &settings)?;
    load_settings()
}

// ───────────────────────────── 通用调用 ─────────────────────────────

#[derive(Serialize)]
struct ChatMessage<'a> {
    role: &'a str,
    content: &'a str,
}

#[derive(Serialize)]
struct ResponseFormat {
    #[serde(rename = "type")]
    kind: &'static str,
}

#[derive(Serialize)]
struct ChatRequest<'a> {
    model: &'a str,
    messages: Vec<ChatMessage<'a>>,
    temperature: f32,
    stream: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    response_format: Option<ResponseFormat>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<u32>,
}

#[derive(Deserialize)]
struct ChatResponse {
    choices: Vec<ChatChoice>,
}

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatResponseMessage,
    #[serde(default)]
    finish_reason: Option<String>,
}

#[derive(Deserialize)]
struct ChatResponseMessage {
    #[serde(default)]
    content: Option<String>,
}

fn require_api_key() -> Result<String, AppError> {
    read_api_key()?.ok_or_else(|| {
        ai_error(
            "aiNoApiKey",
            "尚未配置 DeepSeek API Key，请在「设置 → AI 配置」中填写",
        )
    })
}

fn endpoint(base_url: &str, path: &str) -> String {
    format!("{}/{}", base_url.trim().trim_end_matches('/'), path)
}

/// 把非 2xx 响应转换成易读的错误
fn http_error(status: u16, text: &str) -> AppError {
    let detail = serde_json::from_str::<serde_json::Value>(text)
        .ok()
        .and_then(|v| v["error"]["message"].as_str().map(str::to_string))
        .unwrap_or_else(|| text.chars().take(300).collect());
    let hint = match status {
        401 => "API Key 无效",
        402 => "账户余额不足",
        404 => "接口地址或模型不存在",
        429 => "请求过于频繁",
        _ => "请求失败",
    };
    ai_error("aiHttp", format!("{hint}（HTTP {status}）：{detail}"))
}

/// 发送请求，成功时返回响应文本，失败时返回统一的错误
async fn send_request(
    builder: impl FnOnce(&reqwest::Client) -> reqwest::RequestBuilder,
    timeout_secs: u64,
) -> Result<String, AppError> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| ai_error("aiNetwork", format!("创建网络客户端失败：{e}")))?;
    let response = builder(&client).send().await.map_err(|e| {
        if e.is_timeout() {
            ai_error("aiTimeout", "请求超时，请检查网络或稍后重试")
        } else {
            ai_error("aiNetwork", format!("无法连接接口地址：{e}"))
        }
    })?;
    let status = response.status();
    let text = response
        .text()
        .await
        .map_err(|e| ai_error("aiNetwork", format!("读取响应失败：{e}")))?;
    if !status.is_success() {
        return Err(http_error(status.as_u16(), &text));
    }
    Ok(text)
}

async fn post_chat(
    base_url: &str,
    api_key: &str,
    body: &ChatRequest<'_>,
    timeout_secs: u64,
) -> Result<String, AppError> {
    let url = endpoint(base_url, "chat/completions");
    let payload = serde_json::to_vec(body)?;
    send_request(
        |client| {
            client
                .post(&url)
                .bearer_auth(api_key)
                .header("Content-Type", "application/json")
                .body(payload)
        },
        timeout_secs,
    )
    .await
}

/// 发送一次对话请求并返回模型输出文本
async fn chat(
    settings: &AiSettings,
    api_key: &str,
    system: &str,
    user: &str,
    json_mode: bool,
) -> Result<String, AppError> {
    // deepseek-reasoner 不支持 response_format，仅对其他模型开启 JSON 模式
    let response_format =
        (json_mode && !settings.model.contains("reasoner")).then_some(ResponseFormat {
            kind: "json_object",
        });
    let body = ChatRequest {
        model: &settings.model,
        messages: vec![
            ChatMessage {
                role: "system",
                content: system,
            },
            ChatMessage {
                role: "user",
                content: user,
            },
        ],
        temperature: if json_mode { 0.1 } else { 0.3 },
        stream: false,
        response_format,
        max_tokens: None,
    };

    let text = post_chat(&settings.base_url, api_key, &body, REQUEST_TIMEOUT_SECS).await?;
    let parsed: ChatResponse = serde_json::from_str(&text)
        .map_err(|e| ai_error("aiBadResponse", format!("无法解析 DeepSeek 响应：{e}")))?;
    let choice = parsed
        .choices
        .into_iter()
        .next()
        .ok_or_else(|| ai_error("aiBadResponse", "DeepSeek 没有返回内容"))?;
    if choice.finish_reason.as_deref() == Some("length") {
        return Err(ai_error(
            "aiTruncated",
            "内容太长，AI 输出被截断，已放弃本次操作以免丢失内容",
        ));
    }
    Ok(choice.message.content.unwrap_or_default())
}

// ─────────────────────────── 测试连接 / 拉取模型 ───────────────────────────

const PROBE_TIMEOUT_SECS: u64 = 30;

/// 设置页可传入尚未保存的表单值；为空时回退到已保存的配置
struct ProbeTarget {
    base_url: String,
    model: String,
    api_key: String,
}

fn resolve_probe(
    base_url: Option<String>,
    model: Option<String>,
    api_key: Option<String>,
) -> Result<ProbeTarget, AppError> {
    let saved = load_settings()?;
    let pick = |draft: Option<String>, fallback: String| {
        draft
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or(fallback)
    };
    let api_key = match api_key
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
    {
        Some(key) => key,
        None => require_api_key()?,
    };
    Ok(ProbeTarget {
        base_url: pick(base_url, saved.base_url),
        model: pick(model, saved.model),
        api_key,
    })
}

/// 解析 OpenAI 兼容的 /models 响应：{"data":[{"id":"..."}]}
fn parse_model_list(text: &str) -> Result<Vec<String>, AppError> {
    let value: serde_json::Value = serde_json::from_str(text)
        .map_err(|e| ai_error("aiBadResponse", format!("无法解析模型列表：{e}")))?;
    let mut models: Vec<String> = value["data"]
        .as_array()
        .ok_or_else(|| ai_error("aiBadResponse", "模型列表格式不正确"))?
        .iter()
        .filter_map(|m| m["id"].as_str())
        .map(|id| id.trim().to_string())
        .filter(|id| !id.is_empty())
        .collect();
    models.sort();
    models.dedup();
    Ok(models)
}

/// 解析 DeepSeek /user/balance 响应，返回如「¥110.00」
fn parse_balance(text: &str) -> Option<String> {
    let value: serde_json::Value = serde_json::from_str(text).ok()?;
    let info = value["balance_infos"].as_array()?.first()?;
    let amount = info["total_balance"].as_str()?;
    let currency = info["currency"].as_str().unwrap_or("");
    Some(match currency {
        "CNY" => format!("¥{amount}"),
        "USD" => format!("${amount}"),
        other => format!("{amount} {other}").trim().to_string(),
    })
}

#[tauri::command]
pub async fn ai_list_models(
    base_url: Option<String>,
    api_key: Option<String>,
) -> Result<Vec<String>, AppError> {
    let target = resolve_probe(base_url, None, api_key)?;
    let url = endpoint(&target.base_url, "models");
    let text = send_request(
        |client| client.get(&url).bearer_auth(&target.api_key),
        PROBE_TIMEOUT_SECS,
    )
    .await?;
    let models = parse_model_list(&text)?;
    if models.is_empty() {
        return Err(ai_error("aiBadResponse", "接口没有返回任何可用模型"));
    }
    Ok(models)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestConnectionResult {
    pub model: String,
    pub latency_ms: u64,
    pub balance: Option<String>,
}

#[tauri::command]
pub async fn ai_test_connection(
    base_url: Option<String>,
    model: Option<String>,
    api_key: Option<String>,
) -> Result<TestConnectionResult, AppError> {
    let target = resolve_probe(base_url, model, api_key)?;
    let body = ChatRequest {
        model: &target.model,
        messages: vec![ChatMessage {
            role: "user",
            content: "ping",
        }],
        temperature: 0.0,
        stream: false,
        response_format: None,
        max_tokens: Some(1),
    };
    let started = std::time::Instant::now();
    let text = post_chat(&target.base_url, &target.api_key, &body, PROBE_TIMEOUT_SECS).await?;
    let latency_ms = started.elapsed().as_millis() as u64;
    serde_json::from_str::<ChatResponse>(&text).map_err(|e| {
        ai_error(
            "aiBadResponse",
            format!("接口返回的不是有效的对话响应：{e}"),
        )
    })?;

    // 余额查询是 DeepSeek 专有接口，失败不影响测试结果
    let balance = if target.base_url.contains("deepseek.com") {
        let url = endpoint(&target.base_url, "user/balance");
        send_request(
            |client| client.get(&url).bearer_auth(&target.api_key),
            PROBE_TIMEOUT_SECS,
        )
        .await
        .ok()
        .and_then(|t| parse_balance(&t))
    } else {
        None
    };

    Ok(TestConnectionResult {
        model: target.model,
        latency_ms,
        balance,
    })
}

// ───────────────────────────── 一键优化 ─────────────────────────────

/// 模型偶尔仍会用 ```markdown 围栏包裹整篇输出，这里剥掉最外层围栏
fn strip_outer_fence(text: &str) -> String {
    let trimmed = text.trim();
    let lines: Vec<&str> = trimmed.lines().collect();
    if lines.len() >= 2 {
        let first = lines[0].trim();
        let last = lines[lines.len() - 1].trim();
        let lang = first.trim_start_matches('`').trim().to_ascii_lowercase();
        if first.starts_with("```") && last == "```" && matches!(lang.as_str(), "markdown" | "md") {
            // 只有当内部围栏成对时才剥离，避免误伤正文中的代码块
            let inner = &lines[1..lines.len() - 1];
            let inner_fences = inner
                .iter()
                .filter(|l| l.trim_start().starts_with("```"))
                .count();
            if inner_fences % 2 == 0 {
                return inner.join("\n");
            }
        }
    }
    trimmed.to_string()
}

/// 从「标题：xxx\n\n正文」格式中拆出标题；首行不是标题行时返回 None
fn split_title(text: &str) -> (Option<String>, String) {
    let trimmed = text.trim_start();
    let (first, rest) = match trimmed.split_once('\n') {
        Some((first, rest)) => (first, rest),
        None => (trimmed, ""),
    };
    // 容忍模型给标题行加上 #、** 等装饰
    let cleaned = first
        .trim()
        .trim_start_matches('#')
        .trim()
        .trim_matches('*')
        .trim();
    for prefix in TITLE_PREFIXES {
        if let Some(title) = cleaned.strip_prefix(prefix) {
            let title = title
                .trim()
                .trim_matches(|c| matches!(c, '*' | '"' | '“' | '”' | '《' | '》' | '「' | '」'))
                .trim()
                .to_string();
            let title = if title.is_empty() { None } else { Some(title) };
            return (title, rest.trim_start_matches(['\r', '\n']).to_string());
        }
    }
    (None, text.to_string())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OptimizeResult {
    /// None 表示未优化标题（关闭了该选项或模型没给出标题）
    pub title: Option<String>,
    pub content: String,
}

#[tauri::command]
pub async fn ai_optimize_note(
    content: String,
    title: Option<String>,
    style_prompt: Option<String>,
) -> Result<OptimizeResult, AppError> {
    if content.trim().is_empty() {
        return Err(ai_error("aiEmptyContent", "笔记内容为空，无需优化"));
    }
    let settings = load_settings()?;
    let api_key = require_api_key()?;

    let style = style_prompt
        .unwrap_or_else(|| settings.style_prompt.clone())
        .trim()
        .to_string();
    // 调用方传了 title（普通笔记）且设置里开启时才优化标题；外部文件不传 title
    let with_title = settings.optimize_title && title.is_some();
    let mut system = SYSTEM_PROMPT.to_string();
    if with_title {
        system.push_str(TITLE_PROMPT);
    }
    if !style.is_empty() {
        system.push_str(&format!(
            "\n\n用户对排版风格的额外要求（在不违反上述规则的前提下尽量满足）：\n{style}"
        ));
    }
    let user = if with_title {
        format!(
            "原标题：{}\n\n请整理下面这篇笔记：\n\n{content}",
            title.as_deref().unwrap_or_default().trim()
        )
    } else {
        format!("请整理下面这篇笔记：\n\n{content}")
    };

    let raw = strip_outer_fence(&chat(&settings, &api_key, &system, &user, false).await?);
    let (new_title, body) = if with_title {
        split_title(&raw)
    } else {
        (None, raw)
    };
    let body = strip_outer_fence(&body);
    if body.trim().is_empty() {
        return Err(ai_error("aiBadResponse", "DeepSeek 返回了空内容"));
    }
    // 排版只应增删少量符号；正文骤减通常意味着模型拒答或删了内容，宁可放弃也不覆盖原文
    let original_len = content.trim().chars().count();
    let new_len = body.trim().chars().count();
    if original_len >= 200 && new_len * 2 < original_len {
        return Err(ai_error(
            "aiContentShrunk",
            format!(
                "AI 返回的内容明显变短（{original_len} 字 → {new_len} 字），疑似丢失信息或拒绝处理，已放弃本次优化"
            ),
        ));
    }
    Ok(OptimizeResult {
        title: new_title,
        content: body,
    })
}

// ───────────────────────────── AI 整理分类 ─────────────────────────────

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClassifySuggestion {
    pub note_id: String,
    pub title: String,
    /// 当前分类，空字符串表示未分类
    pub from: String,
    pub to: String,
    /// 目标分类当前是否不存在（需要新建）
    pub is_new_category: bool,
}

#[derive(Deserialize)]
struct ClassifyReply {
    #[serde(default)]
    assignments: Vec<ClassifyAssignment>,
}

#[derive(Deserialize)]
struct ClassifyAssignment {
    id: String,
    category: String,
}

/// 去掉文件系统和应用不允许的字符，限制长度
fn sanitize_category(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| {
            !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') && !c.is_control()
        })
        .collect();
    let cleaned = cleaned.replace("..", "");
    cleaned
        .trim()
        .trim_matches('.')
        .trim()
        .chars()
        .take(16)
        .collect()
}

/// 从模型输出中取出 JSON 对象（兼容被 ``` 包裹或前后带文字的情况）
fn extract_json_object(text: &str) -> Option<&str> {
    let start = text.find('{')?;
    let end = text.rfind('}')?;
    (end > start).then(|| &text[start..=end])
}

fn excerpt(content: &str, max_chars: usize) -> String {
    content
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(max_chars)
        .collect()
}

#[tauri::command]
pub async fn ai_classify_notes(
    only_uncategorized: bool,
) -> Result<Vec<ClassifySuggestion>, AppError> {
    let settings = load_settings()?;
    let api_key = require_api_key()?;
    let store = default_store()?;

    let notes = store.list_notes()?;
    let mut known_categories: Vec<String> = store.list_categories()?;
    let existing: HashSet<String> = known_categories.iter().cloned().collect();

    struct Item {
        id: String,
        title: String,
        category: String,
        excerpt: String,
    }
    let mut items = Vec::new();
    for meta in notes {
        if only_uncategorized && !meta.category.is_empty() {
            continue;
        }
        let content = store
            .read_note(&meta.id)
            .map(|n| n.content)
            .unwrap_or_else(|_| meta.preview.clone());
        items.push(Item {
            id: meta.id,
            title: meta.title,
            category: meta.category,
            excerpt: excerpt(&content, CLASSIFY_EXCERPT_CHARS),
        });
    }
    if items.is_empty() {
        return Ok(Vec::new());
    }

    let mut suggestions = Vec::new();
    for batch in items.chunks(CLASSIFY_BATCH) {
        let notes_json: Vec<serde_json::Value> = batch
            .iter()
            .map(|item| {
                serde_json::json!({
                    "id": item.id,
                    "title": item.title,
                    "currentCategory": item.category,
                    "excerpt": item.excerpt,
                })
            })
            .collect();
        let user = format!(
            "现有分类：{}\n\n待分类的笔记（JSON）：\n{}",
            serde_json::to_string(&known_categories)?,
            serde_json::to_string_pretty(&notes_json)?
        );
        let raw = chat(&settings, &api_key, CLASSIFY_PROMPT, &user, true).await?;
        let json = extract_json_object(&raw)
            .ok_or_else(|| ai_error("aiBadResponse", "AI 返回的分类结果格式不正确"))?;
        let reply: ClassifyReply = serde_json::from_str(json)
            .map_err(|e| ai_error("aiBadResponse", format!("无法解析 AI 分类结果：{e}")))?;

        for assignment in reply.assignments {
            let Some(item) = batch.iter().find(|item| item.id == assignment.id) else {
                continue; // 忽略模型编造的 id
            };
            let to = sanitize_category(&assignment.category);
            if to.is_empty() || to == item.category {
                continue;
            }
            if suggestions
                .iter()
                .any(|s: &ClassifySuggestion| s.note_id == item.id)
            {
                continue;
            }
            if !known_categories.contains(&to) {
                // 新分类加入已知列表，后续批次可复用
                known_categories.push(to.clone());
            }
            suggestions.push(ClassifySuggestion {
                note_id: item.id.clone(),
                title: item.title.clone(),
                from: item.category.clone(),
                is_new_category: !existing.contains(&to),
                to,
            });
        }
    }
    Ok(suggestions)
}

#[cfg(test)]
mod tests {
    use super::{
        extract_json_object, http_error, parse_balance, parse_model_list, sanitize_category,
        split_title, strip_outer_fence,
    };

    #[test]
    fn parses_model_list_sorted_and_deduped() {
        let text = r#"{"object":"list","data":[{"id":"deepseek-reasoner","object":"model"},{"id":"deepseek-chat"},{"id":"deepseek-chat"},{"id":""}]}"#;
        assert_eq!(
            parse_model_list(text).unwrap(),
            vec!["deepseek-chat".to_string(), "deepseek-reasoner".to_string()]
        );
        assert!(parse_model_list(r#"{"error":"x"}"#).is_err());
    }

    #[test]
    fn parses_balance() {
        let text = r#"{"is_available":true,"balance_infos":[{"currency":"CNY","total_balance":"110.00","granted_balance":"10.00","topped_up_balance":"100.00"}]}"#;
        assert_eq!(parse_balance(text).as_deref(), Some("¥110.00"));
        assert_eq!(parse_balance(r#"{"balance_infos":[]}"#), None);
    }

    #[test]
    fn http_error_prefers_api_message() {
        let err = http_error(401, r#"{"error":{"message":"Authentication Fails"}}"#);
        assert!(err.message.contains("API Key 无效"));
        assert!(err.message.contains("Authentication Fails"));
    }

    #[test]
    fn splits_title_line() {
        let (t, b) = split_title("标题：服务器信息\n\n# A\n\nb");
        assert_eq!(t.as_deref(), Some("服务器信息"));
        assert_eq!(b, "# A\n\nb");
    }

    #[test]
    fn splits_decorated_title_line() {
        let (t, b) = split_title("**标题: 《部署笔记》**\n正文");
        assert_eq!(t.as_deref(), Some("部署笔记"));
        assert_eq!(b, "正文");
    }

    #[test]
    fn no_title_line_keeps_body() {
        let (t, b) = split_title("# 标题党\n\n内容");
        assert_eq!(t, None);
        assert_eq!(b, "# 标题党\n\n内容");
    }

    #[test]
    fn strips_markdown_fence() {
        assert_eq!(strip_outer_fence("```markdown\n# A\n\nb\n```"), "# A\n\nb");
    }

    #[test]
    fn keeps_inner_code_blocks() {
        let text = "```bash\nls\n```\n\ntext\n\n```bash\npwd\n```";
        assert_eq!(strip_outer_fence(text), text);
    }

    #[test]
    fn plain_text_untouched() {
        assert_eq!(strip_outer_fence("  # Title\n"), "# Title");
    }

    #[test]
    fn sanitizes_category_names() {
        assert_eq!(sanitize_category(" 服务器/运维 "), "服务器运维");
        assert_eq!(sanitize_category("a:b*c?"), "abc");
        assert_eq!(sanitize_category("../x"), "x");
        assert_eq!(sanitize_category("   "), "");
    }

    #[test]
    fn extracts_json_from_fenced_reply() {
        let raw = "```json\n{\"assignments\":[]}\n```";
        assert_eq!(extract_json_object(raw), Some("{\"assignments\":[]}"));
        assert_eq!(extract_json_object("no json"), None);
    }
}
