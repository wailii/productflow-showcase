import { COOKIE_NAME } from "@shared/const";
import { AI_PROVIDER_IDS, AI_PROVIDER_PRESET_MAP, AI_PROVIDER_PRESETS, type AiProviderId } from "@shared/ai-providers";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { z } from "zod";
import * as dbHelpers from "./db-helpers";
import { decryptSecret, encryptSecret } from "./_core/secrets";
import {
  analyzeChangeImpact,
  continueWorkflowStepConversation,
  executeWorkflowStep,
  getStepName,
} from "./workflow-engine";
import { storagePut } from "./storage";
import { invokeLLM, type LLMRuntimeConfig, type MessageContent } from "./_core/llm";
import { randomUUID } from "crypto";
import {
  abortConversationRequest,
  buildConversationAbortKey,
  registerConversationAbortController,
  releaseConversationAbortController,
} from "./_core/requestAbort";

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const providerIdSchema = z.enum(AI_PROVIDER_IDS);

function normalizeProviderBaseUrl(value: string) {
  return value
    .trim()
    .replace(/\/chat\/completions\/?$/i, "")
    .replace(/\/$/, "");
}

function hostMatchesPattern(hostname: string, pattern: string) {
  const normalizedHost = hostname.toLowerCase();
  const normalizedPattern = pattern.trim().toLowerCase();
  if (!normalizedPattern) return false;
  if (normalizedPattern.startsWith("*.")) {
    const suffix = normalizedPattern.slice(2);
    return normalizedHost === suffix || normalizedHost.endsWith(`.${suffix}`);
  }
  return normalizedHost === normalizedPattern || normalizedHost.endsWith(`.${normalizedPattern}`);
}

function assertProviderBaseUrl(input: { providerId: AiProviderId; baseUrl: string }) {
  if (input.providerId === "custom") return;

  const preset = AI_PROVIDER_PRESET_MAP[input.providerId];
  const hostPatterns = preset.baseUrlHostPatterns ?? [];
  if (hostPatterns.length === 0) return;

  let hostname = "";
  try {
    const parsed = new URL(input.baseUrl);
    hostname = parsed.hostname.toLowerCase();
  } catch {
    throw new Error("Base URL 格式无效，请输入完整的 http(s) 地址");
  }

  const matched = hostPatterns.some((pattern) =>
    hostMatchesPattern(hostname, pattern)
  );
  if (!matched) {
    throw new Error(
      `Base URL 与当前厂商不匹配（${preset.label}）。当前 host: ${hostname}`
    );
  }
}

type ExternalCompletionRecord = {
  source: string;
  owner: string;
  evidence: string;
  completedAt: string;
  recordedAt: string;
};

function normalizeExternalCompletionRecord(input?: {
  source?: string;
  owner?: string;
  evidence?: string;
  completedAt?: string;
}): ExternalCompletionRecord {
  const nowIso = new Date().toISOString();
  return {
    source: input?.source?.trim() || "external",
    owner: input?.owner?.trim() || "current-user",
    evidence: input?.evidence?.trim() || "用户确认该步骤已在外部完成",
    completedAt: input?.completedAt?.trim() || nowIso,
    recordedAt: nowIso,
  };
}

function isStepOutputEffective(output: Record<string, any> | null | undefined) {
  if (!output || typeof output !== "object") return false;
  if (output.completionType === "external" || output.externalCompletion === true) {
    return true;
  }
  const text = typeof output.text === "string" ? output.text.trim() : "";
  if (text && text !== "[已跳过]") return true;
  const keys = Object.keys(output).filter((key) => key !== "text");
  return keys.length > 0;
}

type StepGateRule = {
  required: boolean;
  minLength: number;
  keywordGroups: string[][];
  minGroupHits: number;
  gateHint: string;
};

const STEP_GATE_RULES: StepGateRule[] = [
  {
    required: true,
    minLength: 160,
    keywordGroups: [["目标"], ["约束", "限制", "边界"], ["范围"]],
    minGroupHits: 2,
    gateHint: "需体现目标、约束与范围",
  },
  {
    required: true,
    minLength: 160,
    keywordGroups: [["用户", "角色"], ["场景", "流程"], ["问题", "痛点"]],
    minGroupHits: 2,
    gateHint: "需体现用户、场景与问题",
  },
  {
    required: true,
    minLength: 180,
    keywordGroups: [["指标", "成功"], ["范围"], ["不做", "边界"]],
    minGroupHits: 2,
    gateHint: "需体现成功指标与范围冻结（含不做清单）",
  },
  {
    required: true,
    minLength: 180,
    keywordGroups: [["功能"], ["优先级", "P0", "P1", "P2"], ["拆解", "模块"]],
    minGroupHits: 2,
    gateHint: "需体现功能拆解与优先级",
  },
  {
    required: true,
    minLength: 180,
    keywordGroups: [["主流程"], ["异常", "失败", "边界"], ["恢复", "重试"]],
    minGroupHits: 2,
    gateHint: "需体现核心流程与异常流程",
  },
  {
    required: true,
    minLength: 180,
    keywordGroups: [["数据", "字段"], ["接口", "API", "契约"], ["输入", "输出"]],
    minGroupHits: 2,
    gateHint: "需体现数据模型与接口契约",
  },
  {
    required: false,
    minLength: 120,
    keywordGroups: [["交互", "原型", "页面", "组件"]],
    minGroupHits: 1,
    gateHint: "可选步骤：若填写，需体现交互规范或原型要点",
  },
  {
    required: true,
    minLength: 220,
    keywordGroups: [["PRD", "文档"], ["验收", "规则"], ["目录", "章节"]],
    minGroupHits: 2,
    gateHint: "需形成可评审PRD主稿",
  },
  {
    required: true,
    minLength: 160,
    keywordGroups: [["测试"], ["监控"], ["回滚"]],
    minGroupHits: 2,
    gateHint: "需包含上线前检查（测试/监控/回滚）",
  },
];

