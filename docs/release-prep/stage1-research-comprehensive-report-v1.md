# 调研综合报告 v1（阶段1）

- 项目：`productflow-showcase`
- 日期：2026-03-05
- 编制：总外力（汇总 mini外力 / 小外力 / 外小力）
- 性质：关口A输入，未进入正式重构提交

## 1. 阶段结论

1. 当前系统可运行，但“对话链路稳定性 + 可恢复性 + 长会话体验”存在结构性缺陷。  
2. 关键风险集中在三类：
- 数据一致性风险（DB回退本地文件、缺少强约束）。
- 对话体验风险（无流式/无中断、重试易重复写入、长会话性能衰减）。
- 安全与可观测性风险（上传访问策略、鉴权防护、日志与埋点不足）。
3. 对照 15 个标杆产品后，已提炼可直接落地到本项目的交互原则与反模式清单，可进入阶段2方案冻结。

## 2. 当前系统架构（现状）

```mermaid
flowchart LR
  subgraph FE[前端 client/]
    A1[React 19 + Wouter]
    A2[TanStack Query]
    A3[tRPC Client]
    A4[Home / ProjectDetail / Settings]
  end

  subgraph BE[后端 server/]
    B1[Express]
    B2[tRPC Router]
    B3[Auth OAuth + LocalAuth]
    B4[Workflow Engine]
    B5[Storage]
    B6[DB Helpers]
  end

  subgraph DATA[数据层]
    D1[MySQL + Drizzle]
    D2[drizzle migrations]
    D3[local-db.json fallback]
  end

  subgraph EXT[外部]
    E1[OAuth Server]
    E2[OpenAI-compatible LLM]
    E3[Forge Storage API]
  end

  A3 -->|/api/trpc| B2
  B2 --> B4
  B2 --> B6
  B4 --> E2
  B3 --> E1
  B5 --> E3
  B6 --> D1
  B6 --> D3
```

## 3. 问题清单（P0/P1/P2）

### P0

| 问题 | 影响 | 关键证据 |
|---|---|---|
| DB异常自动回退本地文件，恢复后无回灌 | 数据分裂写入，生产一致性不可控 | `server/db.ts`, `server/local-db.ts` |
| 生产不强制数据库必填 | 容器环境可能误入本地文件模式 | `server/_core/env.ts` |
| 对话无流式、无中断、无超时控制 | 用户长等待、无止损能力 | `server/_core/llm.ts`, `client/src/pages/ProjectDetail.tsx` |
| 重试易重复写入用户消息 | 对话污染、后续语义退化 | `server/routers.ts` |
| IME输入未做组合态保护 | 中文输入存在回车误发风险 | `client/src/pages/ProjectDetail.tsx` |

### P1

| 问题 | 影响 | 关键证据 |
|---|---|---|
| 上传资产公开访问策略偏宽 | 资产泄露/XSS面扩大 | `server/_core/index.ts`, `server/storage.ts` |
| OAuth会话字段约束不一致 | 特定登录成功后鉴权失败 | `server/_core/oauth.ts`, `server/_core/sdk.ts` |
| 自然语言命令解析过激 | 普通输入可能触发步骤推进 | `client/src/pages/ProjectDetail.tsx` |
| 缺少“编辑重发”与“可恢复失败流程” | 调整成本高，失败恢复弱 | `client/src/pages/ProjectDetail.tsx` |
| 长会话全量渲染与全量拉取 | 读写性能随对话增长衰减 | `client/src/pages/ProjectDetail.tsx`, `server/db-helpers.ts` |
| 鉴权缺少限流/防爆破 | 认证面风险升高 | `server/_core/localAuth.ts` |

### P2

| 问题 | 影响 | 关键证据 |
|---|---|---|
| `ProjectDetail`/`routers`/`workflow-engine` 体量过大 | 变更风险与回归成本高 | `client/src/pages/ProjectDetail.tsx`, `server/routers.ts`, `server/workflow-engine.ts` |
| 同步文件I/O出现在请求链路 | 高并发下事件循环阻塞风险 | `server/local-db.ts`, `server/workflow-engine.ts` |
| 测试覆盖偏窄（以前端交互与E2E缺失） | 交互重构缺少防回归护栏 | `vitest.config.ts` |

