# GetKey · 多订阅 AI 聚合反代与统一 API 网关

GetKey 是一款面向 **Vercel Serverless** 与本地私有化部署设计的轻量级 AI 订阅聚合反代网关与 API Key 治理平台（对标 New-API / Sub2API / CLIProxyAPI 架构理念，纯 TypeScript 零原生 C++ 依赖实现）。

它原生内置 **12 大国内主流 AI 订阅**（重点适配 **腾讯 WorkBuddy 国内版 / 全国教师教育公益版 2000积分/月 + 混元免费**、DeepSeek、Kimi / Kimi Code、智谱清言 GLM Coding、阿里通义千问 / Qwen CLI、字节豆包 / Trae、MiniMax 海螺、百度文心、讯飞星火、阶跃跃问、硅基流动、腾讯元宝/百川）与 **10 大海外主流 AI 订阅**（Google Gemini Advanced/CLI、ChatGPT Plus/Pro/Codex、Claude Pro/Max、GitHub Copilot、Cursor / Windsurf、SuperGrok、Perplexity Pro、Mistral / Codestral、Poe、CodeBuddy 国际版），并支持零代码接入任意自定义 AI 订阅平台，统一转化为标准 API Key (`sk-gk-...`) 供 **Claude Code、Codex CLI、Cursor、Cline、Cherry Studio、Dify、LangChain** 等 Agent 无缝调用。

### 内置 22 大国内外主流订阅矩阵

| 区域分类 | 内置订阅渠道 ID 与名称 | 代表订阅模型与特色 |
| :--- | :--- | :--- |
| **国内主流订阅 (12)** | `workbuddy` **腾讯 WorkBuddy (国内/教育公益版)**<br>`deepseek` DeepSeek 深度求索 · `kimi` Kimi 月之暗面<br>`glm` 智谱清言 / GLM Coding · `qwen` 通义千问 / Qwen Code<br>`doubao` 字节豆包 / Trae CN · `minimax` MiniMax 海螺 AI<br>`ernie` 百度文心 · `spark` 讯飞星火 · `stepfun` 阶跃跃问<br>`yi` 硅基流动 / 零一万物 · `baichuan` 腾讯元宝 / 百川智能 | 支持教师教育公益版（2000积分/月 + `hunyuan-turbos-latest` / `hunyuan-t1-latest` 免费兜底 + `deepseek-v3.1` / `glm-5` / `kimi-k2.5`）、本地 `.workbuddy` / `.qwen` 凭证一键提取、Web 会话与 Coding 包月套餐聚合 |
| **海外主流订阅 (10)** | `gemini` Google Gemini · `chatgpt` ChatGPT / Codex CLI<br>`claude` Claude Pro / Max · `copilot` GitHub Copilot<br>`cursor` Cursor / Windsurf · `grok` xAI SuperGrok<br>`perplexity` Perplexity Pro · `mistral` Mistral / Codestral<br>`poe` Poe Subscription · `codebuddy_global` CodeBuddy 国际版 | 支持 Google / OpenAI OAuth PKCE 授权与自动续期、`~/.gemini` / `~/.codex` / `~/.claude` 本地 CLI 凭证提取、GitHub `ghu_` Copilot 令牌自动换签 |

---

## 核心特性

1. **多订阅渠道一键接入**
   - **OAuth 2.0 / PKCE 授权绑定**：内置官方授权链接生成与回调 URL / Code 自动换取 `access_token`、`refresh_token`，支持过期自动续期。
   - **DevTools cURL / Cookie / JSON 智能解析**：直接粘贴浏览器抓包 `curl`、`Cookie`、`~/.gemini/oauth_creds.json`、`~/.codex/auth.json` 或 WorkBuddy 会话 JSON，自动识别平台并提取凭证。
   - **零配置沙箱模式 (`mock://`)**：内置一键初始化演示订阅池（Gemini + WorkBuddy + ChatGPT）与测试令牌，部署后 10 秒即可跑通全链路流式验证。
2. **四大主流 Agent 协议原生互转**
   - `POST /v1/chat/completions` — 标准 OpenAI Chat Completions 协议（JSON & SSE 流式）
   - `POST /v1/messages` — 原生 Anthropic Messages 协议（让 **Claude Code** 直接调用 Gemini / WorkBuddy / GPT 模型）
   - `POST /v1/responses` — 原生 OpenAI Responses 协议（适配 **OpenAI Codex CLI** 与 Agents SDK）
   - `POST /v1beta/models/{model}:generateContent` & `:streamGenerateContent` — 原生 Google Gemini SDK 协议
   - `GET /v1/models` — 聚合模型发现列表（自动合并自定义模型别名）
