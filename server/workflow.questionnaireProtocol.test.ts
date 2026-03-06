import { describe, expect, it } from "vitest";
import {
  extractStructuredQuestionnaireProtocol,
  looksLikeQuestionnaireOutput,
} from "./workflow-engine";

describe("workflow questionnaire protocol", () => {
  it("extracts structured protocol from questionnaire markdown", () => {
    const text = [
      "# 澄清问卷",
      "1. 目标用户是谁？",
      "- [ ] 产品经理",
      "- [ ] 运营同学",
      "2. 首期核心场景是什么？",
      "请补充你希望优先覆盖的业务场景。",
      "3. 是否有上线时间约束？",
      "- [ ] 有",
      "- [ ] 没有",
    ].join("\n");

    const protocol = extractStructuredQuestionnaireProtocol(text);
    expect(protocol).not.toBeNull();
    expect(protocol?.questionnaire_id).toMatch(/^qn-/);
    expect(protocol?.questions.length).toBe(3);
    expect(protocol?.questions[0]?.question_id).toMatch(/^q-/);
    expect(protocol?.questions[0]?.options.length).toBeGreaterThanOrEqual(2);
    expect(protocol?.questions[1]?.input_type).toBe("text");
  });

  it("keeps question ids stable when question order changes", () => {
    const textA = [
      "# 澄清问卷",
      "1. 目标用户是谁？",
      "2. 主要场景是什么？",
      "3. 验收口径是什么？",
    ].join("\n");
    const textB = [
      "# 澄清问卷",
      "1. 验收口径是什么？",
      "2. 目标用户是谁？",
      "3. 主要场景是什么？",
    ].join("\n");

    const protocolA = extractStructuredQuestionnaireProtocol(textA);
    const protocolB = extractStructuredQuestionnaireProtocol(textB);
    expect(protocolA).not.toBeNull();
    expect(protocolB).not.toBeNull();

    const idsA = new Set((protocolA?.questions ?? []).map((item) => item.question_id));
    const idsB = new Set((protocolB?.questions ?? []).map((item) => item.question_id));
    expect(idsA).toEqual(idsB);
    expect(protocolA?.questionnaire_id).toBe(protocolB?.questionnaire_id);
  });

  it("does not extract protocol from non-questionnaire text", () => {
    const submission = [
      "我已完成「交互式问卷」问卷，回答如下：",
      "1. 目标用户是谁？",
      "回答：产品经理",
    ].join("\n");
    const doc = [
      "# 需求澄清文档（初稿）",
      "## 目标与约束",
      "明确需求边界并沉淀验收口径。",
    ].join("\n");

    expect(extractStructuredQuestionnaireProtocol(submission)).toBeNull();
    expect(extractStructuredQuestionnaireProtocol(doc)).toBeNull();
    expect(looksLikeQuestionnaireOutput(doc)).toBe(false);
  });
});
