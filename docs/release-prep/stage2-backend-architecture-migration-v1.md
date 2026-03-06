# 阶段2 后端架构与迁移策略 v1

- 来源：总外力整合【后外力】结果
- 日期：2026-03-05

## 1. 目标分层

1. API层：tRPC Router，仅做鉴权、参数校验、协议映射。
2. 应用服务层：ConversationService / StepService / AssetService 负责编排事务。
3. 领域执行层：WorkflowEngine 仅产出结构化结果，不直接写库。
4. 仓储层：统一 DB Repository（读写与事务边界唯一入口）。
5. 基础设施层：MySQL、对象存储、日志与指标。

## 2. 模块边界规则

1. Router 不再直接拼装多段数据库写入。
2. 对话写链路必须原子提交：`user + assistant + step output + artifact + request状态`。
3. 项目删除采用 `DB级联 + 异步对象清理`。
4. 禁止生产/预发运行时 local-db 回退写入。

## 3. 对话接口契约（V2建议）

## 3.1 请求
```ts
{
  projectId: number;
  stepNumber: 0|1|2|3|4|5|6|7|8;
  userMessage: string;
  requestId: string; // 幂等键，必填
  clientTs: string;
  stream?: boolean;
}
```

## 3.2 响应
```ts
{
  ok: true;
  requestId: string;
  replayed: boolean;
  output: { text: string; timestamp: string };
}
```
或
```ts
{
  ok: false;
  requestId: string;
  error: { code: string; message: string; retryable: boolean; retryAfterMs?: number };
}
```

## 3.3 错误码建议

- `CONV_INVALID_INPUT`（400）
- `CONV_UNAUTHORIZED`（401）
- `CONV_FORBIDDEN`（403）
- `CONV_NOT_FOUND`（404）
- `CONV_IN_PROGRESS`（409）
- `CONV_TIMEOUT`（408）
- `CONV_ABORTED`（409）
- `CONV_UPSTREAM_ERROR`（502）
- `CONV_INTERNAL_ERROR`（500）

## 3.4 超时与中断

1. LLM 超时建议 60s，总流程 70s。
2. 增加 `abortConversation`（按 requestId 中断）。
3. 中断后写入 `aborted` 状态，不写助手正文。

## 3.5 流式协议（阶段3落地）

- 通道：SSE。
- 事件：`start/delta/complete/error/aborted/heartbeat`。
- 支持 `Last-Event-ID` 断线续传。

## 4. 数据一致性迁移策略

1. `M0` 盘点：local-db 与 MySQL 行数、冲突、孤儿数据。
2. `M1` 回灌：按实体拓扑导入 local-db 历史数据。
3. `M2` 切换：禁用 `db.ts/db-helpers.ts` local fallback。
4. `M3` 强约束：生产强校验 `DATABASE_URL`。
5. `M4` 外键：分批加 FK + 可逆 down SQL。

## 5. 外键建议

- `projects.userId -> users.id (CASCADE)`
- `workflow_steps.projectId -> projects.id (CASCADE)`
- `conversation_history.(projectId,stepNumber) -> workflow_steps.(projectId,stepNumber) (CASCADE)`
- `agent_actions.runId -> agent_runs.id (CASCADE)`
- `workflow_assets.projectId -> projects.id (CASCADE)`
- `workflow_artifacts.projectId -> projects.id (CASCADE)`

## 6. 最小可观测方案

### 6.1 日志字段

`timestamp, level, traceId, requestId, userId, projectId, stepNumber, procedure, latencyMs, dbMs, llmMs, status, errorCode`

### 6.2 指标

- `api_requests_total{procedure,status}`
- `api_latency_ms_bucket{procedure}`
- `conversation_requests_total{result,replayed}`
- `conversation_inflight`
- `llm_calls_total{model,result}`
- `llm_timeout_total`
- `db_errors_total{type}`

### 6.3 告警

1. 5xx 比例 5 分钟 > 5%。
2. `CONV_TIMEOUT` 占比 10 分钟 > 3%。
3. `conversation_inflight` 异常高位持续。

## 7. 风险与回滚

1. 幂等改造吞吐波动：可降级严格幂等拦截，但保留 requestId 审计。
2. 外键迁移被脏数据阻塞：仅回滚当前批次DDL，保持MySQL单源。
3. 流式链路波动：关闭流式开关回退非流式V2接口。
