"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Feather,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  Laptop,
  Layers,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Stamp,
  Trash2,
  Trophy,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import {
  FINALS_TRACK_LABELS,
  PRESET_OPENLEARNING_MODULES,
  QUEST_CATEGORY_LABELS,
  type FinalsTrackValue,
  type QuestCategoryValue,
  type SubmissionStatusValue,
} from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { ModalDrawer } from "./ModalDrawer";
import {
  LamparillaWreathWatermark,
  NoliFiliBooksWatermark,
  QuillInkwellWatermark,
} from "./RizalArt";
import { RizalQuestCardBoard } from "./RizalQuestCardBoard";
import { StampPicker, StampSeal } from "./RizalStampCircle";
import { StampCelebrationOverlay } from "./StampCelebrationOverlay";
import {
  CARD_THEME_PRESETS,
  DEFAULT_STAMPS,
  DEFAULT_STAMP_ID,
  getCardThemePreset,
  getStampPreset,
} from "../quest-card-presets";
import { StatusBadge } from "./StatusBadge";
import { apiFetch } from "./api-fetch";
import { TemporaryPasswordDialog, type IssuedCredential } from "./TemporaryPasswordDialog";
import type {
  WorkspaceSectionOption,
  WorkspaceQuestItem,
  WorkspaceStudentItem,
  WorkspaceSubmissionItem,
  WorkspacePayload,
  WorkspaceTab,
  WorkspaceSummaryStats,
} from "./teacher-workspace/types";
import {
  formatDateTime,
  formatDeliveryLabel,
  formatTriggerLabel,
  toDatetimeLocal,
} from "./teacher-workspace/format";

export type {
  WorkspaceSectionOption,
  WorkspaceQuestItem,
  WorkspaceStudentItem,
  WorkspaceSubmissionItem,
  WorkspaceDigestLog,
  WorkspacePayload,
  WorkspaceTab,
  WorkspaceSummaryStats,
} from "./teacher-workspace/types";

interface TeacherWorkspaceProps {
  apiBase?: string;
  initialSections: WorkspaceSectionOption[];
  initialSectionId?: string | null;
  initialTab?: string | null;
  externalTab?: WorkspaceTab;
  onTabChange?: (tab: WorkspaceTab) => void;
  onSummaryChange?: (stats: WorkspaceSummaryStats) => void;
  isAdminOverride?: boolean;
  teachersForAssign?: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  }[];
  onSectionsChanged?: () => void;
}