function getStepGateRule(stepNumber: number): StepGateRule {
  return (
    STEP_GATE_RULES[stepNumber] ?? {
      required: true,
      minLength: 120,
      keywordGroups: [],
      minGroupHits: 0,
      gateHint: "需具备可执行产物",
    }
  );
}

function evaluateStepOutputQuality(
  stepNumber: number,
  output: Record<string, any> | null | undefined
): { passed: boolean; missing: string[] } {
  const rule = getStepGateRule(stepNumber);
  if (!output || typeof output !== "object") {
    return {
      passed: !rule.required,
      missing: rule.required ? ["缺少步骤产物"] : [],
    };
  }
  if (output.completionType === "external" || output.externalCompletion === true) {
    return { passed: true, missing: [] };
  }

  const text = String(output.text ?? "").trim();
  if (!text) {
    return {
      passed: !rule.required,
      missing: rule.required ? ["产物内容为空"] : [],
    };
  }

  const missing: string[] = [];
  if (text.length < rule.minLength) {
    missing.push(`内容过短（至少 ${rule.minLength} 字）`);
  }

  if (rule.keywordGroups.length > 0) {
    let groupHits = 0;
    for (const group of rule.keywordGroups) {
      const matched = group.some((token) =>
        token ? text.toLowerCase().includes(token.toLowerCase()) : false
      );
      if (matched) groupHits += 1;
    }
    if (groupHits < rule.minGroupHits) {
      missing.push(rule.gateHint);
    }
  }

  return {
    passed: missing.length === 0,
    missing,
  };
}

async function markStepAsExternalCompletion(params: {
  projectId: number;
  stepId: number;
  stepNumber: number;
  record: ExternalCompletionRecord;
}) {
  const externalOutput = {
    text: `[外部完成登记] ${params.record.evidence}`,
    completionType: "external",
    externalCompletion: true,
    externalMeta: params.record,
  };

  await dbHelpers.updateWorkflowStep(params.stepId, {
    status: "completed",
    output: externalOutput,
  });

  await dbHelpers.appendWorkflowArtifact({
    projectId: params.projectId,
    stepNumber: params.stepNumber,
    artifactType: "conversation_note",
    source: "user",
    visibility: "both",
    title: `Step ${params.stepNumber + 1} 外部完成登记`,
    content: [
      `source=${params.record.source}`,
      `owner=${params.record.owner}`,
      `completedAt=${params.record.completedAt}`,
      `recordedAt=${params.record.recordedAt}`,
      `evidence=${params.record.evidence}`,
    ].join("\n"),
    payload: {
      completionType: "external",
      ...params.record,
    },
  });
}

function readChoiceText(content: string | MessageContent[] | undefined) {
  if (!content) return "";
  if (typeof content === "string") return content;
  return content
    .map((part) => {
      if (typeof part === "string") return part;
      if (part.type === "text") return part.text;
      if (part.type === "image_url") return `[image:${part.image_url.url}]`;
      if (part.type === "file_url") return `[file:${part.file_url.url}]`;
      return "";
    })
    .join("\n")
    .trim();
}

function isAbortLikeErrorMessage(message: string) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("aborted") ||
    normalized.includes("abort") ||
    normalized.includes("中断") ||
    normalized.includes("取消")
  );
}

