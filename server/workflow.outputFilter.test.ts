import { describe, expect, it } from "vitest";
import {
  looksLikeQuestionnaireText,
  looksLikeStructuredDocument,
  shouldPersistConversationOutputArtifact,
} from "./routers";

describe("workflow output filter", () => {
  it("recognizes questionnaire prompts", () => {
    const text = [
      "# 澄清问卷",
      "1. 目标用户是谁？",
      "2. 主要场景是什么？",
      "3. 范围边界有哪些？",
    ].join("\n");

    expect(looksLikeQuestionnaireText(text)).toBe(true);
  });

  it("does not treat questionnaire submission as questionnaire prompt", () => {
    const text = [
      "我已完成「交互式问卷」问卷，回答如下：",
      "",
      "1. 目标用户是谁",
      "回答：产品经理",
    ].join("\n");

    expect(looksLikeQuestionnaireText(text)).toBe(false);
  });

  it("persists structured documents but filters questionnaire outputs", () => {
    const docText = [
      "# 需求澄清文档",
      "## 1. 目标",
      "明确团队协作流程，降低需求返工比例。",
      "## 2. 范围与约束",
      "覆盖需求录入、评审、回改与归档流程。",
      "## 3. 核心流程",
      "1. 创建需求",
      "2. 评审冻结",
      "3. 回归验证",
      "## 4. 验收与风险",
      "包含测试、监控和回滚预案。",
    ].join("\n");

    const questionnaireText = [
      "# 澄清问卷",
      "1. 你希望优先解决什么问题？",
      "2. 是否有技术约束？",
      "3. 验收标准是什么？",
    ].join("\n");

    expect(looksLikeStructuredDocument(docText)).toBe(true);
    expect(
      shouldPersistConversationOutputArtifact({
        userMessage: "请整理成文档",
        outputText: docText,
      })
    ).toBe(true);
    expect(
      shouldPersistConversationOutputArtifact({
        userMessage: "请整理成文档",
        outputText: questionnaireText,
      })
    ).toBe(false);
  });

  it("does not persist short conversational replies", () => {
    expect(
      shouldPersistConversationOutputArtifact({
        userMessage: "那继续",
        outputText: "好的，我继续完善。",
      })
    ).toBe(false);
  });

  it("does not persist output based only on input intent", () => {
    expect(
      shouldPersistConversationOutputArtifact({
        userMessage: "请整理成文档",
        outputText: "收到，我先补充一些背景再继续。",
      })
    ).toBe(false);
  });
});
