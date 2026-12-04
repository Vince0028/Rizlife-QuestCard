/** Data shapes for the student dashboard (mirrors GET /api/questcard). */
import type {
  FinalsTrackValue,
  StudentLeaderboardEntry,
  QuestCategoryValue,
  SessionPayload,
  SubmissionStatusValue,
} from "@rizlife/shared/types";
import type { StudentCardCustomization } from "@rizlife/shared/quest-card-presets";

export interface StudentQuestCardItem {
  id: string;
  sectionId: string;
  title: string;
  subtitle: string;
  description: string | null;
  defaultStampId: string;
  themePreset: string;
  isDefault: boolean;
}

export interface StudentSection {
  id: string;
  code: string;
  name: string;
  term: string;
  leaderboardVisible: boolean;
  teacherName: string;
  teacherEmail: string;
}

export interface StudentQuest {
  id: string;
  questCardId?: string | null;
  taskNumber: number;
  title: string;
  description: string;
  category: QuestCategoryValue;
  openlearningUrl: string | null;
  startDate: string | null;
  deadline: string | null;
}

export interface StudentSubmission {
  id: string;
  questId: string;
  submissionUrl: string | null;
  studentNote: string | null;
  status: SubmissionStatusValue;
  stampId?: string | null;
  stampedByName?: string | null;
  teacherFeedback: string | null;
  submittedAt: string | null;
  stampedAt: string | null;
  /** Auto-stamped because the student is exempt (no link needed). */
  exempted?: boolean;
}

export interface QuestCardApiResponse {
  student: SessionPayload;
  sections: StudentSection[];
  activeSection: StudentSection | null;
  finalsTrack?: {
    track: FinalsTrackValue;
    assignedModuleTitle: string | null;
    assignedModuleUrl: string | null;
  } | null;
  questCards?: StudentQuestCardItem[];
  activeQuestCard?: StudentQuestCardItem | null;
  cardCustomization?: StudentCardCustomization | null;
  quests: StudentQuest[];
  submissions: StudentSubmission[];
  leaderboard: {
    visible: boolean;
    entries: StudentLeaderboardEntry[];
  };
}

export type ListFilter = "ALL" | SubmissionStatusValue | "OVERDUE" | "DUE_SOON";
