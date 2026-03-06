# 阶段1任务分派表（总外力）

- 项目：`productflow-showcase`
- 阶段：阶段1 并行调研与诊断
- 执行时间：2026-03-05

## 分派与产出

| Agent | 职责 | 预计时长 | 实际状态 |
|---|---|---:|---|
| mini外力 | 架构审计、技术债清单、重构边界 | 70-90 分钟 | 已完成 |
| 小外力 | 三类标杆研究、评分矩阵、可迁移原则 | 90-120 分钟 | 已完成 |
| 外小力 | 前端与对话页UX诊断、问题分级 | 70-100 分钟 | 已完成 |
| 总外力 | 证据校验、报告汇总、关口A文档 | 120-150 分钟 | 已完成 |

## 首批调研清单（执行前冻结）

- 同类竞品：Linear、Asana、ClickUp、Notion Projects、Monday.com。
- 顶级AI产品：ChatGPT、Claude、Gemini、Perplexity、Microsoft Copilot。
- 非AI交互标杆：Figma、Slack、Notion、Trello、Raycast。

## 执行说明

- 本阶段只做调研与诊断，不做正式重构提交。
- 基线检查结果：`pnpm check` 通过；`pnpm test` 有 1 个失败（`server/auth.logout.test.ts` 断言与当前实现不一致）。
