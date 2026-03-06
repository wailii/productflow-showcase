# ProductFlow Showcase

> 把“需求聊天记录”收敛成“可执行产品文档”的开源工作台。

[![Status](https://img.shields.io/badge/status-beta-d28c2f)](./ROADMAP.md)
[![License](https://img.shields.io/badge/license-MIT-1f1f1f)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-2f74c0)](./package.json)
[![React](https://img.shields.io/badge/React-19-2a5eab)](./package.json)

ProductFlow Showcase 面向产品、设计、独立开发者。它不是“聊天机器人壳子”，而是一个把需求推进到交付的流程系统：有步骤状态机、有产物边界、有可回溯执行轨迹。

当前版本：`Beta`（更新时间：2026-03-06）

## 为什么做

在真实需求协作里，最常见的失败不是“不会写文档”，而是流程失控：

1. 输入分散：会议、IM、文档口径不一致。
2. 对话漂移：模型持续生成，但没有阶段目标和收敛约束。
3. 交付断层：最后只有聊天记录，不能直接进入研发执行。

这个项目的出发点是把需求流程工程化：`先澄清` -> `再收敛` -> `再封板`。

## 产品需求（MVP）

以下是项目当前明确实现和持续优化的产品要求（来自真实用户反馈）：

| 需求 | 当前实现 |
| --- | --- |
| 问卷单通道渲染，避免重复问卷/重复文本 | 对话侧只保留“当前有效问卷”，历史问卷默认摘要化 |
| 问卷回答后自动收敛，不可无限追问 | Step1 增加收敛约束和重写防环机制 |
| 自然语言可推进流程，不强依赖命令 | 支持“干完了/完成了/下一轮/下一步”等推进意图 |
| 右侧只保留文档型产物 | 闲聊/短回复不进入产物区 |
| 支持跳步与回退但可追溯 | 必做步骤门禁 + 外部完成登记 + 影响范围回退 |
| 开源命名通用化，不使用私有术语 | PRD 与步骤命名按通用产品工程语义维护 |

## 能做什么

- `9-Step` 产品逻辑流水线：从需求澄清到上线前检查包。
- 项目工作区：对话、步骤状态、产物面板同屏协作。
- 问卷协议与映射：围绕 `questionnaire_id/version/question_id` 进行稳定处理。
- 产物沉淀：PRD 主稿、范围冻结、接口契约、上线检查等结构化文档。
- 会话治理：支持中断、恢复、继续迭代，不是一轮跑完即结束。
- 认证模式：本地邮箱注册登录 + OAuth 回调接入。

## 技术实现

### 技术栈

- Frontend: `React 19` + `Vite 7` + `TanStack Query` + `wouter`
- Backend: `Express` + `tRPC` + `Zod`
- Workflow: 自研 `workflow-engine`（阶段状态机 + 评审循环 + 质量门禁）
- Data: `MySQL (Drizzle ORM)`，无数据库时可降级到本地持久化
- Storage: Proxy Storage 可选，默认本地 `LOCAL_STORAGE_ROOT`
- Test/Quality: `Vitest` + `tsc --noEmit`

### 系统架构

```mermaid
flowchart LR
  UI[React App] --> API[tRPC /api/trpc]
  API --> WF[Workflow Engine]
  WF --> LLM[LLM Provider]
  WF --> DB[(MySQL or Local DB)]
  WF --> ART[Workflow Artifacts]
  ART --> UI
  DB --> UI
```

### 核心工程设计

- 服务端在 `server/_core/index.ts` 启动，端口冲突时自动探测可用端口（默认从 `3000` 起）。
- 通过 `STEP_GATE_RULES` 对步骤产物做质量门禁，防止“空产物推进”。
- 右侧产物由“输出内容类型”决定，不由用户输入意图决定。
- 存储层优先走代理存储，失败自动降级到本地文件存储。

## 快速开始

### 1. 环境要求

- Node.js `>= 20`
- pnpm `>= 10`
- 可用的 LLM API（OpenAI 兼容网关即可）

### 2. 克隆并安装

```bash
git clone https://github.com/wailii/productflow-showcase.git
cd productflow-showcase
pnpm install
```

### 3. 配置环境变量

```bash
cp .env.example .env
```

本地最小可运行建议配置：

```bash
ENABLE_LOCAL_AUTH=true
LLM_API_URL=...
LLM_API_KEY=...
LLM_MODEL=...
JWT_SECRET=your-long-random-secret
```

说明：
- `DATABASE_URL` 可先留默认或留空，项目会走本地持久化降级路径。
- 生产环境必须正确设置 `JWT_SECRET` 与真实数据库/存储配置。
- 如未配置 `OAUTH_SERVER_URL`，启动时会打印 OAuth 警告日志；仅影响 OAuth 登录，不影响本地邮箱注册登录。

### 4. 启动

```bash
pnpm dev
```

打开终端输出中的地址（通常是 `http://localhost:3000`，如占用会自动切换到 `3001+`）。

### 5. 基础验收建议

1. 首次注册账号并登录。
2. 创建一个项目，进入对话页。
3. 触发问卷 -> 提交回答 -> 验证是否收敛为文档初稿。
4. 输入“下一轮/下一步”验证步骤推进。
5. 检查右侧产物区是否只出现文档型产物。

## 常用命令

```bash
pnpm dev      # 本地开发
pnpm check    # TypeScript 类型检查
pnpm test     # 单元测试
pnpm build    # 前端构建 + 后端打包
```

## 仓库结构

```text
client/       # React 前端（对话页、项目页、设置页）
server/       # tRPC 路由、认证、工作流引擎、数据访问
shared/       # 前后端共享类型与常量
drizzle/      # schema 和迁移脚本
docs/         # 发布准备、回归检查、交接文档
docs/release-prep/archive/  # 历史阶段报告归档
```

## 当前边界

本仓库是“可运行 + 可验证 + 可复盘”的开源展示工程，不是托管 SaaS。当前不包含：

- 多租户权限与组织级 RBAC
- 生产级可观测与审计平台
- 大规模高并发与多区域高可用设计

请结合以下文档一起阅读：

- [KNOWN_ISSUES.md](./KNOWN_ISSUES.md)
- [ROADMAP.md](./ROADMAP.md)
- [docs/release-prep/conversation-regression-checklist-v1.md](./docs/release-prep/conversation-regression-checklist-v1.md)

## 贡献与社区

- [CONTRIBUTING.md](./CONTRIBUTING.md)
- [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- [SECURITY.md](./SECURITY.md)

欢迎提交 issue/PR，一起把“产品逻辑工程化”做成可复用的开源范式。

## 许可证

MIT License，详见 [LICENSE](./LICENSE)。
