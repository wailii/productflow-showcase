import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { trpc } from "@/lib/trpc";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  Gauge,
  Loader2,
  ListChecks,
  MessageSquareMore,
  Plus,
  RefreshCcw,
  ScrollText,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Waypoints,
  X,
} from "lucide-react";
import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Link, useLocation } from "wouter";

const ROTATING_WORDS = ["讨论", "争论", "猜测", "返工", "拖延"];

const LANDING_PROBLEMS = [
  {
    title: "需求信息散",
    desc: "群聊、文档、会议纪要分散，版本口径经常冲突。",
  },
  {
    title: "对话不可控",
    desc: "AI回复看似聪明，但缺乏可追溯过程与可回改节点。",
  },
  {
    title: "交付难落地",
    desc: "最后只剩聊天记录，无法直接进入研发排期与执行。",
  },
] as const;

const LANDING_METHOD = [
  {
    title: "先澄清，再生成",
    desc: "围绕约束、目标、边界提问，不让模型带着误解推进。",
    icon: MessageSquareMore,
  },
  {
    title: "主线推进，分支修正",
    desc: "主对话负责推进进度，分支对话负责回改与验证。",
    icon: Waypoints,
  },
  {
    title: "对话沉淀成产物",
    desc: "每轮输出都可沉淀为可交付文档，而不是停留在消息里。",
    icon: FileCheck2,
  },
] as const;

const LANDING_PROOF = [
  { label: "标准化流程", value: "9 Step", note: "澄清 -> 设计 -> 交付" },
  { label: "阶段结构", value: "3 Phases", note: "连续推进、逐步收敛" },
  { label: "结果导向", value: "PRD Ready", note: "可直接进入研发流程" },
] as const;

const LANDING_SIGNALS = [
  "上下文可见（模式/作用域/来源）",
  "失败可恢复（重试/编辑重发）",
  "开源可扩展（步骤/命令可自定义）",
] as const;

const LANDING_DELIVERABLES = [
  {
    title: "需求澄清清单",
    desc: "先锁定约束与目标，避免带着误解进入设计。",
    icon: ClipboardCheck,
  },
  {
    title: "功能优先级列表",
    desc: "把讨论转为可执行 backlog，明确先后顺序与边界。",
    icon: ListChecks,
  },
  {
    title: "可评审 PRD",
    desc: "输出结构化文档，包含回改轨迹与决策依据。",
    icon: ScrollText,
  },
] as const;

const motionFadeUp = {
  hidden: { opacity: 0, y: 20 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.45, ease: "easeOut" as const },
  },
};

const FLOW_PHASES = [
  {
    id: "01",
    name: "需求对齐",
    steps: [
      {
        title: "目标与约束澄清",
        desc: "锁定业务目标、边界限制和关键假设，先把需求讲清楚。",
        output: "澄清纪要",
      },
      {
        title: "用户/场景/问题定义",
        desc: "明确目标用户、核心场景与痛点，形成统一问题定义。",
        output: "问题定义卡",
      },
      {
        title: "成功指标与范围冻结",
        desc: "定义成功指标并冻结范围，明确“做什么/不做什么”。",
        output: "范围冻结清单（含不做）",
      },
    ],
  },
  {
    id: "02",
    name: "方案定义",
    steps: [
      {
        title: "功能拆解与优先级",
        desc: "将范围拆解为可执行功能模块，并形成优先级分层。",
        output: "功能 Backlog",
      },
      {
        title: "核心流程与异常流程",
        desc: "梳理主流程与失败恢复流程，确保关键链路可落地。",
        output: "流程与异常清单",
      },
      {
        title: "数据模型与接口契约",
        desc: "明确核心实体、字段和接口输入输出契约。",
        output: "数据与 API 契约",
      },
    ],
  },
  {
    id: "03",
    name: "交付封板",
    steps: [
      {
        title: "交互规范与原型（可选）",
        desc: "可选输出交互规范与原型稿，用于评审与演示。",
        output: "交互规范稿",
      },
      {
        title: "PRD 组装主稿",
        desc: "汇总前序产物，形成结构化、可评审的 PRD 主稿。",
        output: "PRD 主稿",
      },
      {
        title: "上线前检查包",
        desc: "补齐测试、监控、健康检查与回滚预案（不执行部署）。",
        output: "上线检查包",
      },
    ],
  },
] as const;