export function looksLikeQuestionnaireText(rawText: string) {
  const normalized = rawText.trim();
  if (!normalized) return false;
  if (/(我已完成.+问卷|回答如下|完成并提交问卷)/m.test(normalized)) {
    return false;
  }

  const cuePattern = /(澄清问卷|交互式问卷|问卷|请回答|请填写|待回答|逐项回答|问题清单)/;
  const lines = normalized.split("\n");
  const numberedQuestionCount = lines.filter((line) => {
    const cleaned = line.trim();
    if (!cleaned) return false;
    if (!/^(?:#{1,6}\s*)?(?:\d{1,2}[.)、]|第\s*\d+\s*[题问])/.test(cleaned)) {
      return false;
    }
    return /[？?]|^(请|是否|能否|可否|如何|为什么|什么|哪些)/.test(cleaned);
  }).length;

  return cuePattern.test(normalized) || numberedQuestionCount >= 3;
}

export function looksLikeStructuredDocument(rawText: string) {
  const normalized = rawText.trim();
  if (!normalized) return false;
  if (normalized.length < 100) return false;

  const headingCount = (normalized.match(/(?:^|\n)#{1,4}\s+\S+/g) ?? []).length;
  const orderedListCount = (normalized.match(/(?:^|\n)\s*\d{1,2}[.)、]\s+\S+/g) ?? []).length;
  const bulletCount = (normalized.match(/(?:^|\n)\s*[-*+]\s+\S+/g) ?? []).length;
  const sectionCuePattern =
    /(目标|范围|约束|流程|异常|接口|数据|验收|风险|回滚|监控|清单|章节|里程碑|测试)/;
  const hasStrongStructure =
    headingCount >= 2 ||
    orderedListCount >= 3 ||
    (orderedListCount >= 1 && bulletCount >= 2);

  return hasStrongStructure && sectionCuePattern.test(normalized);
}

export function shouldPersistConversationOutputArtifact(params: {
  userMessage: string;
  outputText: string;
}) {
  const normalizedOutput = params.outputText.trim();
  if (!normalizedOutput) return false;
  if (looksLikeQuestionnaireText(normalizedOutput)) return false;
  return looksLikeStructuredDocument(normalizedOutput);
}

type UserAiConfigPublic = {
  providerId: AiProviderId;
  providerLabel: string;
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  docsUrl?: string;
  updatedAt: string | null;
};

function toUserAiConfigPublic(setting: Awaited<ReturnType<typeof dbHelpers.getUserAiSettingByUserId>>): UserAiConfigPublic {
  if (!setting) {
    const preset = AI_PROVIDER_PRESET_MAP.custom;
    return {
      providerId: "custom",
      providerLabel: preset.label,
      enabled: false,
      baseUrl: "",
      model: "",
      hasApiKey: false,
      docsUrl: preset.docsUrl,
      updatedAt: null,
    };
  }

  const normalizedProviderId = (AI_PROVIDER_IDS as readonly string[]).includes(setting.providerId)
    ? (setting.providerId as AiProviderId)
    : "custom";
  const preset = AI_PROVIDER_PRESET_MAP[normalizedProviderId];

  return {
    providerId: normalizedProviderId,
    providerLabel: preset.label,
    enabled: setting.enabled === 1,
    baseUrl: setting.baseUrl || preset.defaultBaseUrl,
    model: setting.model || preset.defaultModel,
    hasApiKey: Boolean(setting.apiKeyEncrypted && setting.apiKeyEncrypted.trim().length > 0),
    docsUrl: preset.docsUrl,
    updatedAt: setting.updatedAt ? new Date(setting.updatedAt).toISOString() : null,
  };
}

async function resolveUserLlmRuntimeConfigOrThrow(userId: number): Promise<LLMRuntimeConfig> {
  const setting = await dbHelpers.getUserAiSettingByUserId(userId);
  if (!setting) {
    throw new Error("请先在「个人 AI 设置」中配置并启用模型。");
  }
  if (setting.enabled !== 1) {
    throw new Error("个人 AI 配置未启用，请到「个人 AI 设置」开启后再试。");
  }

  const apiKey = decryptSecret(setting.apiKeyEncrypted);
  if (!apiKey) {
    throw new Error("个人 AI 配置缺少 API Key，请到「个人 AI 设置」补全。");
  }

  const baseUrl = normalizeProviderBaseUrl(setting.baseUrl);
  const model = setting.model?.trim();
  if (!baseUrl || !model) {
    throw new Error("个人 AI 配置不完整，请填写 Base URL 和模型名称。");
  }

  return {
    apiUrl: baseUrl,
    apiKey,
    model,
  };
}

function sanitizeFileName(name: string) {
  return name
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 180);
}

function inferAssetType(mimeType: string): "document" | "image" | "prototype" | "other" {
  const mime = mimeType.toLowerCase();
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf") return "document";
  if (
    mime.includes("officedocument") ||
    mime.includes("msword") ||
    mime.includes("spreadsheet") ||
    mime.includes("presentation")
  ) {
    return "document";
  }
  if (
    mime.startsWith("text/") ||
    mime.includes("json") ||
    mime.includes("xml") ||
    mime.includes("yaml")
  ) {
    return "document";
  }
  return "other";
}

function formatExportTimestampForFileName(date: Date) {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const min = String(date.getMinutes()).padStart(2, "0");
  return `${yyyy}${mm}${dd}-${hh}${min}`;
}

function normalizeStepOutputText(output: Record<string, any> | null | undefined) {
  const raw = output?.text;
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim();
  }
  if (output && Object.keys(output).length > 0) {
    return `\`\`\`json\n${JSON.stringify(output, null, 2)}\n\`\`\``;
  }
  return "（暂无输出）";
}