## 4. 技术债清单

| 维度 | 债务 | 优先级 |
|---|---|---|
| 可维护性 | 单文件过重、边界模糊、耦合高 | P1 |
| 性能 | 轮询+全量拉取+全量渲染 | P0 |
| 可靠性 | 本地回退路径、缺少外键一致性 | P0 |
| 安全 | 上传访问策略、登录风控、错误脱敏不足 | P1 |
| 可测试性 | 核心链路缺少前端集成/E2E覆盖 | P1 |

## 5. 标杆研究（3类，每类≥5）

### 5.1 同类竞品（5）

| 产品 | 页面/流程 | 可借鉴 | 不可照搬 | 落地建议 |
|---|---|---|---|---|
| ChatGPT | Projects + Temporary Chat + 历史搜索 | 作用域清晰，历史检索快 | 功能入口层级较深 | 输入区增加“作用域条” |
| Claude | Artifacts + Projects | 对话与产物分栏 | 多面板复杂度高 | 新增“结果稿侧栏” |
| Gemini | 会话管理 + Gems + 文件分析 | 会话管理直观 | 生态依赖重 | 增加固定会话与模板助手 |
| Perplexity | Thread + Spaces + 引用 | 证据可追溯 | 默认信息密度偏高 | 来源默认折叠，研究模式展开 |
| Microsoft Copilot | 文件上传 + Copilot Pages | 对话到文档闭环 | 强绑定M365 | 增加“转为工作页” |

### 5.2 顶级AI产品（5）

| 产品 | 页面/流程 | 可借鉴 | 不可照搬 | 落地建议 |
|---|---|---|---|---|
| Cursor | Ask/Agent + Apply + Checkpoints | 先预演后应用，可回滚 | 工程语境偏重 | 加 `Ask/Do` 双模式 |
| GitHub Copilot | Slash Commands + Repo Instructions | 高频任务触发快 | 命令体系过大 | 仅保留小命令集 |
| Notion AI | 侧栏Agent + 来源选择 | 同屏协作不断流 | 源选择过多会压输入区 | 用来源chips渐进展开 |
| Figma AI | First Draft + 细化 | 先粗后细低摩擦 | 一次生成质量不稳 | 快速草稿后结构化微调 |
| Runway | 迭代式提示词 | 小步迭代稳定 | 计算成本高 | 支持“基于上一条继续” |

### 5.3 非AI交互标杆（5）

| 产品 | 页面/流程 | 可借鉴 | 不可照搬 | 落地建议 |
|---|---|---|---|---|
| Slack | Threads + Later + 键盘导航 | 主线与分支分离 | 高密度对新手不友好 | 增加“回复到线程/稍后处理” |
| Linear | Inbox + Peek + Filters | 快速预览+短操作链 | 重键盘范式不适合移动端 | 对话列表支持快速过滤预览 |
| Discord | Replies + Threads + Inbox | 高流速上下文管理 | 社区化噪音高 | 增加引用回复与未读汇总 |
| Trello | 过滤持久化 + 快捷键 | 过滤可见且稳定 | Kanban隐喻不应硬搬 | 对话过滤持久且一键清空 |
| Raycast | 全局热键 + 模糊检索 | 低启动成本 | 系统级热键Web受限 | 统一命令面板（Cmd/Ctrl+K） |

## 6. 体验评分矩阵（可用性/效率/美感/一致性/可访问性）

| 产品 | 可用性 | 效率 | 美感 | 一致性 | 可访问性 |
|---|---:|---:|---:|---:|---:|
| ChatGPT | 9 | 9 | 8 | 9 | 8 |
| Claude | 8 | 8 | 8 | 8 | 7 |
| Gemini | 8 | 8 | 8 | 8 | 8 |
| Perplexity | 8 | 9 | 7 | 8 | 7 |
| Microsoft Copilot | 8 | 8 | 7 | 8 | 8 |
| Cursor | 8 | 10 | 7 | 8 | 7 |
| GitHub Copilot | 8 | 9 | 7 | 8 | 7 |
| Notion AI | 8 | 8 | 9 | 8 | 8 |
| Figma AI | 7 | 8 | 9 | 8 | 7 |
| Runway | 7 | 8 | 9 | 7 | 6 |
| Slack | 9 | 9 | 8 | 9 | 8 |
| Linear | 9 | 10 | 8 | 9 | 7 |
| Discord | 8 | 8 | 7 | 8 | 7 |
| Trello | 8 | 8 | 7 | 8 | 8 |
| Raycast | 9 | 10 | 8 | 9 | 7 |