function formatDate(value: string | Date | null | undefined) {
  if (!value) return "--";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  try {
    return new Intl.DateTimeFormat("zh-CN", {
      month: "2-digit",
      day: "2-digit",
    }).format(date);
  } catch {
    return "--";
  }
}

export default function Home() {
  const [, setLocation] = useLocation();
  const {
    user,
    loading: authLoading,
    isAuthenticated,
    logout,
    refresh,
  } = useAuth();

  const [rotatingWordIndex, setRotatingWordIndex] = useState(0);
  const [isWordVisible, setIsWordVisible] = useState(true);

  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isAuthDialogOpen, setIsAuthDialogOpen] = useState(false);

  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [isAuthSubmitting, setIsAuthSubmitting] = useState(false);
  const [showAuthSlowHint, setShowAuthSlowHint] = useState(false);

  const [title, setTitle] = useState("");

  const [projectKeyword, setProjectKeyword] = useState("");
  const [projectFilter, setProjectFilter] = useState<
    "all" | "in_progress" | "completed" | "draft"
  >("all");

  const {
    data: projects,
    isLoading: projectsLoading,
    refetch,
  } = trpc.projects.list.useQuery(undefined, {
    enabled: isAuthenticated,
  });

  const createProject = trpc.projects.create.useMutation({
    onSuccess: createdProject => {
      toast.success("项目创建成功");
      setIsCreateDialogOpen(false);
      setTitle("");
      void refetch();
      if (createdProject?.id) {
        setLocation(`/project/${createdProject.id}`);
      }
    },
    onError: error => {
      toast.error(`创建失败: ${error.message}`);
    },
  });

  const deleteProject = trpc.projects.delete.useMutation({
    onSuccess: () => {
      toast.success("项目已删除");
      void refetch();
    },
    onError: error => {
      toast.error(`删除失败: ${error.message}`);
    },
  });

  const metrics = useMemo(() => {
    const list = projects ?? [];
    const completed = list.filter(item => item.status === "completed").length;
    const inProgress = list.filter(
      item => item.status === "in_progress"
    ).length;
    const completionRate =
      list.length > 0 ? Math.round((completed / list.length) * 100) : 0;

    return {
      total: list.length,
      inProgress,
      completionRate,
    };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const keyword = projectKeyword.trim().toLowerCase();

    return (projects ?? []).filter(project => {
      const titleText = String(project.title ?? "");
      const requirementText = String(project.rawRequirement ?? "");
      const matchesFilter =
        projectFilter === "all"
          ? true
          : projectFilter === "draft"
            ? project.status !== "completed" && project.status !== "in_progress"
            : project.status === projectFilter;

      if (!matchesFilter) return false;
      if (!keyword) return true;

      return (
        titleText.toLowerCase().includes(keyword) ||
        requirementText.toLowerCase().includes(keyword)
      );
    });
  }, [projects, projectFilter, projectKeyword]);

  const recentProjects = useMemo(() => {
    return [...(projects ?? [])]
      .sort((a, b) => {
        const aTime = new Date(a.updatedAt).getTime();
        const bTime = new Date(b.updatedAt).getTime();
        const safeATime = Number.isFinite(aTime) ? aTime : 0;
        const safeBTime = Number.isFinite(bTime) ? bTime : 0;
        return safeBTime - safeATime;
      })
      .slice(0, 5);
  }, [projects]);

  useEffect(() => {
    if (isAuthenticated) return;

    const timer = window.setInterval(() => {
      setIsWordVisible(false);
      window.setTimeout(() => {
        setRotatingWordIndex(prev => (prev + 1) % ROTATING_WORDS.length);
        setIsWordVisible(true);
      }, 200);
    }, 2500);

    return () => window.clearInterval(timer);
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const root = document.querySelector<HTMLElement>(".pf-landing-v2");
    if (!root) return;

    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.32;
    let currentX = targetX;
    let currentY = targetY;
    let raf = 0;

    const animate = () => {
      currentX += (targetX - currentX) * 0.08;
      currentY += (targetY - currentY) * 0.08;

      root.style.setProperty("--v2-mx", `${currentX}px`);
      root.style.setProperty("--v2-my", `${currentY}px`);

      const shiftX = (currentX / window.innerWidth - 0.5) * 10;
      const shiftY = (currentY / window.innerHeight - 0.5) * 10;
      root.style.setProperty("--v2-grid-x", `${-shiftX}px`);
      root.style.setProperty("--v2-grid-y", `${-shiftY}px`);

      raf = window.requestAnimationFrame(animate);
    };

    const onMouseMove = (event: MouseEvent) => {
      targetX = event.clientX;
      targetY = event.clientY;
    };

    const onMouseLeave = () => {
      targetX = window.innerWidth * 0.5;
      targetY = window.innerHeight * 0.32;
    };

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    window.addEventListener("mouseleave", onMouseLeave);
    raf = window.requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseleave", onMouseLeave);
      window.cancelAnimationFrame(raf);
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) return;
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const cards = Array.from(
      document.querySelectorAll<HTMLElement>(".pf-v2-tilt")
    );
    const cleanups: Array<() => void> = [];

    for (const card of cards) {
      let raf = 0;
      let targetRX = 0;
      let targetRY = 0;
      let currentRX = 0;
      let currentRY = 0;

      const maxTilt = Number(card.dataset.tiltMax ?? "5");

      const animate = () => {
        currentRX += (targetRX - currentRX) * 0.15;
        currentRY += (targetRY - currentRY) * 0.15;

        card.style.setProperty("--tilt-rx", `${currentRX.toFixed(2)}deg`);
        card.style.setProperty("--tilt-ry", `${currentRY.toFixed(2)}deg`);

        if (
          Math.abs(targetRX - currentRX) > 0.02 ||
          Math.abs(targetRY - currentRY) > 0.02
        ) {
          raf = window.requestAnimationFrame(animate);
        } else {
          raf = 0;
        }
      };

      const startAnimation = () => {
        if (!raf) {
          raf = window.requestAnimationFrame(animate);
        }
      };

      const onMouseMove = (event: MouseEvent) => {
        const rect = card.getBoundingClientRect();
        const px = (event.clientX - rect.left) / rect.width;
        const py = (event.clientY - rect.top) / rect.height;

        targetRX = (0.5 - py) * 2 * maxTilt;
        targetRY = (px - 0.5) * 2 * maxTilt;

        card.classList.add("is-tilting");
        startAnimation();
      };

      const onMouseLeave = () => {
        targetRX = 0;
        targetRY = 0;
        card.classList.remove("is-tilting");
        startAnimation();
      };

      card.addEventListener("mousemove", onMouseMove);
      card.addEventListener("mouseleave", onMouseLeave);

      cleanups.push(() => {
        card.removeEventListener("mousemove", onMouseMove);
        card.removeEventListener("mouseleave", onMouseLeave);
        if (raf) {
          window.cancelAnimationFrame(raf);
          raf = 0;
        }
      });
    }

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }, [isAuthenticated]);

  const handleLocalAuthSubmit = async () => {
    const email = authEmail.trim();
    const password = authPassword;
    const name = authName.trim();

    if (!email || !password) {
      toast.error("请填写邮箱和密码");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      toast.error("请输入有效邮箱地址");
      return;
    }

    if (password.length < 8) {
      toast.error("密码至少 8 位");
      return;
    }

    if (authMode === "register" && !name) {
      toast.error("注册时请填写姓名");
      return;
    }

    setIsAuthSubmitting(true);
    const endpoint =
      authMode === "register"
        ? "/api/auth/local/register"
        : "/api/auth/local/login";

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify(
          authMode === "register"
            ? {
                name,
                email,
                password,
              }
            : {
                email,
                password,
              }
        ),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        const rawError = String(payload?.error ?? "");
        const normalizedError = (() => {
          if (rawError === "Email already registered") {
            return "该邮箱已注册，请切换到「登录」";
          }
          if (rawError === "Invalid email or password") {
            return "邮箱或密码错误，请检查后重试";
          }
          if (
            rawError === "Invalid register payload" ||
            rawError === "Invalid login payload"
          ) {
            return "邮箱格式或密码不符合要求（密码至少 8 位）";
          }
          if (rawError === "Not Found") {
            return "当前环境未开启本地登录（ENABLE_LOCAL_AUTH=false）";
          }
          if (rawError) return rawError;
          return "登录失败，请稍后重试";
        })();

        if (response.status === 409) {
          setAuthMode("login");
        }
        toast.error(normalizedError);
        return;
      }

      const meResult = await refresh();
      if (!meResult.data) {
        toast.error(
          "认证接口已成功，但会话未生效。请确认只打开同一个端口（不要混用 3000/3001/3002），并关闭浏览器无痕模式后重试。"
        );
        return;
      }

      toast.success(authMode === "register" ? "注册成功" : "登录成功");
      setIsAuthDialogOpen(false);
      setAuthPassword("");
    } catch (error) {
      console.error("[Auth] local auth failed", error);
      const message = error instanceof Error ? error.message : String(error);
      toast.error(`登录失败：${message || "网络请求异常"}`);
    } finally {
      setIsAuthSubmitting(false);
    }
  };

  const handleCreateProject = () => {
    if (!title.trim()) {
      toast.error("请填写项目标题");
      return;
    }
    createProject.mutate({ title: title.trim() });
  };

  const handleDeleteProject = async (
    projectId: number,
    projectTitle: string
  ) => {
    if (deleteProject.isPending) return;
    const confirmed = window.confirm(
      `确定删除项目「${projectTitle}」吗？此操作不可恢复。`
    );
    if (!confirmed) return;
    await deleteProject.mutateAsync({ projectId });
  };

  const openAuthDialog = (mode: "login" | "register" = "login") => {
    setAuthMode(mode);
    setIsAuthDialogOpen(true);
  };

  const getProjectProgress = (status: string, currentStep: number) => {
    if (status === "completed") return 100;
    if (status === "in_progress")
      return Math.min(
        100,
        Math.max(6, Math.round(((currentStep + 1) / 9) * 100))
      );
    return 6;
  };

  const getStatusMeta = (status: string, currentStep: number) => {
    if (status === "completed") {
      return { className: "done", text: "已完成" };
    }

    if (status === "in_progress") {
      return { className: "active", text: `进行中 · Step ${currentStep + 1}` };
    }

    return { className: "draft", text: "草稿" };
  };

  useEffect(() => {
    if (!authLoading) {
      setShowAuthSlowHint(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowAuthSlowHint(true);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [authLoading]);

  if (authLoading) {
    return (
      <div className="pf-page flex min-h-screen items-center justify-center px-4">
        <div className="pf-side-card max-w-md text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-[var(--pf-text-secondary)]" />
          <h3 className="mt-3">正在加载首页</h3>
          <p className="mt-2">
            正在验证登录状态并加载项目列表。
            {showAuthSlowHint ? " 如果长时间停留，请点击重试。" : ""}
          </p>
          <div className="mt-4 flex items-center justify-center gap-2">
            <button
              type="button"
              className="pf-btn-secondary"
              onClick={() => {
                void refresh();
              }}
            >
              重试
            </button>
            <button
              type="button"
              className="pf-btn-primary"
              onClick={() => window.location.reload()}
            >
              刷新页面
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="pf-page pf-landing-v2">
        <header className="pf-v2-nav-wrap">
          <nav className="pf-v2-nav">
            <a href="#hero" className="pf-v2-logo">
              <Sparkles className="h-4 w-4" />
              ProductFlow
            </a>
            <ul className="pf-v2-nav-links">
              <li>
                <a href="#logic">产品逻辑</a>
              </li>
              <li>
                <a href="#flow">流程引擎</a>
              </li>
              <li>
                <a href="#start">开始使用</a>
              </li>
            </ul>
            <button
              type="button"
              className="pf-v2-btn pf-v2-btn-secondary"
              onClick={() => openAuthDialog("login")}
            >
              登录
            </button>
          </nav>
        </header>

        <main className="pf-v2-main">
          <motion.section
            className="pf-v2-hero"
            id="hero"
            variants={motionFadeUp}
            initial="hidden"
            animate="show"
          >
            <motion.div
              className="pf-v2-hero-left pf-v2-tilt"
              variants={motionFadeUp}
              data-tilt-max="4"
            >
              <p className="pf-v2-kicker">开源需求工作流演示</p>
              <h1>
                把需求从
                <span
                  className="pf-v2-rotating"
                  style={{
                    opacity: isWordVisible ? 1 : 0,
                    transform: isWordVisible
                      ? "translateY(0)"
                      : "translateY(-8px)",
                    transition: "opacity 0.2s ease, transform 0.2s ease",
                  }}
                >
                  {ROTATING_WORDS[rotatingWordIndex]}
                </span>
                推进到
                <em>可排期交付</em>
              </h1>
              <p className="pf-v2-sub">
                ProductFlow 是一个开源项目模板：把“对话”升级为“交付链路”，展示 9
                步需求流程如何推进、回改、沉淀。
              </p>
              <div className="pf-v2-actions">
                <button
                  type="button"
                  className="pf-v2-btn pf-v2-btn-primary"
                  onClick={() => openAuthDialog("login")}
                >
                  登录开始
                  <ArrowRight className="h-4 w-4" />
                </button>
                <a href="#flow" className="pf-v2-inline-link">
                  先看流程如何推进
                </a>
              </div>
              <ul className="pf-v2-signal-list">
                {LANDING_SIGNALS.map(signal => (
                  <li key={signal}>
                    <CheckCircle2 className="h-4 w-4" />
                    {signal}
                  </li>
                ))}
              </ul>
            </motion.div>

            <motion.aside
              className="pf-v2-hero-right pf-v2-tilt"
              aria-label="流程预览"
              variants={motionFadeUp}
              data-tilt-max="3.5"
            >
              <div className="pf-v2-panel-head">
                <span className="pf-v2-panel-pill">实时流程信号</span>
                <span className="pf-v2-panel-time">当前 Step 3 / 9</span>
              </div>
              <div className="pf-v2-panel-chat">
                <div className="pf-v2-msg user">
                  <span>用户输入</span>
                  <p>我们的跨境商城需求变更很多，评审总是来回打架。</p>
                </div>
                <div className="pf-v2-msg agent">
                  <span>ProductFlow</span>
                  <p>
                    先锁定三件事：目标用户、履约边界、合规约束。缺失项先补齐再进设计。
                  </p>
                </div>
              </div>
              <div className="pf-v2-panel-assets">
                <h3>已沉淀产物</h3>
                <ul>
                  <li>
                    <Gauge className="h-4 w-4" />
                    需求优先级矩阵 v1
                  </li>
                  <li>
                    <RefreshCcw className="h-4 w-4" />
                    回改记录与决策回链
                  </li>
                  <li>
                    <FileCheck2 className="h-4 w-4" />
                    功能 PRD 草案
                  </li>
                </ul>
              </div>
            </motion.aside>
          </motion.section>

          <motion.section
            className="pf-v2-trust-strip"
            initial="hidden"
            animate="show"
            variants={motionFadeUp}
          >
            {LANDING_PROOF.map(metric => (
              <div
                key={metric.label}
                className="pf-v2-trust-item pf-v2-tilt"
                data-tilt-max="2.6"
              >
                <span>{metric.label}</span>
                <strong>{metric.value}</strong>
                <p>{metric.note}</p>
              </div>
            ))}
          </motion.section>

          <motion.section
            className="pf-v2-proof-grid"
            id="logic"
            initial="hidden"
            animate="show"
            variants={motionFadeUp}
          >
            <article
              className="pf-v2-card pf-v2-card-problem pf-v2-tilt"
              data-tilt-max="2.8"
            >
              <h2>为什么多数 AI 需求对话最后会失效？</h2>
              <ul>
                {LANDING_PROBLEMS.map(item => (
                  <li key={item.title}>
                    <strong>{item.title}</strong>
                    <span>{item.desc}</span>
                  </li>
                ))}
              </ul>
            </article>

            <article
              className="pf-v2-card pf-v2-card-proof pf-v2-tilt"
              data-tilt-max="2.8"
            >
              <h2>ProductFlow 的执行方法</h2>
              <ul>
                {LANDING_METHOD.map(item => (
                  <li key={item.title}>
                    <item.icon className="h-4 w-4" />
                    <div>
                      <strong>{item.title}</strong>
                      <p>{item.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          </motion.section>

          <motion.section
            className="pf-v2-flow"
            id="flow"
            initial="hidden"
            animate="show"
            variants={motionFadeUp}
          >
            <div className="pf-v2-flow-head">
              <p className="pf-v2-kicker">流程引擎</p>
              <h2>3 个阶段，把模糊需求推进到可执行交付</h2>
            </div>
            <div className="pf-v2-phase-grid">
              {FLOW_PHASES.map(phase => (
                <article key={phase.id} className="pf-v2-phase-card">
                  <header>
                    <span>{phase.id}</span>
                    <h3>{phase.name}</h3>
                  </header>
                  <ol>
                    {phase.steps.map(step => (
                      <li key={step.title}>
                        <strong>{step.title}</strong>
                        <p>{step.desc}</p>
                        <em>输出: {step.output}</em>
                      </li>
                    ))}
                  </ol>
                </article>
              ))}
            </div>
          </motion.section>

          <motion.section
            className="pf-v2-deliverables"
            initial="hidden"
            animate="show"
            variants={motionFadeUp}
          >
            <div className="pf-v2-deliverables-head">
              <p className="pf-v2-kicker">交付样例</p>
              <h2>你拿到的是可执行资产，而不是聊天记录</h2>
            </div>
            <div className="pf-v2-deliverables-grid">
              {LANDING_DELIVERABLES.map(item => (
                <article key={item.title} className="pf-v2-deliverable-card">
                  <item.icon className="h-5 w-5" />
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </article>
              ))}
            </div>
          </motion.section>

          <motion.section
            className="pf-v2-cta"
            id="start"
            initial="hidden"
            animate="show"
            variants={motionFadeUp}
          >
            <div>
              <p className="pf-v2-kicker">开始进入真实项目</p>
              <h2>把你的需求流程沉淀成可复用的开源范式</h2>
              <p>
                登录后创建项目，系统会初始化 9
                步流程并保留完整回改轨迹，便于你继续二次开发。
              </p>
            </div>
            <button
              type="button"
              className="pf-v2-btn pf-v2-btn-primary"
              onClick={() => openAuthDialog("register")}
            >
              注册并进入
              <ArrowRight className="h-4 w-4" />
            </button>
          </motion.section>
        </main>

        <footer className="pf-v2-footer">
          <p>ProductFlow · 面向真实需求交付的 AI 工作台</p>
        </footer>

        <Dialog open={isAuthDialogOpen} onOpenChange={setIsAuthDialogOpen}>
          <DialogContent className="sm:max-w-[520px] border-[var(--pf-border-default)] bg-[var(--pf-surface-primary)]">
            <DialogHeader>
              <DialogTitle>
                {authMode === "register" ? "创建账号" : "登录 ProductFlow"}
              </DialogTitle>
              <DialogDescription>
                {authMode === "register"
                  ? "使用邮箱注册，马上开始你的需求分析流程。"
                  : "使用邮箱和密码登录，继续你的项目。"}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="grid grid-cols-2 rounded-xl border border-[var(--pf-border-default)] bg-[var(--pf-surface-secondary)] p-1">
                <button
                  type="button"
                  onClick={() => setAuthMode("login")}
                  className={`rounded-lg px-3 py-2 text-sm transition ${
                    authMode === "login"
                      ? "bg-white text-[var(--pf-text-primary)] shadow-sm"
                      : "text-[var(--pf-text-secondary)]"
                  }`}
                >
                  登录
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode("register")}
                  className={`rounded-lg px-3 py-2 text-sm transition ${
                    authMode === "register"
                      ? "bg-white text-[var(--pf-text-primary)] shadow-sm"
                      : "text-[var(--pf-text-secondary)]"
                  }`}
                >
                  注册
                </button>
              </div>

              {authMode === "register" ? (
                <div className="space-y-2">
                  <Label htmlFor="auth-name">姓名</Label>
                  <Input
                    id="auth-name"
                    placeholder="请输入姓名"
                    value={authName}
                    onChange={event => setAuthName(event.target.value)}
                  />
                </div>
              ) : null}

              <div className="space-y-2">
                <Label htmlFor="auth-email">邮箱</Label>
                <Input
                  id="auth-email"
                  type="email"
                  placeholder="you@company.com"
                  value={authEmail}
                  onChange={event => setAuthEmail(event.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="auth-password">密码</Label>
                <Input
                  id="auth-password"
                  type="password"
                  placeholder="至少 8 位"
                  value={authPassword}
                  onChange={event => setAuthPassword(event.target.value)}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setIsAuthDialogOpen(false)}
              >
                取消
              </Button>
              <Button
                onClick={handleLocalAuthSubmit}
                disabled={isAuthSubmitting}
              >
                {isAuthSubmitting ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : null}
                {authMode === "register" ? "注册并登录" : "登录"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="pf-page pf-dashboard-page">
      <header className="pf-dashboard-topbar">
        <div className="pf-dashboard-brand">
          <strong>ProductFlow</strong>
          <span>项目管理工作台</span>
        </div>
        <div className="pf-dashboard-actions">
          <span className="pf-user-pill">{user?.name || user?.email}</span>
          <button
            type="button"
            className="pf-btn-ghost"
            onClick={() => setLocation("/settings")}
          >
            <Settings2 className="h-4 w-4" />
            个人设置
          </button>
          <button
            type="button"
            className="pf-btn-ghost"
            onClick={async () => {
              await logout();
              window.location.assign("/");
            }}
          >
            退出登录
          </button>
        </div>
      </header>

      <main className="pf-dashboard-main">
        <div className="pf-dashboard-layout">
          <section className="pf-dashboard-primary">
            <section className="pf-dashboard-grid">
              <div className="pf-dashboard-hero">
                <p className="pf-mono">Workflow Command Center</p>
                <h2>我的项目</h2>
                <p>统一管理并推进需求分析项目，实时查看进展与完成度。</p>
                <div className="pf-dashboard-metrics">
                  <div className="pf-metric-box">
                    <span>总项目</span>
                    <strong>{metrics.total}</strong>
                  </div>
                  <div className="pf-metric-box">
                    <span>进行中</span>
                    <strong>{metrics.inProgress}</strong>
                  </div>
                  <div className="pf-metric-box">
                    <span>完成率</span>
                    <strong>{metrics.completionRate}%</strong>
                  </div>
                </div>
              </div>

              <aside className="pf-dashboard-create">
                <div>
                  <p className="pf-mono">Quick Create</p>
                  <h3 className="text-lg font-semibold">创建新项目</h3>
                  <p>
                    只输入标题即可创建项目，原始需求将在项目内首条消息中自动录入。
                  </p>
                </div>
                <button
                  type="button"
                  className="pf-btn-primary mt-4 justify-center"
                  onClick={() => setIsCreateDialogOpen(true)}
                >
                  <Plus className="h-4 w-4" />
                  新建项目
                </button>
              </aside>
            </section>

            {projectsLoading ? (
              <div className="mt-8 flex items-center justify-center">
                <Loader2 className="h-7 w-7 animate-spin text-[var(--pf-text-secondary)]" />
              </div>
            ) : projects && projects.length > 0 ? (
              <>
                <section className="pf-project-toolbar">
                  <label className="pf-search-box">
                    <Search className="h-4 w-4 text-[var(--pf-text-tertiary)]" />
                    <input
                      value={projectKeyword}
                      onChange={event => setProjectKeyword(event.target.value)}
                      placeholder="搜索项目标题或需求关键词..."
                    />
                  </label>
                  <div className="pf-filter-row">
                    {[
                      { id: "all", label: "全部" },
                      { id: "in_progress", label: "进行中" },
                      { id: "completed", label: "已完成" },
                      { id: "draft", label: "草稿" },
                    ].map(item => (
                      <button
                        key={item.id}
                        type="button"
                        className={`pf-filter-chip ${projectFilter === item.id ? "active" : ""}`}
                        onClick={() =>
                          setProjectFilter(
                            item.id as
                              | "all"
                              | "in_progress"
                              | "completed"
                              | "draft"
                          )
                        }
                      >
                        {item.label}
                      </button>
                    ))}
                    {projectKeyword || projectFilter !== "all" ? (
                      <button
                        type="button"
                        className="pf-filter-clear"
                        onClick={() => {
                          setProjectKeyword("");
                          setProjectFilter("all");
                        }}
                      >
                        <X className="h-3.5 w-3.5" />
                        清空筛选
                      </button>
                    ) : null}
                  </div>
                </section>

                {filteredProjects.length > 0 ? (
                  <div className="pf-project-grid">
                    {filteredProjects.map(project => {
                      const progress = getProjectProgress(
                        project.status,
                        project.currentStep
                      );
                      const status = getStatusMeta(
                        project.status,
                        project.currentStep
                      );

                      return (
                        <Link
                          key={project.id}
                          href={`/project/${project.id}`}
                          className="pf-project-link"
                        >
                          <article className="pf-project-card">
                            <button
                              type="button"
                              className="pf-project-delete"
                              onClick={async event => {
                                event.preventDefault();
                                event.stopPropagation();
                                await handleDeleteProject(
                                  project.id,
                                  project.title
                                );
                              }}
                              disabled={deleteProject.isPending}
                              aria-label={`删除项目 ${project.title}`}
                              title="删除项目"
                            >
                              {deleteProject.isPending ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>

                            <div className="pf-project-card-top">
                              <h3 className="pf-project-card-title">
                                {project.title}
                              </h3>
                              <span
                                className={`pf-project-status ${status.className}`}
                              >
                                {status.text}
                              </span>
                            </div>

                            <p className="pf-project-card-desc">
                              {project.rawRequirement?.trim() ||
                                "尚未录入原始需求，进入项目后在对话框输入首条需求。"}
                            </p>

                            <div className="pf-progress-row">
                              <div className="pf-progress-meta">
                                <span>流程进度</span>
                                <span>{progress}%</span>
                              </div>
                              <div className="pf-progress-track">
                                <div
                                  className="pf-progress-fill"
                                  style={{ width: `${progress}%` }}
                                />
                              </div>
                            </div>

                            <div className="pf-project-foot">
                              <span>创建 {formatDate(project.createdAt)}</span>
                              <span>更新 {formatDate(project.updatedAt)}</span>
                            </div>
                          </article>
                        </Link>
                      );
                    })}
                  </div>
                ) : (
                  <section className="pf-empty-state">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--pf-border-default)]">
                      <Search className="h-6 w-6 text-[var(--pf-text-tertiary)]" />
                    </div>
                    <h3 className="mt-3 text-lg font-semibold">没有匹配项目</h3>
                    <p>试试更换关键词或筛选条件。</p>
                    <button
                      type="button"
                      className="pf-btn-secondary mt-4"
                      onClick={() => {
                        setProjectKeyword("");
                        setProjectFilter("all");
                      }}
                    >
                      重置筛选
                    </button>
                  </section>
                )}
              </>
            ) : (
              <section className="pf-empty-state">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--pf-border-default)]">
                  <CheckCircle2 className="h-6 w-6 text-[var(--pf-text-tertiary)]" />
                </div>
                <h3 className="mt-3 text-lg font-semibold">还没有项目</h3>
                <p>点击“新建项目”开始你的第一个需求分析流程。</p>
                <button
                  type="button"
                  className="pf-btn-primary mt-4"
                  onClick={() => setIsCreateDialogOpen(true)}
                >
                  <Plus className="h-4 w-4" />
                  新建项目
                </button>
              </section>
            )}
          </section>

          <aside className="pf-dashboard-side">
            <section className="pf-side-card">
              <p className="pf-mono">Workspace Snapshot</p>
              <h3>推进状态</h3>
              <div className="pf-side-stat-grid">
                <div className="pf-side-stat">
                  <span>总项目</span>
                  <strong>{metrics.total}</strong>
                </div>
                <div className="pf-side-stat">
                  <span>进行中</span>
                  <strong>{metrics.inProgress}</strong>
                </div>
                <div className="pf-side-stat">
                  <span>完成率</span>
                  <strong>{metrics.completionRate}%</strong>
                </div>
              </div>
            </section>

            <section className="pf-side-card">
              <p className="pf-mono">9-Step Reference</p>
              <h3>流程结构</h3>
              <div className="pf-side-flow-list">
                {FLOW_PHASES.map(phase => (
                  <div key={phase.id} className="pf-side-flow-item">
                    <div className="pf-side-flow-head">
                      <span className="pf-side-flow-id">{phase.id}</span>
                      <strong>{phase.name}</strong>
                    </div>
                    <span className="pf-side-flow-steps">
                      {phase.steps.map(step => step.title).join(" · ")}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="pf-side-card">
              <p className="pf-mono">Recent Updates</p>
              <h3>最近更新</h3>
              {recentProjects.length > 0 ? (
                <div className="pf-side-project-list">
                  {recentProjects.map(project => (
                    <button
                      key={project.id}
                      type="button"
                      className="pf-side-project-item"
                      onClick={() => setLocation(`/project/${project.id}`)}
                    >
                      <strong>{project.title}</strong>
                      <span className="pf-side-project-meta">
                        Step {Math.min(project.currentStep + 1, 9)} · 更新{" "}
                        {formatDate(project.updatedAt)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="pf-side-muted">暂无项目更新。</p>
              )}
            </section>
          </aside>
        </div>
      </main>

      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className="sm:max-w-[620px] border-[var(--pf-border-default)] bg-[var(--pf-surface-primary)]">
          <DialogHeader>
            <DialogTitle>新建项目</DialogTitle>
            <DialogDescription>
              先输入项目标题即可创建。原始需求可在进入项目后的第一条消息中录入。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-4">
            <div className="space-y-2">
              <Label htmlFor="title">项目标题</Label>
              <Input
                id="title"
                placeholder="例如：在线教育平台"
                value={title}
                onChange={event => setTitle(event.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsCreateDialogOpen(false)}
            >
              取消
            </Button>
            <Button
              onClick={handleCreateProject}
              disabled={createProject.isPending}
            >
              {createProject.isPending ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              创建项目
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