function buildPrdMarkdown(params: {
  project: Awaited<ReturnType<typeof dbHelpers.getProjectById>>;
  steps: Awaited<ReturnType<typeof dbHelpers.getWorkflowStepsByProjectId>>;
  exportedAt: Date;
}) {
  const { project, steps, exportedAt } = params;
  if (!project) {
    throw new Error("Project not found");
  }

  const lines: string[] = [];
  lines.push(`# ${project.title} - PRD`);
  lines.push("");
  lines.push(`- 导出时间：${exportedAt.toISOString()}`);
  lines.push(`- 项目 ID：${project.id}`);
  lines.push(`- 当前进度：Step ${Math.min(project.currentStep + 1, 9)}/9`);
  lines.push("");
  lines.push("## 原始需求");
  lines.push("");
  lines.push(project.rawRequirement?.trim() || "（未填写）");
  lines.push("");
  lines.push("## 工作流输出");
  lines.push("");

  for (let stepNumber = 0; stepNumber < 9; stepNumber += 1) {
    const step = steps.find((item) => item.stepNumber === stepNumber) ?? null;
    lines.push(`### Step ${stepNumber + 1}: ${getStepName(stepNumber)}`);
    lines.push("");
    lines.push(`- 状态：${step?.status ?? "pending"}`);
    lines.push("");
    lines.push(normalizeStepOutputText(step?.output ?? null));
    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

export const appRouter = router({
    // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, cookieOptions);
      return {
        success: true,
      } as const;
    }),
  }),

  settings: router({
    providerPresets: protectedProcedure.query(() => {
      return AI_PROVIDER_PRESETS;
    }),

    getAiConfig: protectedProcedure.query(async ({ ctx }) => {
      const setting = await dbHelpers.getUserAiSettingByUserId(ctx.user.id);
      return toUserAiConfigPublic(setting);
    }),

    saveAiConfig: protectedProcedure
      .input(
        z.object({
          providerId: providerIdSchema,
          enabled: z.boolean().default(true),
          baseUrl: z.string().min(1).max(500),
          model: z.string().min(1).max(180),
          apiKey: z.string().max(2000).optional(),
          clearApiKey: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const preset = AI_PROVIDER_PRESET_MAP[input.providerId];
        const existing = await dbHelpers.getUserAiSettingByUserId(ctx.user.id);
        const nextBaseUrl = normalizeProviderBaseUrl(input.baseUrl || preset.defaultBaseUrl);
        const nextModel = input.model.trim() || preset.defaultModel;
        assertProviderBaseUrl({
          providerId: input.providerId,
          baseUrl: nextBaseUrl,
        });

        const apiKeyInput = input.apiKey?.trim();
        let apiKeyEncrypted: string | null;
        if (input.clearApiKey) {
          apiKeyEncrypted = null;
        } else if (apiKeyInput && apiKeyInput.length > 0) {
          apiKeyEncrypted = encryptSecret(apiKeyInput);
        } else {
          apiKeyEncrypted = existing?.apiKeyEncrypted ?? null;
        }

        const hasAnyApiKey = Boolean(apiKeyEncrypted && apiKeyEncrypted.trim().length > 0);
        const nextEnabled = input.enabled || Boolean(apiKeyInput && apiKeyInput.length > 0);

        if (nextEnabled && !hasAnyApiKey) {
          throw new Error("启用个人配置前，请填写有效的 API Key");
        }

        await dbHelpers.upsertUserAiSetting({
          userId: ctx.user.id,
          providerId: input.providerId,
          enabled: nextEnabled,
          baseUrl: nextBaseUrl,
          model: nextModel,
          apiKeyEncrypted,
          metadata: {
            providerLabel: preset.label,
            category: preset.category,
          },
        });

        const latest = await dbHelpers.getUserAiSettingByUserId(ctx.user.id);
        return toUserAiConfigPublic(latest);
      }),

    testAiConfig: protectedProcedure
      .input(
        z.object({
          providerId: providerIdSchema,
          baseUrl: z.string().min(1).max(500),
          model: z.string().min(1).max(180),
          apiKey: z.string().max(2000).optional(),
          useSavedApiKey: z.boolean().default(true),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const existing = await dbHelpers.getUserAiSettingByUserId(ctx.user.id);
        const savedKey = input.useSavedApiKey ? decryptSecret(existing?.apiKeyEncrypted) : "";
        const runtimeApiKey = input.apiKey?.trim() || savedKey;
        if (!runtimeApiKey) {
          throw new Error("请先填写 API Key，或保存后再测试");
        }

        const normalizedBaseUrl = normalizeProviderBaseUrl(input.baseUrl);
        assertProviderBaseUrl({
          providerId: input.providerId,
          baseUrl: normalizedBaseUrl,
        });

        const challengeToken = `PF_TEST_${randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase()}`;

        const runtimeConfig: LLMRuntimeConfig = {
          apiKey: runtimeApiKey,
          apiUrl: normalizedBaseUrl,
          model: input.model.trim(),
        };

        const response = await invokeLLM({
          runtimeConfig,
          maxTokens: 32,
          messages: [
            {
              role: "system",
              content: "你是连接测试助手。只输出用户给出的 token，禁止输出其他内容。",
            },
            {
              role: "user",
              content: `请只回复以下 token：${challengeToken}`,
            },
          ],
        });

        const preview = readChoiceText(response.choices[0]?.message?.content).trim();
        if (!preview || !preview.includes(challengeToken)) {
          throw new Error("连接请求已到达模型，但返回内容未通过校验，请检查模型名称或网关兼容性");
        }

        return {
          ok: true,
          preview: "连接测试成功（响应校验通过）",
        } as const;
      }),
  }),

  // ProductFlow routers
  projects: router({
    // 获取用户的所有项目
    list: protectedProcedure.query(async ({ ctx }) => {
      return dbHelpers.getProjectsByUserId(ctx.user.id);
    }),

    // 创建新项目
    create: protectedProcedure
      .input(
        z.object({
          title: z.string().min(1).max(255),
          rawRequirement: z.string().optional().default(""),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const title = input.title.trim();
        if (!title) {
          throw new Error("请填写项目标题");
        }
        const rawRequirement = input.rawRequirement.trim();
        const project = await dbHelpers.createProjectWithSteps(
          ctx.user.id,
          title,
          rawRequirement
        );
        return project;
      }),

    // 获取项目详情
    get: protectedProcedure
      .input(z.object({ projectId: z.number() }))
      .query(async ({ ctx, input }) => {
        return dbHelpers.getProjectById(input.projectId, ctx.user.id);
      }),

    // 删除项目
    delete: protectedProcedure
      .input(z.object({ projectId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        await dbHelpers.deleteProject(input.projectId, ctx.user.id);
        return { success: true };
      }),
  }),

  workflow: router({
    // 上传生命周期资产（文档/图片/原型等）
    uploadAsset: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8).optional(),
          scope: z.enum(["project", "step"]).optional(),
          assetType: z.enum(["document", "image", "prototype", "other"]).optional(),
          fileName: z.string().min(1).max(255),
          mimeType: z.string().min(1).max(160),
          base64Data: z.string().min(1),
          sourceLabel: z.string().max(120).optional(),
          note: z.string().max(2000).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }

        const base64 = input.base64Data.includes(",")
          ? input.base64Data.split(",").pop() ?? ""
          : input.base64Data;
        const fileBuffer = Buffer.from(base64, "base64");

        if (!fileBuffer || fileBuffer.length === 0) {
          throw new Error("Invalid file data");
        }
        if (fileBuffer.length > MAX_UPLOAD_BYTES) {
          throw new Error("File too large. Max 15MB per upload.");
        }

        const normalizedName = sanitizeFileName(input.fileName);
        const keyPrefix = `productflow/${project.id}/assets/${new Date()
          .toISOString()
          .replace(/[:.]/g, "-")}`;
        const storageKey = `${keyPrefix}-${Math.random()
          .toString(36)
          .slice(2, 10)}-${normalizedName}`;

        const stored = await storagePut(storageKey, fileBuffer, input.mimeType);

        const assetType = input.assetType ?? inferAssetType(input.mimeType);
        const asset = await dbHelpers.appendWorkflowAsset({
          projectId: input.projectId,
          stepNumber: input.stepNumber,
          scope: input.scope ?? (typeof input.stepNumber === "number" ? "step" : "project"),
          assetType,
          fileName: normalizedName,
          mimeType: input.mimeType,
          fileSize: fileBuffer.length,
          storageKey: stored.key,
          sourceLabel: input.sourceLabel,
          note: input.note,
        });

        await dbHelpers.appendWorkflowArtifact({
          projectId: input.projectId,
          stepNumber: input.stepNumber,
          artifactType: "conversation_note",
          source: "user",
          visibility: "both",
          title: `上传资产 · ${normalizedName}`,
          content: [
            `assetType=${assetType}`,
            `scope=${asset.scope}`,
            `mimeType=${asset.mimeType}`,
            `fileSize=${asset.fileSize}`,
            input.note ? `note=${input.note}` : "",
          ]
            .filter(Boolean)
            .join("\n"),
          payload: {
            assetId: asset.id,
            storageKey: asset.storageKey,
          },
        });

        return {
          asset: {
            ...asset,
            url: stored.url,
          },
        } as const;
      }),

    // 获取步骤/项目的已上传资产
    getAssets: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8).optional(),
          limit: z.number().min(1).max(5000).optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }

        const assets = await dbHelpers.getWorkflowAssetsWithUrls({
          projectId: input.projectId,
          stepNumber: input.stepNumber,
          limit: input.limit ?? 120,
        });
        return {
          items: assets,
        } as const;
      }),

    // 获取生命周期资产（含每轮草稿/审查/定稿/变更分析等）
    getArtifacts: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8).optional(),
          limit: z.number().min(1).max(5000).optional(),
        })
      )
      .query(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }

        const artifacts = await dbHelpers.getWorkflowArtifacts({
          projectId: input.projectId,
          stepNumber: input.stepNumber,
          limit: input.limit ?? 160,
        });

        return {
          items: artifacts,
        } as const;
      }),

    // 导出 PRD（Markdown 文件）
    exportPrd: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }

        const steps = await dbHelpers.getWorkflowStepsByProjectId(input.projectId);
        const exportedAt = new Date();
        const markdown = buildPrdMarkdown({
          project,
          steps,
          exportedAt,
        });

        const fileTimestamp = formatExportTimestampForFileName(exportedAt);
        const exportedFileName = `${sanitizeFileName(project.title)}-PRD-${fileTimestamp}.md`;
        const storageKey = `productflow/${project.id}/exports/${fileTimestamp}-${Math.random()
          .toString(36)
          .slice(2, 10)}-${exportedFileName}`;

        const stored = await storagePut(
          storageKey,
          markdown,
          "text/markdown; charset=utf-8"
        );

        const asset = await dbHelpers.appendWorkflowAsset({
          projectId: input.projectId,
          assetType: "document",
          scope: "project",
          fileName: exportedFileName,
          mimeType: "text/markdown",
          fileSize: Buffer.byteLength(markdown, "utf8"),
          storageKey: stored.key,
          sourceLabel: "prd_export",
          note: "自动导出的 PRD 文档",
        });

        await dbHelpers.appendWorkflowArtifact({
          projectId: input.projectId,
          artifactType: "conversation_note",
          source: "system",
          visibility: "both",
          title: `导出 PRD · ${exportedFileName}`,
          content: [
            `assetId=${asset.id}`,
            `storageKey=${asset.storageKey}`,
            `fileName=${exportedFileName}`,
          ].join("\n"),
          payload: {
            assetId: asset.id,
            storageKey: asset.storageKey,
            fileName: exportedFileName,
          },
        });

        return {
          fileName: exportedFileName,
          mimeType: "text/markdown",
          content: markdown,
          url: stored.url,
          assetId: asset.id,
        } as const;
      }),

    // 分析变更请求：判断应从哪一步重跑、影响哪些步骤
    analyzeChangeRequest: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          changeRequest: z.string().min(1),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const runtimeConfig = await resolveUserLlmRuntimeConfigOrThrow(ctx.user.id);
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }

        const steps = await dbHelpers.getWorkflowStepsByProjectId(input.projectId);

        await dbHelpers.appendWorkflowArtifact({
          projectId: input.projectId,
          artifactType: "change_request",
          source: "user",
          visibility: "both",
          title: "用户变更请求",
          content: input.changeRequest,
          payload: {
            atStep: project.currentStep,
          },
        });

        const analysis = await analyzeChangeImpact({
          projectId: input.projectId,
          projectTitle: project.title,
          rawRequirement: project.rawRequirement,
          changeRequest: input.changeRequest,
          steps: steps.map((step) => ({
            stepNumber: step.stepNumber,
            status: step.status,
            output: step.output ?? null,
          })),
        }, runtimeConfig);

        await dbHelpers.appendWorkflowArtifact({
          projectId: input.projectId,
          stepNumber: analysis.recommendedStartStep,
          artifactType: "change_analysis",
          source: "agent",
          visibility: "both",
          title: "变更影响分析",
          content: [
            `建议起步步骤: Step ${analysis.recommendedStartStep + 1} ${getStepName(analysis.recommendedStartStep)}`,
            `影响步骤: ${analysis.impactedSteps.map((step) => `Step ${step + 1}`).join(", ")}`,
            `原因: ${analysis.reason}`,
            `摘要: ${analysis.summary}`,
          ].join("\n"),
          payload: analysis,
        });

        return analysis;
      }),

    // 采纳变更分析并从指定步骤继续迭代
    applyChangePlan: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          startStep: z.number().min(0).max(8),
          changeRequest: z.string().min(1).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }

        await dbHelpers.resetWorkflowFromStep(input.projectId, input.startStep);
        await dbHelpers.updateProjectStep(input.projectId, input.startStep, "in_progress");

        if (input.changeRequest) {
          await dbHelpers.addConversationMessage(
            input.projectId,
            input.startStep,
            "system",
            `变更迭代上下文：${input.changeRequest}`
          );
          await dbHelpers.appendWorkflowArtifact({
            projectId: input.projectId,
            stepNumber: input.startStep,
            artifactType: "conversation_note",
            source: "system",
            visibility: "both",
            title: `Step ${input.startStep + 1} 变更上下文`,
            content: input.changeRequest,
          });
        }

        return {
          success: true,
          startStep: input.startStep,
        } as const;
      }),

    // 获取步骤的 Agent 执行轨迹（最新一轮）
    getAgentTrace: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
        })
      )
      .query(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }

        const run = await dbHelpers.getLatestAgentRunByStep(
          input.projectId,
          input.stepNumber
        );
        if (!run) {
          return {
            run: null,
            actions: [],
          } as const;
        }

        const actions = await dbHelpers.getAgentActionsByRunId(run.id);
        return {
          run,
          actions,
        };
      }),

    // 获取步骤的对话历史
    getConversation: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
        })
      )
      .query(async ({ ctx, input }) => {
        // 验证项目所有权
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }
        return dbHelpers.getConversationHistory(
          input.projectId,
          input.stepNumber
        );
      }),

    // 获取项目全流程对话时间线（跨步骤连续）
    getConversationTimeline: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
        })
      )
      .query(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }
        return dbHelpers.getProjectConversationHistory(input.projectId);
      }),

    // 在步骤内继续对话（多轮打磨）
    continueConversation: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
          userMessage: z.string().min(1),
          mode: z.enum(["auto", "ask", "do"]).optional().default("auto"),
          requestId: z
            .string()
            .trim()
            .min(8)
            .max(128)
            .regex(/^[a-zA-Z0-9_-]+$/)
            .optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const requestId = input.requestId || randomUUID().replace(/-/g, "");
        const abortController = new AbortController();
        const abortKey = buildConversationAbortKey({
          userId: ctx.user.id,
          projectId: input.projectId,
          stepNumber: input.stepNumber,
          requestId,
        });
        const registered = registerConversationAbortController(
          abortKey,
          abortController
        );
        if (!registered) {
          throw new Error("对话请求冲突，请重试。");
        }
        try {
          const runtimeConfig = await resolveUserLlmRuntimeConfigOrThrow(ctx.user.id);
          // 验证项目所有权
          const project = await dbHelpers.getProjectById(
            input.projectId,
            ctx.user.id
          );
          if (!project) {
            throw new Error("Project not found");
          }

          const normalizedMessage = input.userMessage.trim();
          if (!normalizedMessage) {
            throw new Error("请输入内容");
          }
          // 兼容旧版 ask/do 入参，但服务端统一走 auto 逻辑。
          const normalizedMode = "auto" as const;

          let seededRawRequirement = project.rawRequirement;
          if (input.stepNumber === 0 && !project.rawRequirement.trim()) {
            seededRawRequirement = normalizedMessage;
            await dbHelpers.updateProjectRawRequirement(input.projectId, seededRawRequirement);
          }

          // 获取完整对话历史（先不落用户消息，避免失败后重试产生重复 user message）
          const history = await dbHelpers.getConversationHistory(
            input.projectId,
            input.stepNumber
          );

          // 调用 AI 继续对话
          const step = await dbHelpers.getWorkflowStep(
            input.projectId,
            input.stepNumber
          );
          if (!step) {
            throw new Error("Step not found");
          }

          let continueInput: Record<string, any>;
          if (step.output) {
            continueInput = step.output;
          } else if (input.stepNumber === 0) {
            continueInput = { rawRequirement: seededRawRequirement };
          } else {
            const prevStep = await dbHelpers.getWorkflowStep(
              input.projectId,
              input.stepNumber - 1
            );
            continueInput = prevStep?.output ?? { text: seededRawRequirement };
          }

          continueInput = {
            ...continueInput,
            latestUserInstruction: normalizedMessage,
          };

          // 快速续聊改写：不重跑完整状态机，避免慢和中间产物噪音
          const draftHistory = [
            ...history,
            {
              role: "user",
              content: normalizedMessage,
            },
          ];

          const runtimeConfigWithSignal: LLMRuntimeConfig = {
            ...runtimeConfig,
            signal: abortController.signal,
          };

          const result = await continueWorkflowStepConversation(
            input.projectId,
            input.stepNumber,
            continueInput,
            normalizedMessage,
            draftHistory,
            runtimeConfigWithSignal
          );

          if (!result.success || !result.output) {
            const message = result.error || "对话失败";
            if (isAbortLikeErrorMessage(message)) {
              throw new Error("对话已中断");
            }
            throw new Error(message);
          }

          await dbHelpers.addConversationMessage(
            input.projectId,
            input.stepNumber,
            "user",
            normalizedMessage
          );

          // 保存 AI 回复
          if (result.output?.text) {
            const outputText = result.output.text || "";
            await dbHelpers.addConversationMessage(
              input.projectId,
              input.stepNumber,
              "assistant",
              outputText
            );

            if (
              shouldPersistConversationOutputArtifact({
                userMessage: normalizedMessage,
                outputText,
              })
            ) {
              await dbHelpers.appendWorkflowArtifact({
                projectId: input.projectId,
                stepNumber: input.stepNumber,
                artifactType: "step_output",
                source: "agent",
                visibility: "both",
                title: `Step ${input.stepNumber + 1} 输出`,
                content: outputText,
                payload: {
                  userMessage: normalizedMessage,
                  requestedMode: input.mode,
                  mode: normalizedMode,
                  output: result.output,
                },
              });
            }
          }

          // 更新步骤输出
          await dbHelpers.updateWorkflowStep(step.id, {
            input: step.input ?? continueInput,
            output: result.output,
            status: "completed",
          });

          if (project.status !== "completed") {
            await dbHelpers.updateProjectStep(
              input.projectId,
              Math.max(project.currentStep, input.stepNumber),
              "in_progress"
            );
          }

          return {
            ...result,
            requestId,
          };
        } finally {
          releaseConversationAbortController(abortKey, abortController);
        }
      }),

    abortConversation: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
          requestId: z
            .string()
            .trim()
            .min(8)
            .max(128)
            .regex(/^[a-zA-Z0-9_-]+$/),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }

        const abortKey = buildConversationAbortKey({
          userId: ctx.user.id,
          projectId: input.projectId,
          stepNumber: input.stepNumber,
          requestId: input.requestId,
        });

        return {
          success: true,
          aborted: abortConversationRequest(abortKey),
        } as const;
      }),

    // 跳过步骤
    skipStep: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
          source: z.string().max(120).optional(),
          owner: z.string().max(120).optional(),
          evidence: z.string().max(2000).optional(),
          completedAt: z.string().max(120).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        // 验证项目所有权
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }

        const step = await dbHelpers.getWorkflowStep(
          input.projectId,
          input.stepNumber
        );
        if (!step) {
          throw new Error("Step not found");
        }

        if (!input.evidence?.trim()) {
          throw new Error("请填写外部完成依据（evidence）后再跳过步骤");
        }

        const record = normalizeExternalCompletionRecord({
          source: input.source,
          owner: input.owner,
          evidence: input.evidence,
          completedAt: input.completedAt,
        });
        await markStepAsExternalCompletion({
          projectId: input.projectId,
          stepId: step.id,
          stepNumber: input.stepNumber,
          record,
        });

        // 更新项目当前步骤
        if (project.currentStep === input.stepNumber) {
          await dbHelpers.updateProjectStep(
            input.projectId,
            input.stepNumber + 1,
            "in_progress"
          );
        }

        return { success: true };
      }),

    // 跨步跳转（允许，但中间步骤必须有有效产物或补登记外部完成信息）
    jumpStep: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          targetStep: z.number().min(0).max(8),
          reason: z.string().max(2000).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }

        const currentStep = Math.max(0, Math.min(project.currentStep, 8));
        if (input.targetStep === currentStep) {
          return { success: true, currentStep, targetStep: input.targetStep, externalRegistered: [] as number[] };
        }
        if (input.targetStep < currentStep) {
          throw new Error("回改请使用“回到第N步重做”，系统会做影响分析并重置后续步骤");
        }
        if (input.targetStep - currentStep > 2) {
          throw new Error(
            `当前仅允许前跳最多 2 步。请先完成 Step ${currentStep + 1} 到 Step ${currentStep + 2} 的关键产物后再继续跳步。`
          );
        }

        const externalRegistered: number[] = [];
        for (let stepNumber = currentStep; stepNumber < input.targetStep; stepNumber += 1) {
          const stepRule = getStepGateRule(stepNumber);
          let step = await dbHelpers.getWorkflowStep(input.projectId, stepNumber);
          if (!step) {
            step = await dbHelpers.createWorkflowStep(input.projectId, stepNumber);
          }

          if (!isStepOutputEffective(step.output)) {
            if (stepRule.required) {
              throw new Error(
                `Step ${stepNumber + 1}（${getStepName(stepNumber)}）是必做步骤，当前无有效产物，不能跳过。`
              );
            }
            const record = normalizeExternalCompletionRecord({
              source: "external",
              owner: ctx.user.name || ctx.user.email || `user-${ctx.user.id}`,
              evidence:
                input.reason?.trim() ||
                `用户确认跨步到 Step ${input.targetStep + 1}，当前可选步骤跳过并留痕`,
            });
            await markStepAsExternalCompletion({
              projectId: input.projectId,
              stepId: step.id,
              stepNumber,
              record,
            });
            externalRegistered.push(stepNumber);
            continue;
          }

          const quality = evaluateStepOutputQuality(stepNumber, step.output);
          if (!quality.passed) {
            throw new Error(
              `Step ${stepNumber + 1}（${getStepName(stepNumber)}）未达到跳步标准：${quality.missing.join("；")}`
            );
          }

          if (step.status !== "completed") {
            await dbHelpers.updateWorkflowStep(step.id, { status: "completed" });
          }
        }

        await dbHelpers.updateProjectStep(
          input.projectId,
          input.targetStep,
          "in_progress"
        );

        const targetStepRecord = await dbHelpers.getWorkflowStep(
          input.projectId,
          input.targetStep
        );
        if (!targetStepRecord) {
          await dbHelpers.createWorkflowStep(input.projectId, input.targetStep);
        }

        const nextStepConversation = await dbHelpers.getConversationHistory(
          input.projectId,
          input.targetStep
        );
        if (nextStepConversation.length === 0) {
          await dbHelpers.addConversationMessage(
            input.projectId,
            input.targetStep,
            "system",
            [
              `已进入 Step ${input.targetStep + 1}（${getStepName(input.targetStep)}）。`,
              externalRegistered.length > 0
                ? `系统已为中间 ${externalRegistered.length} 个步骤登记“外部完成”留痕。`
                : "中间步骤均已具备有效产物。",
              "你可以继续输入修改意见，或输入“进入下一步”。",
            ].join("")
          );
        }

        return {
          success: true,
          currentStep,
          targetStep: input.targetStep,
          externalRegistered,
        } as const;
      }),
    // 获取项目的所有步骤
    getSteps: protectedProcedure
      .input(z.object({ projectId: z.number() }))
      .query(async ({ ctx, input }) => {
        const project = await dbHelpers.getProjectById(input.projectId, ctx.user.id);
        if (!project) {
          throw new Error("Project not found");
        }
        return dbHelpers.ensureWorkflowStepsByProjectId(input.projectId);
      }),

    // 执行指定步骤
    executeStep: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const runtimeConfig = await resolveUserLlmRuntimeConfigOrThrow(ctx.user.id);
        // 获取项目
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }

        // 获取或创建步骤记录
        let step = await dbHelpers.getWorkflowStep(
          input.projectId,
          input.stepNumber
        );
        if (!step) {
          step = await dbHelpers.createWorkflowStep(
            input.projectId,
            input.stepNumber
          );
        }

        // 更新状态为 processing
        await dbHelpers.updateWorkflowStep(step.id, { status: "processing" });

        // 准备输入数据
        let stepInput: Record<string, any>;
        if (input.stepNumber === 0) {
          // 第一步使用原始需求
          if (!project.rawRequirement.trim()) {
            throw new Error("请先在对话框输入原始需求");
          }
          stepInput = { rawRequirement: project.rawRequirement };
        } else {
          // 后续步骤使用前一步的输出
          const prevStep = await dbHelpers.getWorkflowStep(
            input.projectId,
            input.stepNumber - 1
          );
          if (!prevStep || !prevStep.output) {
            throw new Error(
              `Previous step (${input.stepNumber - 1}) not completed`
            );
          }
          stepInput = prevStep.output;
        }

        // 执行 AI 生成
        const result = await executeWorkflowStep(
          input.projectId,
          input.stepNumber,
          stepInput,
          undefined,
          runtimeConfig
        );

        if (result.success && result.output) {
          // 更新步骤状态为 completed
          await dbHelpers.updateWorkflowStep(step.id, {
            status: "completed",
            input: stepInput,
            output: result.output,
          });

          // 更新项目的当前步骤
          await dbHelpers.updateProjectStep(
            input.projectId,
            input.stepNumber,
            "in_progress"
          );

          return { success: true, output: result.output };
        } else {
          // 更新步骤状态为 error
          await dbHelpers.updateWorkflowStep(step.id, {
            status: "error",
            errorMessage: result.error || "Unknown error",
          });
          throw new Error(result.error || "Failed to execute step");
        }
      }),

    // 确认步骤并进入下一步
    confirmStep: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
          source: z.string().max(120).optional(),
          owner: z.string().max(120).optional(),
          evidence: z.string().max(2000).optional(),
          completedAt: z.string().max(120).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        // 验证项目所有权
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }

        const stepRule = getStepGateRule(input.stepNumber);

        // 确保当前步骤存在并标记完成（即使用户只是口令推进）
        let currentStepRecord = await dbHelpers.getWorkflowStep(
          input.projectId,
          input.stepNumber
        );
        if (!currentStepRecord) {
          currentStepRecord = await dbHelpers.createWorkflowStep(
            input.projectId,
            input.stepNumber
          );
        }

        if (!isStepOutputEffective(currentStepRecord.output)) {
          if (!stepRule.required) {
            const record = normalizeExternalCompletionRecord({
              source: input.source || "optional-skip",
              owner: input.owner,
              evidence:
                input.evidence?.trim() ||
                `用户确认跳过可选步骤 Step ${input.stepNumber + 1}（${getStepName(input.stepNumber)}）`,
              completedAt: input.completedAt,
            });
            await markStepAsExternalCompletion({
              projectId: input.projectId,
              stepId: currentStepRecord.id,
              stepNumber: input.stepNumber,
              record,
            });
          } else if (!input.evidence?.trim()) {
            throw new Error("当前步骤尚无有效产出，不能进入下一步。若已在外部完成，请补充 evidence 后再确认");
          } else {
            const record = normalizeExternalCompletionRecord({
              source: input.source,
              owner: input.owner,
              evidence: input.evidence,
              completedAt: input.completedAt,
            });
            await markStepAsExternalCompletion({
              projectId: input.projectId,
              stepId: currentStepRecord.id,
              stepNumber: input.stepNumber,
              record,
            });
          }
        } else if (currentStepRecord.status !== "completed") {
          await dbHelpers.updateWorkflowStep(currentStepRecord.id, {
            status: "completed",
          });
        }

        currentStepRecord = await dbHelpers.getWorkflowStep(
          input.projectId,
          input.stepNumber
        );
        const quality = evaluateStepOutputQuality(
          input.stepNumber,
          currentStepRecord?.output as Record<string, any> | null | undefined
        );
        if (!quality.passed) {
          throw new Error(
            `Step ${input.stepNumber + 1}（${getStepName(input.stepNumber)}）尚未达标：${quality.missing.join("；")}`
          );
        }

        // 更新项目当前步骤
        const nextStep = input.stepNumber + 1;
        const newStatus = nextStep >= 9 ? "completed" : "in_progress";
        await dbHelpers.updateProjectStep(
          input.projectId,
          nextStep,
          newStatus
        );

        // 进入下一步时注入一条轻量上下文消息，避免新步骤空白
        if (nextStep < 9) {
          const existingNextStep = await dbHelpers.getWorkflowStep(
            input.projectId,
            nextStep
          );
          if (!existingNextStep) {
            await dbHelpers.createWorkflowStep(
              input.projectId,
              nextStep
            );
          }

          const nextStepConversation = await dbHelpers.getConversationHistory(
            input.projectId,
            nextStep
          );
          if (nextStepConversation.length === 0) {
            await dbHelpers.addConversationMessage(
              input.projectId,
              nextStep,
              "system",
              `已进入 Step ${nextStep + 1}（${getStepName(nextStep)}）。你可以继续提出修改意见，或输入“进入下一步”。`
            );
          }
        }

        return { success: true, nextStep };
      }),

    // 更新步骤输出（用户手动编辑）
    updateStepOutput: protectedProcedure
      .input(
        z.object({
          projectId: z.number(),
          stepNumber: z.number().min(0).max(8),
          output: z.record(z.string(), z.any()),
        })
      )
      .mutation(async ({ ctx, input }) => {
        // 验证项目所有权
        const project = await dbHelpers.getProjectById(
          input.projectId,
          ctx.user.id
        );
        if (!project) {
          throw new Error("Project not found");
        }

        const step = await dbHelpers.getWorkflowStep(
          input.projectId,
          input.stepNumber
        );
        if (!step) {
          throw new Error("Step not found");
        }

        await dbHelpers.updateWorkflowStep(step.id, {
          output: input.output,
          status: "completed",
        });

        await dbHelpers.appendWorkflowArtifact({
          projectId: input.projectId,
          stepNumber: input.stepNumber,
          artifactType: "step_output",
          source: "user",
          visibility: "both",
          title: `Step ${input.stepNumber + 1} 手工更新输出`,
          content: String(input.output?.text ?? JSON.stringify(input.output, null, 2)),
          payload: input.output,
        });

        return { success: true };
      }),
  }),
});

export type AppRouter = typeof appRouter;
