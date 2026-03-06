# 部署手册（阶段4，执行者：你）

说明：本手册只提供上线前准备与可执行步骤，不包含正式生产部署执行。

## 1. 环境变量

基础模板来源：
- [`.env.example`](/Users/wali/productflow-final-main/productflow-showcase/.env.example)
- [`.env.cloudbase.example`](/Users/wali/productflow-final-main/productflow-showcase/.env.cloudbase.example)
- [`.env.macmini.example`](/Users/wali/productflow-final-main/productflow-showcase/.env.macmini.example)

生产必填：
1. `NODE_ENV=production`
2. `PORT`（建议 `3000`）
3. `JWT_SECRET`（高强度随机串）
4. `VITE_APP_ID`
5. `OAUTH_SERVER_URL`
6. `VITE_OAUTH_PORTAL_URL`
7. `ENABLE_LOCAL_AUTH=true`（若仅走本地账号）
8. `LOCAL_STORAGE_ROOT`（必须指向持久化挂载目录）

数据层二选一：
1. 本地持久化（默认）：不填或保留占位 `DATABASE_URL`，使用 `LOCAL_STORAGE_ROOT` 下 `local-db.json`。
2. MySQL：设置真实 `DATABASE_URL` 或 `DB_HOST/DB_USER/DB_PASSWORD/DB_NAME` 组合。

## 2. 构建与启动

### 2.1 直接 Node 运行

1. 安装依赖
```bash
pnpm install --frozen-lockfile
```
2. 构建
```bash
pnpm build
```
3. 启动
```bash
NODE_ENV=production node dist/index.js
```

### 2.2 Docker 运行

1. 构建镜像
```bash
docker build -t productflow-showcase:latest .
```
2. 启动容器（示例）
```bash
docker run -d \
  --name productflow-showcase \
  -p 3000:3000 \
  --env-file .env.production \
  -v /data/productflow:/data \
  productflow-showcase:latest
```

## 3. 迁移步骤

### 3.1 MySQL 模式

1. 先备份数据库。
2. 执行迁移：
```bash
DATABASE_URL='mysql://user:pass@host:3306/dbname' pnpm db:push
```
3. 启动服务并验证健康检查。

### 3.2 本地持久化模式

1. 确认 `LOCAL_STORAGE_ROOT` 已挂载持久卷。
2. 首次启动会自动创建存储目录与 `local-db.json`。

## 4. 健康检查

### 4.1 应用探活
```bash
curl -fsS http://<host>:<port>/api/healthz
```
预期返回：
```json
{"ok":true,"service":"productflow-showcase","nodeEnv":"production",...}
```

### 4.2 页面连通
```bash
curl -I http://<host>:<port>/
```
预期 `HTTP 200`。

## 5. 上线前核对清单

1. `pnpm check`、`pnpm test`、`pnpm build` 全绿。
2. 账号注册/登录可用（`/api/auth/local/register`、`/api/auth/local/login`）。
3. 对话中断能力可用（UI 停止按钮 + `workflow.abortConversation`）。
4. `LOCAL_STORAGE_ROOT` 可写且可持久化。
5. 监控与日志收集已接入。

## 6. 监控建议

1. HTTP 5xx 比例：告警阈值 `>1% / 5m`。
2. `api/healthz` 探测失败：连续 3 次失败告警。
3. 进程内存与 CPU：持续高于基线 2 倍告警。
4. 登录失败率、对话失败率（尤其“对话已中断”外的错误）单独统计。
5. 本地持久化模式下，定期备份 `local-db.json` 与 `uploads/`。