3. **精细化 API Key 治理与高可用负载均衡**
   - 支持设置过期时间、Token 总额度限制、滑动窗口 RPM 限流、IP 白名单、渠道/模型白名单、单账号固定绑定。
   - 支持 **Key 级与全局模型别名映射**（例如将客户端写死的 `claude-3-7-sonnet-20250219` 或 `gpt-4o` 透明路由到 `workbuddy-claude-3.7-sonnet` 或 `gemini-2.5-pro`）。
   - 四种负载均衡策略：加权轮询 (`weighted_rr`)、最少调用 (`least_used`)、优先级调度 (`priority`)、主备故障转移 (`failover`)，支持上游异常自动重试与 429 冷却隔离。
4. **可插拔中间件与零代码新渠道扩展**
   - 内置全局 System Prompt 注入、官方客户端指纹伪装、敏感私钥安全护栏、Webhook 异常告警四大插件。
   - 支持在控制台动态注册**自定义订阅渠道**（配置 Base URL、Bearer/Cookie/自定义 Header 鉴权与请求模板），无需修改一行代码即可接入未来新出的 AI 订阅产品。

---

## 系统架构

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Agent 客户端: Claude Code / Codex CLI / Cursor / Cline / OpenAI SDK     │
└───────────────┬─────────────────┬──────────────────┬────────────────────┘
                │ /v1/chat/...    │ /v1/messages     │ /v1/responses & /v1beta
                ▼                 ▼                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     GetKey 多协议统一接入层 (Next.js 15)                  │
│   Auth 鉴权 & RPM 限流 -> 模型别名解析 -> 请求前插件链 -> 负载均衡与故障转移  │
└───────────────┬─────────────────┬──────────────────┬────────────────────┘
                ▼                 ▼                  ▼
     ┌──────────────────┐ ┌──────────────┐ ┌─────────────────────┐
     │ Gemini 订阅适配器 │ │ WorkBuddy 池 │ │ ChatGPT/Codex/自定义 │
     └──────────────────┘ └──────────────┘ └─────────────────────┘
```

---

## 快速开始

### 1. 本地运行

```bash
cd getkey
npm install
npm run dev
# 浏览器访问 http://localhost:3000
# 默认控制台管理员密码: admin123
```

生产构建验证：

```bash
npm run build
npm run start -- -p 3456
```

### 2. 部署到 Vercel

1. 将仓库推送至 GitHub / GitLab，在 Vercel 点击 **Add New Project** 导入仓库。
2. 若仓库包含多个子目录，将 **Root Directory** 设置为 `getkey`（框架自动识别为 Next.js）。
3. 在 **Environment Variables** 中配置以下环境变量：

| 环境变量名 | 必填 | 说明 |
| :--- | :---: | :--- |
| `ADMIN_PASSWORD` | 推荐 | 管理控制台登录密码（不配置时默认为 `admin123`） |
| `ENCRYPTION_SECRET` | 推荐 | 32 位以上随机字符串，用于 AES-256-GCM 订阅凭证加密与会话 HMAC 签名 |
| `TURSO_DATABASE_URL` | 推荐 | Turso Edge SQLite (libSQL) 数据库地址（支持 `libsql://...` 或 `https://...`，纯 HTTP Pipeline 零原生依赖永久持久化） |
| `TURSO_AUTH_TOKEN` | 推荐 | Turso 数据库访问令牌（与 `TURSO_DATABASE_URL` 配对启用，优先级最高） |
| `KV_REST_API_URL` | 可选 | Vercel KV 或 Upstash Redis REST URL（备选跨 Serverless 实例永久持久化） |
| `KV_REST_API_TOKEN` | 可选 | Vercel KV 或 Upstash Redis REST Token（亦兼容 `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`） |
| `INITIAL_STORE_JSON` | 可选 | 无数据库场景下可将控制台导出的备份 JSON 粘贴至此作为冷启动初始配置 |

4. 点击 **Deploy** 完成部署。`vercel.json` 已预置 `/v1/**/*` 与 `/v1beta/**/*` 的 `maxDuration: 60` 秒流式超时与全局 CORS 跨域头。

---

## 订阅账号绑定指南

登录控制台 `/dashboard` -> **订阅账号池** -> 点击 **登录 / 绑定订阅账号**：

