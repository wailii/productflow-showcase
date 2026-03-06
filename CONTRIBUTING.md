# Contributing to ProductFlow Showcase

感谢你愿意为 ProductFlow Showcase 贡献代码与想法。

## 开始之前

1. 先阅读 [README.md](./README.md)、[KNOWN_ISSUES.md](./KNOWN_ISSUES.md)、[ROADMAP.md](./ROADMAP.md)。
2. 本地安装依赖并跑通检查：

```bash
pnpm install
pnpm check
pnpm test
```

## 分支与提交建议

- 分支命名建议：
  - `feat/<topic>`
  - `fix/<topic>`
  - `docs/<topic>`
- 提交信息建议使用可读的前缀：
  - `feat: ...`
  - `fix: ...`
  - `docs: ...`
  - `refactor: ...`
  - `test: ...`

## Pull Request 要求

请在 PR 描述中包含：

1. 改动背景（为什么改）
2. 改动内容（改了什么）
3. 验证方式（如何证明没破坏）
4. 风险与回滚点（如果有）

## 代码风格

- TypeScript 严格模式，不引入 `any` 漫灌。
- 优先保持现有模块边界与命名风格。
- UI 改动需说明交互影响，避免只贴视觉差异。

## 对话链路改动（重点）

凡是涉及 `ProjectDetail`、流程推进、问卷协议、资产沉淀逻辑的改动，至少验证：

1. 问卷生成与提交
2. 步骤推进/回退/跳步
3. 对话视图切换（当前步 / 全流程）
4. 资产面板沉淀是否符合预期

## Issue 建议模板

提交 Issue 时建议附上：

- 复现步骤
- 期望结果 vs 实际结果
- 日志或截图
- 环境信息（Node/pnpm/浏览器）

感谢你的贡献。