## 7. 可迁移原则 / 不可照搬清单

### 可迁移原则

1. 上下文必须显式可见（作用域/来源/模式）。
2. 主线对话与分支讨论分离，避免线性时间线失真。
3. 回答必须可沉淀为可编辑产物（文档/任务）并保留回链。
4. 所有破坏性动作必须可撤销与回滚。
5. 快速检索优先于层层导航。
6. 键盘效率与可发现性并行，不牺牲新手。

### 不可照搬清单

1. 不照搬多窗多栏默认布局（先单栏，按需展开）。
2. 不照搬重命令语法（仅保留高频命令）。
3. 不照搬生态绑定能力（M365/Google深度连接）。
4. 不照搬高成本生成策略作为默认模式。

## 8. 重构路线图（优先级/里程碑/风险/回滚点）

| 阶段 | 目标 | 关键事项 | 风险 | 回滚点 |
|---|---|---|---|---|
| R0（立即） | 关口A冻结前准备 | 仅调研与小原型；补齐证据 | 决策漂移 | 冻结文档版本号 |
| R1（P0） | 稳定性与一致性 | IME安全输入、请求幂等、重试去重、超时与中断 | 会话协议变更影响旧数据 | 接口双写/开关降级 |
| R2（P1） | 对话体验升级 | 流式响应、编辑重发、错误恢复、空状态优化 | 前后端同步改造复杂 | 保留旧接口兼容期 |
| R3（P1） | 长会话与移动端 | 分页/虚拟列表、智能跟随滚动、移动端重排 | 现有样式耦合 | 逐页面开关切换 |
| R4（P1-P2） | 数据与安全治理 | MySQL单源、上传私有化、鉴权限流、脱敏日志 | 迁移失败/历史链接失效 | 分批迁移+可逆脚本 |
| R5（P2） | 可观测性与测试 | 结构化日志、关键埋点、单测+集成+E2E | 改造成本上升 | 先覆盖核心链路 |

## 9. 基线验证（阶段1结束时）

- `pnpm check`：通过。
- `pnpm test`：失败 1 项（`server/auth.logout.test.ts` 断言 `maxAge: -1` 与当前 `clearCookie` 行为不一致）。

## 10. 证据来源（外部）

- OpenAI: https://help.openai.com/en/articles/10169521-projects-in-chatgpt
- OpenAI: https://help.openai.com/en/articles/8914046-temporary-chat-faq
- Anthropic: https://support.anthropic.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them
- Anthropic: https://support.anthropic.com/en/articles/9519177-how-can-i-create-and-manage-projects
- Google Gemini: https://support.google.com/gemini/answer/13666746
- Perplexity: https://www.perplexity.ai/help-center/en/articles/10354769-what-is-a-thread
- Perplexity: https://www.perplexity.ai/help-center/en/articles/10352961-spaces
- Microsoft Copilot: https://support.microsoft.com/en-au/topic/file-upload-in-microsoft-copilot-8b7bf432-9576-4b16-9dee-6c19a4169e62
- Cursor: https://docs.cursor.com/agent/modes
- Cursor: https://docs.cursor.com/agent/apply
- GitHub Copilot: https://docs.github.com/en/enterprise-cloud%40latest/copilot/reference/chat-cheat-sheet
- Notion: https://www.notion.com/help/notion-agent
- Figma: https://help.figma.com/hc/en-us/articles/23955143044247-Use-First-Draft-with-Figma-AI
- Runway: https://help.runwayml.com/hc/en-us/articles/46974685288467-Creating-with-Gen-4-5
- Slack: https://slack.com/help/articles/115000769927-Use-threads-to-organize-discussions
- Linear: https://linear.app/docs/inbox
- Discord: https://support.discord.com/hc/en-us/articles/4403205878423-Threads-FAQ
- Trello: https://support.atlassian.com/trello/docs/filtering-for-cards-on-a-board/
- Raycast: https://manual.raycast.com/search-bar
