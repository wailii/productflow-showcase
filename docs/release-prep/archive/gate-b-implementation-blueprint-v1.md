# 实施蓝图 v1（关口B）

- 文档状态：Frozen（关口B通过）
- 日期：2026-03-05
- 编制：总外力

## 0. 关口B输入文档

1. 后端架构与迁移：[stage2-backend-architecture-migration-v1.md](/Users/wali/productflow-final-main/productflow-showcase/docs/release-prep/archive/stage2-backend-architecture-migration-v1.md)
2. UI/UX规范：[stage2-ui-ux-spec-v1.md](/Users/wali/productflow-final-main/productflow-showcase/docs/release-prep/archive/stage2-ui-ux-spec-v1.md)
3. 测试计划：[stage2-test-plan-v1.md](/Users/wali/productflow-final-main/productflow-showcase/docs/release-prep/archive/stage2-test-plan-v1.md)
4. 审美宪章：[aesthetic-charter-v1.md](/Users/wali/productflow-final-main/productflow-showcase/docs/release-prep/archive/aesthetic-charter-v1.md)

## 1. 目标架构

### 1.1 前端

- 入口保持：`main.tsx` + `wouter` 路由。
- 重构目标：拆分 `ProjectDetail.tsx` 为以下模块：
  - `ConversationTimeline`
  - `ChatComposer`
  - `CommandBar`
  - `AssetPanel`
  - `StepControl`
- 状态分层：
  - Server State：`react-query + tRPC`
  - UI State：局部组件状态
  - Session Draft State：必要时用轻量 store（仅限对话输入与草稿）

### 1.2 后端

- 路由分层：`routers.ts` 按 `projects/workflow/settings/auth` 子路由拆分。
- 用例分层：将 `workflow-engine.ts` 拆为
  - `conversation-service`
  - `step-service`
  - `artifact-service`
  - `change-impact-service`
- 可靠性：生产模式 MySQL 单源；禁止运行时本地文件回退写入。

## 2. 模块边界与数据流

1. `ChatComposer` 只负责：输入、命令、发送意图。
2. `ConversationTimeline` 只负责：渲染、滚动、消息级操作。
3. `workflow.continueConversation` 只负责：
- 鉴权
- 上下文组装
- 模型调用
- 原子写入用户与助手消息
4. `AssetPanel` 与对话链路解耦，仅通过 query 刷新。

## 3. 接口契约（v1）

### 3.1 continueConversation

- Request:
```ts
{
  projectId: number;
  stepNumber: 0|1|2|3|4|5|6|7|8;
  userMessage: string;
  requestId?: string; // 下一版本加入幂等键
}
```
- Response:
```ts
{
  success: boolean;
  output?: { text: string; timestamp: string; agent: { mode: string; stepName: string } };
  error?: string;
}
```
- 错误语义：
  - `400` 输入无效
  - `401/403` 鉴权失败
  - `408` 模型超时
  - `5xx` 系统错误

### 3.2 流式响应（阶段3迭代引入）

- 新增 `workflow.streamConversation`（SSE 或 chunked）
- 事件：`start` / `delta` / `complete` / `error` / `aborted`

## 4. 迁移策略

1. 第一步：生产环境强校验 DB 配置，关闭 local-db 回退开关。
2. 第二步：数据盘点脚本（本地回退数据与MySQL比对、去重、回灌）。
3. 第三步：补齐外键与级联删除策略。
4. 第四步：上传资产切私有读（签名URL + 历史链接迁移）。

## 5. UI/UX实施规范（绑定审美宪章）

- 强制遵循：[aesthetic-charter-v1.md](/Users/wali/productflow-final-main/productflow-showcase/docs/release-prep/archive/aesthetic-charter-v1.md)
- 当前已落地（迭代1）：
  - 上下文芯片带（模式/作用域/来源）
  - 斜杠命令提示
  - 失败恢复操作位（重试/编辑后重发）
  - 空状态可执行建议
  - 输入IME安全
- 后续待落地：
  - 流式输出
  - 中断生成
  - 长会话虚拟化
  - 移动端抽屉交互优化

## 6. 测试与门禁

- 代码门禁：`pnpm check` 必须通过。
- 测试门禁：`pnpm test` 必须全绿。
- 对话链路门禁：发送、失败重试、编辑重发、步骤跳转、回改流程。
- 阶段3每轮必须提交：
  - 改动清单
  - 测试结果
  - 体验提升点
  - 遗留问题与下一轮计划

## 7. 风险与回滚点

- 风险：接口演进导致前后端短期不兼容。
- 风险：迁移外键前历史脏数据阻塞DDL。
- 回滚点：
  - 新交互特性开关（命令模式、流式模式）
  - 接口版本开关（新旧并行）
  - 数据迁移批次回滚脚本

## 8. 关口B判定条件（冻结前）

- 目标架构、接口契约、迁移策略、UI规范、测试计划齐备。
- 关键决策均有证据来源并可追溯。
- 与审美宪章一致，无冲突项。

## 9. 关口B结论

- 判定：**通过**。
- 后续约束：阶段3实现必须以本蓝图为唯一施工标准；若变更必须记录原因、影响、回滚方案。
