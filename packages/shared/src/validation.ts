import { z } from "zod";
import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, isKnownDefaultPassword } from "./password-policy";

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl: string | null;
  isOpenLearningUrl: boolean;
  sourceLabel: string;
  hint: string | null;
  error: string | null;
}

export function validateSubmissionUrl(rawUrl: string): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: null,
      isOpenLearningUrl: false,
      sourceLabel: "Invalid",
      hint: null,
      error: "Please paste a valid submission URL before notifying your teacher.",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: null,
      isOpenLearningUrl: false,
      sourceLabel: "Invalid",
      hint: null,
      error: "URL must start with https:// or http:// (e.g. https://www.openlearning.com/...).",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      valid: false,
      normalizedUrl: null,
      isOpenLearningUrl: false,
      sourceLabel: "Invalid",
      hint: null,
      error: "Only http:// or https:// links are allowed.",
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isOpenLearningUrl =
    host === "openlearning.com" || host.endsWith(".openlearning.com");

  let sourceLabel = "External Output Link";
  let hint: string | null =
    "External link detected. Ensure viewing permissions are open to your APC instructor, or paste your direct OpenLearning permalink.";

  if (isOpenLearningUrl) {
    sourceLabel = "OpenLearning Permalink";
    hint = null;
  } else if (host.includes("canva.com")) {
    sourceLabel = "Canva Link";
  } else if (host.includes("drive.google.com") || host.includes("docs.google.com")) {
    sourceLabel = "Google Drive / Docs";
  } else if (host.includes("youtube.com") || host.includes("youtu.be")) {
    sourceLabel = "YouTube Video";
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    isOpenLearningUrl,
    sourceLabel,
    hint,
    error: null,
  };
}

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid APC email address.").toLowerCase(),
  password: z.string().min(1, "Password is required."),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().optional().default(""),
    newPassword: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `New password must be at least ${MIN_PASSWORD_LENGTH} characters long.`)
      .max(MAX_PASSWORD_LENGTH)
      .refine((p) => !isKnownDefaultPassword(p), {
        message: "That password is publicly known. Choose a different one.",
      }),
    confirmPassword: z.string(),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New password and confirmation do not match.",
    path: ["confirmPassword"],
  });

export const submitQuestSchema = z.object({
  questId: z.string().min(1),
  submissionUrl: z.string().trim().min(1, "Submission URL is required."),
  studentNote: z.string().max(1000).optional().nullable(),
});

export const reviewSubmissionSchema = z.object({
  submissionId: z.string().optional(),
  questId: z.string().min(1),
  studentId: z.string().min(1),
  action: z.enum(["STAMP", "NEEDS_REVISION", "RESET"]),
  stampId: z.string().trim().max(60).optional().nullable(),
  teacherFeedback: z.string().max(1000).optional().nullable(),
  submissionUrl: z.string().trim().optional().nullable(),
});

export const questPayloadSchema = z.object({
  sectionId: z.string().min(1),
  questCardId: z.string().trim().max(64).optional().nullable(),
  taskNumber: z.coerce.number().int().min(1).max(60).optional(),
  title: z.string().trim().min(2, "Quest title is required.").max(140),
  description: z.string().trim().min(2, "Instructions are required.").max(4000),
  category: z.enum(["SELF_PACED", "ON_SITE_LIBRARY", "CREATIVE_OUTPUT", "REFLECTION"]),
  openlearningUrl: z.string().trim().optional().nullable(),
  startDate: z.string().optional().nullable(),
  deadline: z.string().optional().nullable(),
  exemptForMarked: z.boolean().optional(),
});

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Color must be a valid hex code (e.g. #16192C).");

export const createQuestCardSchema = z.object({
  sectionId: z.string().min(1, "Section ID is required."),
  title: z.string().trim().min(2, "Card title is required.").max(80),
  subtitle: z.string().trim().min(2, "Card subtitle is required.").max(120),
  description: z.string().trim().max(500).optional().nullable(),
  defaultStampId: z.string().trim().min(1).max(60).default("rizal-piso"),
  themePreset: z.string().trim().min(1).max(60).default("heritage-parchment"),
  isDefault: z.boolean().optional().default(false),
});

export const studentCardCustomizationSchema = z.object({
  sectionId: z.string().min(1, "Section ID is required."),
  questCardId: z.string().min(1, "Quest Card ID is required."),
  themePreset: z.string().trim().min(1).max(60).default("heritage-parchment"),
  outerBgColor: hexColorSchema,
  surfaceBgColor: hexColorSchema,
  accentColor: hexColorSchema,
  borderStyle: z.enum(["solid", "double", "dashed", "ornate"]).default("solid"),
  bannerStyle: z
    .enum(["vintage-collage", "solid-crest", "minimal-stripe", "manila-grid"])
    .default("vintage-collage"),
  showWatermark: z.boolean().default(true),
});

export const createStudentSchema = z.object({
  sectionId: z.string().min(1),
  studentId: z.string().trim().min(3, "Student ID is required.").max(40),
  firstName: z.string().trim().min(1, "First name is required.").max(80),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1, "Last name is required.").max(80),
  courseCode: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email("Valid APC student email required.").toLowerCase(),
});