- **Google Gemini 订阅 (Gemini Advanced / Gemini CLI)**
  - *方式 A (OAuth 授权)*：点击生成 Google OAuth PKCE 登录链接，完成登录或从本地 `~/.gemini/oauth_creds.json` 复制 JSON / 回调 Code 粘贴，自动获取 `access_token` 与 `refresh_token`。
  - *方式 B (Cookie / API Key)*：粘贴 Web 端 `__Secure-1PSID` Cookie（配合自定义反代端）或 AI Studio API Key。
- **WorkBuddy / CodeBuddy 订阅**
  - 支持通过 OAuth 登录引导提取 Token，或打开浏览器 DevTools -> Network -> 右键聊天请求 **Copy as cURL (bash)**，粘贴至智能导入框即可自动提取 `Authorization`、`Cookie` 与专属网关地址。
- **ChatGPT Plus / Pro / Codex 订阅**
  - 支持 OpenAI Codex OAuth PKCE 授权回调、本地 `~/.codex/auth.json` 导入，或访问 `https://chatgpt.com/api/auth/session` 复制返回的 JSON 自动提取 `accessToken`。

---

## 各大 AI Agent 接入配置示例

假设你的网关地址为 `https://your-getkey.vercel.app`，签发的令牌为 `sk-gk-xxxxxxxxxxxxxxxx`。

### 1. Claude Code (使用任意订阅驱动 Claude Code)

在签发 API Key 时，可在**模型别名映射**中将 `claude-sonnet-4-20250514` 或 `claude-3-7-sonnet-20250219` 映射到 `workbuddy-claude-3.7-sonnet` 或 `gemini-2.5-pro`，然后执行：

```bash
export ANTHROPIC_BASE_URL="https://your-getkey.vercel.app"
export ANTHROPIC_API_KEY="sk-gk-xxxxxxxxxxxxxxxx"
claude
```

或写入 `~/.claude/settings.json`：

```json
{
  "env": {
    "ANTHROPIC_BASE_URL": "https://your-getkey.vercel.app",
    "ANTHROPIC_API_KEY": "sk-gk-xxxxxxxxxxxxxxxx"
  }
}
```

### 2. Cursor / Cline / Roo Code / Cherry Studio

- **API Provider**: `OpenAI Compatible`
- **Base URL**: `https://your-getkey.vercel.app/v1`
- **API Key**: `sk-gk-xxxxxxxxxxxxxxxx`
- **Model ID**: `gemini-2.5-pro` / `workbuddy-claude-3.7-sonnet` / `gpt-4o`（或自定义别名）

### 3. OpenAI Codex CLI / Responses API

```bash
export OPENAI_BASE_URL="https://your-getkey.vercel.app/v1"
export OPENAI_API_KEY="sk-gk-xxxxxxxxxxxxxxxx"
codex --model codex-mini-latest
```

### 4. Python / TypeScript OpenAI SDK

```typescript
import OpenAI from 'openai';

const client = new OpenAI({
  baseURL: 'https://your-getkey.vercel.app/v1',
  apiKey: 'sk-gk-xxxxxxxxxxxxxxxx',
});

const stream = await client.chat.completions.create({
  model: 'workbuddy-claude-3.7-sonnet',
  messages: [{ role: 'user', content: '用 TypeScript 写一个并发限流器' }],
  stream: true,
});

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content || '');
}
```

---

## 插件与自定义渠道扩展指南

### 动态接入新订阅平台（零代码）
进入控制台 **扩展插件与系统设置 -> 自定义订阅渠道扩展器**，填写：
- **渠道 ID & 名称**：例如 `kimi-sub` / `Kimi 会员反代`
- **上游 Base URL & 对话路径**：例如 `https://api.example.com` + `/v1/chat/completions`
- **鉴权方式**：支持 `Bearer Token`、`Cookie` 或任意自定义请求头（如 `X-Session-Token`）
- **请求协议模板**：支持 `openai`、`anthropic`、`gemini` 三种标准报文模板
保存后即可在“订阅账号池”中直接绑定该平台的账号并参与负载均衡。

### 二次开发自定义代码级适配器
如需在源码中新增深度定制的订阅协议适配器，只需在 `src/lib/providers/` 下实现 `SubscriptionProviderAdapter` 接口（定义于 `src/types/index.ts`），并在 `src/lib/providers/index.ts` 注册即可自动同步到前端控制台与多协议网关。