export function TeacherWorkspace({
  apiBase = "/api/workspace",
  initialSections,
  initialSectionId,
  initialTab,
  externalTab,
  onTabChange,
  onSummaryChange,
  isAdminOverride = false,
  teachersForAssign = [],
  onSectionsChanged,
}: TeacherWorkspaceProps) {
  const [sections, setSections] = useState<WorkspaceSectionOption[]>(initialSections);
  const [selectedSectionId, setSelectedSectionId] = useState<string>(
    initialSectionId && initialSections.some((s) => s.id === initialSectionId)
      ? initialSectionId
      : initialSections[0]?.id || ""
  );
  const validTabs: WorkspaceTab[] = [
    "queue",
    "stampcard",
    "tracker",
    "quests",
    "leaderboard",
    "digest",
    "roster",
  ];
  const [internalTab, setInternalTab] = useState<WorkspaceTab>(
    validTabs.includes(initialTab as WorkspaceTab)
      ? (initialTab as WorkspaceTab)
      : "queue"
  );

  const activeTab = externalTab ?? internalTab;
  const setActiveTab = useCallback(
    (next: WorkspaceTab) => {
      if (onTabChange) onTabChange(next);
      setInternalTab(next);
    },
    [onTabChange]
  );

  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(
    null
  );

  const [stampOverlay, setStampOverlay] = useState<{
    visible: boolean;
    taskNumber?: number;
    studentName?: string;
    stampId?: string;
  }>({ visible: false });
  const [recentlyStampedKey, setRecentlyStampedKey] = useState<string | null>(null);
  const [recentlyUnstampedKey, setRecentlyUnstampedKey] = useState<string | null>(
    null
  );

  const [queueFilter, setQueueFilter] = useState<
    "PENDING_REVIEW" | "STAMPED" | "NEEDS_REVISION"
  >("PENDING_REVIEW");
  const [queueSort, setQueueSort] = useState<
    "REQUESTED_ASC" | "REQUESTED_DESC" | "STAMPED_ASC" | "STAMPED_DESC" | "TASK_ASC"
  >("REQUESTED_ASC");
  const [queueFeedbacks, setQueueFeedbacks] = useState<Record<string, string>>({});
  const [queueBusyId, setQueueBusyId] = useState<string | null>(null);

  const [stampCardStudentId, setStampCardStudentId] = useState<string>("");
  const [stampCardSearch, setStampCardSearch] = useState("");
  const [stampCardQuest, setStampCardQuest] = useState<WorkspaceQuestItem | null>(
    null
  );
  const [stampCardFeedback, setStampCardFeedback] = useState("");
  const [stampCardUrl, setStampCardUrl] = useState("");
  const [, setStampCardBusy] = useState(false);

  // Multi-Quest Card & 10 Default Stamps state
  const [activeQuestCardId, setActiveQuestCardId] = useState<string>("");
  const [selectedStampId, setSelectedStampId] = useState<string>(DEFAULT_STAMP_ID);
  const [showStampPalette, setShowStampPalette] = useState(false);
  const [showCreateCardModal, setShowCreateCardModal] = useState(false);
  const [newCardTitle, setNewCardTitle] = useState("");
  const [newCardSubtitle, setNewCardSubtitle] = useState("Life and Works of Rizal");
  const [newCardDesc, setNewCardDesc] = useState("");
  const [newCardStampId, setNewCardStampId] = useState<string>(DEFAULT_STAMP_ID);
  const [newCardThemeId, setNewCardThemeId] = useState<string>("heritage-parchment");
  const [newCardIsDefault, setNewCardIsDefault] = useState(false);
  const [createCardBusy, setCreateCardBusy] = useState(false);

  const [trackerSearch, setTrackerSearch] = useState("");
  const [trackerCourseFilter, setTrackerCourseFilter] = useState("ALL");
  const [rosterSearch, setRosterSearch] = useState("");
  const [cellDrawer, setCellDrawer] = useState<{
    student: WorkspaceStudentItem;
    quest: WorkspaceQuestItem;
    submission: WorkspaceSubmissionItem | null;
  } | null>(null);
  const [cellUrl, setCellUrl] = useState("");
  const [cellFeedback, setCellFeedback] = useState("");
  const [cellBusy, setCellBusy] = useState(false);

  const [showNewSection, setShowNewSection] = useState(false);
  const [newSecCode, setNewSecCode] = useState("");
  const [newSecName, setNewSecName] = useState("");
  const [newSecTerm, setNewSecTerm] = useState("Term 2 AY 2026-2027");
  const [newSecTeacherId, setNewSecTeacherId] = useState("");

  const [questDrawerOpen, setQuestDrawerOpen] = useState(false);
  const [editingQuestId, setEditingQuestId] = useState<string | null>(null);
  const [qTitle, setQTitle] = useState("");
  const [qCategory, setQCategory] = useState<QuestCategoryValue>("SELF_PACED");
  const [qDesc, setQDesc] = useState("");
  const [qUrl, setQUrl] = useState("");
  const [qStart, setQStart] = useState("");
  const [qDeadline, setQDeadline] = useState("");
  const [qBusy, setQBusy] = useState(false);
  const [qFormError, setQFormError] = useState<string | null>(null);

  const [digestThresholdInput, setDigestThresholdInput] = useState(20);
  const [digestEnabledInput, setDigestEnabledInput] = useState(true);
  const [previewHtml, setPreviewHtml] = useState<{
    subject: string;
    html: string;
  } | null>(null);
  const [digestBusy, setDigestBusy] = useState(false);

  const [stuId, setStuId] = useState("");
  const [stuLast, setStuLast] = useState("");
  const [stuFirst, setStuFirst] = useState("");
  const [stuMiddle, setStuMiddle] = useState("");
  const [stuCourse, setStuCourse] = useState("BSIT");
  const [stuEmail, setStuEmail] = useState("");
  const [issuedCredentials, setIssuedCredentials] = useState<IssuedCredential[] | null>(null);
  const [stuBusy, setStuBusy] = useState(false);
  const [showAddStudentModal, setShowAddStudentModal] = useState(false);
  const [showUploadStudentsModal, setShowUploadStudentsModal] = useState(false);

  const [importFile, setImportFile] = useState<File | null>(null);
  const [importFileError, setImportFileError] = useState<string | null>(null);
  const [importDragActive, setImportDragActive] = useState(false);
  const [importReport, setImportReport] = useState<{
    totalParsed: number;
    createdCount: number;
    enrolledExistingCount: number;
    updatedCount?: number;
    skippedCount: number;
    errors: { rowNumber: number; message: string }[];
    importedStudentIds?: string[];
  } | null>(null);
  const [importBusy, setImportBusy] = useState(false);

  // Batch / individual Temporary Password email dispatch via Brevo
  const [tempPwEmailBusy, setTempPwEmailBusy] = useState(false);
  const [tempPwStatusByStudentId, setTempPwStatusByStudentId] = useState<
    Record<
      string,
      {
        status: "SENDING" | "SENT" | "SKIPPED" | "FAILED";
        error?: string;
        sentAt?: string | null;
      }
    >
  >({});
  const [tempPwDispatchSummary, setTempPwDispatchSummary] = useState<{
    total: number;
    sentCount: number;
    skippedCount: number;
    failedCount: number;
  } | null>(null);


  const [showEditSection, setShowEditSection] = useState(false);
  const [editSecCode, setEditSecCode] = useState("");
  const [editSecName, setEditSecName] = useState("");
  const [editSecTerm, setEditSecTerm] = useState("");
  const [editSecTeacherId, setEditSecTeacherId] = useState("");

  const [editStudentTarget, setEditStudentTarget] =
    useState<WorkspaceStudentItem | null>(null);
  const [editStuId, setEditStuId] = useState("");
  const [editStuLast, setEditStuLast] = useState("");
  const [editStuFirst, setEditStuFirst] = useState("");
  const [editStuMiddle, setEditStuMiddle] = useState("");
  const [editStuCourse, setEditStuCourse] = useState("");
  const [editStuEmail, setEditStuEmail] = useState("");
  const [editStuFinalsTrack, setEditStuFinalsTrack] =
    useState<FinalsTrackValue>("UNDECIDED");
  const [editStuPresetModule, setEditStuPresetModule] = useState("");
  const [editStuModuleTitle, setEditStuModuleTitle] = useState("");
  const [editStuModuleUrl, setEditStuModuleUrl] = useState("");

  // Batch Track Assignment Modal
  const [showBatchAssignModal, setShowBatchAssignModal] = useState(false);
  const [selectedStudentIdsForTrack, setSelectedStudentIdsForTrack] = useState<
    string[]
  >([]);
  const [batchFinalsTrack, setBatchFinalsTrack] =
    useState<FinalsTrackValue>("OPENLEARNING_MODULE");
  const [batchPresetModule, setBatchPresetModule] = useState(
    PRESET_OPENLEARNING_MODULES[0]?.id || ""
  );
  const [batchModuleTitle, setBatchModuleTitle] = useState(
    PRESET_OPENLEARNING_MODULES[0]?.title || ""
  );
  const [batchModuleUrl, setBatchModuleUrl] = useState(
    PRESET_OPENLEARNING_MODULES[0]?.url || ""
  );
  const [batchAssignBusy, setBatchAssignBusy] = useState(false);

  // Individual Student Progress Reminder Notifications (Brevo)
  const [notifyingStudentId, setNotifyingStudentId] = useState<string | null>(null);
  const [notifyCooldowns, setNotifyCooldowns] = useState<Record<string, number>>({});
  const [currentTime, setCurrentTime] = useState<number>(() => Date.now());

  useEffect(() => {
    const hasActiveCooldown = Object.values(notifyCooldowns).some(
      (exp) => exp > currentTime
    );
    if (!hasActiveCooldown) return;
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [notifyCooldowns, currentTime]);

  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    description: string;
    highlightText?: string | null;
    confirmLabel: string;
    variant: "danger" | "warning" | "primary";
    customIcon?: React.ReactNode;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const askConfirm = useCallback(
    (cfg: {
      title: string;
      description: string;
      highlightText?: string | null;
      confirmLabel: string;
      variant: "danger" | "warning" | "primary";
      customIcon?: React.ReactNode;
      onConfirm: () => Promise<void>;
    }) => {
      setConfirmState(cfg);
    },
    []
  );

  async function executeConfirm() {
    if (!confirmState) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  const showToast = useCallback((type: "ok" | "err", text: string) => {
    setBanner({ type, text });
    setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  /** Digest-log HTML isn't part of the workspace payload; load it when opened. */
  async function openDigestLogPreview(logId: string) {
    if (!workspace) return;
    try {
      const res = await apiFetch(
        `${apiBase}/sections/${workspace.section.id}/digest-logs/${logId}`
      );
      const data = res.data;
      if (!res.ok) {
        showToast("err", data.error || "Could not load that email.");
        return;
      }
      setPreviewHtml({ subject: data.subject, html: data.html });
    } catch {
      showToast("err", "Network error while loading the email.");
    }
  }

  const triggerStampAnimation = useCallback(
    (
      studentId: string,
      questId: string,
      taskNumber: number,
      studentName: string,
      stampId?: string
    ) => {
      setRecentlyUnstampedKey(null);
      setRecentlyStampedKey(`${studentId}:${questId}`);
      setStampOverlay({ visible: true, taskNumber, studentName, stampId });
      setTimeout(() => {
        setStampOverlay({ visible: false });
      }, 1050);
      setTimeout(() => {
        setRecentlyStampedKey((prev) =>
          prev === `${studentId}:${questId}` ? null : prev
        );
      }, 2400);
    },
    []
  );

  const triggerUnstampAnimation = useCallback(
    (studentId: string, questId: string) => {
      setRecentlyStampedKey(null);
      setRecentlyUnstampedKey(`${studentId}:${questId}`);
      setTimeout(() => {
        setRecentlyUnstampedKey((prev) =>
          prev === `${studentId}:${questId}` ? null : prev
        );
      }, 1200);
    },
    []
  );

  const loadSectionsList = useCallback(async () => {
    const res = await apiFetch(`${apiBase}/sections`);
    if (res.ok) {
      const data = res.data;
      setSections(data.sections || []);
      if (!selectedSectionId && data.sections?.[0]?.id) {
        setSelectedSectionId(data.sections[0].id);
      }
    }
  }, [apiBase, selectedSectionId]);

  const loadWorkspace = useCallback(
    async (secId: string) => {
      if (!secId) return;
      setLoading(true);
      try {
        const res = await apiFetch(`${apiBase}/sections/${secId}`);
        const data = res.data as WorkspacePayload & { error?: string };
        if (!res.ok) {
          showToast("err", data.error || "Failed to load section workspace.");
          return;
        }
        setWorkspace(data);
        setDigestThresholdInput(data.section.digestThreshold);
        setDigestEnabledInput(data.section.digestEnabled);
        setStampCardStudentId((prev) => {
          if (prev && data.students.some((s) => s.id === prev)) return prev;
          return data.students[0]?.id || "";
        });
        const pendingCount = data.submissions.filter(
          (s) => s.status === "PENDING_REVIEW"
        ).length;
        onSummaryChange?.({
          sectionCode: data.section.code,
          studentsCount: data.students.length,
          questsCount: data.quests.length,
          pendingCount,
          digestPendingCount: data.digestQueue?.pendingCount ?? 0,
          digestThreshold: data.section.digestThreshold,
        });
      } catch {
        showToast("err", "Network error loading section workspace.");
      } finally {
        setLoading(false);
      }
    },
    [apiBase, showToast, onSummaryChange]
  );

  useEffect(() => {
    setSections(initialSections);
    if (initialSectionId && initialSections.some((s) => s.id === initialSectionId)) {
      setSelectedSectionId(initialSectionId);
    } else if (!selectedSectionId && initialSections[0]?.id) {
      setSelectedSectionId(initialSections[0].id);
    }
  }, [initialSections, initialSectionId, selectedSectionId]);

  useEffect(() => {
    if (selectedSectionId) {
      void loadWorkspace(selectedSectionId);
    }
  }, [selectedSectionId, activeTab, loadWorkspace]);

  const submissionMap = useMemo(() => {
    const map = new Map<string, WorkspaceSubmissionItem>();
    if (!workspace) return map;
    for (const s of workspace.submissions) {
      map.set(`${s.studentId}:${s.questId}`, s);
    }
    return map;
  }, [workspace]);

  const getStudentProgressStats = useCallback(
    (studentId: string) => {
      if (!workspace) return { stampedCount: 0, totalQuests: 0, completionPct: 0 };
      const totalQuests = workspace.quests.length;
      let stampedCount = 0;
      for (const q of workspace.quests) {
        if (submissionMap.get(`${studentId}:${q.id}`)?.status === "STAMPED") {
          stampedCount += 1;
        }
      }
      const completionPct =
        totalQuests > 0 ? Math.round((stampedCount / totalQuests) * 100) : 0;
      return { stampedCount, totalQuests, completionPct };
    },
    [workspace, submissionMap]
  );

  const handleNotifyStudent = useCallback(
    async (student: WorkspaceStudentItem) => {
      if (!workspace) return;
      if (!student.email || !student.email.trim()) {
        showToast("err", "Cannot notify: Student has no email address on file.");
        return;
      }
      const exp = notifyCooldowns[student.id];
      if (exp && exp > Date.now()) {
        showToast(
          "err",
          "A reminder was recently sent. Please wait before notifying again."
        );
        return;
      }

      setNotifyingStudentId(student.id);
      const res = await apiFetch(`${apiBase}/students/notify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: student.id,
          sectionId: workspace.section.id,
        }),
      });
      setNotifyingStudentId(null);

      if (res.ok) {
        setNotifyCooldowns((prev) => ({
          ...prev,
          [student.id]: Date.now() + 60000,
        }));
        const msg =
          res.data.message ||
          `Reminder email successfully sent to ${student.email}.`;
        showToast("ok", msg);
      } else {
        showToast("err", res.data.error || "Failed to send progress reminder.");
      }
    },
    [apiBase, notifyCooldowns, showToast, workspace]
  );

  const renderNotifyStudentButton = useCallback(
    (student: WorkspaceStudentItem, variant: "normal" | "compact" = "normal") => {
      const stats = getStudentProgressStats(student.id);
      const hasNoEmail = !student.email || !student.email.trim();
      const isComplete = stats.totalQuests > 0 && stats.stampedCount === stats.totalQuests;
      const cooldownExp = notifyCooldowns[student.id] ?? 0;
      const isCoolingDown = cooldownExp > currentTime;
      const cooldownSecondsLeft = Math.ceil((cooldownExp - currentTime) / 1000);
      const isSending = notifyingStudentId === student.id;
      const isDisabled = hasNoEmail || isComplete || isCoolingDown || isSending;

      let tooltipTitle = `Send Brevo progress reminder email to ${student.email} (${stats.completionPct}% completed)`;
      if (hasNoEmail) tooltipTitle = "Student has no email address on file";
      else if (isComplete) tooltipTitle = "Student has already completed 100% of quests";
      else if (isCoolingDown)
        tooltipTitle = `Reminder recently sent. Cooldown active (${cooldownSecondsLeft}s left)`;
      else if (isSending) tooltipTitle = "Sending reminder email via Brevo...";

      return (
        <button
          type="button"
          disabled={isDisabled}
          title={tooltipTitle}
          onClick={(e) => {
            e.stopPropagation();
            void handleNotifyStudent(student);
          }}
          className={`btn-heritage-paper ${
            variant === "compact"
              ? "px-2 py-0.5 text-[11px]"
              : "px-3 py-1.5 text-xs"
          } disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition`}
        >
          {isSending ? (
            <>
              <RefreshCw className="h-3 w-3 animate-spin text-[#8A6923]" />
              <span>Sending...</span>
            </>
          ) : isCoolingDown ? (
            <>
              <CheckCircle2 className="h-3 w-3 text-[#0E8F47]" />
              <span>Sent ({cooldownSecondsLeft}s)</span>
            </>
          ) : (
            <>
              <Mail className="h-3 w-3" />
              <span>{variant === "compact" ? "Notify" : "Notify this student"}</span>
            </>
          )}
        </button>
      );
    },
    [
      currentTime,
      getStudentProgressStats,
      handleNotifyStudent,
      notifyingStudentId,
      notifyCooldowns,
    ]
  );


  const pendingCountByStudent = useMemo(() => {
    const counts = new Map<string, number>();
    if (!workspace) return counts;
    for (const s of workspace.submissions) {
      if (s.status === "PENDING_REVIEW") {
        counts.set(s.studentId, (counts.get(s.studentId) ?? 0) + 1);
      }
    }
    return counts;
  }, [workspace]);

  const statusCounts = useMemo(() => {
    const res = { PENDING_REVIEW: 0, STAMPED: 0, NEEDS_REVISION: 0 };
    if (!workspace) return res;
    for (const s of workspace.submissions) {
      if (s.status === "PENDING_REVIEW") res.PENDING_REVIEW += 1;
      else if (s.status === "STAMPED") res.STAMPED += 1;
      else if (s.status === "NEEDS_REVISION") res.NEEDS_REVISION += 1;
    }
    return res;
  }, [workspace]);

  const displayedQueueSubmissions = useMemo(() => {
    if (!workspace) return [];
    const list = workspace.submissions.filter((s) => s.status === queueFilter);
    const getMs = (iso: string | null) =>
      iso ? new Date(iso).getTime() : Number.MAX_SAFE_INTEGER;

    list.sort((a, b) => {
      if (queueSort === "REQUESTED_ASC") {
        return (
          getMs(a.firstSubmittedAt ?? a.submittedAt) -
          getMs(b.firstSubmittedAt ?? b.submittedAt)
        );
      }
      if (queueSort === "REQUESTED_DESC") {
        return (
          getMs(b.submittedAt ?? b.firstSubmittedAt) -
          getMs(a.submittedAt ?? a.firstSubmittedAt)
        );
      }
      if (queueSort === "STAMPED_ASC") {
        return getMs(a.stampedAt) - getMs(b.stampedAt);
      }
      if (queueSort === "STAMPED_DESC") {
        return getMs(b.stampedAt) - getMs(a.stampedAt);
      }
      return a.quest.taskNumber - b.quest.taskNumber;
    });
    return list;
  }, [workspace, queueFilter, queueSort]);

  const activeStampCardStudent = useMemo(() => {
    if (!workspace) return null;
    return workspace.students.find((s) => s.id === stampCardStudentId) ?? null;
  }, [workspace, stampCardStudentId]);

  const activeQuestCard = useMemo(() => {
    const cards = workspace?.questCards ?? [];
    if (cards.length === 0) return null;
    return (
      cards.find((c) => c.id === activeQuestCardId) ??
      cards.find((c) => c.isDefault) ??
      cards[0]
    );
  }, [workspace, activeQuestCardId]);

  const activeCardQuests = useMemo(() => {
    if (!workspace) return [];
    if (!activeQuestCard) return workspace.quests;
    if (activeQuestCard.isDefault) {
      return workspace.quests.filter(
        (q) => !q.questCardId || q.questCardId === activeQuestCard.id
      );
    }
    return workspace.quests.filter((q) => q.questCardId === activeQuestCard.id);
  }, [workspace, activeQuestCard]);

  async function handleCreateQuestCard(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSectionId) return;
    setCreateCardBusy(true);
    try {
      const res = await apiFetch(`${apiBase}/quest-cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId: selectedSectionId,
          title: newCardTitle,
          subtitle: newCardSubtitle,
          description: newCardDesc || null,
          defaultStampId: newCardStampId,
          themePreset: newCardThemeId,
          isDefault: newCardIsDefault,
        }),
      });
      const data = res.data;
      if (!res.ok) {
        showToast("err", data.error || "Could not create quest card.");
        return;
      }
      setShowCreateCardModal(false);
      setNewCardTitle("");
      setNewCardDesc("");
      setNewCardIsDefault(false);
      if (data.questCard?.id) {
        setActiveQuestCardId(data.questCard.id);
        setSelectedStampId(data.questCard.defaultStampId || DEFAULT_STAMP_ID);
      }
      await loadWorkspace(selectedSectionId);
      showToast("ok", `Created quest card "${data.questCard?.title || newCardTitle}".`);
    } finally {
      setCreateCardBusy(false);
    }
  }

  function handleDeleteQuestCard(cardId: string, cardTitle: string) {
    askConfirm({
      title: `Delete Quest Card "${cardTitle}"?`,
      description:
        "This removes this quest card. Tasks assigned to it will remain in the section.",
      confirmLabel: "Delete Quest Card",
      variant: "danger",
      onConfirm: async () => {
        const res = await apiFetch(`${apiBase}/quest-cards/${cardId}`, {
          method: "DELETE",
        });
        if (!res.ok) {
          showToast("err", res.data?.error || "Could not delete quest card.");
          return;
        }
        setActiveQuestCardId("");
        await loadWorkspace(selectedSectionId);
        showToast("ok", `Deleted quest card "${cardTitle}".`);
      },
    });
  }

  const filteredStampCardStudents = useMemo(() => {
    if (!workspace) return [];
    const q = stampCardSearch.trim().toLowerCase();
    if (!q) return workspace.students;
    return workspace.students.filter((st) =>
      `${st.lastName} ${st.firstName} ${st.studentId ?? ""}`
        .toLowerCase()
        .includes(q)
    );
  }, [workspace, stampCardSearch]);

  const distinctCourses = useMemo(() => {
    if (!workspace) return [];
    const set = new Set<string>();
    for (const s of workspace.students) {
      if (s.courseCode) set.add(s.courseCode);
    }
    return Array.from(set).sort();
  }, [workspace]);

  const filteredStudents = useMemo(() => {
    if (!workspace) return [];
    const q = trackerSearch.trim().toLowerCase();
    return workspace.students.filter((st) => {
      if (trackerCourseFilter !== "ALL" && st.courseCode !== trackerCourseFilter) {
        return false;
      }
      if (!q) return true;
      const full = `${st.lastName} ${st.firstName} ${st.middleName ?? ""} ${st.studentId ?? ""
        } ${st.email}`.toLowerCase();
      return full.includes(q);
    });
  }, [workspace, trackerSearch, trackerCourseFilter]);

  const applyOptimisticStatus = useCallback(
    (
      questId: string,
      studentId: string,
      nextStatus: SubmissionStatusValue,
      feedback: string,
      appliedStampId?: string | null
    ) => {
      const nowIso = new Date().toISOString();
      setWorkspace((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          submissions: prev.submissions.map((s) =>
            s.questId === questId && s.studentId === studentId
              ? {
                ...s,
                status: nextStatus,
                stampId:
                  nextStatus === "STAMPED"
                    ? appliedStampId ?? s.stampId ?? selectedStampId
                    : null,
                teacherFeedback: feedback || s.teacherFeedback,
                stampedAt: nextStatus === "STAMPED" ? nowIso : null,
              }
              : s
          ),
        };
      });
    },
    [selectedStampId]
  );

  function requestQueueReview(
    sub: WorkspaceSubmissionItem,
    action: "STAMP" | "NEEDS_REVISION"
  ) {
    if (action === "STAMP") {
      if (sub.status === "STAMPED") return;
      const stampPreset = getStampPreset(selectedStampId);
      askConfirm({
        title: `Approve & Stamp Task #${sub.quest.taskNumber}?`,
        description: `Applies the "${stampPreset.name}" stamp to ${sub.student.lastName}, ${sub.student.firstName}'s Quest Card.`,
        highlightText: `Task #${sub.quest.taskNumber}: ${sub.quest.title}`,
        confirmLabel: `Apply ${stampPreset.name}`,
        variant: "primary",
        customIcon: (
          <StampSeal preset={stampPreset} className="h-12 w-12" graphicClassName="h-10 w-10" />
        ),
        onConfirm: async () => {
          await executeQueueReview(sub, "STAMP");
        },
      });
      return;
    }

    askConfirm({
      title: `Return Task #${sub.quest.taskNumber} for Revision?`,
      description: `This marks ${sub.student.lastName}, ${sub.student.firstName}'s submission as Needs Revision so they can update their link.`,
      highlightText: `Task #${sub.quest.taskNumber}: ${sub.quest.title}`,
      confirmLabel: "Yes, Return to Revise",
      variant: "danger",
      onConfirm: async () => {
        await executeQueueReview(sub, "NEEDS_REVISION");
      },
    });
  }

  async function executeQueueReview(
    sub: WorkspaceSubmissionItem,
    action: "STAMP" | "NEEDS_REVISION"
  ) {
    setQueueBusyId(sub.id);
    try {
      const feedbackText = queueFeedbacks[sub.id] ?? "";
      const res = await apiFetch(`${apiBase}/submissions/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questId: sub.questId,
          studentId: sub.studentId,
          action,
          stampId: action === "STAMP" ? selectedStampId : undefined,
          teacherFeedback: feedbackText,
        }),
      });
      const data = res.data;
      if (!res.ok) {
        showToast("err", data.error || "Action failed.");
      } else {
        applyOptimisticStatus(
          sub.questId,
          sub.studentId,
          action === "STAMP" ? "STAMPED" : "NEEDS_REVISION",
          feedbackText,
          action === "STAMP" ? selectedStampId : null
        );
        if (action === "STAMP") {
          triggerStampAnimation(
            sub.studentId,
            sub.questId,
            sub.quest.taskNumber,
            `${sub.student.lastName}, ${sub.student.firstName}`,
            selectedStampId
          );
          showToast(
            "ok",
            `Stamped Task #${sub.quest.taskNumber} for ${sub.student.lastName}, ${sub.student.firstName}.`
          );
        } else {
          showToast("ok", `Returned Task #${sub.quest.taskNumber} for revision.`);
        }
        void loadWorkspace(selectedSectionId);
      }
    } finally {
      setQueueBusyId(null);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- TODO: not wired to any control yet (see QA-REPORT.md follow-ups)
  function selectStampCardQuest(quest: WorkspaceQuestItem) {
    if (!activeStampCardStudent) return;
    const sub = submissionMap.get(`${activeStampCardStudent.id}:${quest.id}`);
    setStampCardQuest(quest);
    setStampCardUrl(sub?.submissionUrl || "");
    setStampCardFeedback(sub?.teacherFeedback || "");
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- TODO: not wired to any control yet (see QA-REPORT.md follow-ups)
  function requestStampCardAction(action: "STAMP" | "NEEDS_REVISION" | "RESET") {
    if (!activeStampCardStudent || !stampCardQuest) return;
    if (action === "RESET") {
      askConfirm({
        title: `Clear Stamp on Task #${stampCardQuest.taskNumber}?`,
        description: `This removes the stamp from ${activeStampCardStudent.lastName}, ${activeStampCardStudent.firstName}'s Quest Card and resets the task to Not Started.`,
        highlightText: `Task #${stampCardQuest.taskNumber}: ${stampCardQuest.title}`,
        confirmLabel: "Yes, Clear Stamp",
        variant: "danger",
        onConfirm: async () => {
          await executeStampCardAction("RESET");
        },
      });
      return;
    }
    void executeStampCardAction(action);
  }

  async function executeStampCardAction(
    action: "STAMP" | "NEEDS_REVISION" | "RESET"
  ) {
    if (!activeStampCardStudent || !stampCardQuest) return;
    setStampCardBusy(true);
    try {
      const res = await apiFetch(`${apiBase}/submissions/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questId: stampCardQuest.id,
          studentId: activeStampCardStudent.id,
          action,
          stampId: action === "STAMP" ? selectedStampId : undefined,
          teacherFeedback: stampCardFeedback,
          submissionUrl: stampCardUrl,
        }),
      });
      const data = res.data;
      if (!res.ok) {
        showToast("err", data.error || "Could not update stamp.");
        return;
      }
      if (action === "STAMP") {
        triggerStampAnimation(
          activeStampCardStudent.id,
          stampCardQuest.id,
          stampCardQuest.taskNumber,
          `${activeStampCardStudent.lastName}, ${activeStampCardStudent.firstName}`,
          selectedStampId
        );
        showToast(
          "ok",
          `Stamped Task #${stampCardQuest.taskNumber} on ${activeStampCardStudent.lastName}, ${activeStampCardStudent.firstName}'s Quest Card!`
        );
      } else if (action === "NEEDS_REVISION") {
        triggerUnstampAnimation(activeStampCardStudent.id, stampCardQuest.id);
        showToast("ok", "Sent back to student with revision note.");
      } else {
        triggerUnstampAnimation(activeStampCardStudent.id, stampCardQuest.id);
        showToast("ok", "Stamp cleared back to Not Started.");
      }
      await loadWorkspace(selectedSectionId);
    } finally {
      setStampCardBusy(false);
    }
  }

  function openCellModal(student: WorkspaceStudentItem, quest: WorkspaceQuestItem) {
    const sub = submissionMap.get(`${student.id}:${quest.id}`) || null;
    setCellDrawer({ student, quest, submission: sub });
    setCellUrl(sub?.submissionUrl || "");
    setCellFeedback(sub?.teacherFeedback || "");
  }

  function requestCellAction(action: "STAMP" | "NEEDS_REVISION" | "RESET") {
    if (!cellDrawer) return;
    if (action === "STAMP") {
      if (cellDrawer.submission?.status === "STAMPED") return;
      const stampPreset = getStampPreset(selectedStampId);
      askConfirm({
        title: `Approve & Stamp Task #${cellDrawer.quest.taskNumber}?`,
        description: `Applies the "${stampPreset.name}" stamp to ${cellDrawer.student.lastName}, ${cellDrawer.student.firstName}'s Quest Card.`,
        highlightText: `Task #${cellDrawer.quest.taskNumber}: ${cellDrawer.quest.title}`,
        confirmLabel: `Apply ${stampPreset.name}`,
        variant: "primary",
        customIcon: (
          <StampSeal preset={stampPreset} className="h-12 w-12" graphicClassName="h-10 w-10" />
        ),
        onConfirm: async () => {
          await executeCellAction("STAMP");
        },
      });
      return;
    }

    if (action === "NEEDS_REVISION") {
      askConfirm({
        title: `Return Task #${cellDrawer.quest.taskNumber} for Revision?`,
        description: `This marks the task as Needs Revision for ${cellDrawer.student.lastName}, ${cellDrawer.student.firstName} so they can update their submission.`,
        highlightText: `Task #${cellDrawer.quest.taskNumber}: ${cellDrawer.quest.title}`,
        confirmLabel: "Yes, Return to Revise",
        variant: "danger",
        onConfirm: async () => {
          await executeCellAction("NEEDS_REVISION");
        },
      });
      return;
    }

    askConfirm({
      title: `Clear Stamp on Task #${cellDrawer.quest.taskNumber}?`,
      description: `This removes the stamp and resets the task to Not Started for ${cellDrawer.student.lastName}, ${cellDrawer.student.firstName}.`,
      highlightText: `Task #${cellDrawer.quest.taskNumber}: ${cellDrawer.quest.title}`,
      confirmLabel: "Yes, Clear Stamp",
      variant: "danger",
      onConfirm: async () => {
        await executeCellAction("RESET");
      },
    });
  }

  async function executeCellAction(action: "STAMP" | "NEEDS_REVISION" | "RESET") {
    if (!cellDrawer) return;
    const targetStudent = cellDrawer.student;
    const targetQuest = cellDrawer.quest;
    const feedbackText = cellFeedback;
    setCellBusy(true);
    try {
      const res = await apiFetch(`${apiBase}/submissions/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questId: targetQuest.id,
          studentId: targetStudent.id,
          action,
          stampId: action === "STAMP" ? selectedStampId : undefined,
          teacherFeedback: feedbackText,
          submissionUrl: cellUrl,
        }),
      });
      const data = res.data;
      if (!res.ok) {
        showToast("err", data.error || "Failed to update submission.");
        return;
      }
      setCellDrawer(null);
      applyOptimisticStatus(
        targetQuest.id,
        targetStudent.id,
        action === "STAMP"
          ? "STAMPED"
          : action === "NEEDS_REVISION"
            ? "NEEDS_REVISION"
            : "NOT_STARTED",
        feedbackText,
        action === "STAMP" ? selectedStampId : null
      );
      if (action === "STAMP") {
        triggerStampAnimation(
          targetStudent.id,
          targetQuest.id,
          targetQuest.taskNumber,
          `${targetStudent.lastName}, ${targetStudent.firstName}`,
          selectedStampId
        );
        showToast(
          "ok",
          `Stamped Task #${targetQuest.taskNumber} with ${getStampPreset(selectedStampId).name}!`
        );
      } else if (action === "NEEDS_REVISION") {
        if (cellDrawer.submission?.status === "STAMPED") {
          triggerUnstampAnimation(targetStudent.id, targetQuest.id);
        }
        showToast("ok", "Marked as Needs Revision with your note.");
      } else {
        triggerUnstampAnimation(targetStudent.id, targetQuest.id);
        showToast("ok", "Reset task back to Not Started.");
      }
      void loadWorkspace(selectedSectionId);
    } finally {
      setCellBusy(false);
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- TODO: not wired to any control yet (see QA-REPORT.md follow-ups)
  function openEditSectionModal() {
    if (!workspace) return;
    setEditSecCode(workspace.section.code);
    setEditSecName(workspace.section.name);
    setEditSecTerm(workspace.section.term);
    setEditSecTeacherId(workspace.section.teacherId ?? "");
    setShowEditSection(true);
  }

  function requestSaveSectionEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    askConfirm({
      title: "Save Section Changes?",
      description: `Confirm updating the details for section ${workspace.section.code}.`,
      highlightText: `${editSecCode.toUpperCase()} - ${editSecName} (${editSecTerm})`,
      confirmLabel: "Save Changes",
      variant: "primary",
      onConfirm: async () => {
        const res = await apiFetch(`${apiBase}/sections/${workspace.section.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: editSecCode,
            name: editSecName,
            term: editSecTerm,
            ...(isAdminOverride ? { teacherId: editSecTeacherId || null } : {}),
          }),
        });
        const data = res.data;
        if (!res.ok) {
          showToast("err", data.error || "Could not update section.");
          return;
        }
        setShowEditSection(false);
        await loadSectionsList();
        await loadWorkspace(workspace.section.id);
        onSectionsChanged?.();
        showToast("ok", `Updated section ${editSecCode.toUpperCase()}.`);
      },
    });
  }

  function requestDeleteActiveSection() {
    if (!workspace) return;
    askConfirm({
      title: `Delete Section ${workspace.section.code}?`,
      description: `This permanently deletes ${workspace.section.code} along with all ${workspace.quests.length} tasks, student enrollments, and submission records. This cannot be undone.`,
      highlightText: `${workspace.section.code} - ${workspace.section.name} (${workspace.section.term})`,
      confirmLabel: "Delete Section",
      variant: "danger",
      onConfirm: async () => {
        const res = await apiFetch(`${apiBase}/sections/${workspace.section.id}`, {
          method: "DELETE",
        });
        const data = res.data;
        if (!res.ok) {
          showToast("err", data.error || "Failed to delete section.");
          return;
        }
        setShowEditSection(false);
        setSelectedSectionId("");
        setWorkspace(null);
        await loadSectionsList();
        onSectionsChanged?.();
        showToast("ok", `Deleted section ${workspace.section.code}.`);
      },
    });
  }

  async function handleCreateSection(e: React.FormEvent) {
    e.preventDefault();
    const res = await apiFetch(`${apiBase}/sections`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: newSecCode,
        name: newSecName,
        term: newSecTerm,
        ...(isAdminOverride ? { teacherId: newSecTeacherId || null } : {}),
      }),
    });
    const data = res.data;
    if (!res.ok) {
      showToast("err", data.error || "Could not create section.");
      return;
    }
    setShowNewSection(false);
    setNewSecCode("");
    setNewSecName("");
    await loadSectionsList();
    setSelectedSectionId(data.section.id);
    onSectionsChanged?.();
    showToast("ok", `Created section ${data.section.code}.`);
  }

  function openNewQuestDrawer() {
    setEditingQuestId(null);
    setQTitle("");
    setQCategory("SELF_PACED");
    setQDesc("");
    setQUrl("");
    setQStart("");
    setQDeadline("");
    setQFormError(null);
    setQuestDrawerOpen(true);
  }

  function openEditQuestDrawer(q: WorkspaceQuestItem) {
    setEditingQuestId(q.id);
    setQTitle(q.title);
    setQCategory(q.category);
    setQDesc(q.description);
    setQUrl(q.openlearningUrl || "");
    setQStart(toDatetimeLocal(q.startDate));
    setQDeadline(toDatetimeLocal(q.deadline));
    setQFormError(null);
    setQuestDrawerOpen(true);
  }

  function handleSaveQuest(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSectionId) return;
    setQFormError(null);
    if (editingQuestId) {
      askConfirm({
        title: "Save Changes to Quest Task?",
        description:
          "Students in this section will immediately see the updated task title, instructions, reference link, and deadlines on their Quest Card.",
        highlightText: qTitle,
        confirmLabel: "Save Task Changes",
        variant: "primary",
        onConfirm: async () => {
          await executeSaveQuest();
        },
      });
      return;
    }
    void executeSaveQuest();
  }

  async function executeSaveQuest() {
    if (!selectedSectionId) return;
    setQBusy(true);
    setQFormError(null);
    try {
      const endpoint = editingQuestId
        ? `${apiBase}/quests/${editingQuestId}`
        : `${apiBase}/quests`;
      const method = editingQuestId ? "PATCH" : "POST";
      const trimmedUrl = qUrl.trim();
      const res = await apiFetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId: selectedSectionId,
          title: qTitle,
          category: qCategory,
          description: qDesc,
          openlearningUrl: trimmedUrl || null,
          startDate: qStart ? new Date(qStart).toISOString() : null,
          deadline: qDeadline ? new Date(qDeadline).toISOString() : null,
        }),
      });
      const data = res.data;
      if (!res.ok) {
        const errMsg = data.error || "Failed to save quest.";
        setQFormError(errMsg);
        showToast("err", errMsg);
        return;
      }
      setQuestDrawerOpen(false);
      await loadWorkspace(selectedSectionId);
      showToast("ok", editingQuestId ? "Task updated." : "New task added to QuestCard!");
    } finally {
      setQBusy(false);
    }
  }

  async function handleReorderQuest(questId: string, direction: "UP" | "DOWN") {
    const res = await apiFetch(`${apiBase}/quests/${questId}/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ direction }),
    });
    if (res.ok) {
      await loadWorkspace(selectedSectionId);
    }
  }

  function handleDeleteQuest(quest: WorkspaceQuestItem) {
    askConfirm({
      title: `Delete Task #${quest.taskNumber}?`,
      description:
        "Deleting this task will permanently remove it from the Quest Card along with all student submissions and stamps for this task.",
      highlightText: `Task #${quest.taskNumber}: ${quest.title}`,
      confirmLabel: "Yes, Delete Task",
      variant: "danger",
      onConfirm: async () => {
        const res = await apiFetch(`${apiBase}/quests/${quest.id}`, {
          method: "DELETE",
        });
        if (res.ok) {
          showToast("ok", `Deleted Task #${quest.taskNumber}.`);
          await loadWorkspace(selectedSectionId);
        } else {
          showToast("err", "Failed to delete quest task.");
        }
      },
    });
  }

  function handleToggleLeaderboard() {
    if (!workspace) return;
    const nextVal = !workspace.section.leaderboardVisible;
    askConfirm({
      title: nextVal
        ? "Reveal Class Rankings to Students?"
        : "Hide Class Rankings from Students?",
      description: nextVal
        ? `All students in ${workspace.section.code} will immediately be able to see the speed leaderboard on their Quest Card.`
        : `Students in ${workspace.section.code} will no longer see the class leaderboard until you turn it back on.`,
      confirmLabel: nextVal ? "Yes, Reveal Leaderboard" : "Yes, Hide Leaderboard",
      variant: "warning",
      onConfirm: async () => {
        const res = await apiFetch(`${apiBase}/sections/${workspace.section.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leaderboardVisible: nextVal }),
        });
        if (res.ok) {
          showToast(
            "ok",
            nextVal
              ? "Class Rankings are now VISIBLE to students."
              : "Class Rankings are now HIDDEN from students."
          );
          await loadWorkspace(workspace.section.id);
        }
      },
    });
  }

  async function handleSaveDigestSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!workspace) return;
    setDigestBusy(true);
    try {
      const res = await apiFetch(`${apiBase}/sections/${workspace.section.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          digestEnabled: digestEnabledInput,
          digestThreshold: Number(digestThresholdInput),
        }),
      });
      const data = res.data;
      if (!res.ok) {
        showToast("err", data.error || "Failed to update email settings.");
      } else {
        showToast("ok", "Email summary rules saved.");
        await loadWorkspace(workspace.section.id);
      }
    } finally {
      setDigestBusy(false);
    }
  }

  function handleSendDigestNow() {
    if (!workspace) return;
    askConfirm({
      title: "Send Combined Summary Email Now?",
      description: `This will bundle all ${workspace.digestQueue?.pendingCount ?? 0
        } waiting student submission request(s) into 1 summary email for ${workspace.section.teacherEmail || "the assigned teacher"
        }.`,
      highlightText: workspace.digestQueue?.subject || undefined,
      confirmLabel: "Send Summary Email",
      variant: "primary",
      onConfirm: async () => {
        setDigestBusy(true);
        try {
          const res = await apiFetch(
            `${apiBase}/sections/${workspace.section.id}/digest`,
            { method: "POST" }
          );
          const data = res.data;
          if (!res.ok) {
            showToast("err", data.error || "Failed to send summary email.");
          } else if (data.skipped) {
            showToast("err", data.error || "A summary for this section is already being sent.");
          } else if (data.submissionCount === 0) {
            showToast("err", "No new waiting student requests to summarize yet.");
          } else if (data.deliveryStatus === "FAILED") {
            showToast(
              "err",
              `The summary email was NOT sent: ${data.error || "delivery failed"} The ${data.submissionCount} requests stay in the queue.`
            );
            await loadWorkspace(workspace.section.id);
          } else if (data.deliveryStatus === "PREVIEW_ONLY") {
            showToast(
              "ok",
              `Saved a preview of the summary (${data.submissionCount} requests). Preview mode doesn't send email, so these requests stay in the queue.`
            );
            await loadWorkspace(workspace.section.id);
          } else {
            showToast("ok", `Emailed 1 summary covering ${data.submissionCount} requests.`);
            await loadWorkspace(workspace.section.id);
          }
        } finally {
          setDigestBusy(false);
        }
      },
    });
  }

  async function handleCreateStudent(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSectionId) return;
    setStuBusy(true);
    try {
      const res = await apiFetch(`${apiBase}/students`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId: selectedSectionId,
          studentId: stuId,
          lastName: stuLast,
          firstName: stuFirst,
          middleName: stuMiddle || null,
          courseCode: stuCourse || null,
          email: stuEmail,
        }),
      });
      const data = res.data;
      if (!res.ok) {
        showToast("err", data.error || "Could not add student.");
        return;
      }
      if (data.created && data.temporaryPassword) {
        setIssuedCredentials([
          {
            name: `${data.student.lastName}, ${data.student.firstName}`,
            email: data.student.email,
            temporaryPassword: data.temporaryPassword,
            expiresAt: data.temporaryPasswordExpiresAt,
          },
        ]);
        showToast("ok", `Added & enrolled ${data.student.email}.`);
      } else {
        showToast("ok", `Enrolled existing student ${data.student.email} into this section.`);
      }
      setStuId("");
      setStuLast("");
      setStuFirst("");
      setStuMiddle("");
      setStuEmail("");
      setShowAddStudentModal(false);
      await loadWorkspace(selectedSectionId);
    } finally {
      setStuBusy(false);
    }
  }

  function selectImportFile(candidate: File | null) {
    setImportFileError(null);
    if (!candidate) {
      setImportFile(null);
      return;
    }
    const lowerName = candidate.name.toLowerCase();
    if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".csv")) {
      setImportFile(null);
      setImportFileError("Only .xlsx (Excel) or .csv spreadsheet files are accepted.");
      return;
    }
    if (candidate.size === 0) {
      setImportFile(null);
      setImportFileError("Selected spreadsheet file is empty.");
      return;
    }
    if (candidate.size > 5 * 1024 * 1024) {
      setImportFile(null);
      setImportFileError("Spreadsheet file exceeds the 5 MB size limit.");
      return;
    }
    setImportFile(candidate);
  }

  async function handleBulkImport(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSectionId || !importFile) return;
    setImportBusy(true);
    setImportFileError(null);
    try {
      const form = new FormData();
      form.append("sectionId", selectedSectionId);
      form.append("file", importFile);

      const res = await apiFetch(`${apiBase}/students/import`, {
        method: "POST",
        body: form,
      });
      const data = res.data;
      if (!res.ok) {
        setImportFileError(data.error || "Bulk upload failed.");
        showToast("err", data.error || "Bulk upload failed.");
        return;
      }
      setImportReport(data as NonNullable<typeof importReport>);
      setImportFile(null);
      const importedIds = Array.isArray(data.importedStudentIds)
        ? (data.importedStudentIds as string[])
        : [];
      if (importedIds.length > 0) {
        setSelectedStudentIdsForTrack(importedIds);
      }
      const created = (data.credentials ?? []) as {
        email: string;
        lastName: string;
        firstName: string;
        temporaryPassword: string;
        expiresAt: string;
      }[];
      if (created.length > 0) {
        setIssuedCredentials(
          created.map((c) => ({
            name: `${c.lastName}, ${c.firstName}`,
            email: c.email,
            temporaryPassword: c.temporaryPassword,
            expiresAt: c.expiresAt,
          }))
        );
      }
      showToast(
        "ok",
        `Imported ${data.createdCount} new + ${data.enrolledExistingCount} existing students${
          data.updatedCount ? ` (${data.updatedCount} updated)` : ""
        }. Review the roster and click "Send Login Access" when ready.`
      );
      await loadWorkspace(selectedSectionId);
    } finally {
      setImportBusy(false);
    }
  }

  function requestSendTempPasswords(targetIds: string[], forceResend = false) {
    if (!selectedSectionId || !workspace || targetIds.length === 0) return;
    const targets = workspace.students.filter((s) => targetIds.includes(s.id));
    if (targets.length === 0) return;
    const single = targets.length === 1 ? targets[0] : null;
    const alreadyEmailedCount = targets.filter((s) => Boolean(s.tempPasswordSentAt)).length;

    askConfirm({
      title: single
        ? `${forceResend ? "Resend" : "Email"} Temporary Password to ${single.firstName} ${single.lastName}?`
        : `Email Temporary Passwords to ${targets.length} Student${targets.length === 1 ? "" : "s"}?`,
      description: single
        ? `Generates a new secure temporary password for ${single.firstName} ${single.lastName} and emails it via Brevo to ${single.email} (valid for 7 days).`
        : `Generates a unique, secure temporary password for each targeted student and emails them via Brevo using their First Name and APC Email.${
            !forceResend && alreadyEmailedCount > 0
              ? ` ${alreadyEmailedCount} student${alreadyEmailedCount === 1 ? "" : "s"} already emailed will be skipped to prevent duplicate sends.`
              : ""
          }`,
      highlightText: single
        ? `${single.firstName} ${single.lastName} • ${single.email}`
        : `${workspace.section.code} • ${targets.length} student${targets.length === 1 ? "" : "s"} selected`,
      confirmLabel: single
        ? forceResend
          ? "Resend Temporary Password"
          : "Email Temporary Password"
        : `Send ${targets.length} Email${targets.length === 1 ? "" : "s"}`,
      variant: "primary",
      onConfirm: async () => {
        await executeSendTempPasswords(targetIds, forceResend);
      },
    });
  }

  async function executeSendTempPasswords(targetIds: string[], forceResend = false) {
    if (!selectedSectionId || targetIds.length === 0) return;
    setTempPwEmailBusy(true);
    setTempPwDispatchSummary(null);
    setTempPwStatusByStudentId((prev) => {
      const next = { ...prev };
      for (const id of targetIds) {
        next[id] = { status: "SENDING" };
      }
      return next;
    });

    try {
      const res = await apiFetch(`${apiBase}/students/send-temp-passwords`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sectionId: selectedSectionId,
          studentIds: targetIds,
          forceResend,
        }),
      });
      const json = res.data as {
        error?: string;
        total?: number;
        sentCount?: number;
        skippedCount?: number;
        failedCount?: number;
        results?: {
          studentId: string;
          status: "SENT" | "SKIPPED" | "FAILED";
          sentAt?: string | null;
          error?: string;
        }[];
      };

      if (!res.ok) {
        const errMsg = json.error || "Failed to dispatch temporary password emails.";
        setTempPwStatusByStudentId((prev) => {
          const next = { ...prev };
          for (const id of targetIds) {
            next[id] = { status: "FAILED", error: errMsg };
          }
          return next;
        });
        showToast("err", errMsg);
        return;
      }

      const rowResults = json.results ?? [];
      setTempPwStatusByStudentId((prev) => {
        const next = { ...prev };
        for (const r of rowResults) {
          next[r.studentId] = {
            status: r.status,
            sentAt: r.sentAt,
            error: r.error,
          };
        }
        return next;
      });

      const sentCount = json.sentCount ?? 0;
      const skippedCount = json.skippedCount ?? 0;
      const failedCount = json.failedCount ?? 0;
      setTempPwDispatchSummary({
        total: json.total ?? rowResults.length,
        sentCount,
        skippedCount,
        failedCount,
      });

      if (failedCount > 0 && sentCount === 0) {
        showToast(
          "err",
          `Temporary password emails failed (${failedCount} failed${
            skippedCount ? `, ${skippedCount} skipped` : ""
          }). Hover over a student's status badge for details.`
        );
      } else {
        showToast(
          "ok",
          `Temporary password emails complete: ${sentCount} sent${
            skippedCount ? `, ${skippedCount} skipped` : ""
          }${failedCount ? `, ${failedCount} failed` : ""}.`
        );
      }

      await loadWorkspace(selectedSectionId);
    } finally {
      setTempPwEmailBusy(false);
    }
  }

  function openEditStudentDrawer(st: WorkspaceStudentItem) {
    setEditStudentTarget(st);
    setEditStuId(st.studentId || "");
    setEditStuLast(st.lastName);
    setEditStuFirst(st.firstName);
    setEditStuMiddle(st.middleName || "");
    setEditStuCourse(st.courseCode || "");
    setEditStuEmail(st.email);
    setEditStuFinalsTrack(st.finalsTrack || "UNDECIDED");
    setEditStuModuleTitle(st.assignedModuleTitle || "");
    setEditStuModuleUrl(st.assignedModuleUrl || "");
    const matchingPreset = PRESET_OPENLEARNING_MODULES.find(
      (m) => m.title === st.assignedModuleTitle || m.url === st.assignedModuleUrl
    );
    setEditStuPresetModule(matchingPreset ? matchingPreset.id : "custom");
  }

  async function handleSaveTrackAssignment(
    studentIds: string[],
    finalsTrack: FinalsTrackValue,
    moduleTitle: string,
    moduleUrl: string
  ) {
    if (!selectedSectionId) return false;
    const res = await apiFetch(`${apiBase}/students/assign-track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sectionId: selectedSectionId,
        studentIds,
        finalsTrack,
        assignedModuleTitle:
          finalsTrack === "OPENLEARNING_MODULE" ? moduleTitle : null,
        assignedModuleUrl:
          finalsTrack === "OPENLEARNING_MODULE" ? moduleUrl : null,
      }),
    });
    const data = res.data;
    if (!res.ok) {
      showToast("err", data.error || "Failed to update track assignment.");
      return false;
    }
    showToast(
      "ok",
      `Assigned ${studentIds.length} student(s) to ${FINALS_TRACK_LABELS[finalsTrack]}.`
    );
    await loadWorkspace(selectedSectionId);
    return true;
  }

  // ---- Exempt students & Auto Stamp -------------------------------------------------
  const exemptStudentCount = workspace?.students.filter((s) => s.isExempt).length ?? 0;
  const exemptQuestCount = workspace?.quests.filter((q) => q.exemptForMarked).length ?? 0;

  function requestSetStudentsExempt(isExempt: boolean) {
    const studentIds = selectedStudentIdsForTrack;
    if (!selectedSectionId || studentIds.length === 0) return;
    const run = async () => {
      const res = await apiFetch(`${apiBase}/students/exempt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sectionId: selectedSectionId, studentIds, isExempt }),
      });
      if (!res.ok) {
        showToast("err", res.data.error || "Failed to update exemption.");
        return;
      }
      const removed = res.data.removedStamps ?? 0;
      showToast(
        "ok",
        isExempt
          ? `Marked ${res.data.count} student(s) exempt. Use Auto Stamp to stamp their exempt tasks.`
          : `Unmarked ${res.data.count} student(s).${removed ? ` Removed ${removed} auto-stamp(s).` : ""}`
      );
      setSelectedStudentIdsForTrack([]);
      await loadWorkspace(selectedSectionId);
    };
    if (isExempt) {
      void run();
      return;
    }
    askConfirm({
      title: "Unmark Exempt Students?",
      description:
        "Their Auto Stamps on exempt tasks will be removed (reset to Not Started). Stamps from real submissions are kept.",
      highlightText: `${studentIds.length} student(s) selected`,
      confirmLabel: "Unmark Exempt",
      variant: "warning",
      onConfirm: run,
    });
  }

  function requestToggleQuestExempt(q: WorkspaceQuestItem) {
    const next = !q.exemptForMarked;
    const run = async () => {
      const res = await apiFetch(`${apiBase}/quests/${q.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exemptForMarked: next }),
      });
      if (!res.ok) {
        showToast("err", res.data.error || "Failed to update task.");
        return;
      }
      showToast(
        "ok",
        next
          ? `Task #${q.taskNumber} is now exempt for marked students.`
          : `Task #${q.taskNumber} is no longer exempt; its auto-stamps were removed.`
      );
      await loadWorkspace(selectedSectionId);
    };
    if (next) {
      void run();
      return;
    }
    askConfirm({
      title: `Remove Exemption from Task #${q.taskNumber}?`,
      description:
        "Exempt students' Auto Stamps on this task will be removed (reset to Not Started). Stamps from real submissions are kept.",
      highlightText: q.title,
      confirmLabel: "Remove Exemption",
      variant: "warning",
      onConfirm: run,
    });
  }

  function requestAutoStamp() {
    if (!workspace) return;
    const selectedNotYetExempt = selectedStudentIdsForTrack.filter((id) => {
      const st = workspace.students.find((s) => s.id === id);
      return st && !st.isExempt;
    });

    if (exemptQuestCount === 0) {
      showToast(
        "err",
        exemptStudentCount === 0 && selectedNotYetExempt.length > 0
          ? `Click "Mark Exempt (${selectedStudentIdsForTrack.length})" below first, then open the Manage Tasks tab and toggle "Exempt: On" on the tasks you want auto-stamped.`
          : "Set at least one task as Exempt: On first in the Manage Tasks tab."
      );
      return;
    }

    if (exemptStudentCount === 0 && selectedNotYetExempt.length === 0) {
      showToast(
        "err",
        "Select one or more students and click Mark Exempt first (My Students tab)."
      );
      return;
    }

    const effectiveStudentCount = exemptStudentCount + selectedNotYetExempt.length;
    askConfirm({
      title: "Auto Stamp Exempt Students?",
      description:
        selectedNotYetExempt.length > 0
          ? `Marks your ${selectedNotYetExempt.length} selected student(s) as Exempt and applies an EXEMPTED stamp to every exempt task. Tasks already stamped are skipped.`
          : "Every exempt student gets an EXEMPTED stamp on every exempt task. Tasks they already have stamped are skipped. These stamps count toward completion but not toward speed rankings.",
      highlightText: `${effectiveStudentCount} student(s) × ${exemptQuestCount} task(s)`,
      confirmLabel: "Auto Stamp",
      variant: "primary",
      customIcon: <Sparkles className="h-5 w-5" />,
      onConfirm: async () => {
        if (selectedNotYetExempt.length > 0) {
          const markRes = await apiFetch(`${apiBase}/students/exempt`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sectionId: workspace.section.id,
              studentIds: selectedNotYetExempt,
              isExempt: true,
            }),
          });
          if (!markRes.ok) {
            showToast("err", markRes.data.error || "Failed to mark selected students exempt.");
            return;
          }
          setSelectedStudentIdsForTrack([]);
        }
        const res = await apiFetch(`${apiBase}/sections/${workspace.section.id}/auto-stamp`, {
          method: "POST",
        });
        if (!res.ok) {
          showToast("err", res.data.error || "Auto Stamp failed.");
          return;
        }
        showToast(
          "ok",
          `Auto-stamped ${res.data.stamped} task(s).${res.data.skipped ? ` ${res.data.skipped} already stamped.` : ""}`
        );
        await loadWorkspace(workspace.section.id);
      },
    });
  }

  function renderAutoStampButton() {
    const ready = exemptStudentCount > 0 && exemptQuestCount > 0;
    return (
      <button
        type="button"
        onClick={requestAutoStamp}
        title={
          ready
            ? `Auto-stamp ${exemptStudentCount} exempt student(s) across ${exemptQuestCount} exempt task(s)`
            : exemptStudentCount === 0
            ? "Mark at least one student Exempt first (My Students tab), then set exempt tasks (Manage Tasks tab)."
            : "Set at least one task as Exempt: On first (Manage Tasks tab)."
        }
        className={`px-3 py-1.5 text-xs whitespace-nowrap ${
          ready ? "btn-heritage-ink" : "btn-heritage-paper"
        }`}
      >
        <Sparkles className={`h-3.5 w-3.5 ${ready ? "text-[#D4AB50]" : "text-[#8A6923]"}`} />
        Auto Stamp Exempted ({exemptStudentCount}×{exemptQuestCount})
      </button>
    );
  }

  function requestSaveStudentEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editStudentTarget) return;
    askConfirm({
      title: "Save Student Profile Changes?",
      description: `Confirm updating the details for ${editStuLast}, ${editStuFirst}.`,
      highlightText: `${editStuId || "No ID"} • ${editStuEmail}`,
      confirmLabel: "Save Changes",
      variant: "primary",
      onConfirm: async () => {
        const res = await apiFetch(`${apiBase}/students/${editStudentTarget.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            studentId: editStuId || null,
            lastName: editStuLast,
            firstName: editStuFirst,
            middleName: editStuMiddle || null,
            courseCode: editStuCourse || null,
            email: editStuEmail,
          }),
        });
        const data = res.data;
        if (!res.ok) {
          showToast("err", data.error || "Could not update student details.");
          return;
        }

        // Also update Finals Track if inside a section
        if (selectedSectionId && editStudentTarget) {
          await handleSaveTrackAssignment(
            [editStudentTarget.id],
            editStuFinalsTrack,
            editStuModuleTitle,
            editStuModuleUrl
          );
        }

        setEditStudentTarget(null);
        await loadWorkspace(selectedSectionId);
        showToast("ok", `Updated student profile for ${editStuEmail}.`);
      },
    });
  }

  function handleResetStudentPasswordFromEdit() {
    if (!editStudentTarget) return;
    const target = editStudentTarget;
    askConfirm({
      title: "Reset Student Password?",
      description: `Give ${target.lastName}, ${target.firstName} a new random temporary password. Their current password and any signed-in sessions stop working. They choose a personal password at next sign-in.`,
      highlightText: target.email,
      confirmLabel: "Yes, Reset Password",
      variant: "warning",
      onConfirm: async () => {
        const res = await apiFetch(
          `${apiBase}/students/${target.id}/reset-password`,
          { method: "POST" }
        );
        const data = res.data;
        if (!res.ok) {
          showToast("err", data.error || "Password reset failed.");
          return;
        }
        setIssuedCredentials([
          {
            name: `${target.lastName}, ${target.firstName}`,
            email: target.email,
            temporaryPassword: data.temporaryPassword,
            expiresAt: data.expiresAt,
          },
        ]);
        setEditStudentTarget(null);
        await loadWorkspace(selectedSectionId);
      },
    });
  }

  function handleRemoveStudent(st: WorkspaceStudentItem) {
    askConfirm({
      title: `Remove Student from ${workspace?.section.code}?`,
      description: `This removes ${st.lastName}, ${st.firstName} from this section's roster and Quest Card tracker.`,
      highlightText: `${st.lastName}, ${st.firstName} (${st.studentId || st.email})`,
      confirmLabel: "Yes, Remove Student",
      variant: "danger",
      onConfirm: async () => {
        const res = await apiFetch(
          `${apiBase}/sections/${selectedSectionId}/enrollments/${st.id}`,
          { method: "DELETE" }
        );
        if (res.ok) {
          setEditStudentTarget(null);
          showToast("ok", `Removed ${st.lastName}, ${st.firstName} from section.`);
          await loadWorkspace(selectedSectionId);
        } else {
          showToast("err", "Failed to remove student from section.");
        }
      },
    });
  }

  if (sections.length === 0) {
    return (
      <div className="folio-panel p-8 text-center">
        <Layers className="mx-auto h-10 w-10 text-[#8A6923]" />
        <h2 className="mt-3 font-display text-xl font-bold text-[#16192C]">
          No Class Sections Assigned Yet
        </h2>
        <p className="mt-1 text-sm text-[#5E5246]">
          {isAdminOverride
            ? "Create your first section in the Sections & Terms tab or click below."
            : "Your Admin will assign your RizLife class section here, or you can create one if needed."}
        </p>
        <button
          type="button"
          onClick={() => setShowNewSection(true)}
          className="btn-heritage-primary mt-4 px-4 py-2 text-sm"
        >
          <Plus className="h-4 w-4" />
          Create Section
        </button>

        {showNewSection && (
          <ModalDrawer
            open={showNewSection}
            onClose={() => setShowNewSection(false)}
            title="Create New RizLife Section"
          >
            <form onSubmit={handleCreateSection} className="space-y-4">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Section Code (e.g. IT241)
                </label>
                <input
                  required
                  value={newSecCode}
                  onChange={(e) => setNewSecCode(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Course / Section Title
                </label>
                <input
                  required
                  value={newSecName}
                  onChange={(e) => setNewSecName(e.target.value)}
                  placeholder="Life and Works of Rizal (BSIT)"
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Academic Term
                </label>
                <input
                  required
                  value={newSecTerm}
                  onChange={(e) => setNewSecTerm(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              {isAdminOverride && (
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Assigned Instructor
                  </label>
                  <select
                    value={newSecTeacherId}
                    onChange={(e) => setNewSecTeacherId(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-sm"
                  >
                    <option value="">- Unassigned (Assign Later) -</option>
                    {teachersForAssign.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.lastName}, {t.firstName} ({t.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <button type="submit" className="btn-heritage-primary w-full py-2.5 text-sm">
                Create Section
              </button>
            </form>
          </ModalDrawer>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <StampCelebrationOverlay
        visible={stampOverlay.visible}
        taskNumber={stampOverlay.taskNumber}
        studentName={stampOverlay.studentName}
        stampId={stampOverlay.stampId}
      />

      {banner && (
        <div
          className={`flex items-center justify-between border-l-4 px-4 py-3 text-sm font-semibold ${banner.type === "ok"
              ? "border-[#0E8F47] bg-[#DCFCE7] text-[#14532D]"
              : "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
            }`}
        >
          <span>{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* SECTION SELECTOR HEADER: always shown so teachers see which section they're managing and can switch. */}
      {(
        <div className="folio-panel px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#5E5246]">
                Section{sections.length > 1 ? ` (${sections.length})` : ""}:
              </span>
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="folio-input px-3 py-1.5 text-xs font-bold"
              >
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.code} - {sec.name} ({sec.term})
                  </option>
                ))}
              </select>
            </div>
            {(() => {
              const current = sections.find((s) => s.id === selectedSectionId);
              if (!current) return null;
              const names = [
                current.teacher
                  ? `Prof. ${current.teacher.firstName} ${current.teacher.lastName}`
                  : null,
                ...(current.coTeachers ?? []).map(
                  (c) => `Prof. ${c.teacher.firstName} ${c.teacher.lastName}`
                ),
              ].filter(Boolean);
              return (
                <span className="text-xs text-[#5E5246]">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest">
                    {names.length > 1 ? "Teachers:" : "Teacher:"}
                  </span>{" "}
                  <span className="font-semibold text-[#16192C]">
                    {names.length > 0 ? names.join(", ") : "Unassigned"}
                  </span>
                </span>
              );
            })()}
          </div>

          {/* Show horizontal bar ONLY when embedded inside Admin's Override tab */}
          {!externalTab && (
            <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#C6B393] pt-3">
              {[
                {
                  key: "queue" as const,
                  label: `Check Work (${statusCounts.PENDING_REVIEW})`,
                  icon: ClipboardCheck,
                },
                {
                  key: "stampcard" as const,
                  label: "Stamp Card",
                  icon: Stamp,
                },
                {
                  key: "quests" as const,
                  label: `Tasks (${workspace?.quests.length ?? 0})`,
                  icon: Layers,
                },
                {
                  key: "roster" as const,
                  label: `Students (${workspace?.students.length ?? 0})`,
                  icon: Users,
                },
                {
                  key: "tracker" as const,
                  label: "Task Tracker",
                  icon: FileSpreadsheet,
                },
                {
                  key: "leaderboard" as const,
                  label: "Rankings",
                  icon: Trophy,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveTab(tab.key)}
                    className={
                      active
                        ? "btn-heritage-ink px-3 py-1.5 text-xs"
                        : "btn-heritage-paper px-3 py-1.5 text-xs"
                    }
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 1: CHECK STUDENT WORK */}
      {workspace && activeTab === "queue" && (
        <div className="folio-panel p-5 space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2.5">
              <QuillInkwellWatermark className="h-9 w-9" />
              <div>
                <h2 className="font-display text-xl font-bold text-[#16192C]">
                  Check Student Work
                </h2>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#5E5246]">
                  <span>Active Stamp:</span>
                  <select
                    aria-label="Active stamp for Check Work"
                    value={selectedStampId}
                    onChange={(e) => setSelectedStampId(e.target.value)}
                    className="folio-input px-2 py-0.5 text-[11px] font-bold text-[#16192C]"
                  >
                    {DEFAULT_STAMPS.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex border border-[#16192C] bg-[#EFE6D2]">
                {(
                  [
                    [
                      "PENDING_REVIEW",
                      `Waiting (${statusCounts.PENDING_REVIEW})`,
                      "REQUESTED_ASC",
                    ],
                    [
                      "STAMPED",
                      `Stamped (${statusCounts.STAMPED})`,
                      "STAMPED_ASC",
                    ],
                    [
                      "NEEDS_REVISION",
                      `Revise (${statusCounts.NEEDS_REVISION})`,
                      "REQUESTED_DESC",
                    ],
                  ] as const
                ).map(([statusKey, label, defaultSort]) => (
                  <button
                    key={statusKey}
                    type="button"
                    onClick={() => {
                      setQueueFilter(statusKey);
                      setQueueSort(defaultSort);
                    }}
                    className={`px-3 py-1.5 text-xs font-bold transition cursor-pointer ${queueFilter === statusKey
                        ? "bg-[#16192C] text-[#FAF6EC]"
                        : "text-[#4A4540] hover:bg-[#FAF6EC]"
                      }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <select
                value={queueSort}
                onChange={(e) => setQueueSort(e.target.value as typeof queueSort)}
                className="folio-input px-3 py-1.5 text-xs font-bold"
              >
                <option value="REQUESTED_ASC">
                  Sort: Who Requested First (Earliest)
                </option>
                <option value="REQUESTED_DESC">
                  Sort: Most Recently Requested
                </option>
                {queueFilter === "STAMPED" && (
                  <>
                    <option value="STAMPED_ASC">
                      Sort: Who Was Checked First (Earliest Stamp)
                    </option>
                    <option value="STAMPED_DESC">
                      Sort: Most Recently Checked
                    </option>
                  </>
                )}
                <option value="TASK_ASC">Sort: By Task Number</option>
              </select>

              <button
                type="button"
                onClick={() => void loadWorkspace(selectedSectionId)}
                className="btn-heritage-paper px-3 py-1.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>

          {displayedQueueSubmissions.length === 0 ? (
            <div className="folio-tonal p-8 text-center">
              <CheckCircle2 className="mx-auto h-9 w-9 text-[#0E8F47]" />
              <p className="mt-2 font-bold text-[#16192C]">
                {queueFilter === "PENDING_REVIEW"
                  ? `All caught up! No waiting student requests in ${workspace.section.code}.`
                  : "No matching student records in this filter yet."}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {displayedQueueSubmissions.map((sub, idx) => (
                <div
                  key={sub.id}
                  className="border border-[#C6B393] bg-white p-4 shadow-[2px_2px_0_rgba(22,25,44,0.06)]"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {(queueSort === "REQUESTED_ASC" ||
                          queueSort === "STAMPED_ASC") && (
                            <span className="border border-[#D4AB50] bg-[#FEF3C7] px-2 py-0.5 font-mono text-[10px] font-bold text-[#78350F]">
                              #{idx + 1}{" "}
                              {queueSort === "STAMPED_ASC" ? "CHECKED" : "REQUESTED"}
                            </span>
                          )}
                        <span className="border border-[#16192C] bg-[#16192C] px-2 py-0.5 font-mono text-xs font-bold text-[#FAF6EC]">
                          Task #{sub.quest.taskNumber}
                        </span>
                        <span className="font-bold text-[#16192C]">
                          {sub.quest.title}
                        </span>
                      </div>

                      <div className="text-sm font-semibold text-[#16192C]">
                        {sub.student.lastName}, {sub.student.firstName}{" "}
                        <span className="font-mono text-xs font-normal text-[#5E5246]">
                          ({sub.student.studentId || sub.student.email} •{" "}
                          {sub.student.courseCode || "APC"})
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#5E5246]">
                        <span>
                          <strong>Requested First:</strong>{" "}
                          <span className="font-semibold text-[#16192C]">
                            {formatDateTime(sub.firstSubmittedAt ?? sub.submittedAt)}
                          </span>
                        </span>
                        {sub.submittedAt &&
                          sub.firstSubmittedAt &&
                          sub.submittedAt !== sub.firstSubmittedAt && (
                            <span>
                              <strong>Latest Update:</strong>{" "}
                              <span className="font-semibold text-[#16192C]">
                                {formatDateTime(sub.submittedAt)}
                              </span>
                            </span>
                          )}
                        {sub.stampedAt && (
                          <span>
                            <strong>Checked &amp; Stamped:</strong>{" "}
                            <span className="font-bold text-[#0E8F47]">
                              {formatDateTime(sub.stampedAt)}
                            </span>
                            {sub.stampedByName ? ` (by ${sub.stampedByName})` : ""}
                          </span>
                        )}
                      </div>

                      {sub.studentNote && (
                        <div className="text-xs italic text-[#594D42]">
                          Student note: &ldquo;{sub.studentNote}&rdquo;
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                      <StatusBadge status={sub.status} />
                      {sub.submissionUrl ? (
                        <a
                          href={sub.submissionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-heritage-brass px-3 py-2 text-xs"
                        >
                          Open Student Output
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : sub.exempted ? (
                        <span className="inline-flex items-center gap-1 border border-[#0E8F47] bg-[#DCFCE7] px-2 py-1 font-mono text-[10px] font-bold uppercase text-[#09592C]">
                          <ShieldCheck className="h-3 w-3" />
                          Exempted
                        </span>
                      ) : (
                        <span className="text-xs italic text-[#5E5246]">
                          No URL attached
                        </span>
                      )}
                    </div>
                  </div>

                  {sub.status !== "STAMPED" && (
                    <div className="mt-3 flex flex-col gap-2 border-t border-[#EFE6D2] pt-3 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        placeholder="Optional message to student (e.g. Great reflection! or Please fix link)..."
                        value={queueFeedbacks[sub.id] ?? ""}
                        onChange={(e) =>
                          setQueueFeedbacks((prev) => ({
                            ...prev,
                            [sub.id]: e.target.value,
                          }))
                        }
                        className="folio-input flex-1 px-3 py-1.5 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={queueBusyId === sub.id}
                          onClick={() => requestQueueReview(sub, "NEEDS_REVISION")}
                          className="btn-heritage-danger px-3 py-1.5 text-xs"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Return with Note
                        </button>
                        <button
                          type="button"
                          disabled={queueBusyId === sub.id}
                          onClick={() => requestQueueReview(sub, "STAMP")}
                          className="btn-heritage-primary px-4 py-1.5 text-xs"
                        >
                          <Feather className="h-3.5 w-3.5" />
                          Approve &amp; Stamp!
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: INTERACTIVE STAMP A QUEST CARD */}
      {workspace && activeTab === "stampcard" && (
        <div className="space-y-4">
          <div className="folio-panel p-4 space-y-3">
            {/* Row 1: Title, Card Switcher & Primary Actions */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-display text-lg font-bold text-[#16192C]">
                  Stamp a Quest Card
                </h2>
                <span className="hidden h-4 w-px bg-[#C6B393] sm:inline-block" />
                <select
                  aria-label="Active Quest Card"
                  value={activeQuestCard?.id ?? ""}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setActiveQuestCardId(nextId);
                    const found = workspace.questCards?.find((c) => c.id === nextId);
                    if (found?.defaultStampId) setSelectedStampId(found.defaultStampId);
                  }}
                  className="folio-input px-2.5 py-1.5 text-xs font-bold"
                >
                  {(workspace.questCards ?? []).map((card) => (
                    <option key={card.id} value={card.id}>
                      {card.title}
                      {card.isDefault ? " (Default)" : ""}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setNewCardTitle("");
                    setNewCardSubtitle(workspace.section.name || "Life and Works of Rizal");
                    setNewCardDesc("");
                    setNewCardStampId(DEFAULT_STAMP_ID);
                    setNewCardThemeId("heritage-parchment");
                    setNewCardIsDefault(false);
                    setShowCreateCardModal(true);
                  }}
                  className="btn-heritage-primary px-3 py-1.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Quest Card
                </button>
                {activeQuestCard && !activeQuestCard.isDefault && (
                  <button
                    type="button"
                    onClick={() =>
                      handleDeleteQuestCard(activeQuestCard.id, activeQuestCard.title)
                    }
                    className="btn-heritage-paper px-2 py-1.5 text-xs text-[#A92B2C]"
                    title="Delete this custom quest card"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStampPalette((prev) => !prev)}
                  className={
                    showStampPalette
                      ? "btn-heritage-ink px-3 py-1.5 text-xs"
                      : "btn-heritage-paper px-3 py-1.5 text-xs"
                  }
                >
                  <span
                    style={{ backgroundColor: getStampPreset(selectedStampId).bgColor }}
                    className="h-2.5 w-2.5 rounded-full border border-white/70"
                  />
                  <span>
                    Stamp: {getStampPreset(selectedStampId).name} ({DEFAULT_STAMPS.length})
                  </span>
                </button>
                {activeStampCardStudent &&
                  renderNotifyStudentButton(activeStampCardStudent, "normal")}
              </div>
            </div>

            {/* Row 2: Clean Student Selector Strip */}
            <div className="flex flex-col gap-2 border border-[#DFD2B8] bg-[#FAF6EC] px-3 py-2 sm:flex-row sm:items-center">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#5E5246] shrink-0">
                Student:
              </span>
              <div className="relative sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#5E5246]" />
                <input
                  type="text"
                  placeholder="Filter student name or ID..."
                  value={stampCardSearch}
                  onChange={(e) => setStampCardSearch(e.target.value)}
                  className="folio-input w-full py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
              <select
                value={stampCardStudentId}
                onChange={(e) => {
                  setStampCardStudentId(e.target.value);
                  setStampCardQuest(null);
                }}
                className="folio-input flex-1 px-3 py-1.5 text-xs font-bold"
              >
                {filteredStampCardStudents.map((st) => {
                  const pCount = pendingCountByStudent.get(st.id) ?? 0;
                  return (
                    <option key={st.id} value={st.id}>
                      {st.lastName}, {st.firstName}
                      {st.studentId ? ` (${st.studentId})` : ""}
                      {pCount > 0 ? ` — ${pCount} waiting` : ""}
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Collapsible 10-Stamp Rack */}
            {showStampPalette && (
              <div className="border-t border-[#DFD2B8] pt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5E5246]">
                  <span>
                    <strong>Stamp Library (10 Default Stamps):</strong> Pick the stamp
                    seal applied when approving student work.
                  </span>
                  <span className="font-mono font-bold text-[#16192C]">
                    Active: {getStampPreset(selectedStampId).name}
                  </span>
                </div>
                <StampPicker value={selectedStampId} onChange={setSelectedStampId} />
              </div>
            )}
          </div>

          {activeStampCardStudent ? (
            <RizalQuestCardBoard
              studentName={`${activeStampCardStudent.lastName}, ${activeStampCardStudent.firstName}${activeStampCardStudent.middleName
                  ? ` ${activeStampCardStudent.middleName}`
                  : ""
                }`}
              studentNumber={activeStampCardStudent.studentId}
              courseCode={activeStampCardStudent.courseCode}
              sectionCode={workspace.section.code}
              term={workspace.section.term}
              cardTitle={activeQuestCard?.title ?? "QUEST CARD"}
              cardSubtitle={activeQuestCard?.subtitle ?? "Life and Works of Rizal"}
              defaultStampId={activeQuestCard?.defaultStampId ?? selectedStampId}
              customization={getCardThemePreset(activeQuestCard?.themePreset)}
              quests={activeCardQuests}
              statusByQuestId={
                new Map(
                  activeCardQuests.map((q) => [
                    q.id,
                    submissionMap.get(`${activeStampCardStudent.id}:${q.id}`)
                      ?.status ?? "NOT_STARTED",
                  ])
                )
              }
              stampIdByQuestId={
                new Map(
                  activeCardQuests.map((q) => [
                    q.id,
                    submissionMap.get(`${activeStampCardStudent.id}:${q.id}`)
                      ?.stampId ?? null,
                  ])
                )
              }
              justStampedQuestId={
                recentlyStampedKey?.startsWith(`${activeStampCardStudent.id}:`)
                  ? recentlyStampedKey.split(":")[1]
                  : null
              }
              justUnstampedQuestId={
                recentlyUnstampedKey?.startsWith(`${activeStampCardStudent.id}:`)
                  ? recentlyUnstampedKey.split(":")[1]
                  : null
              }
              selectedQuestId={cellDrawer?.quest.id ?? null}
              onRefresh={() => void loadWorkspace(selectedSectionId)}
              refreshing={loading}
              onSelectQuest={(q) => {
                const full = workspace.quests.find((item) => item.id === q.id);
                if (full) openCellModal(activeStampCardStudent, full);
              }}
            />
          ) : (
            <div className="folio-panel p-8 text-center text-sm text-[#5E5246]">
              Add students in <strong>My Students</strong> first to view and stamp
              their Quest Cards.
            </div>
          )}
        </div>
      )}

      {/* TAB 3: CLASS TASK TRACKER */}
      {workspace && activeTab === "tracker" && (
        <div className="folio-panel p-5 space-y-4">
          {/* ROW 1: Header & Export Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2D6C0] pb-3">
            <div className="flex items-center gap-2.5">
              <QuillInkwellWatermark className="h-9 w-9" />
              <div>
                <h2 className="font-display text-lg font-bold text-[#16192C]">
                  Task Tracker — {workspace.section.code}
                </h2>
                <p className="font-mono text-[11px] uppercase tracking-wider text-[#5E5246]">
                  {filteredStudents.length} of {workspace.students.length} students •{" "}
                  {workspace.quests.length} tasks
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadWorkspace(selectedSectionId)}
                className="btn-heritage-paper px-3 py-1.5 text-xs whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <a
                href={`${apiBase}/sections/${workspace.section.id}/export?format=csv`}
                className="btn-heritage-paper px-3 py-1.5 text-xs whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </a>
              <a
                href={`${apiBase}/sections/${workspace.section.id}/export?format=xlsx`}
                className="btn-heritage-primary px-3.5 py-1.5 text-xs whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export Excel (.xlsx)
              </a>
            </div>
          </div>

          {/* ROW 2: Search, Course Filter & Interactive Legend */}
          <div className="flex flex-col gap-2.5 border border-[#D6C6AA] bg-[#FAF6EC] px-3 py-2.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 sm:flex-none sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5E5246]" />
                <input
                  type="text"
                  placeholder="Search student name or ID..."
                  value={trackerSearch}
                  onChange={(e) => setTrackerSearch(e.target.value)}
                  className="folio-input w-full py-1.5 pl-8 pr-3 text-xs"
                />
              </div>

              <select
                value={trackerCourseFilter}
                onChange={(e) => setTrackerCourseFilter(e.target.value)}
                className="folio-input px-3 py-1.5 text-xs font-semibold"
              >
                <option value="ALL">All Courses</option>
                {distinctCourses.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] font-semibold text-[#5E5246]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 border border-[#0E8F47] bg-[#DCFCE7]" />
                Stamped
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 border border-[#D4AB50] bg-[#FEF3C7]" />
                Check
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 border border-[#A92B2C] bg-[#FEE2E2]" />
                Revise
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 border border-[#D6C6AA] bg-[#FAF6EC]" />
                Not Started
              </span>
            </div>
          </div>

          {/* MODERN RESPONSIVE TASK TRACKER CARD-LIST */}
          {filteredStudents.length === 0 ? (
            <div className="border border-dashed border-[#C6B393] bg-[#FFFBF3] p-8 text-center text-sm text-[#5E5246]">
              {workspace.students.length === 0
                ? `No students enrolled in ${workspace.section.code} yet.`
                : `No students match your current search or course filter.`}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredStudents.map((st) => {
                let stampedCount = 0;
                let pendingCount = 0;
                for (const q of workspace.quests) {
                  const s = submissionMap.get(`${st.id}:${q.id}`)?.status;
                  if (s === "STAMPED") stampedCount += 1;
                  else if (s === "PENDING_REVIEW") pendingCount += 1;
                }
                const totalTasks = workspace.quests.length;
                const pct = totalTasks > 0 ? Math.round((stampedCount / totalTasks) * 100) : 0;
                const initials = `${st.firstName?.charAt(0) ?? ""}${st.lastName?.charAt(0) ?? ""}`.toUpperCase();
                const fullName = `${st.lastName}, ${st.firstName}${st.middleName ? ` ${st.middleName}` : ""}`;

                return (
                  <div
                    key={st.id}
                    className="border border-[#C6B393] bg-white p-4 transition hover:border-[#8A6923] hover:bg-[#FDFBF7]"
                  >
                    {/* Student Header + Progress Bar + Reminder Action */}
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="hidden h-10 w-10 shrink-0 items-center justify-center border border-[#C6B393] bg-[#EFE6D2] font-display text-sm font-bold text-[#16192C] sm:flex">
                          {initials || "ST"}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                            <h3 className="font-display text-base font-bold leading-snug text-[#16192C]">
                              {fullName}
                            </h3>
                            {st.studentId && (
                              <span className="font-mono text-xs font-semibold text-[#5E5246] whitespace-nowrap">
                                {st.studentId}
                              </span>
                            )}
                            {st.courseCode && (
                              <span className="border border-[#D6C6AA] bg-[#FAF6EC] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[#5E5246] whitespace-nowrap">
                                {st.courseCode}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        {pendingCount > 0 && (
                          <span className="inline-flex items-center gap-1 border border-[#D4AB50] bg-[#FEF3C7] px-2 py-0.5 font-mono text-[11px] font-bold text-[#78350F] whitespace-nowrap">
                            <Clock className="h-3 w-3" />
                            {pendingCount} Waiting
                          </span>
                        )}
                        <div className="flex items-center gap-2.5 min-w-[155px]">
                          <div className="h-2.5 flex-1 overflow-hidden border border-[#C6B393] bg-[#EFE6D2]">
                            <div
                              className="h-full bg-[#0E8F47] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs font-bold text-[#09592C] whitespace-nowrap">
                            {stampedCount}/{totalTasks} ({pct}%)
                          </span>
                        </div>
                        {renderNotifyStudentButton(st, "normal")}
                      </div>
                    </div>

                    {/* Interactive Task Tiles Grid (click any tile to review/stamp) */}
                    {workspace.quests.length > 0 && (
                      <div className="mt-3.5 border-t border-[#EFE6D2] pt-3">
                        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-12">
                          {workspace.quests.map((q) => {
                            const sub = submissionMap.get(`${st.id}:${q.id}`);
                            const status = sub?.status || "NOT_STARTED";
                            const isExemptStamp = status === "STAMPED" && Boolean(sub?.exempted);
                            const statusLabel = isExemptStamp
                              ? "Exempt (Auto-stamped)"
                              : status === "STAMPED"
                              ? "Stamped"
                              : status === "PENDING_REVIEW"
                              ? "Waiting to Check"
                              : status === "NEEDS_REVISION"
                              ? "Needs Revision"
                              : "Not Started";

                            const tileClass =
                              status === "STAMPED"
                                ? "border-[#0E8F47] bg-[#DCFCE7] text-[#09592C] hover:bg-[#BBF7D0]"
                                : status === "PENDING_REVIEW"
                                ? "border-[#D4AB50] bg-[#FEF3C7] text-[#78350F] hover:bg-[#FDE68A]"
                                : status === "NEEDS_REVISION"
                                ? "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D] hover:bg-[#FECACA]"
                                : "border-[#D6C6AA] bg-[#FAF6EC] text-[#5E5246] hover:border-[#8A6923] hover:bg-[#EFE6D2]";

                            return (
                              <button
                                key={q.id}
                                type="button"
                                onClick={() => openCellModal(st, q)}
                                title={`Task #${q.taskNumber}: ${q.title} — ${statusLabel}`}
                                className={`flex items-center justify-center gap-1 border px-1.5 py-1.5 font-mono text-xs font-bold transition cursor-pointer ${tileClass}`}
                              >
                                {isExemptStamp ? (
                                  <ShieldCheck className="h-3 w-3 shrink-0" />
                                ) : status === "STAMPED" ? (
                                  <Feather className="h-3 w-3 shrink-0" />
                                ) : status === "PENDING_REVIEW" ? (
                                  <Clock className="h-3 w-3 shrink-0" />
                                ) : status === "NEEDS_REVISION" ? (
                                  <AlertTriangle className="h-3 w-3 shrink-0" />
                                ) : null}
                                <span>T{q.taskNumber}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: MANAGE TASKS */}
      {workspace && activeTab === "quests" && (
        <div className="folio-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <NoliFiliBooksWatermark className="h-9 w-11" />
              <h2 className="font-display text-xl font-bold text-[#16192C]">
                Manage Quest Card Tasks
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadWorkspace(selectedSectionId)}
                className="btn-heritage-paper px-3 py-2 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              {renderAutoStampButton()}
              <button
                type="button"
                onClick={openNewQuestDrawer}
                className="btn-heritage-primary px-3.5 py-2 text-xs"
              >
                <Plus className="h-4 w-4" />
                Add Quest Task
              </button>
            </div>
          </div>

          {workspace.quests.length === 0 ? (
            <div className="folio-tonal p-8 text-center text-xs text-[#5E5246]">
              No tasks added to <strong>{workspace.section.code}</strong> yet. Click{" "}
              <strong>Add Quest Task</strong> above to create your first Quest Card
              activity!
            </div>
          ) : (
            <div className="space-y-2.5">
              {workspace.quests.map((q) => (
                <div
                  key={q.id}
                  className="flex flex-col gap-3 border border-[#C6B393] bg-white p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex h-7 w-7 items-center justify-center bg-[#16192C] font-mono text-xs font-bold text-[#D4AB50]">
                        {q.taskNumber}
                      </span>
                      <h3 className="font-bold text-[#16192C]">{q.title}</h3>
                    </div>
                    <p className="line-clamp-2 text-xs text-[#5E5246]">
                      {q.description}
                    </p>
                    <div className="flex flex-wrap gap-4 text-[11px] text-[#5E5246]">
                      <span>Start: {formatDateTime(q.startDate)}</span>
                      <span>Deadline: {formatDateTime(q.deadline)}</span>
                      {q.openlearningUrl && (
                        <a
                          href={q.openlearningUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#0E8F47] hover:underline"
                        >
                          OpenLearning Guide <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="border border-[#C6B393] bg-[#EFE6D2] px-2.5 py-1 text-[10px] font-bold text-[#5E5246]">
                      {QUEST_CATEGORY_LABELS[q.category]}
                    </span>
                    <button
                      type="button"
                      onClick={() => requestToggleQuestExempt(q)}
                      aria-pressed={Boolean(q.exemptForMarked)}
                      title={
                        q.exemptForMarked
                          ? "Exempt for marked students. Click to remove the exemption."
                          : "Make this task exempt for students marked Exempt"
                      }
                      className={
                        q.exemptForMarked
                          ? "inline-flex items-center gap-1 border border-[#0E8F47] bg-[#DCFCE7] px-2.5 py-1.5 text-xs font-bold text-[#09592C]"
                          : "btn-heritage-paper px-3 py-1.5 text-xs"
                      }
                    >
                      {q.exemptForMarked ? (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      ) : (
                        <ShieldOff className="h-3.5 w-3.5" />
                      )}
                      {q.exemptForMarked ? "Exempt: On" : "Exempt: Off"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditQuestDrawer(q)}
                      className="btn-heritage-paper px-3 py-1.5 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 5: CLASS RANKINGS */}
      {workspace && activeTab === "leaderboard" && (
        <div className="folio-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <LamparillaWreathWatermark className="h-9 w-9" />
              <h2 className="font-display text-lg font-bold text-[#16192C]">
                Class Speed Rankings
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadWorkspace(selectedSectionId)}
                className="btn-heritage-paper px-3 py-2 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={handleToggleLeaderboard}
                className={
                  workspace.section.leaderboardVisible
                    ? "btn-heritage-primary shrink-0 px-4 py-2 text-xs"
                    : "btn-heritage-paper shrink-0 px-4 py-2 text-xs"
                }
              >
                <Eye className="h-4 w-4" />
                {workspace.section.leaderboardVisible
                  ? "Visible to Students (Hide)"
                  : "Hidden from Students (Reveal)"}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#C6B393] bg-white">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b-2 border-[#C6B393] bg-[#EFE6D2] text-[#16192C]">
                  <th className="px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Course</th>
                  <th className="px-4 py-3">Stamped Progress</th>
                  <th className="px-4 py-3">Waiting Check</th>
                  <th className="px-4 py-3">Earliest Completion Speed</th>
                </tr>
              </thead>
              <tbody>
                {workspace.leaderboard.map((row) => (
                  <tr
                    key={row.studentId}
                    className="border-b border-[#EFE6D2] hover:bg-[#FAF6EC]"
                  >
                    <td className="px-4 py-3 font-mono font-bold">
                      {row.rank <= 3 ? (
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center text-white ${row.rank === 1
                              ? "bg-[#D4AB50] text-[#16192C]"
                              : row.rank === 2
                                ? "bg-[#6B7280]"
                                : "bg-[#8A6923]"
                            }`}
                        >
                          {row.rank}
                        </span>
                      ) : (
                        `#${row.rank}`
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-bold text-[#16192C]">{row.fullName}</div>
                      <div className="font-mono text-[11px] text-[#5E5246]">
                        {row.studentNumber || "-"}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-[#5E5246]">
                      {row.courseCode || "-"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-[#0E8F47]">
                          {row.stampedCount}/{row.totalQuests}
                        </span>
                        <div className="h-2 w-24 border border-[#C6B393] bg-[#EFE6D2]">
                          <div
                            className="h-full bg-[#0E8F47]"
                            style={{ width: `${row.completionPct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#78350F]">
                      {row.pendingCount}
                    </td>
                    <td className="px-4 py-3 text-[#4A4540]">{row.speedLabel}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: EMAIL SUMMARY */}
      {workspace && activeTab === "digest" && (
        <div className="space-y-5">
          {(() => {
            const latest = workspace.digestLogs[0];
            if (!latest || latest.deliveryStatus === "SENT") return null;
            const failed = latest.deliveryStatus === "FAILED";
            return (
              <div
                role="alert"
                className={`flex items-start gap-2.5 border-l-4 px-4 py-3 text-xs ${failed
                    ? "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
                    : "border-[#D97706] bg-[#FEF3C7] text-[#78350F]"
                  }`}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-bold">
                    {failed
                      ? "The last summary email was not sent."
                      : "Summaries are only being saved as previews, not emailed."}
                  </div>
                  <p className="mt-0.5">
                    {failed
                      ? latest.errorMessage || "Email delivery failed."
                      : "The email mode is set to Preview. Ask the RizLife administrator to configure Resend or SMTP."}{" "}
                    Waiting requests stay in the queue until a summary is actually emailed.
                  </p>
                </div>
              </div>
            );
          })()}
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="folio-panel p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-[#0E8F47]" />
                <h2 className="font-display text-lg font-bold text-[#16192C]">
                  Combined Outlook Email Batch
                </h2>
              </div>

              <div className="folio-tonal p-4">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs font-bold uppercase text-[#5E5246]">
                    Students Waiting in Next Summary
                  </span>
                  <span className="font-mono text-2xl font-extrabold text-[#0E8F47]">
                    {workspace.digestQueue?.pendingCount ?? 0} /{" "}
                    {workspace.section.digestThreshold}
                  </span>
                </div>
                <div className="mt-2 h-2.5 w-full border border-[#B59A6C] bg-white">
                  <div
                    className="h-full bg-[#0E8F47] transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((workspace.digestQueue?.pendingCount ?? 0) /
                            Math.max(1, workspace.section.digestThreshold)) *
                          100
                        )
                      )}%`,
                    }}
                  />
                </div>
                <p className="mt-2 text-xs text-[#5E5246]">
                  From {workspace.digestQueue?.uniqueStudentCount ?? 0} student(s). Last
                  summary sent: {formatDateTime(workspace.section.lastDigestSentAt)}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!workspace.digestQueue}
                  onClick={() =>
                    workspace.digestQueue &&
                    setPreviewHtml({
                      subject: workspace.digestQueue.subject,
                      html: workspace.digestQueue.htmlPreview,
                    })
                  }
                  className="btn-heritage-paper px-3.5 py-2 text-xs"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Preview Email
                </button>
                <button
                  type="button"
                  disabled={
                    digestBusy || (workspace.digestQueue?.pendingCount ?? 0) === 0
                  }
                  onClick={handleSendDigestNow}
                  className="btn-heritage-primary px-4 py-2 text-xs disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {digestBusy ? "Sending..." : "Send Combined Email Now"}
                </button>
              </div>
            </div>

            <form
              onSubmit={handleSaveDigestSettings}
              className="folio-panel p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <Settings2 className="h-5 w-5 text-[#8A6923]" />
                <h2 className="font-display text-lg font-bold text-[#16192C]">
                  When Should Summary Emails Send?
                </h2>
              </div>

              <label className="flex items-center gap-2.5 border border-[#C6B393] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#16192C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={digestEnabledInput}
                  onChange={(e) => setDigestEnabledInput(e.target.checked)}
                  className="h-4 w-4 accent-[#0E8F47]"
                />
                Automatically send 1 email once enough student requests accumulate
              </label>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Send Summary After This Many Submissions
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={digestThresholdInput}
                  onChange={(e) => setDigestThresholdInput(Number(e.target.value))}
                  className="folio-input w-full px-3 py-2 font-mono text-sm"
                />
                <p className="mt-1 text-[11px] text-[#5E5246]">
                  Recommended: <strong>20</strong> (sends 1 email when 20 tasks are
                  waiting, plus scheduled checks at 8 AM and 5 PM).
                </p>
              </div>

              <button
                type="submit"
                disabled={digestBusy}
                className="btn-heritage-ink px-4 py-2 text-xs"
              >
                Save Email Preferences
              </button>
            </form>
          </div>

          <div className="folio-panel p-5">
            <h3 className="mb-3 font-display text-lg font-bold text-[#16192C]">
              Sent Summary History
            </h3>
            {workspace.digestLogs.length === 0 ? (
              <p className="text-xs text-[#5E5246]">No summary emails sent yet.</p>
            ) : (
              <div className="overflow-x-auto border border-[#C6B393] bg-white">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b-2 border-[#C6B393] bg-[#EFE6D2]">
                      <th className="px-3 py-2.5">Sent At</th>
                      <th className="px-3 py-2.5">How Sent</th>
                      <th className="px-3 py-2.5">Requests Combined</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Subject</th>
                      <th className="px-3 py-2.5 text-right">Preview</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workspace.digestLogs.map((log) => (
                      <tr key={log.id} className="border-b border-[#EFE6D2]">
                        <td className="px-3 py-2">{formatDateTime(log.sentAt)}</td>
                        <td className="px-3 py-2 text-[#5E5246]">
                          {formatTriggerLabel(log.triggerType)}
                        </td>
                        <td className="px-3 py-2 font-mono font-bold">
                          {log.submissionCount}
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`border px-2 py-0.5 text-[10px] font-bold ${log.deliveryStatus === "SENT"
                                ? "border-[#C6B393] bg-[#EFE6D2]"
                                : log.deliveryStatus === "FAILED"
                                  ? "border-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
                                  : "border-[#D97706] bg-[#FEF3C7] text-[#78350F]"
                              }`}
                          >
                            {formatDeliveryLabel(log.deliveryStatus)}
                          </span>
                          {log.deliveryStatus === "FAILED" && log.errorMessage && (
                            <div className="mt-1 max-w-[16rem] text-[10px] text-[#7F1D1D]">
                              {log.errorMessage}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2">{log.subject}</td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => void openDigestLogPreview(log.id)}
                            className="text-xs font-bold text-[#0E8F47] hover:underline cursor-pointer"
                          >
                            View Email
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: MY STUDENTS */}
      {workspace && activeTab === "roster" && (
        <div className="folio-panel p-5 space-y-4">
          {/* ROW 1: Section Title & Roster Management */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2D6C0] pb-3">
            <div className="flex items-center gap-2.5">
              <QuillInkwellWatermark className="h-9 w-9" />
              <div>
                <h3 className="font-display text-lg font-bold text-[#16192C]">
                  Enrolled Students in {workspace.section.code}
                </h3>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#5E5246]">
                  {workspace.students.length} enrolled{" "}
                  {selectedStudentIdsForTrack.length > 0 && (
                    <span className="text-[#8A6923] font-bold">
                      • {selectedStudentIdsForTrack.length} selected
                    </span>
                  )}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadWorkspace(selectedSectionId)}
                className="btn-heritage-paper px-3 py-1.5 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportReport(null);
                  setImportFile(null);
                  setImportFileError(null);
                  setShowUploadStudentsModal(true);
                }}
                className="btn-heritage-paper px-3 py-1.5 text-xs"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Import XLSX
              </button>
              <button
                type="button"
                onClick={() => setShowAddStudentModal(true)}
                className="btn-heritage-primary px-3.5 py-1.5 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Add Student
              </button>
            </div>
          </div>

          {/* ROW 2: Stable Search, Quick-Select & Section-Level Actions (never jumps on selection) */}
          {(() => {
            const systemProjectIds = workspace.students
              .filter((s) => s.finalsTrack === "SYSTEM")
              .map((s) => s.id);
            const allSelected =
              workspace.students.length > 0 &&
              selectedStudentIdsForTrack.length === workspace.students.length;
            const systemProjectOnlySelected =
              systemProjectIds.length > 0 &&
              selectedStudentIdsForTrack.length === systemProjectIds.length &&
              systemProjectIds.every((id) => selectedStudentIdsForTrack.includes(id));
            const unsentPendingIds = workspace.students
              .filter((s) => s.mustChangePassword && !s.tempPasswordSentAt)
              .map((s) => s.id);

            return (
              <div className="space-y-2">
                <div className="flex flex-col gap-2.5 border border-[#D6C6AA] bg-[#FAF6EC] px-3 py-2.5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative min-w-[200px] flex-1 sm:flex-none sm:w-60">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#5E5246]" />
                      <input
                        type="text"
                        value={rosterSearch}
                        onChange={(e) => setRosterSearch(e.target.value)}
                        placeholder="Search name, ID, email..."
                        className="folio-input w-full py-1.5 pl-8 pr-2.5 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStudentIdsForTrack(
                          allSelected ? [] : workspace.students.map((s) => s.id)
                        );
                      }}
                      className={`px-3 py-1.5 text-xs whitespace-nowrap ${
                        allSelected ? "btn-heritage-ink" : "btn-heritage-paper"
                      }`}
                    >
                      {allSelected ? "Deselect All" : "Select All"}
                    </button>
                    {systemProjectIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedStudentIdsForTrack(
                            systemProjectOnlySelected ? [] : systemProjectIds
                          )
                        }
                        title="Toggle selection for every student on the System Project finals track"
                        className={`px-3 py-1.5 text-xs whitespace-nowrap ${
                          systemProjectOnlySelected ? "btn-heritage-ink" : "btn-heritage-paper"
                        }`}
                      >
                        <Laptop className="h-3.5 w-3.5" />
                        System Project ({systemProjectIds.length})
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {renderAutoStampButton()}
                    {(() => {
                      const targetIds =
                        selectedStudentIdsForTrack.length > 0
                          ? selectedStudentIdsForTrack
                          : unsentPendingIds;
                      return (
                        <button
                          type="button"
                          disabled={tempPwEmailBusy || targetIds.length === 0}
                          onClick={() => requestSendTempPasswords(targetIds, false)}
                          title={
                            targetIds.length === 0
                              ? "All pending-setup students have already been sent login access. Select specific students to resend."
                              : selectedStudentIdsForTrack.length > 0
                              ? `Send login access credentials via email to ${targetIds.length} selected student(s)`
                              : `Send login access credentials via email to ${targetIds.length} pending-setup student(s)`
                          }
                          className="btn-heritage-brass px-3 py-1.5 text-xs whitespace-nowrap disabled:opacity-50"
                        >
                          {tempPwEmailBusy ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <KeyRound className="h-3.5 w-3.5" />
                          )}
                          {tempPwEmailBusy
                            ? "Sending Access..."
                            : targetIds.length > 0
                            ? `Send Login Access (${targetIds.length})`
                            : "Send Login Access"}
                        </button>
                      );
                    })()}
                  </div>
                </div>

                {/* Contextual Bulk Selection Bar (appears cleanly below without shifting Row 2) */}
                {selectedStudentIdsForTrack.length > 0 && (
                  <div className="flex flex-col gap-2 border border-[#16192C] bg-[#EFE6D2] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#16192C]">
                        {selectedStudentIdsForTrack.length} Student
                        {selectedStudentIdsForTrack.length === 1 ? "" : "s"} Selected
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIdsForTrack([])}
                        className="font-mono text-xs font-bold text-[#8A6923] hover:text-[#16192C] hover:underline cursor-pointer"
                      >
                        Clear selection
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowBatchAssignModal(true)}
                        className="btn-heritage-ink px-3 py-1.5 text-xs whitespace-nowrap"
                      >
                        <GraduationCap className="h-3.5 w-3.5" />
                        Assign Track ({selectedStudentIdsForTrack.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => requestSetStudentsExempt(true)}
                        className="btn-heritage-paper px-3 py-1.5 text-xs whitespace-nowrap"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Mark Exempt ({selectedStudentIdsForTrack.length})
                      </button>
                      {workspace.students.some(
                        (s) => s.isExempt && selectedStudentIdsForTrack.includes(s.id)
                      ) && (
                        <button
                          type="button"
                          onClick={() => requestSetStudentsExempt(false)}
                          className="btn-heritage-paper px-3 py-1.5 text-xs whitespace-nowrap"
                        >
                          <ShieldOff className="h-3.5 w-3.5" />
                          Unmark Exempt
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {tempPwDispatchSummary && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border border-[#C6B393] border-l-4 px-4 py-3 text-xs ${
                tempPwDispatchSummary.failedCount > 0 && tempPwDispatchSummary.sentCount === 0
                  ? "border-l-[#A92B2C] bg-[#FEE2E2] text-[#7F1D1D]"
                  : tempPwDispatchSummary.failedCount > 0
                  ? "border-l-[#8A6923] bg-[#FEF3C7] text-[#78350F]"
                  : "border-l-[#0E8F47] bg-[#DCFCE7] text-[#09592C]"
              }`}
            >
              <div className="flex flex-wrap items-center gap-3 font-semibold">
                <span>Temporary Password Email Batch ({tempPwDispatchSummary.total} processed):</span>
                <span className="font-mono">{tempPwDispatchSummary.sentCount} Sent</span>
                {tempPwDispatchSummary.skippedCount > 0 && (
                  <span className="font-mono">{tempPwDispatchSummary.skippedCount} Skipped</span>
                )}
                {tempPwDispatchSummary.failedCount > 0 && (
                  <span className="font-mono text-[#A92B2C]">
                    {tempPwDispatchSummary.failedCount} Failed
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTempPwDispatchSummary(null)}
                className="text-xs font-bold underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* MODERN RESPONSIVE STUDENT ROSTER CARD-LIST */}
          {(() => {
            const q = rosterSearch.trim().toLowerCase();
            const filteredRoster = q
              ? workspace.students.filter((st) =>
                  `${st.lastName} ${st.firstName} ${st.middleName ?? ""} ${st.studentId ?? ""} ${st.courseCode ?? ""} ${st.email}`
                    .toLowerCase()
                    .includes(q)
                )
              : workspace.students;

            if (filteredRoster.length === 0) {
              return (
                <div className="border border-dashed border-[#C6B393] bg-[#FFFBF3] p-8 text-center text-sm text-[#5E5246]">
                  {workspace.students.length === 0
                    ? `No students enrolled in ${workspace.section.code} yet. Click "Import XLSX" or "Add Student" to get started.`
                    : `No students match "${rosterSearch}".`}
                </div>
              );
            }

            return (
              <div className="space-y-2.5">
                {filteredRoster.map((st) => {
                  const isSelected = selectedStudentIdsForTrack.includes(st.id);
                  const initials = `${st.firstName?.charAt(0) ?? ""}${st.lastName?.charAt(0) ?? ""}`.toUpperCase();
                  const fullName = `${st.lastName}, ${st.firstName}${st.middleName ? ` ${st.middleName}` : ""}`;
                  const live = tempPwStatusByStudentId[st.id];

                  return (
                    <div
                      key={st.id}
                      className={`flex flex-col gap-3 border p-4 transition xl:flex-row xl:items-center xl:justify-between ${
                        isSelected
                          ? "border-[#16192C] bg-[#FFFBF3] shadow-[3px_3px_0_rgba(22,25,44,0.12)]"
                          : "border-[#C6B393] bg-white hover:border-[#8A6923] hover:bg-[#FDFBF7]"
                      }`}
                    >
                      {/* LEFT: Checkbox + Monogram + Student Identity */}
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${fullName}`}
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedStudentIdsForTrack([...selectedStudentIdsForTrack, st.id]);
                            } else {
                              setSelectedStudentIdsForTrack(
                                selectedStudentIdsForTrack.filter((id) => id !== st.id)
                              );
                            }
                          }}
                          className="mt-1.5 h-4 w-4 shrink-0 cursor-pointer accent-[#8A6923]"
                        />

                        <div className="hidden h-10 w-10 shrink-0 items-center justify-center border border-[#C6B393] bg-[#EFE6D2] font-display text-sm font-bold text-[#16192C] sm:flex">
                          {initials || "ST"}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                            <h4 className="font-display text-base font-bold leading-snug text-[#16192C]">
                              {fullName}
                            </h4>
                            {st.studentId && (
                              <span className="font-mono text-xs font-semibold text-[#5E5246] whitespace-nowrap">
                                {st.studentId}
                              </span>
                            )}
                            {st.courseCode && (
                              <span className="border border-[#D6C6AA] bg-[#FAF6EC] px-2 py-0.5 font-mono text-[11px] font-bold uppercase text-[#5E5246] whitespace-nowrap">
                                {st.courseCode}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 font-mono text-xs text-[#5E5246] break-all sm:break-normal">
                            {st.email}
                          </div>
                        </div>
                      </div>

                      {/* MIDDLE: Finals Track, Exemption & Password/Email Status */}
                      <div className="flex flex-wrap items-center gap-2 pl-7 sm:pl-[4.25rem] xl:pl-0 xl:justify-end">
                        {st.finalsTrack === "SYSTEM" ? (
                          <span className="inline-flex items-center gap-1.5 border border-[#16192C] bg-[#EEF1F8] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wide text-[#16192C] whitespace-nowrap">
                            <Laptop className="h-3.5 w-3.5 shrink-0" />
                            System Project
                          </span>
                        ) : st.finalsTrack === "OPENLEARNING_MODULE" ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center gap-1.5 border border-[#8A6923] bg-[#FDF6E3] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wide text-[#784F0F] whitespace-nowrap">
                              <BookOpen className="h-3.5 w-3.5 shrink-0" />
                              OpenLearning
                            </span>
                            {st.assignedModuleTitle ? (
                              <span
                                className="max-w-[220px] truncate border border-[#E5DAC6] bg-[#FAF6EC] px-2 py-0.5 text-xs font-medium text-[#5E5246]"
                                title={st.assignedModuleTitle}
                              >
                                {st.assignedModuleTitle}
                              </span>
                            ) : (
                              <span className="font-mono text-[11px] italic text-[#8A6923] whitespace-nowrap">
                                Awaiting module
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 border border-[#C6B393] bg-[#FAF6EC] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wide text-[#5E5246] whitespace-nowrap">
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            Pending Track
                          </span>
                        )}

                        {st.isExempt && (
                          <span
                            title="Exempt from tasks set as exempt (Auto Stamp)"
                            className="inline-flex items-center gap-1 border border-[#0E8F47] bg-[#DCFCE7] px-2.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wide text-[#09592C] whitespace-nowrap"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                            Exempt
                          </span>
                        )}

                        {st.mustChangePassword ? (
                          <span className="border border-[#D4AB50] bg-[#FEF3C7] px-2.5 py-1 font-mono text-[11px] font-bold text-[#78350F] whitespace-nowrap">
                            Pending Setup
                          </span>
                        ) : (
                          <span className="border border-[#0E8F47] bg-[#DCFCE7] px-2.5 py-1 font-mono text-[11px] font-bold text-[#09592C] whitespace-nowrap">
                            Account Active
                          </span>
                        )}

                        {live?.status === "SENDING" ? (
                          <span className="inline-flex items-center gap-1.5 border border-[#C6B393] bg-[#FAF6EC] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#5E5246] whitespace-nowrap">
                            <RefreshCw className="h-3 w-3 animate-spin" />
                            Sending...
                          </span>
                        ) : live?.status === "FAILED" ? (
                          <span
                            title={live.error || "Failed to send email"}
                            className="inline-flex items-center gap-1 border border-[#A92B2C] bg-[#FEE2E2] px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-[#7F1D1D] whitespace-nowrap"
                          >
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            Email Failed
                          </span>
                        ) : live?.status === "SENT" ? (
                          <span className="inline-flex items-center gap-1 border border-[#0E8F47] bg-[#DCFCE7] px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-[#09592C] whitespace-nowrap">
                            <CheckCircle2 className="h-3 w-3 shrink-0" />
                            Emailed
                          </span>
                        ) : live?.status === "SKIPPED" ? (
                          <span
                            title={live.error || "Already emailed"}
                            className="inline-flex items-center gap-1 border border-[#C6B393] bg-[#FAF6EC] px-2.5 py-1 font-mono text-[11px] font-bold uppercase text-[#5E5246] whitespace-nowrap"
                          >
                            Already Emailed
                          </span>
                        ) : st.tempPasswordSentAt ? (
                          <span
                            title={`Temporary password emailed on ${formatDateTime(st.tempPasswordSentAt)}`}
                            className="inline-flex items-center gap-1 border border-[#C6B393] bg-[#FAF6EC] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#5E5246] whitespace-nowrap"
                          >
                            <Mail className="h-3 w-3 text-[#0E8F47]" />
                            Emailed{" "}
                            {new Date(st.tempPasswordSentAt).toLocaleDateString("en-PH", {
                              month: "short",
                              day: "numeric",
                            })}
                          </span>
                        ) : null}
                      </div>

                      {/* RIGHT: Per-Student Actions */}
                      <div className="flex flex-wrap items-center gap-2 border-t border-[#EFE6D2] pt-3 pl-7 sm:pl-[4.25rem] xl:border-t-0 xl:pt-0 xl:pl-0 xl:shrink-0">
                        <button
                          type="button"
                          disabled={tempPwEmailBusy}
                          onClick={() =>
                            requestSendTempPasswords([st.id], Boolean(st.tempPasswordSentAt))
                          }
                          title={
                            st.tempPasswordSentAt
                              ? `Resend login access credentials via email to ${st.email}`
                              : `Send login access credentials via email to ${st.email}`
                          }
                          className="btn-heritage-paper px-3 py-1.5 text-xs whitespace-nowrap disabled:opacity-50"
                        >
                          <KeyRound className="h-3.5 w-3.5 text-[#8A6923]" />
                          {st.tempPasswordSentAt ? "Resend Access" : "Send Access"}
                        </button>
                        {renderNotifyStudentButton(st, "normal")}
                        <button
                          type="button"
                          onClick={() => openEditStudentDrawer(st)}
                          className="btn-heritage-paper px-3 py-1.5 text-xs whitespace-nowrap"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* ADD STUDENT MODAL */}
      <ModalDrawer
        open={showAddStudentModal}
        onClose={() => setShowAddStudentModal(false)}
        subtitle={workspace?.section.code}
        title="Add Student to Section"
      >
        <form onSubmit={handleCreateStudent} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                Student ID
              </label>
              <input
                required
                placeholder="e.g. 2099-000001"
                value={stuId}
                onChange={(e) => setStuId(e.target.value)}
                className="folio-input w-full px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                Course Code
              </label>
              <input
                placeholder="e.g. BSIT / BSIT-MI"
                value={stuCourse}
                onChange={(e) => setStuCourse(e.target.value)}
                className="folio-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                Last Name
              </label>
              <input
                required
                placeholder="e.g. Dela Cruz"
                value={stuLast}
                onChange={(e) => setStuLast(e.target.value)}
                className="folio-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                First Name
              </label>
              <input
                required
                placeholder="e.g. Juan Miguel"
                value={stuFirst}
                onChange={(e) => setStuFirst(e.target.value)}
                className="folio-input w-full px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                Middle Name
              </label>
              <input
                placeholder="e.g. Reyes"
                value={stuMiddle}
                onChange={(e) => setStuMiddle(e.target.value)}
                className="folio-input w-full px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
              APC Email (@student.apc.edu.ph)
            </label>
            <input
              required
              type="email"
              placeholder="jdelacruz@student.apc.edu.ph"
              value={stuEmail}
              onChange={(e) => setStuEmail(e.target.value)}
              className="folio-input w-full px-3 py-2 text-xs"
            />
          </div>

          <p className="text-[11px] text-[#5E5246]">
            A random temporary password is generated and shown once after the student is created.
          </p>

          <button
            type="submit"
            disabled={stuBusy}
            className="btn-heritage-primary w-full py-2.5 text-xs"
          >
            {stuBusy ? "Adding Student..." : "Create & Enroll Student"}
          </button>
        </form>
      </ModalDrawer>

      {/* UPLOAD CLASS LIST MODAL */}
      <ModalDrawer
        open={showUploadStudentsModal}
        onClose={() => setShowUploadStudentsModal(false)}
        subtitle={workspace?.section.code}
        title="Import Class Roster (.xlsx / .csv)"
      >
        <form onSubmit={handleBulkImport} className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border border-[#C6B393] bg-[#FAF6EC] px-3 py-2 text-xs">
              <span className="text-[#5E5246]">
                Columns: <strong>Last Name, First Name, Middle Name, Student ID, Course Code, Email</strong>
              </span>
              <div className="flex items-center gap-3">
                <a
                  href={`${apiBase}/students/template?format=xlsx`}
                  className="inline-flex items-center gap-1 font-bold text-[#0E8F47] hover:underline"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download .xlsx Template
                </a>
                <a
                  href={`${apiBase}/students/template?format=csv`}
                  className="text-[11px] font-semibold text-[#5E5246] hover:underline"
                >
                  (.csv)
                </a>
              </div>
            </div>

            <label
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setImportDragActive(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setImportDragActive(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setImportDragActive(false);
                const dropped = e.dataTransfer.files?.[0] || null;
                selectImportFile(dropped);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 border-2 border-dashed p-5 text-center text-xs transition ${importDragActive
                  ? "border-[#0E8F47] bg-[#DCFCE7]/50"
                  : "border-[#B59A6C] bg-[#EFE6D2] hover:border-[#8A6923]"
                }`}
            >
              <Upload className="h-5 w-5 text-[#8A6923]" />
              <span className="font-bold text-[#16192C]">
                {importFile
                  ? `${importFile.name} (${Math.max(1, Math.round(importFile.size / 1024))} KB)`
                  : "Drop your .xlsx Excel workbook here, or click to browse"}
              </span>
              <span className="text-[11px] text-[#5E5246]">
                Supports Excel (.xlsx) and .csv up to 5 MB
              </span>
              <input
                type="file"
                accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                onChange={(e) => selectImportFile(e.target.files?.[0] || null)}
                className="sr-only"
              />
            </label>

            {importFileError && (
              <div
                role="alert"
                className="border-l-4 border-[#A92B2C] bg-[#FEE2E2] px-3 py-2 text-xs text-[#7F1D1D]"
              >
                {importFileError}
              </div>
            )}

            <p className="text-[11px] text-[#5E5246]">
              Each new student gets their own random temporary password with{" "}
              <span className="font-mono">mustChangePassword = true</span>. You&apos;ll see them
              once after the import, with a CSV download.
            </p>

            <button
              type="submit"
              disabled={importBusy || !importFile}
              className="btn-heritage-ink w-full py-2.5 text-xs disabled:opacity-50"
            >
              {importBusy ? (
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Importing Spreadsheet...
                </span>
              ) : (
                "Import Students to Section"
              )}
            </button>

            {importReport && (
                <div className="border border-[#C6B393] bg-white p-3 text-xs space-y-2">
                  <div className="font-bold text-[#16192C]">
                    Import Summary ({importReport.totalParsed} row
                    {importReport.totalParsed === 1 ? "" : "s"} processed)
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <div className="border border-[#C6B393] bg-[#DCFCE7] px-2.5 py-1.5">
                      <div className="font-mono text-sm font-bold text-[#09592C]">
                        {importReport.createdCount}
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-[#09592C]">
                        Created
                      </div>
                    </div>
                    <div className="border border-[#C6B393] bg-[#FAF6EC] px-2.5 py-1.5">
                      <div className="font-mono text-sm font-bold text-[#16192C]">
                        {importReport.enrolledExistingCount}
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-[#5E5246]">
                        Enrolled Existing
                      </div>
                    </div>
                    <div className="border border-[#C6B393] bg-[#FEF3C7] px-2.5 py-1.5">
                      <div className="font-mono text-sm font-bold text-[#78350F]">
                        {importReport.updatedCount ?? 0}
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-[#78350F]">
                        Updated
                      </div>
                    </div>
                    <div className="border border-[#C6B393] bg-[#FEE2E2] px-2.5 py-1.5">
                      <div className="font-mono text-sm font-bold text-[#7F1D1D]">
                        {importReport.skippedCount}
                      </div>
                      <div className="text-[10px] font-semibold uppercase text-[#7F1D1D]">
                        Skipped / Errors
                      </div>
                    </div>
                  </div>
                  {importReport.errors.length > 0 && (
                <div>
                  <div className="font-bold text-[#A92B2C]">
                    Row Validation Errors ({importReport.errors.length}):
                  </div>
                  <ul className="mt-1 max-h-32 list-disc overflow-y-auto pl-4 text-[#A92B2C] space-y-0.5">
                    {importReport.errors.map((er, i) => (
                      <li key={i}>
                        <strong>Row {er.rowNumber}:</strong> {er.message}
                      </li>
                    ))}
                  </ul>
                </div>
                  )}

                  {importReport.importedStudentIds &&
                    importReport.importedStudentIds.length > 0 && (
                      <div className="border-t border-[#D6C6AA] pt-2.5 space-y-2">
                        <p className="text-[11px] text-[#5E5246]">
                          <strong>Step 2 (Optional):</strong> No emails were sent automatically.
                          Verify the imported students in the roster table or dispatch temporary
                          passwords via Brevo now.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setShowUploadStudentsModal(false)}
                            className="btn-heritage-paper flex-1 py-2 text-xs"
                          >
                            Review Roster First
                          </button>
                          <button
                            type="button"
                            disabled={tempPwEmailBusy}
                            onClick={() => {
                              const ids = importReport.importedStudentIds ?? [];
                              setShowUploadStudentsModal(false);
                              requestSendTempPasswords(ids, false);
                            }}
                            className="btn-heritage-primary flex-1 py-2 text-xs font-bold disabled:opacity-50"
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            Send Login Access ({importReport.importedStudentIds.length})
                          </button>
                        </div>
                      </div>
                    )}
                </div>
          )}
              </form>
      </ModalDrawer>

          {/* CELL QUICK STAMP / REVIEW DRAWER */}
          <ModalDrawer
            open={Boolean(cellDrawer)}
            onClose={() => setCellDrawer(null)}
            subtitle={
              cellDrawer
                ? `${cellDrawer.student.lastName}, ${cellDrawer.student.firstName} (${cellDrawer.student.studentId || cellDrawer.student.email
                })`
                : ""
            }
            title={
              cellDrawer
                ? `Task #${cellDrawer.quest.taskNumber}: ${cellDrawer.quest.title}`
                : ""
            }
          >
            {cellDrawer && (
              <div className="space-y-4">
                {(() => {
                  const hasStudentSubmission = Boolean(
                    cellDrawer.submission &&
                    cellDrawer.submission.status !== "NOT_STARTED" &&
                    cellDrawer.submission.submissionUrl?.trim()
                  );
                  const submittedLink = cellDrawer.submission?.submissionUrl?.trim() || "";

                  return (
                    <>
                      <div className="folio-tonal flex items-center justify-between px-3 py-2">
                        <span className="text-xs font-bold text-[#5E5246]">
                          Current Status
                        </span>
                        <StatusBadge
                          status={cellDrawer.submission?.status || "NOT_STARTED"}
                        />
                      </div>

                      <div className="relative overflow-hidden border border-[#C6B393] bg-white p-3 text-xs leading-relaxed text-[#4A4540]">
                        <NoliFiliBooksWatermark className="absolute right-2 top-2 h-10 w-12 opacity-30" />
                        <div className="mb-1 font-bold text-[#16192C]">Quest Prompt</div>
                        <div className="relative z-10">{cellDrawer.quest.description}</div>
                      </div>

                      {cellDrawer.submission?.exempted ? (
                        <div className="flex items-center gap-3 border border-[#0E8F47] border-l-4 bg-[#DCFCE7] px-3.5 py-2.5 text-xs text-[#09592C]">
                          <ShieldCheck className="h-6 w-6 shrink-0" />
                          <div>
                            <div className="font-bold">EXEMPTED — Auto Stamp</div>
                            <p className="mt-0.5 text-[11px] text-[#14532D]/80">
                              {cellDrawer.student.lastName}, {cellDrawer.student.firstName} is
                              marked exempt and this task is exempt, so no link is needed.
                              Stamped {formatDateTime(cellDrawer.submission.stampedAt)}
                              {cellDrawer.submission.stampedByName
                                ? ` by ${cellDrawer.submission.stampedByName}`
                                : ""}
                              . Unmark the student or the task to remove it.
                            </p>
                          </div>
                        </div>
                      ) : !hasStudentSubmission ? (
                        <div className="border-l-4 border-[#D4AB50] bg-[#FEF3C7] p-3.5 text-xs text-[#78350F]">
                          <div className="font-bold">Not Submitted Yet</div>
                          <p className="mt-1">
                            {cellDrawer.student.lastName}, {cellDrawer.student.firstName} has
                            not submitted an OpenLearning link for this task yet. You can
                            stamp this task once the student submits their link.
                          </p>
                        </div>
                      ) : (
                        <>
                          <div className="grid gap-2 border border-[#C6B393] bg-white px-3 py-2 text-[11px] sm:grid-cols-2">
                            <div>
                              <span className="text-[#5E5246]">Requested First:</span>{" "}
                              <strong className="text-[#16192C]">
                                {formatDateTime(
                                  cellDrawer.submission?.firstSubmittedAt ??
                                  cellDrawer.submission?.submittedAt ??
                                  null
                                )}
                              </strong>
                            </div>
                            <div>
                              <span className="text-[#5E5246]">Checked &amp; Stamped:</span>{" "}
                              <strong className="text-[#0E8F47]">
                                {formatDateTime(cellDrawer.submission?.stampedAt ?? null)}
                              </strong>
                            </div>
                          </div>

                          <div>
                            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                              Student OpenLearning Link
                            </label>
                            <div className="space-y-2">
                              <div className="truncate border border-[#C6B393] bg-[#EFE6D2] px-3 py-2 font-mono text-xs text-[#16192C]">
                                {submittedLink}
                              </div>
                              <a
                                href={submittedLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-heritage-brass w-full py-2 text-xs"
                              >
                                Open Student Output on OpenLearning
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </div>
                          </div>

                          <div>
                            <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                              Note to Student (Optional)
                            </label>
                            <textarea
                              rows={2}
                              value={cellFeedback}
                              onChange={(e) => setCellFeedback(e.target.value)}
                              placeholder="Optional note or revision instructions..."
                              className="folio-input w-full px-3 py-2 text-xs"
                            />
                          </div>

                          {cellDrawer.submission?.status === "STAMPED" ? (
                            <div className="space-y-3 pt-1">
                              <div className="flex items-center gap-3 border border-[#0E8F47] border-l-4 bg-[#DCFCE7] px-3.5 py-2.5 text-xs text-[#09592C]">
                                <StampSeal
                                  preset={getStampPreset(cellDrawer.submission.stampId)}
                                  className="h-11 w-11"
                                  graphicClassName="h-9 w-9"
                                />
                                <div>
                                  <div className="font-bold">
                                    Verified &amp; Stamped —{" "}
                                    {getStampPreset(cellDrawer.submission.stampId).name}
                                  </div>
                                  <div className="text-[11px] text-[#14532D]/80">
                                    This stamp is visible on the student&apos;s Quest Card.
                                  </div>
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <button
                                  type="button"
                                  disabled={cellBusy}
                                  onClick={() => requestCellAction("NEEDS_REVISION")}
                                  className="btn-heritage-danger py-2 text-xs"
                                >
                                  Return to Revise
                                </button>
                                <button
                                  type="button"
                                  disabled={cellBusy}
                                  onClick={() => requestCellAction("RESET")}
                                  className="btn-heritage-paper py-2 text-xs"
                                >
                                  Clear Stamp
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-3 pt-1">
                              <div>
                                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                                  Choose Stamp ({getStampPreset(selectedStampId).name})
                                </label>
                                <StampPicker
                                  value={selectedStampId}
                                  onChange={setSelectedStampId}
                                  compact
                                />
                              </div>
                              <button
                                type="button"
                                disabled={cellBusy}
                                onClick={() => requestCellAction("STAMP")}
                                className="btn-heritage-primary w-full py-3 text-sm"
                              >
                                <Feather className="h-4 w-4" />
                                Approve &amp; Apply {getStampPreset(selectedStampId).name}!
                              </button>
                              <button
                                type="button"
                                disabled={cellBusy}
                                onClick={() => requestCellAction("NEEDS_REVISION")}
                                className="btn-heritage-danger w-full py-2 text-xs"
                              >
                                Return to Revise
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  );
                })()}
              </div>
            )}
          </ModalDrawer>

          {/* QUEST BUILDER DRAWER */}
          <ModalDrawer
            open={questDrawerOpen}
            onClose={() => setQuestDrawerOpen(false)}
            subtitle={workspace?.section.code}
            title={editingQuestId ? "Edit Quest Task" : "Add New Quest Task"}
          >
            <form onSubmit={handleSaveQuest} className="space-y-4">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Quest Title
                </label>
                <input
                  required
                  value={qTitle}
                  onChange={(e) => setQTitle(e.target.value)}
                  placeholder="e.g. Revisiting the Law (R.A. 1425)"
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Category
                </label>
                <select
                  value={qCategory}
                  onChange={(e) => setQCategory(e.target.value as QuestCategoryValue)}
                  className="folio-input w-full px-3 py-2 text-sm"
                >
                  {Object.entries(QUEST_CATEGORY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Instructions / Prompt
                </label>
                <textarea
                  required
                  rows={4}
                  value={qDesc}
                  onChange={(e) => setQDesc(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-xs"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    OpenLearning Reference URL (Optional)
                  </label>
                  {qUrl.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        setQUrl("");
                        setQFormError(null);
                      }}
                      className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#A92B2C] hover:underline cursor-pointer"
                    >
                      Clear URL
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  inputMode="url"
                  value={qUrl}
                  onChange={(e) => {
                    setQUrl(e.target.value);
                    if (qFormError) setQFormError(null);
                  }}
                  placeholder="https://www.openlearning.com/apc/courses/rizlife/..."
                  className="folio-input w-full px-3 py-2 text-xs"
                />
              </div>

              {qFormError && (
                <div className="border-l-4 border-[#A92B2C] bg-[#FEE2E2] px-3 py-2 text-xs font-semibold text-[#7F1D1D]">
                  {qFormError}
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Start Date/Time
                  </label>
                  <input
                    type="datetime-local"
                    value={qStart}
                    onChange={(e) => setQStart(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Deadline Date/Time
                  </label>
                  <input
                    type="datetime-local"
                    value={qDeadline}
                    onChange={(e) => setQDeadline(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={qBusy}
                className="btn-heritage-primary w-full py-2.5 text-sm"
              >
                {qBusy ? "Saving..." : editingQuestId ? "Save Changes" : "Create Quest"}
              </button>

              {editingQuestId && workspace && (
                <div className="space-y-2.5 border-t border-[#C6B393] pt-4">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleReorderQuest(editingQuestId, "UP")}
                      className="btn-heritage-paper py-2 text-xs"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                      Move Up
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReorderQuest(editingQuestId, "DOWN")}
                      className="btn-heritage-paper py-2 text-xs"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                      Move Down
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = workspace.quests.find((q) => q.id === editingQuestId);
                      if (target) {
                        setQuestDrawerOpen(false);
                        handleDeleteQuest(target);
                      }
                    }}
                    className="btn-heritage-danger w-full py-2 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Task
                  </button>
                </div>
              )}
            </form>
          </ModalDrawer>

          {/* NEW SECTION DRAWER */}
          <ModalDrawer
            open={showNewSection}
            onClose={() => setShowNewSection(false)}
            title="Create New Section"
          >
            <form onSubmit={handleCreateSection} className="space-y-4">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Section Code (e.g. IT243)
                </label>
                <input
                  required
                  value={newSecCode}
                  onChange={(e) => setNewSecCode(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Section Name
                </label>
                <input
                  required
                  value={newSecName}
                  onChange={(e) => setNewSecName(e.target.value)}
                  placeholder="Life and Works of Rizal (BSCS)"
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Term
                </label>
                <input
                  required
                  value={newSecTerm}
                  onChange={(e) => setNewSecTerm(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              {isAdminOverride && (
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Assign Teacher (Optional)
                  </label>
                  <select
                    value={newSecTeacherId}
                    onChange={(e) => setNewSecTeacherId(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-sm"
                  >
                    <option value="">- Unassigned (Assign Later) -</option>
                    {teachersForAssign.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.lastName}, {t.firstName} ({t.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <button type="submit" className="btn-heritage-primary w-full py-2.5 text-sm">
                Create Section
              </button>
            </form>
          </ModalDrawer>

          {/* HTML DIGEST PREVIEW DRAWER */}
          <ModalDrawer
            open={Boolean(previewHtml)}
            onClose={() => setPreviewHtml(null)}
            subtitle="Outlook Email Digest Preview"
            title={previewHtml?.subject || "Email Digest"}
          >
            {previewHtml && (
              <div className="space-y-3">
                <iframe
                  title="Digest Email Preview"
                  sandbox=""
                  srcDoc={previewHtml.html}
                  className="h-[520px] w-full border border-[#C6B393] bg-white"
                />
              </div>
            )}
          </ModalDrawer>

          {/* EDIT OR DELETE SECTION MODAL */}
          <ModalDrawer
            open={showEditSection}
            onClose={() => setShowEditSection(false)}
            subtitle={workspace?.section.code}
            title="Edit or Delete Section"
          >
            <form onSubmit={requestSaveSectionEdit} className="space-y-4">
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Section Code
                </label>
                <input
                  required
                  value={editSecCode}
                  onChange={(e) => setEditSecCode(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Section Name
                </label>
                <input
                  required
                  value={editSecName}
                  onChange={(e) => setEditSecName(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Term
                </label>
                <input
                  required
                  value={editSecTerm}
                  onChange={(e) => setEditSecTerm(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-sm"
                />
              </div>
              {isAdminOverride && (
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Assigned Teacher
                  </label>
                  <select
                    value={editSecTeacherId}
                    onChange={(e) => setEditSecTeacherId(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-sm"
                  >
                    <option value="">- Unassigned -</option>
                    {teachersForAssign.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.lastName}, {t.firstName} ({t.email})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <button type="submit" className="btn-heritage-primary w-full py-2.5 text-sm">
                Save Section Changes
              </button>

              <div className="border-t border-[#C6B393] pt-4">
                <button
                  type="button"
                  onClick={requestDeleteActiveSection}
                  className="btn-heritage-danger w-full py-2.5 text-xs"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete This Section Permanently
                </button>
              </div>
            </form>
          </ModalDrawer>

          {/* EDIT STUDENT DETAILS MODAL */}
          <ModalDrawer
            open={Boolean(editStudentTarget)}
            onClose={() => setEditStudentTarget(null)}
            subtitle={editStudentTarget?.email}
            title="Edit Student Details"
          >
            {editStudentTarget && (
              <form onSubmit={requestSaveStudentEdit} className="space-y-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      Student ID
                    </label>
                    <input
                      required
                      value={editStuId}
                      onChange={(e) => setEditStuId(e.target.value)}
                      className="folio-input w-full px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      Course Code
                    </label>
                    <input
                      value={editStuCourse}
                      onChange={(e) => setEditStuCourse(e.target.value)}
                      className="folio-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      Last Name
                    </label>
                    <input
                      required
                      value={editStuLast}
                      onChange={(e) => setEditStuLast(e.target.value)}
                      className="folio-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      First Name
                    </label>
                    <input
                      required
                      value={editStuFirst}
                      onChange={(e) => setEditStuFirst(e.target.value)}
                      className="folio-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      Middle Name
                    </label>
                    <input
                      value={editStuMiddle}
                      onChange={(e) => setEditStuMiddle(e.target.value)}
                      className="folio-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    APC Email Address
                  </label>
                  <input
                    required
                    type="email"
                    value={editStuEmail}
                    onChange={(e) => setEditStuEmail(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-xs"
                  />
                </div>

                {/* FINALS TRACK CONFIGURATION */}
                <div className="border border-[#C6B393] border-l-4 border-l-[#8A6923] bg-[#FAF6EC] p-3.5 space-y-2.5">
                  <label className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#16192C]">
                    <GraduationCap className="h-3.5 w-3.5 text-[#8A6923]" />
                    Finals Capstone Track
                  </label>
                  <div>
                    <select
                      value={editStuFinalsTrack}
                      onChange={(e) => {
                        const val = e.target.value as FinalsTrackValue;
                        setEditStuFinalsTrack(val);
                        if (val === "OPENLEARNING_MODULE" && !editStuModuleTitle) {
                          const first = PRESET_OPENLEARNING_MODULES[0];
                          if (first) {
                            setEditStuPresetModule(first.id);
                            setEditStuModuleTitle(first.title);
                            setEditStuModuleUrl(first.url);
                          }
                        }
                      }}
                      className="folio-input w-full px-3 py-2 text-xs font-semibold"
                    >
                      <option value="UNDECIDED">Pending / Undecided</option>
                      <option value="SYSTEM">Option A — System Project (Software / App)</option>
                      <option value="OPENLEARNING_MODULE">Option B — OpenLearning Module</option>
                    </select>
                  </div>

                  {editStuFinalsTrack === "OPENLEARNING_MODULE" && (
                    <div className="space-y-2.5 border-t border-[#D6C6AA] pt-2.5">
                      <div>
                        <label className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                          Preset Module
                        </label>
                        <select
                          value={editStuPresetModule}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditStuPresetModule(val);
                            const match = PRESET_OPENLEARNING_MODULES.find((m) => m.id === val);
                            if (match) {
                              setEditStuModuleTitle(match.title);
                              setEditStuModuleUrl(match.url);
                            }
                          }}
                          className="folio-input w-full px-2.5 py-1.5 text-xs"
                        >
                          {PRESET_OPENLEARNING_MODULES.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.title}
                            </option>
                          ))}
                          <option value="custom">Custom / Other Module</option>
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                          Module Title
                        </label>
                        <input
                          required={editStuFinalsTrack === "OPENLEARNING_MODULE"}
                          placeholder="e.g. JOSE Gamified App & Mastery Quizzes"
                          value={editStuModuleTitle}
                          onChange={(e) => setEditStuModuleTitle(e.target.value)}
                          className="folio-input w-full px-3 py-2 text-xs"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                          Direct OpenLearning URL (Optional)
                        </label>
                        <input
                          placeholder="https://www.openlearning.com/apc/courses/rizlife/..."
                          value={editStuModuleUrl}
                          onChange={(e) => setEditStuModuleUrl(e.target.value)}
                          className="folio-input w-full px-3 py-2 font-mono text-[11px]"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <button type="submit" className="btn-heritage-primary w-full py-2.5 text-sm">
                  Save Student Changes
                </button>

                <div className="space-y-2 border-t border-[#C6B393] pt-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Student Progress Reminder
                  </label>
                  <div className="flex items-center justify-between gap-2 rounded border border-[#C6B393] bg-[#FAF7F2] p-2.5">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-[#16192C]">
                        Email Reminder via Brevo
                      </div>
                      <div className="text-[11px] text-[#5E5246]">
                        Sends overall completion % and Manila deadlines
                      </div>
                    </div>
                    {renderNotifyStudentButton(editStudentTarget, "normal")}
                  </div>
                </div>

                <div className="space-y-2.5 border-t border-[#C6B393] pt-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Forgotten Password
                  </label>
                  <button
                    type="button"
                    onClick={handleResetStudentPasswordFromEdit}
                    className="btn-heritage-ink w-full px-3 py-2 text-xs"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Issue New Temporary Password
                  </button>
                </div>

                <div className="border-t border-[#C6B393] pt-4">
                  <button
                    type="button"
                    onClick={() => handleRemoveStudent(editStudentTarget)}
                    className="btn-heritage-danger w-full py-2.5 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove Student from Section
                  </button>
                </div>
              </form>
            )}
          </ModalDrawer>

          {/* BATCH ASSIGN FINALS TRACK MODAL */}
          <ModalDrawer
            open={showBatchAssignModal}
            onClose={() => setShowBatchAssignModal(false)}
            title="Assign Finals Track / OpenLearning Module"
            subtitle={`${selectedStudentIdsForTrack.length} student(s) selected in ${workspace?.section.code}`}
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBatchAssignBusy(true);
                try {
                  const ok = await handleSaveTrackAssignment(
                    selectedStudentIdsForTrack,
                    batchFinalsTrack,
                    batchModuleTitle,
                    batchModuleUrl
                  );
                  if (ok) {
                    setShowBatchAssignModal(false);
                    setSelectedStudentIdsForTrack([]);
                  }
                } finally {
                  setBatchAssignBusy(false);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Finals Track Option
                </label>
                <select
                  value={batchFinalsTrack}
                  onChange={(e) => {
                    const val = e.target.value as FinalsTrackValue;
                    setBatchFinalsTrack(val);
                    if (val === "OPENLEARNING_MODULE" && !batchModuleTitle) {
                      const first = PRESET_OPENLEARNING_MODULES[0];
                      if (first) {
                        setBatchPresetModule(first.id);
                        setBatchModuleTitle(first.title);
                        setBatchModuleUrl(first.url);
                      }
                    }
                  }}
                  className="folio-input w-full px-3 py-2 text-xs font-semibold"
                >
                  <option value="OPENLEARNING_MODULE">Option B — OpenLearning Module</option>
                  <option value="SYSTEM">Option A — System Project (Software / App)</option>
                  <option value="UNDECIDED">Reset to Pending / Undecided</option>
                </select>
              </div>

              {batchFinalsTrack === "OPENLEARNING_MODULE" && (
                <div className="border border-[#C6B393] border-l-4 border-l-[#8A6923] bg-[#FAF6EC] p-3.5 space-y-3">
                  <div>
                    <label className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      Preset Module
                    </label>
                    <select
                      value={batchPresetModule}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBatchPresetModule(val);
                        const match = PRESET_OPENLEARNING_MODULES.find((m) => m.id === val);
                        if (match) {
                          setBatchModuleTitle(match.title);
                          setBatchModuleUrl(match.url);
                        }
                      }}
                      className="folio-input w-full px-2.5 py-1.5 text-xs"
                    >
                      {PRESET_OPENLEARNING_MODULES.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                      <option value="custom">Custom / Other Module</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      Module Title
                    </label>
                    <input
                      required
                      placeholder="e.g. JOSE Gamified App & Mastery Quizzes"
                      value={batchModuleTitle}
                      onChange={(e) => setBatchModuleTitle(e.target.value)}
                      className="folio-input w-full px-3 py-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                      Direct OpenLearning URL (Optional)
                    </label>
                    <input
                      placeholder="https://www.openlearning.com/apc/courses/rizlife/..."
                      value={batchModuleUrl}
                      onChange={(e) => setBatchModuleUrl(e.target.value)}
                      className="folio-input w-full px-3 py-2 font-mono text-[11px]"
                    />
                  </div>
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowBatchAssignModal(false)}
                  className="btn-heritage-paper flex-1 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={batchAssignBusy}
                  className="btn-heritage-primary flex-1 py-2 text-xs font-bold"
                >
                  {batchAssignBusy ? "Saving..." : `Apply to ${selectedStudentIdsForTrack.length} Student(s)`}
                </button>
              </div>
            </form>
          </ModalDrawer>

          {/* CREATE / ADD QUEST CARD MODAL WITH LIVE PREVIEW */}
          <ModalDrawer
            open={showCreateCardModal}
            onClose={() => setShowCreateCardModal(false)}
            subtitle={workspace?.section.code}
            title="Create / Add Quest Card"
            maxWidthClass="max-w-4xl"
            centered
          >
            <form onSubmit={handleCreateQuestCard} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Card Title
                  </label>
                  <input
                    required
                    placeholder="e.g. FINALS QUEST CARD"
                    value={newCardTitle}
                    onChange={(e) => setNewCardTitle(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Card Subtitle
                  </label>
                  <input
                    required
                    placeholder="e.g. Life and Works of Rizal"
                    value={newCardSubtitle}
                    onChange={(e) => setNewCardSubtitle(e.target.value)}
                    className="folio-input w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Description (Optional)
                </label>
                <input
                  placeholder="Short note describing this quest card..."
                  value={newCardDesc}
                  onChange={(e) => setNewCardDesc(e.target.value)}
                  className="folio-input w-full px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Card Theme Preset
                </label>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {CARD_THEME_PRESETS.map((tp) => {
                    const active = tp.id === newCardThemeId;
                    return (
                      <button
                        key={tp.id}
                        type="button"
                        onClick={() => setNewCardThemeId(tp.id)}
                        className={`flex items-center gap-2 border p-2 text-left text-xs transition cursor-pointer ${
                          active
                            ? "border-[#16192C] bg-[#EFE6D2] ring-2 ring-[#C59B42]"
                            : "border-[#C6B393] bg-white hover:bg-[#FAF6EC]"
                        }`}
                      >
                        <span
                          style={{
                            backgroundColor: tp.outerBgColor,
                            borderColor: tp.accentColor,
                          }}
                          className="h-5 w-5 shrink-0 rounded-full border-2"
                        />
                        <span className="truncate font-bold text-[#16192C]">
                          {tp.name}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                  Default Stamp ({getStampPreset(newCardStampId).name})
                </label>
                <StampPicker
                  value={newCardStampId}
                  onChange={setNewCardStampId}
                  compact
                />
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-[#16192C] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newCardIsDefault}
                  onChange={(e) => setNewCardIsDefault(e.target.checked)}
                  className="h-4 w-4 accent-[#0E8F47]"
                />
                Set as default Quest Card for {workspace?.section.code}
              </label>

              {/* Real-time Live Preview */}
              <div className="space-y-2 border-t border-[#C6B393] pt-3">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#5E5246]">
                    Live Card Preview
                  </span>
                  <span className="font-mono text-[10px] text-[#7A6B5D]">
                    Default Stamp: {getStampPreset(newCardStampId).name}
                  </span>
                </div>
                <RizalQuestCardBoard
                  previewMode
                  studentName="Dela Cruz, Juan Miguel"
                  studentNumber="2099-000001"
                  courseCode="BSIT"
                  sectionCode={workspace?.section.code ?? "BSIT241"}
                  term={workspace?.section.term ?? "Term 2 AY 2026-2027"}
                  cardTitle={newCardTitle.trim() || "QUEST CARD"}
                  cardSubtitle={newCardSubtitle.trim() || "Life and Works of Rizal"}
                  defaultStampId={newCardStampId}
                  customization={getCardThemePreset(newCardThemeId)}
                  quests={[
                    {
                      id: "preview_1",
                      taskNumber: 1,
                      title: "Sample Stamped Task",
                      category: "SELF_PACED",
                      deadline: null,
                    },
                    {
                      id: "preview_2",
                      taskNumber: 2,
                      title: "Sample Stamped Task 2",
                      category: "REFLECTION",
                      deadline: null,
                    },
                    {
                      id: "preview_3",
                      taskNumber: 3,
                      title: "Sample Waiting Task",
                      category: "CREATIVE_OUTPUT",
                      deadline: null,
                    },
                    {
                      id: "preview_4",
                      taskNumber: 4,
                      title: "Sample Open Task",
                      category: "SELF_PACED",
                      deadline: null,
                    },
                    {
                      id: "preview_5",
                      taskNumber: 5,
                      title: "Sample Open Task 2",
                      category: "SELF_PACED",
                      deadline: null,
                    },
                  ]}
                  statusByQuestId={
                    new Map([
                      ["preview_1", "STAMPED"],
                      ["preview_2", "STAMPED"],
                      ["preview_3", "PENDING_REVIEW"],
                      ["preview_4", "NOT_STARTED"],
                      ["preview_5", "NOT_STARTED"],
                    ])
                  }
                  stampIdByQuestId={
                    new Map([
                      ["preview_1", newCardStampId],
                      ["preview_2", newCardStampId],
                    ])
                  }
                  onSelectQuest={() => {}}
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateCardModal(false)}
                  className="btn-heritage-paper flex-1 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createCardBusy || !newCardTitle.trim()}
                  className="btn-heritage-primary flex-1 py-2 text-xs font-bold disabled:opacity-50"
                >
                  {createCardBusy ? "Creating..." : "Create Quest Card"}
                </button>
              </div>
            </form>
          </ModalDrawer>

          <TemporaryPasswordDialog
            credentials={issuedCredentials}
            onClose={() => setIssuedCredentials(null)}
            title={
              issuedCredentials && issuedCredentials.length > 1
                ? "Temporary Passwords for New Students"
                : "Temporary Password"
            }
          />

          <ConfirmDialog
            open={Boolean(confirmState)}
            onClose={() => setConfirmState(null)}
            onConfirm={executeConfirm}
            busy={confirmBusy}
            title={confirmState?.title || ""}
            description={confirmState?.description || ""}
            highlightText={confirmState?.highlightText}
            confirmLabel={confirmState?.confirmLabel || "Confirm"}
            variant={confirmState?.variant || "primary"}
            customIcon={confirmState?.customIcon}
          />
        </div>
        );
}
