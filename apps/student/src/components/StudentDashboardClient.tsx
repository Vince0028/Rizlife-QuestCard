"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Feather,
  GraduationCap,
  Laptop,
  LayoutGrid,
  ListChecks,
  Palette,
  RefreshCw,
  RotateCcw,
  Send,
  Trophy,
} from "lucide-react";
import {
  apiFetch,
  ConfirmDialog,
  LamparillaWreathWatermark,
  ModalDrawer,
  NoliFiliBooksWatermark,
  RizalQuestCardBoard,
  StampPresetGraphic,
  StatusBadge,
  VintageShell,
} from "@rizlife/shared/ui";
import { validateSubmissionUrl } from "@rizlife/shared/validation";
import {
  formatQuestDeadline,
  getQuestDeadlineState,
  type DeadlineStateKind,
  type QuestDeadlineState,
} from "@rizlife/shared/deadline";
import { QUEST_CATEGORY_LABELS, type SessionPayload } from "@rizlife/shared/types";
import {
  CARD_THEME_PRESETS,
  getStampPreset,
  type CardBannerStyle,
  type CardBorderStyle,
  type StudentCardCustomization,
} from "@rizlife/shared/quest-card-presets";
import type {
  StudentQuest,
  StudentSubmission,
  QuestCardApiResponse,
  ListFilter,
} from "./student-dashboard-types";
import { deadlineToneClass, formatShortDate } from "./student-dashboard-format";

const MAX_BANNER_CHIPS = 5;

