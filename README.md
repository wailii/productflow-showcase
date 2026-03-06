# ProductFlow Showcase

> 把需求从“聊天记录”推进到“可交付文档”的开源产品逻辑工作台。

[![Status](https://img.shields.io/badge/status-beta-d28c2f)](./ROADMAP.md)
[![License](https://img.shields.io/badge/license-MIT-1f1f1f)](./LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-2f74c0)](./package.json)
[![React](https://img.shields.io/badge/React-19-2a5eab)](./package.json)

ProductFlow Showcase 是一个面向产品经理、设计师、独立开发者的 **开源方法论项目**：  
它演示如何把“原始需求 + 对话迭代”收敛为结构化产物（PRD/清单/契约），并通过步骤治理保证过程可追溯、可回改、可复盘。

当前版本：`Beta`（更新于 2026-03-06）

## 为什么做这个项目

很多需求流程卡在三个问题：

1. 信息分散：会议、IM、文档口径不一致。
2. 对话失控：模型能写，但缺乏流程治理与边界约束。
3. 交付断层：最后只剩聊天记录，无法进入研发执行。

ProductFlow 的目标是把这些问题转成可管理的工作流：**先澄清，再推进，再沉淀**。

## 核心能力

- `9-Step` 需求到交付流程（支持推进/回退/跳步治理）
- 问卷协议与收敛机制（问卷回答后强制收敛为文档初稿）
- 对话上下文治理（当前 Step 聚焦 / 全流程历史）
- 资产面板（结构化文档产物 + 上传文件历史）
- PRD 导出（Markdown）

## 9 步流程设计

| Phase | Step | 目标 | 典型产物 |
| --- | --- | --- | --- |
| 需求对齐 | 1-3 | 澄清目标、用户、约束、范围 | 澄清纪要、范围冻结清单 |
| 方案定义 | 4-6 | 功能拆解、流程定义、数据契约 | Backlog、流程清单、API 契约 |
| 交付封板 | 7-9 | 交互规范、PRD 组装、上线检查 | PRD 主稿、上线检查包 |

## 技术架构（简化）

```mermaid
flowchart LR
  UI[React 19 + Vite] --> TRPC[tRPC Router]
  TRPC --> WF[Workflow Engine]
  WF --> LLM[LLM Provider]
  WF --> STORE[(MySQL or Local JSON)]
  WF --> ASSET[Asset Store]
  ASSET --> UI
  STORE --> UI
```

## 快速开始

### 1. 环境要求

- Node.js `>= 20`
- pnpm `>= 10`
- 可用的 LLM API（OpenAI 兼容或自定义网关）

### 2. 安装依赖

```bash
pnpm install
```

### 3. 配置环境变量

```bash
cp .env.example .env
```

最少需要关注：

- `LLM_API_URL`
- `LLM_API_KEY`
- `LLM_MODEL`
- `JWT_SECRET`（生产必配）

### 4. 启动开发环境

```bash
pnpm dev
```

默认会启动在 `http://localhost:3000`，端口占用时会自动切换。

## 常用命令

```bash
pnpm dev      # 开发
pnpm test     # 单元测试
pnpm check    # TypeScript 无输出检查
pnpm build    # 构建
```

## 质量回归建议

每次改动对话链路后，建议至少验证以下路径：

1. 问卷生成 -> 单通道渲染（不重复）
2. 问卷提交 -> 收敛为结构化文档初稿
3. 自然语言推进（如“干完了/下一轮”）-> 正常进步
4. 资产面板 -> 仅沉淀文档型高价值产物

详细检查清单：

- [docs/release-prep/conversation-regression-checklist-v1.md](./docs/release-prep/conversation-regression-checklist-v1.md)

## 仓库结构

```text
client/      # React 前端
server/      # tRPC + 工作流引擎 + 数据访问
shared/      # 前后端共享类型与契约
drizzle/     # 数据库 schema / migration
docs/        # 设计、发布、回归文档
```

## 开源边界

这个仓库定位为“可运行、可验证、可复盘”的开源演示工程，不是托管 SaaS。

当前未覆盖：

- 多租户权限体系
- 生产级监控告警 / 审计平台化
- 大规模并发与高可用架构

已知问题与路线图见：

- [KNOWN_ISSUES.md](./KNOWN_ISSUES.md)
- [ROADMAP.md](./ROADMAP.md)

## 贡献与社区

- 贡献指南：[CONTRIBUTING.md](./CONTRIBUTING.md)
- 行为准则：[CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- 安全报告：[SECURITY.md](./SECURITY.md)

欢迎提交 issue / PR，一起把“产品逻辑工程化”这件事做得更扎实。

## 许可证

MIT License. 详见 [LICENSE](./LICENSE)。