export const studentImportRowSchema = z.object({
  studentId: z.string().trim().min(3, "Student ID must be at least 3 characters.").max(40, "Student ID is too long."),
  lastName: z.string().trim().min(1, "Last Name is required.").max(80, "Last Name is too long."),
  firstName: z.string().trim().min(1, "First Name is required.").max(80, "First Name is too long."),
  middleName: z
    .string()
    .trim()
    .max(80, "Middle Name is too long.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  courseCode: z
    .string()
    .trim()
    .max(30, "Course Code is too long.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  email: z.string().trim().toLowerCase().email("Invalid APC student email address."),
});

export const updateStudentSchema = z.object({
  studentId: z.string().trim().min(3, "Student ID is required.").max(40).optional().nullable(),
  firstName: z.string().trim().min(1, "First name is required.").max(80).optional(),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1, "Last name is required.").max(80).optional(),
  courseCode: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email("Valid APC email required.").toLowerCase().optional(),
});

export const updateEnrollmentTrackSchema = z.object({
  sectionId: z.string().min(1, "Section ID is required."),
  studentIds: z
    .array(z.string().min(1).max(64))
    .min(1, "At least one student must be selected.")
    .max(500, "Assign at most 500 students at a time."),
  finalsTrack: z.enum(["UNDECIDED", "SYSTEM", "OPENLEARNING_MODULE"]),
  assignedModuleTitle: z.string().trim().max(180).optional().nullable(),
  assignedModuleUrl: z.string().trim().max(500).optional().nullable(),
});

export const setStudentsExemptSchema = z.object({
  sectionId: z.string().min(1, "Section ID is required."),
  studentIds: z
    .array(z.string().min(1).max(64))
    .min(1, "At least one student must be selected.")
    .max(500, "Update at most 500 students at a time."),
  isExempt: z.boolean(),
});

export const createSectionSchema = z.object({
  code: z.string().trim().min(2, "Section code is required.").max(30).toUpperCase(),
  name: z.string().trim().min(2, "Section title is required.").max(120),
  term: z.string().trim().min(2).max(60).optional(),
  teacherId: z.string().trim().optional().nullable(),
  coTeacherIds: z.array(z.string().trim().min(1).max(64)).max(20, "At most 20 co-teachers.").optional(),
  digestThreshold: z.coerce.number().int().min(1).max(200).optional(),
});

export const updateSectionSettingsSchema = z.object({
  leaderboardVisible: z.boolean().optional(),
  digestEnabled: z.boolean().optional(),
  digestThreshold: z.coerce.number().int().min(1).max(200).optional(),
  code: z.string().trim().min(2).max(30).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  term: z.string().trim().min(2).max(60).optional(),
  teacherId: z.string().trim().optional().nullable(),
  coTeacherIds: z.array(z.string().trim().min(1).max(64)).max(20, "At most 20 co-teachers.").optional(),
});

export const createUserAdminSchema = z.object({
  role: z.enum(["STUDENT", "TEACHER", "ADMIN"]),
  studentId: z.string().trim().max(40).optional().nullable(),
  firstName: z.string().trim().min(1).max(80),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1).max(80),
  courseCode: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().toLowerCase(),
  assignSectionIds: z.array(z.string().max(64)).max(100).optional(),
});

export const updateUserAdminSchema = z.object({
  firstName: z.string().trim().min(1, "First name is required.").max(80).optional(),
  middleName: z.string().trim().max(80).optional().nullable(),
  lastName: z.string().trim().min(1, "Last name is required.").max(80).optional(),
  email: z.string().trim().email("Enter a valid email address.").toLowerCase().optional(),
  studentId: z.string().trim().max(40).optional().nullable(),
  courseCode: z.string().trim().max(30).optional().nullable(),
  role: z.enum(["STUDENT", "TEACHER", "ADMIN"]).optional(),
  isActive: z.boolean().optional(),
});

export const systemSettingsSchema = z.object({
  activeTerm: z.string().trim().min(2).max(80),
  defaultDigestThreshold: z.coerce.number().int().min(1).max(200),
  /** Ignored on save: the schedule is fixed by apps/teacher/vercel.json. */
  digestCronSchedule: z.string().trim().max(50).optional(),
  emailProvider: z.enum(["preview", "resend", "smtp"]),
  emailFromAddress: z.string().trim().min(3).max(160),
  allowedStudentDomain: z.string().trim().min(3).max(100).toLowerCase(),
  allowedStaffDomain: z.string().trim().min(3).max(100).toLowerCase(),
  microsoftSsoEnabled: z.boolean(),
});

export const notifyStudentSchema = z.object({
  studentId: z.string().trim().min(1, "Student ID is required."),
  sectionId: z.string().trim().min(1, "Section ID is required."),
  customNote: z.string().trim().max(500, "Custom note cannot exceed 500 characters.").optional().nullable(),
});

export type NotifyStudentInput = z.infer<typeof notifyStudentSchema>;

export const sendTempPasswordsSchema = z.object({
  sectionId: z.string().trim().min(1, "Section ID is required."),
  studentIds: z
    .array(z.string().trim().min(1))
    .min(1, "Select at least one student to email.")
    .max(200, "You can email up to 200 students per batch."),
  forceResend: z.boolean().optional().default(false),
});

export type SendTempPasswordsInput = z.infer<typeof sendTempPasswordsSchema>;