export function StudentDashboardClient({
  initialUser,
}: {
  initialUser: SessionPayload;
}) {
  const [data, setData] = useState<QuestCardApiResponse | null>(null);
  const [sectionId, setSectionId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"card" | "list" | "leaderboard">("card");
  const [listFilter, setListFilter] = useState<ListFilter>("ALL");
  // Ticks every minute so tasks flip from "Due today" to "Overdue" without a reload.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const [selectedQuest, setSelectedQuest] = useState<StudentQuest | null>(null);
  const [urlInput, setUrlInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [submitFeedback, setSubmitFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  // Finals Track selection state
  const [trackModalOpen, setTrackModalOpen] = useState(false);
  const [trackSelectionBusy, setTrackSelectionBusy] = useState(false);
  const [trackError, setTrackError] = useState<string | null>(null);

  // Multi-card & Student Quest Card Customization state
  const [activeCardId, setActiveCardId] = useState<string>("");
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState<StudentCardCustomization>(
    CARD_THEME_PRESETS[0]
  );
  const [customBusy, setCustomBusy] = useState(false);
  const [customFeedback, setCustomFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const loadQuestCard = useCallback(
    async (targetSectionId?: string, targetQuestCardId?: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (targetSectionId) params.set("sectionId", targetSectionId);
        if (targetQuestCardId) params.set("questCardId", targetQuestCardId);
        const qs = params.toString() ? `?${params.toString()}` : "";
        const res = await apiFetch(`/api/questcard${qs}`);
        if (res.ok) {
          const json = res.data as QuestCardApiResponse;
          setData(json);
          if (json.activeSection) {
            setSectionId(json.activeSection.id);
          }
          if (json.activeQuestCard) {
            setActiveCardId(json.activeQuestCard.id);
          }
          if (json.cardCustomization) {
            setCustomDraft(json.cardCustomization);
          }
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadQuestCard();
  }, [loadQuestCard]);

  const submissionByQuestId = useMemo(() => {
    const map = new Map<string, StudentSubmission>();
    if (!data) return map;
    for (const s of data.submissions) {
      map.set(s.questId, s);
    }
    return map;
  }, [data]);

  const deadlineByQuestId = useMemo(() => {
    const map = new Map<string, QuestDeadlineState>();
    if (!data) return map;
    for (const q of data.quests) {
      const status = submissionByQuestId.get(q.id)?.status ?? "NOT_STARTED";
      map.set(q.id, getQuestDeadlineState(q.deadline, status, now));
    }
    return map;
  }, [data, submissionByQuestId, now]);

  const counts = useMemo(() => {
    const c = {
      stamped: 0,
      pending: 0,
      revision: 0,
      notStarted: 0,
      overdue: 0,
      dueToday: 0,
      dueSoon: 0,
    };
    if (!data) return c;
    for (const q of data.quests) {
      const status = submissionByQuestId.get(q.id)?.status ?? "NOT_STARTED";
      if (status === "STAMPED") c.stamped += 1;
      else if (status === "PENDING_REVIEW") c.pending += 1;
      else if (status === "NEEDS_REVISION") c.revision += 1;
      else c.notStarted += 1;

      const kind = deadlineByQuestId.get(q.id)?.kind;
      if (kind === "OVERDUE") c.overdue += 1;
      else if (kind === "DUE_TODAY") c.dueToday += 1;
      else if (kind === "DUE_SOON") c.dueSoon += 1;
    }
    return c;
  }, [data, submissionByQuestId, deadlineByQuestId]);

  /** Tasks for the banner, ordered Overdue → Due today → Due soon, then by task number. */
  const deadlineAlerts = useMemo(() => {
    if (!data) return [];
    const order: Partial<Record<DeadlineStateKind, number>> = {
      OVERDUE: 0,
      DUE_TODAY: 1,
      DUE_SOON: 2,
    };
    return data.quests
      .flatMap((q) => {
        const state = deadlineByQuestId.get(q.id);
        return state && order[state.kind] !== undefined ? [{ quest: q, state }] : [];
      })
      .sort(
        (a, b) =>
          order[a.state.kind]! - order[b.state.kind]! ||
          a.quest.taskNumber - b.quest.taskNumber
      );
  }, [data, deadlineByQuestId]);

  const urlInspection = useMemo(() => {
    if (!urlInput.trim()) return null;
    return validateSubmissionUrl(urlInput);
  }, [urlInput]);

  // Coalesce rapid native color-picker drag events to 1 state update per animation frame.
  const colorRafRef = useRef<number | null>(null);
  const pendingColorPatchRef = useRef<Partial<StudentCardCustomization>>({});

  useEffect(() => {
    return () => {
      if (colorRafRef.current !== null) cancelAnimationFrame(colorRafRef.current);
    };
  }, []);

  const scheduleColorUpdate = useCallback(
    (
      field: "outerBgColor" | "surfaceBgColor" | "accentColor",
      value: string
    ) => {
      pendingColorPatchRef.current[field] = value;
      if (colorRafRef.current !== null) return;
      colorRafRef.current = requestAnimationFrame(() => {
        colorRafRef.current = null;
        const patch = pendingColorPatchRef.current;
        pendingColorPatchRef.current = {};
        setCustomDraft((prev) => ({
          ...prev,
          themePreset: "custom",
          ...patch,
        }));
      });
    },
    []
  );

  // Memoize preview board props so dragging colors doesn't allocate new Maps or re-render stamps.
  const previewQuests = useMemo(
    () => (data ? data.quests.slice(0, 5) : []),
    [data]
  );
  const previewStatusMap = useMemo(
    () =>
      new Map(
        previewQuests.map((q) => [
          q.id,
          submissionByQuestId.get(q.id)?.status ?? "NOT_STARTED",
        ])
      ),
    [previewQuests, submissionByQuestId]
  );
  const previewStampIdMap = useMemo(
    () =>
      new Map(
        previewQuests.map((q) => [
          q.id,
          submissionByQuestId.get(q.id)?.stampId ?? null,
        ])
      ),
    [previewQuests, submissionByQuestId]
  );
  const noopSelectQuest = useCallback(() => {}, []);

  function openQuestDrawer(q: StudentQuest) {
    const sub = submissionByQuestId.get(q.id);
    setSelectedQuest(q);
    setUrlInput(sub?.submissionUrl || "");
    setNoteInput(sub?.studentNote || "");
    setSubmitFeedback(null);
  }

  function handleRequestSubmitConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedQuest) return;
    const check = validateSubmissionUrl(urlInput);
    if (!check.valid) {
      setSubmitFeedback({
        type: "err",
        text: check.error || "Please enter a valid URL first.",
      });
      return;
    }
    setSubmitFeedback(null);
    setConfirmSubmitOpen(true);
  }

  async function executeSubmitQuest() {
    if (!selectedQuest) return;
    setSubmitBusy(true);
    setSubmitFeedback(null);
    try {
      const res = await apiFetch("/api/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questId: selectedQuest.id,
          submissionUrl: urlInput,
          studentNote: noteInput,
        }),
      });
      const json = res.data;
      if (!res.ok) {
        setSubmitFeedback({
          type: "err",
          text: json.error || "Could not submit quest link.",
        });
        setConfirmSubmitOpen(false);
        return;
      }
      setConfirmSubmitOpen(false);
      setSubmitFeedback({
        type: "ok",
        text: "Submitted! Your request has been queued into your teacher's review batch.",
      });
      await loadQuestCard(sectionId);
    } catch {
      setConfirmSubmitOpen(false);
      setSubmitFeedback({
        type: "err",
        text: "Network error while submitting. Please try again.",
      });
    } finally {
      setSubmitBusy(false);
    }
  }

  async function handleLogout() {
    await apiFetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/login";
  }

  const totalQuests = data?.quests.length ?? 0;
  const progressPct =
    totalQuests > 0 ? Math.round((counts.stamped / totalQuests) * 100) : 0;

  return (
    <VintageShell
      portal="student"
      portalLabel="Student Portal"
      userName={`${initialUser.lastName}, ${initialUser.firstName}`}
      userSubtitle={`${initialUser.studentId || initialUser.email} • ${
        initialUser.courseCode || "APC"
      }`}
      onLogout={handleLogout}
      onChangePassword={() => {
        window.location.href = "/change-password";
      }}
      navItems={[
        {
          key: "card",
          label: "Quest Card",
          icon: <LayoutGrid className="h-4 w-4" />,
        },
        {
          key: "list",
          label: "To-Do List",
          icon: <ListChecks className="h-4 w-4" />,
          badge: counts.notStarted + counts.revision,
        },
        {
          key: "leaderboard",
          label: "Rankings",
          icon: <Trophy className="h-4 w-4" />,
        },
      ]}
      activeNavKey={tab}
      onSelectNav={(k) => {
        setTab(k as "card" | "list" | "leaderboard");
        void loadQuestCard(sectionId || undefined);
      }}
      statPlaques={
        data?.activeSection
          ? [
              {
                label: "Stamped",
                value: `${counts.stamped}/${totalQuests}`,
                icon: "seal",
              },
              {
                label: "Waiting Check",
                value: counts.pending,
                icon: "scroll",
              },
              {
                label: "Completion",
                value: `${progressPct}%`,
                icon: "sun",
              },
            ]
          : []
      }
      rightSlot={
        <div className="flex items-center gap-2">
          {data && data.sections.length > 0 && (
            <>
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#5E5246]">
                Section:
              </span>
              {data.sections.length > 1 ? (
                <select
                  value={sectionId}
                  onChange={(e) => {
                    setSectionId(e.target.value);
                    void loadQuestCard(e.target.value);
                  }}
                  className="folio-input px-2.5 py-1 text-xs font-bold"
                >
                  {data.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} ({s.term})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="border border-[#16192C] bg-[#16192C] px-2.5 py-1 font-mono text-xs font-bold text-[#D4AB50]">
                  {data.activeSection?.code}
                </span>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => void loadQuestCard(sectionId || undefined)}
            className="btn-heritage-paper px-2.5 py-1 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      }
    >
      {loading && !data ? (
        <div className="folio-panel p-10 text-center text-sm text-[#5E5246]">
          Loading your Rizal QuestCard...
        </div>
      ) : !data?.activeSection ? (
        <div className="folio-panel p-10 text-center">
          <Feather className="mx-auto h-9 w-9 text-[#8A6923]" />
          <h2 className="mt-3 font-display text-xl font-bold text-[#16192C]">
            No Enrolled RizLife Section Yet
          </h2>
          <p className="mt-1 text-sm text-[#5E5246]">
            Ask your GE-Rizal professor to add your APC email (
            <span className="font-mono font-semibold text-[#16192C]">
              {initialUser.email}
            </span>
            ) into your class section.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {(counts.revision > 0 || deadlineAlerts.length > 0) && (() => {
            const urgent = counts.overdue > 0 || counts.revision > 0;
            const summary = [
              counts.overdue > 0 && `${counts.overdue} overdue`,
              counts.dueToday > 0 && `${counts.dueToday} due today`,
              counts.dueSoon > 0 && `${counts.dueSoon} due soon`,
            ].filter(Boolean);
            const shown = deadlineAlerts.slice(0, MAX_BANNER_CHIPS);
            const hidden = deadlineAlerts.length - shown.length;
            return (
              <div
                className={`space-y-2 border-l-4 px-4 py-2.5 text-xs font-medium ${
                  urgent
                    ? "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
                    : "border-[#D97706] bg-[#FEF3C7] text-[#78350F]"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    {summary.length > 0 && `Tasks: ${summary.join(" · ")}. `}
                    {counts.revision > 0 &&
                      `${counts.revision} task(s) need revision.`}
                  </span>
                </div>
                {shown.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pl-6">
                    {shown.map(({ quest, state }) => (
                      <button
                        key={quest.id}
                        type="button"
                        onClick={() => openQuestDrawer(quest)}
                        title={state.detail}
                        className={`inline-flex max-w-full items-center gap-1 border bg-white px-2 py-1 text-left text-[11px] transition hover:shadow-sm ${
                          state.kind === "OVERDUE"
                            ? "border-[#A92B2C] text-[#7F1D1D] hover:bg-[#FFF5F5]"
                            : "border-[#D97706] text-[#78350F] hover:bg-[#FFFBEB]"
                        }`}
                      >
                        <span className="shrink-0 font-mono font-bold">
                          #{quest.taskNumber}
                        </span>
                        <span className="max-w-[14rem] truncate font-semibold">
                          {quest.title}
                        </span>
                        <span className="shrink-0">· {state.shortDetail}</span>
                      </button>
                    ))}
                    {hidden > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setTab("list");
                          // Land on the group the first hidden task belongs to.
                          setListFilter(
                            deadlineAlerts[shown.length].state.kind === "OVERDUE"
                              ? "OVERDUE"
                              : "DUE_SOON"
                          );
                        }}
                        className="px-2 py-1 text-[11px] font-bold underline underline-offset-2"
                      >
                        +{hidden} more
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* FINALS CAPSTONE TRACK BANNER */}
          {data.finalsTrack && (
            <div
              className={`border border-[#C6B393] border-l-4 bg-[#FFFBF3] px-4 py-3.5 shadow-[3px_3px_0_rgba(22,25,44,0.08)] ${
                data.finalsTrack.track === "UNDECIDED"
                  ? "border-l-[#A92B2C]"
                  : data.finalsTrack.track === "SYSTEM"
                  ? "border-l-[#16192C]"
                  : "border-l-[#8A6923]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-[#C6B393] bg-[#EFE6D2] text-[#16192C]">
                    {data.finalsTrack.track === "SYSTEM" ? (
                      <Laptop className="h-4.5 w-4.5" />
                    ) : data.finalsTrack.track === "OPENLEARNING_MODULE" ? (
                      <BookOpen className="h-4.5 w-4.5 text-[#784F0F]" />
                    ) : (
                      <GraduationCap className="h-4.5 w-4.5 text-[#8A6923]" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-[#5E5246]">
                        RizLife Finals Capstone
                      </span>
                      {data.finalsTrack.track === "UNDECIDED" ? (
                        <span className="inline-flex items-center gap-1 border border-[#A92B2C] bg-[#FEE2E2] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-[#7F1D1D]">
                          <Clock className="h-2.5 w-2.5" />
                          Action Required
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 border border-[#0E8F47] bg-[#DCFCE7] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-[#09592C]">
                          <Check className="h-2.5 w-2.5" />
                          Track Selected
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-display text-sm font-bold text-[#16192C]">
                      {data.finalsTrack.track === "SYSTEM" &&
                        "Option A — System Project (Software / Application)"}
                      {data.finalsTrack.track === "OPENLEARNING_MODULE" &&
                        `Option B — OpenLearning Module: ${
                          data.finalsTrack.assignedModuleTitle ||
                          "Awaiting Module Assignment"
                        }`}
                      {data.finalsTrack.track === "UNDECIDED" &&
                        "Select your Finals Track: System Project or OpenLearning Module"}
                    </div>
                    <p className="mt-0.5 text-xs text-[#5E5246]">
                      {data.finalsTrack.track === "SYSTEM" &&
                        "You are enrolled in the System Project capstone track."}
                      {data.finalsTrack.track === "OPENLEARNING_MODULE" &&
                        (data.finalsTrack.assignedModuleTitle
                          ? "Complete your assigned OpenLearning module for your final requirement."
                          : "Your instructor will assign your specific OpenLearning module shortly.")}
                      {data.finalsTrack.track === "UNDECIDED" &&
                        "Choose whether to develop a software system or complete an assigned OpenLearning module."}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTrackModalOpen(true)}
                    className={
                      data.finalsTrack.track === "UNDECIDED"
                        ? "btn-heritage-ink px-3.5 py-1.5 text-xs"
                        : "btn-heritage-paper px-3 py-1.5 text-xs"
                    }
                  >
                    {data.finalsTrack.track === "UNDECIDED"
                      ? "Choose Track"
                      : "Change Track"}
                  </button>

                  {data.finalsTrack.track === "OPENLEARNING_MODULE" &&
                    data.finalsTrack.assignedModuleUrl && (
                      <a
                        href={data.finalsTrack.assignedModuleUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-heritage-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                      >
                        <span>Open Module</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: AUTHENTIC RIZAL QUEST CARD */}
          {tab === "card" && (() => {
            const activeCard = data.activeQuestCard;
            const visibleCardQuests = activeCard
              ? activeCard.isDefault
                ? data.quests.filter(
                    (q) => !q.questCardId || q.questCardId === activeCard.id
                  )
                : data.quests.filter((q) => q.questCardId === activeCard.id)
              : data.quests;
            const liveCustomization = data.cardCustomization ?? customDraft;

            return (
              <div className="space-y-3">
                {data.questCards && data.questCards.length > 1 && (
                  <div className="folio-panel flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#5E5246]">
                      Quest Cards:
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {data.questCards.map((card) => {
                        const isCurrent = card.id === activeCard?.id;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            onClick={() => {
                              setActiveCardId(card.id);
                              void loadQuestCard(sectionId || undefined, card.id);
                            }}
                            className={
                              isCurrent
                                ? "btn-heritage-ink px-3 py-1 text-xs"
                                : "btn-heritage-paper px-3 py-1 text-xs"
                            }
                          >
                            {card.title}
                            {card.isDefault ? " (Default)" : ""}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <RizalQuestCardBoard
                  studentName={`${initialUser.lastName}, ${initialUser.firstName}${
                    initialUser.middleName ? ` ${initialUser.middleName}` : ""
                  }`}
                  studentNumber={initialUser.studentId}
                  courseCode={initialUser.courseCode}
                  sectionCode={data.activeSection.code}
                  term={data.activeSection.term}
                  cardTitle={activeCard?.title ?? "QUEST CARD"}
                  cardSubtitle={activeCard?.subtitle ?? "Life and Works of Rizal"}
                  defaultStampId={activeCard?.defaultStampId ?? "rizal-piso"}
                  customization={liveCustomization}
                  quests={visibleCardQuests}
                  statusByQuestId={
                    new Map(
                      visibleCardQuests.map((q) => [
                        q.id,
                        submissionByQuestId.get(q.id)?.status ?? "NOT_STARTED",
                      ])
                    )
                  }
                  stampIdByQuestId={
                    new Map(
                      visibleCardQuests.map((q) => [
                        q.id,
                        submissionByQuestId.get(q.id)?.stampId ?? null,
                      ])
                    )
                  }
                  stampedByNameByQuestId={
                    new Map(
                      visibleCardQuests.map((q) => [
                        q.id,
                        submissionByQuestId.get(q.id)?.stampedByName ?? null,
                      ])
                    )
                  }
                  selectedQuestId={selectedQuest?.id ?? null}
                  onRefresh={() =>
                    void loadQuestCard(sectionId || undefined, activeCardId || undefined)
                  }
                  refreshing={loading}
                  headerActions={
                    activeCard ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (data.cardCustomization) {
                            setCustomDraft(data.cardCustomization);
                          }
                          setCustomFeedback(null);
                          setCustomizeOpen(true);
                        }}
                        className="btn-heritage-paper px-2.5 py-1 text-[11px] font-bold"
                      >
                        <Palette className="h-3 w-3 text-[#8A6923]" />
                        Customize Card
                      </button>
                    ) : null
                  }
                  onSelectQuest={(q) => {
                    const found = data.quests.find((item) => item.id === q.id);
                    if (found) openQuestDrawer(found);
                  }}
                />
              </div>
            );
          })()}

          {/* TAB: TO-DO / LIST */}
          {tab === "list" && (
            <section className="folio-panel relative overflow-hidden p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <NoliFiliBooksWatermark className="h-8 w-10" />
                  {(
                    [
                      ["ALL", "All Tasks"],
                      [
                        "OVERDUE",
                        counts.overdue > 0 ? `Overdue (${counts.overdue})` : "Overdue",
                      ],
                      [
                        "DUE_SOON",
                        counts.dueToday + counts.dueSoon > 0
                          ? `Due Soon (${counts.dueToday + counts.dueSoon})`
                          : "Due Soon",
                      ],
                      ["NOT_STARTED", "Not Started"],
                      ["PENDING_REVIEW", "Pending Review"],
                      ["NEEDS_REVISION", "Needs Revision"],
                      ["STAMPED", "Stamped"],
                    ] as const satisfies ReadonlyArray<readonly [ListFilter, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setListFilter(key)}
                      className={
                        listFilter === key
                          ? "btn-heritage-ink px-3 py-1.5 text-xs"
                          : "btn-heritage-paper px-3 py-1.5 text-xs"
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void loadQuestCard(sectionId || undefined)}
                  className="btn-heritage-paper px-3 py-1.5 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>

              {data.quests.length === 0 ? (
                <div className="folio-tonal p-6 text-center text-xs text-[#5E5246]">
                  No tasks have been posted by your instructor yet.
                </div>
              ) : (() => {
                const visibleQuests = data.quests.filter((q) => {
                  const status = submissionByQuestId.get(q.id)?.status ?? "NOT_STARTED";
                  const kind = deadlineByQuestId.get(q.id)?.kind;
                  if (listFilter === "ALL") return true;
                  if (listFilter === "OVERDUE") return kind === "OVERDUE";
                  if (listFilter === "DUE_SOON")
                    return kind === "DUE_TODAY" || kind === "DUE_SOON";
                  return status === listFilter;
                });
                if (visibleQuests.length === 0) {
                  return (
                    <div className="folio-tonal p-6 text-center text-xs text-[#5E5246]">
                      {listFilter === "OVERDUE"
                        ? "Nothing overdue. Nice work!"
                        : listFilter === "DUE_SOON"
                        ? "Nothing due in the next 3 days."
                        : "No tasks match this filter."}
                    </div>
                  );
                }
                return (
                <div className="space-y-2.5">
                  {visibleQuests
                    .map((q) => {
                      const sub = submissionByQuestId.get(q.id);
                      const status = sub?.status ?? "NOT_STARTED";
                      const deadlineState = deadlineByQuestId.get(q.id);
                      const kind = deadlineState?.kind ?? "NO_DEADLINE";
                      return (
                        <div
                          key={q.id}
                          className={`flex flex-col gap-3 border border-[#C6B393] bg-white p-4 sm:flex-row sm:items-center sm:justify-between ${
                            kind === "OVERDUE"
                              ? "border-l-4 border-l-[#A92B2C]"
                              : kind === "DUE_TODAY"
                              ? "border-l-4 border-l-[#D97706]"
                              : ""
                          }`}
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="border border-[#16192C] bg-[#16192C] px-2 py-0.5 font-mono text-xs font-bold text-[#FAF6EC]">
                                #{q.taskNumber}
                              </span>
                              <h3 className="font-semibold text-[#16192C]">
                                {q.title}
                              </h3>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#5E5246]">
                              <span>{QUEST_CATEGORY_LABELS[q.category]}</span>
                              <span
                                className={`inline-flex items-center gap-1 ${deadlineToneClass(kind)}`}
                              >
                                <Calendar className="h-3 w-3" />
                                {deadlineState?.detail ?? "No deadline"}
                              </span>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-2.5">
                            <StatusBadge status={status} deadlineKind={kind} />
                            <button
                              type="button"
                              onClick={() => openQuestDrawer(q)}
                              className="btn-heritage-ink shrink-0 px-3.5 py-2 text-xs"
                            >
                              {status === "STAMPED" ? "View Stamp" : "Open & Submit"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                </div>
                );
              })()}
            </section>
          )}

          {/* TAB: CONDITIONAL LEADERBOARD */}
          {tab === "leaderboard" && (
            <section className="folio-panel p-6">
              <div className="mb-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => void loadQuestCard(sectionId || undefined)}
                  className="btn-heritage-paper px-3 py-1.5 text-xs"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
              </div>
              {!data.leaderboard.visible ? (
                <div className="mx-auto max-w-md py-8 text-center">
                  <LamparillaWreathWatermark className="mx-auto h-16 w-16" />
                  <h2 className="mt-3 font-display text-xl font-bold text-[#16192C]">
                    Class Rankings Locked
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#5E5246]">
                    Rankings are currently hidden by your instructor until the end of
                    the term. Keep finishing your quests early-submission timestamps
                    are saved automatically for speed tie-breakers!
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-2.5">
                    <LamparillaWreathWatermark className="h-9 w-9" />
                    <h2 className="font-display text-xl font-bold text-[#16192C]">
                      {data.activeSection.code} Speed &amp; Completion Leaderboard
                    </h2>
                  </div>
                  <div className="overflow-x-auto border border-[#C6B393] bg-white">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b-2 border-[#C6B393] bg-[#EFE6D2] text-[#16192C]">
                          <th className="px-4 py-3">Rank</th>
                          <th className="px-4 py-3">Student</th>
                          <th className="px-4 py-3">Course</th>
                          <th className="px-4 py-3">Quests Stamped</th>
                          <th className="px-4 py-3">Milestone Reached</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.leaderboard.entries.map((entry) => {
                          const isMe = entry.studentId === initialUser.userId;
                          return (
                            <tr
                              key={entry.studentId}
                              className={`border-b border-[#EFE6D2] ${
                                isMe ? "bg-[#DCFCE7] font-semibold" : ""
                              }`}
                            >
                              <td className="px-4 py-3 font-mono font-bold">
                                #{entry.rank}
                              </td>
                              <td className="px-4 py-3">
                                {entry.fullName}{" "}
                                {isMe && (
                                  <span className="ml-1 border border-[#0E8F47] bg-[#0E8F47] px-1.5 py-0.5 font-mono text-[10px] text-white">
                                    YOU
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-3">{entry.courseCode || "-"}</td>
                              <td className="px-4 py-3 font-mono font-bold text-[#0E8F47]">
                                {entry.stampedCount} / {entry.totalQuests} (
                                {entry.completionPct}%)
                              </td>
                              <td className="px-4 py-3 text-[#5E5246]">
                                {entry.speedLabel}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* QUEST SUBMISSION SLIDE-OVER DRAWER */}
      <ModalDrawer
        open={Boolean(selectedQuest)}
        onClose={() => setSelectedQuest(null)}
        subtitle={
          selectedQuest
            ? `Task #${selectedQuest.taskNumber} • ${
                QUEST_CATEGORY_LABELS[selectedQuest.category]
              }`
            : ""
        }
        title={selectedQuest?.title || ""}
      >
        {selectedQuest && (
          <div className="space-y-4">
            {(() => {
              const sub = submissionByQuestId.get(selectedQuest.id);
              const status = sub?.status ?? "NOT_STARTED";
              const deadlineState = deadlineByQuestId.get(selectedQuest.id);
              const kind = deadlineState?.kind ?? "NO_DEADLINE";
              const urgencyText =
                kind === "OVERDUE"
                  ? `Overdue · ${deadlineState?.relative}`
                  : kind === "DUE_TODAY" || kind === "DUE_SOON"
                  ? deadlineState?.label
                  : null;
              return (
                <>
                  <div
                    className={`folio-tonal flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 ${
                      kind === "OVERDUE"
                        ? "border-l-4 border-l-[#A92B2C]"
                        : kind === "DUE_TODAY"
                        ? "border-l-4 border-l-[#D97706]"
                        : ""
                    }`}
                  >
                    <StatusBadge status={status} deadlineKind={kind} />
                    <div className="text-right text-[11px] text-[#5E5246]">
                      <div>
                        Deadline:{" "}
                        <strong className="text-[#16192C]">
                          {formatQuestDeadline(selectedQuest.deadline)}
                        </strong>
                      </div>
                      {urgencyText && (
                        <div className={deadlineToneClass(kind)}>{urgencyText}</div>
                      )}
                    </div>
                  </div>

                  {status === "STAMPED" && (() => {
                    const appliedPreset = getStampPreset(
                      sub?.stampId ?? data?.activeQuestCard?.defaultStampId
                    );
                    return (
                      <div className="flex items-center gap-3 border-2 border-[#0E8F47] bg-[#DCFCE7] px-3.5 py-2.5">
                        <div
                          style={{
                            backgroundColor: appliedPreset.bgColor,
                            color: appliedPreset.textColor,
                          }}
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full shadow-xs"
                        >
                          <StampPresetGraphic
                            preset={appliedPreset}
                            className="h-11 w-11"
                          />
                        </div>
                        <div className="text-xs">
                          <div className="font-bold text-[#09592C]">
                            Teacher Stamp: {appliedPreset.name}
                          </div>
                          <div className="text-[11px] text-[#14532D]">
                            {sub?.stampedByName
                              ? `Stamped by ${sub.stampedByName}`
                              : "Verified & stamped by your instructor"}
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {(sub?.submittedAt || sub?.stampedAt) && (
                    <div className="grid gap-2 border border-[#C6B393] bg-white px-3.5 py-2.5 text-[11px] sm:grid-cols-2">
                      <div>
                        <span className="text-[#5E5246]">Requested Checking:</span>{" "}
                        <strong className="text-[#16192C]">
                          {sub.submittedAt
                            ? new Date(sub.submittedAt).toLocaleString("en-PH")
                            : "-"}
                        </strong>
                      </div>
                      <div>
                        <span className="text-[#5E5246]">Checked &amp; Stamped:</span>{" "}
                        <strong className="text-[#0E8F47]">
                          {sub.stampedAt
                            ? new Date(sub.stampedAt).toLocaleString("en-PH")
                            : "Waiting for teacher"}
                        </strong>
                      </div>
                    </div>
                  )}

                  <div className="relative overflow-hidden border border-[#C6B393] bg-white p-4 text-xs leading-relaxed text-[#4A4540]">
                    <NoliFiliBooksWatermark className="absolute right-2 top-2 h-11 w-14 opacity-30" />
                    <div className="mb-1.5 font-bold text-[#16192C]">
                      Task Instructions
                    </div>
                    <p className="relative z-10 whitespace-pre-line">
                      {selectedQuest.description}
                    </p>
                    {selectedQuest.openlearningUrl && (
                      <a
                        href={selectedQuest.openlearningUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-heritage-paper mt-3 px-3 py-1.5 text-xs"
                      >
                        Open Activity in OpenLearning
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>

                  {sub?.teacherFeedback && (
                    <div
                      className={`border-l-4 p-3.5 text-xs ${
                        status === "NEEDS_REVISION"
                          ? "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
                          : "border-[#0E8F47] bg-[#DCFCE7] text-[#14532D]"
                      }`}
                    >
                      <div className="font-bold">Instructor Note:</div>
                      <p className="mt-1">{sub.teacherFeedback}</p>
                    </div>
                  )}

                  {status === "STAMPED" ? (
                    <div className="border-2 border-[#0E8F47] bg-[#DCFCE7] p-4 text-center">
                      <CheckCircle2 className="mx-auto h-8 w-8 text-[#0E8F47]" />
                      <div className="mt-2 font-display text-base font-bold text-[#09592C]">
                        Quest Verified &amp; Stamped!
                      </div>
                      <p className="mt-1 text-xs text-[#166534]">
                        Stamped on {formatShortDate(sub?.stampedAt ?? null)}
                      </p>
                      {sub?.submissionUrl && (
                        <a
                          href={sub.submissionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-2 inline-flex items-center gap-1 text-xs font-bold underline"
                        >
                          View Submitted Link <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleRequestSubmitConfirm} className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#5E5246]">
                          OpenLearning Submission Link
                        </label>
                        <input
                          type="url"
                          required
                          value={urlInput}
                          onChange={(e) => setUrlInput(e.target.value)}
                          placeholder="https://www.openlearning.com/apc/courses/rizlife/..."
                          className="folio-input w-full px-3 py-2 text-xs"
                        />
                        {urlInspection && !urlInspection.valid && (
                          <div className="mt-1.5 text-[11px] font-semibold text-[#A92B2C]">
                            {urlInspection.error}
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#5E5246]">
                          Note (Optional)
                        </label>
                        <textarea
                          rows={2}
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder="Optional note..."
                          className="folio-input w-full px-3 py-2 text-xs"
                        />
                      </div>

                      {submitFeedback && (
                        <div
                          className={`border-l-4 px-3 py-2 text-xs font-semibold ${
                            submitFeedback.type === "ok"
                              ? "border-[#0E8F47] bg-[#DCFCE7] text-[#14532D]"
                              : "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
                          }`}
                        >
                          {submitFeedback.text}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={submitBusy}
                        className="btn-heritage-primary w-full py-2.5 text-sm"
                      >
                        <Send className="h-4 w-4" />
                        {submitBusy
                          ? "Submitting..."
                          : status === "PENDING_REVIEW"
                          ? "Update Link"
                          : "Submit & Notify Teacher"}
                      </button>
                    </form>
                  )}
                </>
              );
            })()}
          </div>
        )}
      </ModalDrawer>

      <ConfirmDialog
        open={confirmSubmitOpen}
        onClose={() => setConfirmSubmitOpen(false)}
        onConfirm={executeSubmitQuest}
        busy={submitBusy}
        variant="primary"
        title={
          selectedQuest
            ? `Submit Task #${selectedQuest.taskNumber} for Checking?`
            : "Confirm Quest Submission"
        }
        description="Please double-check that your OpenLearning link below opens your exact work. Your teacher will check it and stamp your Quest Card."
        highlightText={urlInput.trim()}
        confirmLabel="Yes, Submit & Notify Teacher"
      />

      {/* FINALS TRACK SELECTION MODAL */}
      <ModalDrawer
        open={trackModalOpen}
        onClose={() => setTrackModalOpen(false)}
        title="Finals Capstone Track"
        subtitle={data?.activeSection?.code ? `Section ${data.activeSection.code}` : undefined}
        maxWidthClass="max-w-xl"
        centered
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-[#5E5246]">
            Select your final output track for Life and Works of Rizal. You may switch
            tracks before final grading if approved by your instructor.
          </p>

          {trackError && (
            <div className="border-l-4 border-[#A92B2C] bg-[#FEE2E2] px-3 py-2 text-xs font-semibold text-[#7F1D1D]">
              {trackError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {/* OPTION A: SYSTEM PROJECT */}
            <button
              type="button"
              disabled={trackSelectionBusy}
              onClick={async () => {
                if (!data?.activeSection) return;
                setTrackSelectionBusy(true);
                setTrackError(null);
                try {
                  const res = await apiFetch("/api/finals-track", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      sectionId: data.activeSection.id,
                      finalsTrack: "SYSTEM",
                    }),
                  });
                  const json = res.data;
                  if (!res.ok) {
                    setTrackError(json.error || "Failed to update track. Please try again.");
                    return;
                  }
                  setTrackModalOpen(false);
                  await loadQuestCard(data.activeSection.id);
                } catch {
                  setTrackError("Network error while selecting track.");
                } finally {
                  setTrackSelectionBusy(false);
                }
              }}
              className={`group flex flex-col justify-between border p-4 text-left transition cursor-pointer disabled:opacity-60 ${
                data?.finalsTrack?.track === "SYSTEM"
                  ? "border-[#16192C] bg-[#FAF6EC] shadow-[3px_3px_0_rgba(22,25,44,0.16)]"
                  : "border-[#C6B393] bg-white hover:border-[#16192C] hover:bg-[#FFFBF3]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-[#E5DAC6] pb-2.5">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#5E5246]">
                    Option A
                  </span>
                  {data?.finalsTrack?.track === "SYSTEM" && (
                    <span className="inline-flex items-center gap-1 bg-[#16192C] px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-[#FAF6EC]">
                      <Check className="h-2.5 w-2.5" />
                      Selected
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#C6B393] bg-[#EFE6D2] text-[#16192C]">
                    <Laptop className="h-4 w-4" />
                  </span>
                  <div className="font-display text-sm font-bold text-[#16192C]">
                    System Project
                  </div>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-[#5E5246]">
                  Develop and submit an original software, web application, or digital
                  platform inspired by Rizal&apos;s ideals.
                </p>
              </div>
            </button>

            {/* OPTION B: OPENLEARNING MODULE */}
            <button
              type="button"
              disabled={trackSelectionBusy}
              onClick={async () => {
                if (!data?.activeSection) return;
                setTrackSelectionBusy(true);
                setTrackError(null);
                try {
                  const res = await apiFetch("/api/finals-track", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      sectionId: data.activeSection.id,
                      finalsTrack: "OPENLEARNING_MODULE",
                    }),
                  });
                  const json = res.data;
                  if (!res.ok) {
                    setTrackError(json.error || "Failed to update track. Please try again.");
                    return;
                  }
                  setTrackModalOpen(false);
                  await loadQuestCard(data.activeSection.id);
                } catch {
                  setTrackError("Network error while selecting track.");
                } finally {
                  setTrackSelectionBusy(false);
                }
              }}
              className={`group flex flex-col justify-between border p-4 text-left transition cursor-pointer disabled:opacity-60 ${
                data?.finalsTrack?.track === "OPENLEARNING_MODULE"
                  ? "border-[#8A6923] bg-[#FAF6EC] shadow-[3px_3px_0_rgba(138,105,35,0.18)]"
                  : "border-[#C6B393] bg-white hover:border-[#8A6923] hover:bg-[#FFFBF3]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 border-b border-[#E5DAC6] pb-2.5">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#5E5246]">
                    Option B
                  </span>
                  {data?.finalsTrack?.track === "OPENLEARNING_MODULE" && (
                    <span className="inline-flex items-center gap-1 bg-[#8A6923] px-2 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wider text-white">
                      <Check className="h-2.5 w-2.5" />
                      Selected
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-center gap-2.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#C6B393] bg-[#EFE6D2] text-[#784F0F]">
                    <BookOpen className="h-4 w-4" />
                  </span>
                  <div className="font-display text-sm font-bold text-[#16192C]">
                    OpenLearning Module
                  </div>
                </div>

                <p className="mt-2.5 text-xs leading-relaxed text-[#5E5246]">
                  Complete an assigned academic module on OpenLearning configured by your
                  instructor or administrator.
                </p>
              </div>
            </button>
          </div>

          <div className="flex justify-end border-t border-[#E5DAC6] pt-3">
            <button
              type="button"
              onClick={() => setTrackModalOpen(false)}
              className="btn-heritage-paper px-4 py-1.5 text-xs"
            >
              Close
            </button>
          </div>
        </div>
      </ModalDrawer>

      {/* CUSTOMIZE QUEST CARD MODAL WITH LIVE PREVIEW */}
      <ModalDrawer
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        subtitle={data?.activeQuestCard?.title ?? "QUEST CARD"}
        title="Customize My Quest Card"
        maxWidthClass="max-w-4xl"
        centered
      >
        <div className="space-y-4">
          <p className="text-xs text-[#5E5246]">
            Personalize the look of your Quest Card. Visual preferences are saved
            only for your view and never change your tasks, deadlines, or earned stamps.
          </p>

          {customFeedback && (
            <div
              className={`border-l-4 px-3 py-2 text-xs font-semibold ${
                customFeedback.type === "ok"
                  ? "border-[#0E8F47] bg-[#DCFCE7] text-[#14532D]"
                  : "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
              }`}
            >
              {customFeedback.text}
            </div>
          )}

          {/* Preset Themes */}
          <div>
            <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
              Theme Presets
            </label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {CARD_THEME_PRESETS.map((preset) => {
                const active = customDraft.themePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      setCustomDraft({
                        themePreset: preset.themePreset,
                        outerBgColor: preset.outerBgColor,
                        surfaceBgColor: preset.surfaceBgColor,
                        accentColor: preset.accentColor,
                        borderStyle: preset.borderStyle,
                        bannerStyle: preset.bannerStyle,
                        showWatermark: preset.showWatermark,
                      })
                    }
                    className={`flex items-center gap-2 border p-2 text-left text-xs transition cursor-pointer ${
                      active
                        ? "border-[#16192C] bg-[#EFE6D2] ring-2 ring-[#C59B42]"
                        : "border-[#C6B393] bg-white hover:bg-[#FAF6EC]"
                    }`}
                  >
                    <span
                      style={{
                        backgroundColor: preset.outerBgColor,
                        borderColor: preset.accentColor,
                      }}
                      className="h-5 w-5 shrink-0 rounded-full border-2"
                    />
                    <span className="truncate font-bold text-[#16192C]">
                      {preset.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Color Controls */}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex items-center justify-between gap-2 border border-[#C6B393] bg-white px-3 py-2 text-xs">
              <span className="font-bold text-[#5E5246]">Frame Color</span>
              <input
                type="color"
                value={customDraft.outerBgColor}
                onChange={(e) => scheduleColorUpdate("outerBgColor", e.target.value)}
                className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
            <label className="flex items-center justify-between gap-2 border border-[#C6B393] bg-white px-3 py-2 text-xs">
              <span className="font-bold text-[#5E5246]">Paper Color</span>
              <input
                type="color"
                value={customDraft.surfaceBgColor}
                onChange={(e) => scheduleColorUpdate("surfaceBgColor", e.target.value)}
                className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
            <label className="flex items-center justify-between gap-2 border border-[#C6B393] bg-white px-3 py-2 text-xs">
              <span className="font-bold text-[#5E5246]">Accent / Border</span>
              <input
                type="color"
                value={customDraft.accentColor}
                onChange={(e) => scheduleColorUpdate("accentColor", e.target.value)}
                className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
          </div>

          {/* Border, Banner & Watermark Controls */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                Card Border
              </label>
              <select
                value={customDraft.borderStyle}
                onChange={(e) =>
                  setCustomDraft((prev) => ({
                    ...prev,
                    themePreset: "custom",
                    borderStyle: e.target.value as CardBorderStyle,
                  }))
                }
                className="folio-input w-full px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="solid">Solid Frame</option>
                <option value="double">Double Archival</option>
                <option value="dashed">Dashed Postcard</option>
                <option value="ornate">Ornate Double-Inset</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                Cover Backdrop
              </label>
              <select
                value={customDraft.bannerStyle}
                onChange={(e) =>
                  setCustomDraft((prev) => ({
                    ...prev,
                    themePreset: "custom",
                    bannerStyle: e.target.value as CardBannerStyle,
                  }))
                }
                className="folio-input w-full px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="vintage-collage">Vintage Postcard Collage</option>
                <option value="solid-crest">Solid Crest Ribbon</option>
                <option value="minimal-stripe">Diagonal Stripe</option>
                <option value="manila-grid">Manila Grid</option>
              </select>
            </div>
            <label className="flex items-center gap-2 self-end border border-[#C6B393] bg-white px-3 py-1.5 text-xs font-semibold text-[#16192C] cursor-pointer">
              <input
                type="checkbox"
                checked={customDraft.showWatermark}
                onChange={(e) =>
                  setCustomDraft((prev) => ({
                    ...prev,
                    showWatermark: e.target.checked,
                  }))
                }
                className="h-4 w-4 accent-[#0E8F47]"
              />
              Show Monument Watermark
            </label>
          </div>

          {/* Live Preview */}
          {data?.activeSection && (
            <div className="space-y-2 border-t border-[#C6B393] pt-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Live Preview
                </span>
                <span className="font-mono text-[10px] text-[#7A6B5D]">
                  Showing sample of your active card
                </span>
              </div>
              <RizalQuestCardBoard
                previewMode
                studentName={`${initialUser.lastName}, ${initialUser.firstName}${
                  initialUser.middleName ? ` ${initialUser.middleName}` : ""
                }`}
                studentNumber={initialUser.studentId}
                courseCode={initialUser.courseCode}
                sectionCode={data.activeSection.code}
                term={data.activeSection.term}
                cardTitle={data.activeQuestCard?.title ?? "QUEST CARD"}
                cardSubtitle={
                  data.activeQuestCard?.subtitle ?? "Life and Works of Rizal"
                }
                defaultStampId={
                  data.activeQuestCard?.defaultStampId ?? "rizal-piso"
                }
                customization={customDraft}
                quests={previewQuests}
                statusByQuestId={previewStatusMap}
                stampIdByQuestId={previewStampIdMap}
                onSelectQuest={noopSelectQuest}
              />
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#C6B393] pt-3">
            <button
              type="button"
              disabled={customBusy || !data?.activeQuestCard}
              onClick={async () => {
                if (!sectionId || !data?.activeQuestCard) return;
                setCustomBusy(true);
                setCustomFeedback(null);
                try {
                  const res = await apiFetch(
                    `/api/questcard/customize?sectionId=${encodeURIComponent(
                      sectionId
                    )}&questCardId=${encodeURIComponent(data.activeQuestCard.id)}`,
                    { method: "DELETE" }
                  );
                  if (!res.ok) {
                    setCustomFeedback({
                      type: "err",
                      text: res.data?.error || "Could not reset card style.",
                    });
                    return;
                  }
                  if (res.data?.customization) {
                    setCustomDraft(
                      res.data.customization as StudentCardCustomization
                    );
                  }
                  setCustomFeedback({
                    type: "ok",
                    text: "Reset to the default Quest Card style.",
                  });
                  await loadQuestCard(sectionId, data.activeQuestCard.id);
                } finally {
                  setCustomBusy(false);
                }
              }}
              className="btn-heritage-paper inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset to Default
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCustomizeOpen(false)}
                className="btn-heritage-paper px-4 py-2 text-xs font-semibold"
              >
                Close
              </button>
              <button
                type="button"
                disabled={customBusy || !data?.activeQuestCard}
                onClick={async () => {
                  if (!sectionId || !data?.activeQuestCard) return;
                  setCustomBusy(true);
                  setCustomFeedback(null);
                  try {
                    const res = await apiFetch("/api/questcard/customize", {
                      method: "PUT",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        sectionId,
                        questCardId: data.activeQuestCard.id,
                        ...customDraft,
                      }),
                    });
                    if (!res.ok) {
                      setCustomFeedback({
                        type: "err",
                        text: res.data?.error || "Could not save card style.",
                      });
                      return;
                    }
                    setCustomFeedback({
                      type: "ok",
                      text: "Your Quest Card customization has been saved!",
                    });
                    await loadQuestCard(sectionId, data.activeQuestCard.id);
                  } finally {
                    setCustomBusy(false);
                  }
                }}
                className="btn-heritage-primary px-4 py-2 text-xs font-bold disabled:opacity-50"
              >
                {customBusy ? "Saving..." : "Save Card Style"}
              </button>
            </div>
          </div>
        </div>
      </ModalDrawer>
    </VintageShell>
  );
}
