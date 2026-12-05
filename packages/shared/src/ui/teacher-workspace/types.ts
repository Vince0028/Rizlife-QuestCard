/** Data shapes for the teacher/admin workspace UI (mirrors GET /api/workspace/sections/[id]). */
import type { DigestQueueSummary, FinalsTrackValue, LeaderboardEntry, QuestCategoryValue, SubmissionStatusValue } from "../../types";

export interface WorkspaceSectionOption {
  id: string;
  code: string;
  name: string;
  term: string;
  teacherId: string | null;
  teacher?: { firstName: string; lastName: string; email: string } | null;
  /** Co-teachers (Admin-assigned); the primary teacher is `teacher`. */
  coTeachers?: {
    teacherId: string;
    teacher: { id: string; firstName: string; lastName: string; email: string };
  }[];
  _count?: { enrollments: number; quests: number };
}

export interface WorkspaceQuestCardItem {
  id: string;
  sectionId: string;
  title: string;
  subtitle: string;
  description: string | null;
  defaultStampId: string;
  themePreset: string;
  isDefault: boolean;
  createdAt: string;
}

export interface WorkspaceQuestItem {
  id: string;
  sectionId: string;
  questCardId?: string | null;
  taskNumber: number;
  title: string;
  description: string;
  category: QuestCategoryValue;
  openlearningUrl: string | null;
  startDate: string | null;
  deadline: string | null;
  /** Exempt for students marked `isExempt` (they get an Auto Stamp). */
  exemptForMarked?: boolean;
}

export interface WorkspaceStudentItem {
  id: string;
  studentId: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string;
  courseCode: string | null;
  mustChangePassword: boolean;
  tempPasswordSentAt?: string | null;
  isActive: boolean;
  finalsTrack?: FinalsTrackValue;
  assignedModuleTitle?: string | null;
  assignedModuleUrl?: string | null;
  /** Marked exempt by the teacher (e.g. System Project track). */
  isExempt?: boolean;
}

export interface WorkspaceSubmissionItem {
  id: string;
  questId: string;
  studentId: string;
  submissionUrl: string | null;
  studentNote: string | null;
  status: SubmissionStatusValue;
  stampId?: string | null;
  teacherFeedback: string | null;
  firstSubmittedAt: string | null;
  submittedAt: string | null;
  stampedAt: string | null;
  stampedByName?: string | null;
  includedInDigest: boolean;
  /** Stamp created by Auto Stamp for an exempt student (no link). */
  exempted?: boolean;
  quest: { id: string; taskNumber: number; title: string };
  student: {
    id: string;
    studentId: string | null;
    firstName: string;
    middleName?: string | null;
    lastName: string;
    courseCode: string | null;
    email: string;
  };
}

export interface WorkspaceDigestLog {
  id: string;
  recipientEmail: string;
  subject: string;
  submissionCount: number;
  triggerType: string;
  deliveryStatus: string;
  errorMessage: string | null;
  sentAt: string;
}

export interface WorkspacePayload {
  section: {
    id: string;
    code: string;
    name: string;
    term: string;
    teacherId: string | null;
    teacherName: string;
    teacherEmail: string;
    coTeachers?: { id: string; name: string; email: string }[];
    leaderboardVisible: boolean;
    digestThreshold: number;
    digestEnabled: boolean;
    lastDigestSentAt: string | null;
  };
  questCards?: WorkspaceQuestCardItem[];
  quests: WorkspaceQuestItem[];
  students: WorkspaceStudentItem[];
  submissions: WorkspaceSubmissionItem[];
  leaderboard: LeaderboardEntry[];
  digestQueue: DigestQueueSummary | null;
  digestLogs: WorkspaceDigestLog[];
}

export type WorkspaceTab =
  | "queue"
  | "stampcard"
  | "tracker"
  | "quests"
  | "leaderboard"
  | "digest"
  | "roster";

export interface WorkspaceSummaryStats {
  sectionCode: string;
  studentsCount: number;
  questsCount: number;
  pendingCount: number;
  digestPendingCount: number;
  digestThreshold: number;
}
