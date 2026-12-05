import path from "node:path";
import fs from "node:fs";
import {
  formatQuestDeadline,
  getQuestDeadlineState,
  QUEST_DEADLINE_TIME_ZONE,
} from "./deadline";
import type { SubmissionStatusValue } from "./types";

function loadEnvValue(key: string): string | undefined {
  if (process.env[key]?.trim()) {
    return process.env[key]?.trim();
  }
  try {
    const candidates = [
      path.resolve(process.cwd(), ".env"),
      path.resolve(process.cwd(), "../../.env"),
      path.resolve(process.cwd(), "../.env"),
      path.resolve(__dirname, "../../.env"),
      path.resolve(__dirname, "../../../.env"),
    ];
    for (const envPath of candidates) {
      if (fs.existsSync(envPath)) {
        const content = fs.readFileSync(envPath, "utf8");
        for (const line of content.split("\n")) {
          const trimmed = line.trim();
          if (trimmed.startsWith("#")) continue;
          const match = trimmed.match(new RegExp(`^${key}\\s*=\\s*["']?([^"'\\r\\n]+)["']?`));
          if (match && match[1]) {
            const val = match[1].trim();
            process.env[key] = val;
            return val;
          }
        }
      }
    }
  } catch {
    // Ignore in non-Node environments
  }
  return undefined;
}

export interface StudentReminderQuestItem {
  id: string;
  taskNumber: number;
  title: string;
  category?: string;
  deadline?: Date | string | null;
  submissionStatus: SubmissionStatusValue;
  teacherFeedback?: string | null;
}

export interface StudentReminderRecipient {
  id: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email: string;
  studentId?: string | null;
}

export interface StudentReminderSection {
  id: string;
  code: string;
  name: string;
  term: string;
}

export interface SendStudentReminderEmailParams {
  student: StudentReminderRecipient;
  section: StudentReminderSection;
  teacherName: string;
  teacherEmail?: string;
  customNote?: string | null;
  studentPortalUrl?: string;
  quests: StudentReminderQuestItem[];
}

export interface SendStudentReminderEmailResult {
  ok: boolean;
  messageId?: string | null;
  recipientEmail?: string;
  completionPercentage?: number;
  statusCode?: number;
  error?: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function formatStudentDisplayName(student: {
  firstName: string;
  middleName?: string | null;
  lastName: string;
}): string {
  const middle = student.middleName?.trim() ? ` ${student.middleName.trim()}` : "";
  return `${student.firstName.trim()}${middle} ${student.lastName.trim()}`.trim();
}

export function formatStudentFormalName(student: {
  firstName: string;
  middleName?: string | null;
  lastName: string;
}): string {
  const middle = student.middleName?.trim() ? ` ${student.middleName.trim()}` : "";
  return `${student.lastName.trim()}, ${student.firstName.trim()}${middle}`.trim();
}

/**
 * Builds email content and dispatches an individual student progress reminder
 * via Brevo's transactional email API (POST https://api.brevo.com/v3/smtp/email).
 */
export async function sendStudentReminderEmail(
  params: SendStudentReminderEmailParams
): Promise<SendStudentReminderEmailResult> {
  const apiKey = loadEnvValue("BREVO_API_KEY");
  if (!apiKey) {
    return {
      ok: false,
      statusCode: 422,
      error: "Brevo API key is not configured. Please set BREVO_API_KEY in the environment.",
    };
  }

  const recipientEmail = params.student.email.trim();
  if (!recipientEmail || !recipientEmail.includes("@")) {
    return {
      ok: false,
      statusCode: 400,
      error: `Invalid recipient email address: "${params.student.email}".`,
    };
  }

  const senderEmail =
    loadEnvValue("BREVO_SENDER_EMAIL") ||
    process.env.BREVO_SENDER_EMAIL?.trim() ||
    "noreply@rizlife.apc.edu.ph";

  if (!senderEmail || senderEmail === "noreply@rizlife.apc.edu.ph") {
    return {
      ok: false,
      statusCode: 422,
      error:
        "BREVO_SENDER_EMAIL is not set in your .env or the server has not reloaded it. Please restart npm run dev:teacher so it loads your verified sender.",
    };
  }

  const senderName =
    loadEnvValue("BREVO_SENDER_NAME") || "RizLife Portal";

  const studentDisplayName = formatStudentDisplayName(params.student);
  const totalQuests = params.quests.length;
  const completedQuests = params.quests.filter((q) => q.submissionStatus === "STAMPED");
  const completedCount = completedQuests.length;
  const completionPercentage =
    totalQuests > 0 ? Math.round((completedCount / totalQuests) * 100) : 0;

  const now = new Date();

  // Group quests by actionable status
  const needsRevisionQuests: StudentReminderQuestItem[] = [];
  const overdueQuests: StudentReminderQuestItem[] = [];
  const dueSoonQuests: StudentReminderQuestItem[] = [];
  const remainingUnsubmittedQuests: StudentReminderQuestItem[] = [];
  const pendingReviewQuests: StudentReminderQuestItem[] = [];

  for (const quest of params.quests) {
    if (quest.submissionStatus === "STAMPED") continue;

    if (quest.submissionStatus === "NEEDS_REVISION") {
      needsRevisionQuests.push(quest);
      continue;
    }

    if (quest.submissionStatus === "PENDING_REVIEW") {
      pendingReviewQuests.push(quest);
      continue;
    }

    // Unsubmitted quests
    const deadlineState = getQuestDeadlineState(quest.deadline, quest.submissionStatus, now);
    if (deadlineState.kind === "OVERDUE") {
      overdueQuests.push(quest);
    } else if (deadlineState.kind === "DUE_TODAY" || deadlineState.kind === "DUE_SOON") {
      dueSoonQuests.push(quest);
    } else {
      remainingUnsubmittedQuests.push(quest);
    }
  }

  const portalBase = (
    params.studentPortalUrl ||
    process.env.NEXT_PUBLIC_STUDENT_PORTAL_URL ||
    "https://rizlife.apc.edu.ph"
  ).replace(/\/$/, "");
  const studentPortalActionUrl = `${portalBase}/dashboard`;

  const subject = `[RizLife QuestCard] Progress Reminder: You're ${completionPercentage}% Complete in Section ${params.section.code}`;

  // Build HTML Content
  const customNoteHtml = params.customNote?.trim()
    ? `
      <div style="background:#FFFBEB;border:1px solid #FDE68A;border-left:4px solid #D97706;border-radius:6px;padding:14px 16px;margin:18px 0;">
        <p style="margin:0 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:0.8px;font-weight:700;color:#B45309;">
          Note from Instructor (${escapeHtml(params.teacherName)}):
        </p>
        <p style="margin:0;font-size:14px;color:#78350F;line-height:1.5;font-style:italic;">
          &ldquo;${escapeHtml(params.customNote.trim())}&rdquo;
        </p>
      </div>
    `
    : "";

  let needsRevisionHtml = "";
  if (needsRevisionQuests.length > 0) {
    const items = needsRevisionQuests
      .map(
        (q) => `
        <li style="margin-bottom:10px;line-height:1.45;">
          <strong style="color:#991B1B;">Task ${q.taskNumber}: ${escapeHtml(q.title)}</strong>
          ${
            q.deadline
              ? `<span style="font-size:12px;color:#7F1D1D;margin-left:6px;">(Due: ${formatQuestDeadline(
                  q.deadline
                )} Manila Time)</span>`
              : ""
          }
          ${
            q.teacherFeedback?.trim()
              ? `<div style="font-size:13px;color:#594D42;margin-top:3px;background:#FDF2F2;padding:6px 10px;border-radius:4px;border-left:3px solid #EF4444;">
                  <strong>Feedback:</strong> &ldquo;${escapeHtml(q.teacherFeedback.trim())}&rdquo;
                </div>`
              : ""
          }
        </li>`
      )
      .join("");

    needsRevisionHtml = `
      <div style="margin-top:20px;padding:16px;background:#FEF2F2;border:1px solid #FECACA;border-left:4px solid #DC2626;border-radius:6px;">
        <h3 style="margin:0 0 10px;font-size:14px;color:#991B1B;text-transform:uppercase;letter-spacing:0.6px;font-weight:700;">
          ⚠️ Needs Revision (${needsRevisionQuests.length})
        </h3>
        <p style="margin:0 0 10px;font-size:13px;color:#7F1D1D;">
          The following quests were reviewed and require updates before approval:
        </p>
        <ul style="margin:0;padding-left:20px;font-size:13px;color:#7F1D1D;">
          ${items}
        </ul>
      </div>
    `;
  }

  let overdueHtml = "";
  if (overdueQuests.length > 0) {
    const items = overdueQuests
      .map((q) => {
        const state = getQuestDeadlineState(q.deadline, q.submissionStatus, now);
        return `
          <li style="margin-bottom:8px;line-height:1.45;">
            <strong style="color:#9A3412;">Task ${q.taskNumber}: ${escapeHtml(q.title)}</strong>
            <span style="display:inline-block;margin-left:6px;font-size:12px;color:#C2410C;font-weight:600;">
              — ${escapeHtml(state.detail)} (Asia/Manila)
            </span>
          </li>`;
      })
      .join("");

    overdueHtml = `
      <div style="margin-top:18px;padding:16px;background:#FFF7ED;border:1px solid #FFEDD5;border-left:4px solid #EA580C;border-radius:6px;">
        <h3 style="margin:0 0 10px;font-size:14px;color:#9A3412;text-transform:uppercase;letter-spacing:0.6px;font-weight:700;">
          ⏰ Overdue Quests (${overdueQuests.length})
        </h3>
        <p style="margin:0 0 10px;font-size:13px;color:#9A3412;">
          These quests have passed their official deadline. Please submit them as soon as possible:
        </p>
        <ul style="margin:0;padding-left:20px;font-size:13px;color:#9A3412;">
          ${items}
        </ul>
      </div>
    `;
  }

  let dueSoonHtml = "";
  if (dueSoonQuests.length > 0) {
    const items = dueSoonQuests
      .map((q) => {
        const state = getQuestDeadlineState(q.deadline, q.submissionStatus, now);
        return `
          <li style="margin-bottom:8px;line-height:1.45;">
            <strong style="color:#854D0E;">Task ${q.taskNumber}: ${escapeHtml(q.title)}</strong>
            <span style="display:inline-block;margin-left:6px;font-size:12px;color:#A16207;">
              — ${escapeHtml(state.detail)} (Asia/Manila)
            </span>
          </li>`;
      })
      .join("");

    dueSoonHtml = `
      <div style="margin-top:18px;padding:16px;background:#FEFCE8;border:1px solid #FEF08A;border-left:4px solid #CA8A04;border-radius:6px;">
        <h3 style="margin:0 0 10px;font-size:14px;color:#854D0E;text-transform:uppercase;letter-spacing:0.6px;font-weight:700;">
          🔔 Due Soon (${dueSoonQuests.length})
        </h3>
        <ul style="margin:0;padding-left:20px;font-size:13px;color:#854D0E;">
          ${items}
        </ul>
      </div>
    `;
  }

  let remainingHtml = "";
  if (remainingUnsubmittedQuests.length > 0) {
    const items = remainingUnsubmittedQuests
      .slice(0, 8)
      .map((q) => {
        const state = getQuestDeadlineState(q.deadline, q.submissionStatus, now);
        const deadlineText = q.deadline
          ? `(Due: ${formatQuestDeadline(q.deadline)} Manila Time)`
          : "(No set deadline)";
        return `<li style="margin-bottom:6px;font-size:13px;color:#5E5246;">Task ${q.taskNumber}: <strong>${escapeHtml(
          q.title
        )}</strong> <span style="font-size:12px;color:#8C7E72;">${deadlineText}</span></li>`;
      })
      .join("");
    const moreNotice =
      remainingUnsubmittedQuests.length > 8
        ? `<div style="font-size:12px;color:#8C7E72;margin-top:4px;">+ ${
            remainingUnsubmittedQuests.length - 8
          } additional remaining quests</div>`
        : "";

    remainingHtml = `
      <div style="margin-top:18px;padding:14px 16px;background:#FAF7F2;border:1px solid #D8CBB8;border-radius:6px;">
        <h3 style="margin:0 0 8px;font-size:13px;color:#2C2520;text-transform:uppercase;letter-spacing:0.6px;font-weight:700;">
          Remaining Tasks (${remainingUnsubmittedQuests.length})
        </h3>
        <ul style="margin:0;padding-left:20px;">
          ${items}
        </ul>
        ${moreNotice}
      </div>
    `;
  }

  const html = `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:24px;background-color:#F4EFE6;font-family:'Segoe UI',Arial,sans-serif;color:#2C2520;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;background:#FAF7F2;border:1px solid #D8CBB8;border-radius:12px;overflow:hidden;box-shadow:0 4px 6px -1px rgba(0,0,0,0.05);">
      <tr>
        <td style="background:#2C2520;color:#FAF7F2;padding:22px 28px;border-bottom:3px solid #C5A880;">
          <div style="font-size:11px;letter-spacing:1.6px;text-transform:uppercase;color:#C5A880;font-weight:600;">
            Asia Pacific College • GE-Rizal (${escapeHtml(params.section.term)})
          </div>
          <h1 style="margin:6px 0 0;font-size:22px;font-family:Georgia,serif;font-weight:bold;color:#FAF7F2;">
            RizLife QuestCard Progress Reminder
          </h1>
          <div style="font-size:13px;color:#D8CBB8;margin-top:4px;">
            Section ${escapeHtml(params.section.code)} &bull; ${escapeHtml(params.section.name)}
          </div>
        </td>
      </tr>
      <tr>
        <td style="padding:28px;">
          <p style="margin:0 0 14px;font-size:16px;">
            Kumusta, <strong>${escapeHtml(studentDisplayName)}</strong>!
          </p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#5E5246;">
            Your instructor, <strong>${escapeHtml(params.teacherName)}</strong>, has sent a progress reminder for your <strong>GE-Rizal QuestCard</strong>. Keep up your momentum to successfully complete all required course quests.
          </p>

          ${customNoteHtml}

          <!-- Overall Progress Card -->
          <div style="background:#FFFFFF;border:1px solid #D8CBB8;border-radius:8px;padding:18px 20px;margin:20px 0;">
            <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:6px;">
              <span style="font-size:13px;text-transform:uppercase;letter-spacing:0.8px;font-weight:700;color:#6B5E53;">
                Overall Completion
              </span>
              <span style="font-size:22px;font-weight:bold;color:#15803D;font-family:Georgia,serif;">
                ${completionPercentage}%
              </span>
            </div>

            <div style="font-size:13px;color:#5E5246;margin-bottom:10px;">
              <strong>${completedCount}</strong> of <strong>${totalQuests}</strong> quests stamped and completed.
            </div>

            <!-- Email-safe progress bar -->
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#E5E7EB;border-radius:8px;height:14px;overflow:hidden;border-collapse:collapse;">
              <tr>
                <td style="background:#15803D;width:${completionPercentage}%;height:14px;border-radius:8px 0 0 8px;"></td>
                ${
                  completionPercentage < 100
                    ? `<td style="width:${100 - completionPercentage}%;height:14px;"></td>`
                    : ""
                }
              </tr>
            </table>

            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px;border-top:1px solid #F3F4F6;padding-top:10px;font-size:12px;color:#5E5246;">
              <tr>
                <td style="padding:4px 0;">✅ Stamped: <strong style="color:#15803D;">${completedCount}</strong></td>
                <td style="padding:4px 0;">⏳ Pending Review: <strong style="color:#D97706;">${pendingReviewQuests.length}</strong></td>
                <td style="padding:4px 0;">⚠️ Needs Revision: <strong style="color:#DC2626;">${needsRevisionQuests.length}</strong></td>
                <td style="padding:4px 0;">⏰ Overdue: <strong style="color:#EA580C;">${overdueQuests.length}</strong></td>
              </tr>
            </table>
          </div>

          ${needsRevisionHtml}
          ${overdueHtml}
          ${dueSoonHtml}
          ${remainingHtml}

          <!-- Call to Action -->
          <div style="text-align:center;margin:32px 0 16px;">
            <a href="${escapeHtml(studentPortalActionUrl)}" style="display:inline-block;background:#15803D;color:#FFFFFF;text-decoration:none;font-weight:700;padding:14px 28px;border-radius:8px;font-size:15px;box-shadow:0 2px 4px rgba(0,0,0,0.1);">
              Open Your QuestCard &amp; Continue Progress &rarr;
            </a>
          </div>

          <p style="margin:20px 0 0;font-size:12px;color:#8C7E72;text-align:center;line-height:1.5;">
            All dates and times are shown in <strong>Asia/Manila (UTC+8)</strong>.<br />
            If you have questions, please contact your instructor via Teams or APC email.
          </p>
        </td>
      </tr>
      <tr>
        <td style="background:#EFE6D2;color:#6B5E53;padding:14px 28px;text-align:center;font-size:11px;border-top:1px solid #D8CBB8;">
          Asia Pacific College &bull; RizLife QuestCard Learning Portal &bull; Generated automatically upon instructor request
        </td>
      </tr>
    </table>
  </body>
</html>`;

  // Build Plain-Text Fallback
  const textLines: string[] = [
    `RIZLIFE QUESTCARD PROGRESS REMINDER`,
    `Asia Pacific College • GE-Rizal (${params.section.term})`,
    `Section: ${params.section.code} - ${params.section.name}`,
    `------------------------------------------------------------`,
    ``,
    `Kumusta, ${studentDisplayName}!`,
    ``,
    `Your instructor, ${params.teacherName}, has sent a progress reminder for your GE-Rizal QuestCard.`,
    ``,
  ];

  if (params.customNote?.trim()) {
    textLines.push(
      `NOTE FROM INSTRUCTOR:`,
      `"${params.customNote.trim()}"`,
      ``
    );
  }

  textLines.push(
    `OVERALL PROGRESS:`,
    `- Completion: ${completionPercentage}% (${completedCount} of ${totalQuests} quests completed)`,
    `- Status: Stamped: ${completedCount} | Pending Review: ${pendingReviewQuests.length} | Needs Revision: ${needsRevisionQuests.length} | Overdue: ${overdueQuests.length}`,
    ``
  );

  if (needsRevisionQuests.length > 0) {
    textLines.push(`NEEDS REVISION (${needsRevisionQuests.length}):`);
    for (const q of needsRevisionQuests) {
      textLines.push(
        `* Task ${q.taskNumber}: ${q.title}${
          q.deadline ? ` (Due: ${formatQuestDeadline(q.deadline)} Manila Time)` : ""
        }`
      );
      if (q.teacherFeedback?.trim()) {
        textLines.push(`  Feedback: "${q.teacherFeedback.trim()}"`);
      }
    }
    textLines.push(``);
  }

  if (overdueQuests.length > 0) {
    textLines.push(`OVERDUE QUESTS (${overdueQuests.length}):`);
    for (const q of overdueQuests) {
      const state = getQuestDeadlineState(q.deadline, q.submissionStatus, now);
      textLines.push(`* Task ${q.taskNumber}: ${q.title} - ${state.detail} (Asia/Manila)`);
    }
    textLines.push(``);
  }

  if (dueSoonQuests.length > 0) {
    textLines.push(`DUE SOON (${dueSoonQuests.length}):`);
    for (const q of dueSoonQuests) {
      const state = getQuestDeadlineState(q.deadline, q.submissionStatus, now);
      textLines.push(`* Task ${q.taskNumber}: ${q.title} - ${state.detail} (Asia/Manila)`);
    }
    textLines.push(``);
  }

  if (remainingUnsubmittedQuests.length > 0) {
    textLines.push(`REMAINING TASKS (${remainingUnsubmittedQuests.length}):`);
    for (const q of remainingUnsubmittedQuests.slice(0, 8)) {
      const deadlineText = q.deadline
        ? `Due: ${formatQuestDeadline(q.deadline)} Manila Time`
        : "No set deadline";
      textLines.push(`* Task ${q.taskNumber}: ${q.title} (${deadlineText})`);
    }
    if (remainingUnsubmittedQuests.length > 8) {
      textLines.push(`  + ${remainingUnsubmittedQuests.length - 8} more remaining quests`);
    }
    textLines.push(``);
  }

  textLines.push(
    `Access your QuestCard here: ${studentPortalActionUrl}`,
    ``,
    `All deadlines are evaluated in Asia/Manila (UTC+8).`,
    `Asia Pacific College • RizLife QuestCard`
  );

  const textContent = textLines.join("\n");

  const payload = {
    sender: {
      name: senderName,
      email: senderEmail,
    },
    to: [
      {
        email: recipientEmail,
        name: studentDisplayName,
      },
    ],
    subject,
    htmlContent: html,
    textContent,
  };

  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { messageId?: string };
      return {
        ok: true,
        messageId: data.messageId || null,
        recipientEmail,
        completionPercentage,
      };
    }

    let errorDetail = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { message?: string; code?: string };
      if (errJson?.message) {
        errorDetail = errJson.message;
      } else if (errJson?.code) {
        errorDetail = `${errJson.code}: ${errJson.message || "Brevo request failed"}`;
      }
    } catch {
      // non-json response body
    }

    return {
      ok: false,
      statusCode: res.status >= 500 ? 502 : 422,
      error: `Brevo email dispatch failed: ${errorDetail}`,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error: `Network error connecting to Brevo: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}

export interface SendTemporaryPasswordEmailParams {
  student: StudentReminderRecipient;
  section: StudentReminderSection;
  teacherName: string;
  temporaryPassword: string;
  expiresAtIso: string;
  studentPortalUrl?: string;
}

export interface SendTemporaryPasswordEmailResult {
  ok: boolean;
  messageId?: string | null;
  recipientEmail?: string;
  statusCode?: number;
  error?: string;
}

/**
 * Dispatches an individual temporary password onboarding email to a student
 * via Brevo's transactional email API (POST https://api.brevo.com/v3/smtp/email).
 * Greets the student by First Name with their APC email, temporary password,
 * expiration date, and direct student portal login link.
 */
export async function sendTemporaryPasswordEmail(
  params: SendTemporaryPasswordEmailParams
): Promise<SendTemporaryPasswordEmailResult> {
  const apiKey = loadEnvValue("BREVO_API_KEY");
  if (!apiKey) {
    return {
      ok: false,
      statusCode: 422,
      error:
        "Brevo API key is not configured. Please set BREVO_API_KEY in the environment.",
    };
  }

  const recipientEmail = params.student.email.trim();
  if (!recipientEmail || !recipientEmail.includes("@")) {
    return {
      ok: false,
      statusCode: 400,
      error: `Invalid recipient email address: "${params.student.email}".`,
    };
  }

  const firstName = params.student.firstName.trim();
  if (!firstName) {
    return {
      ok: false,
      statusCode: 400,
      error: "Student First Name is missing.",
    };
  }

  const senderEmail =
    loadEnvValue("BREVO_SENDER_EMAIL") ||
    process.env.BREVO_SENDER_EMAIL?.trim() ||
    "noreply@rizlife.apc.edu.ph";

  if (!senderEmail || senderEmail === "noreply@rizlife.apc.edu.ph") {
    return {
      ok: false,
      statusCode: 422,
      error:
        "BREVO_SENDER_EMAIL is not set in your .env or the server has not reloaded it. Please restart the server so it loads your verified sender.",
    };
  }

  const senderName = loadEnvValue("BREVO_SENDER_NAME") || "RizLife Portal";
  const studentDisplayName = formatStudentDisplayName(params.student);

  const basePortalUrl = (
    params.studentPortalUrl ||
    loadEnvValue("STUDENT_PORTAL_URL") ||
    "http://localhost:3001"
  ).replace(/\/$/, "");
  const loginUrl = `${basePortalUrl}/login`;

  const expiresDate = new Date(params.expiresAtIso);
  const formattedExpiry = Number.isNaN(expiresDate.getTime())
    ? params.expiresAtIso
    : new Intl.DateTimeFormat("en-PH", {
        timeZone: QUEST_DEADLINE_TIME_ZONE,
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(expiresDate);

  const subject = `[RizLife ${params.section.code}] Your Temporary Login Password`;

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background:#F4EBDA;font-family:Georgia,'Times New Roman',serif;color:#16192C;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;border:2px solid #16192C;background:#FAF6EC;">
      <tr>
        <td style="background:#16192C;padding:22px 26px;border-bottom:3px solid #C59B42;">
          <div style="font-family:monospace;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#D4AB50;font-weight:bold;">
            Asia Pacific College &bull; ${escapeHtml(params.section.code)}
          </div>
          <h1 style="margin:6px 0 0 0;font-size:22px;color:#FAF6EC;font-weight:700;">
            RizLife QuestCard Account Credentials
          </h1>
        </td>
      </tr>
      <tr>
        <td style="padding:26px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:14px;line-height:1.6;color:#2E2A26;">
          <p style="margin:0 0 14px 0;">Hi <strong>${escapeHtml(firstName)}</strong>,</p>
          <p style="margin:0 0 18px 0;">
            Your instructor (<strong>${escapeHtml(params.teacherName)}</strong>) has issued your temporary login credentials for <strong>RizLife QuestCard</strong> (${escapeHtml(params.section.code)} &mdash; ${escapeHtml(params.section.term)}).
          </p>

          <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:0 0 18px 0;border:1px solid #C6B393;border-left:4px solid #16192C;background:#FFFBF3;">
            <tr>
              <td style="padding:16px 18px;">
                <div style="font-family:monospace;font-size:10px;font-weight:bold;letter-spacing:1.4px;text-transform:uppercase;color:#5E5246;">
                  APC Email Address
                </div>
                <div style="margin:2px 0 12px 0;font-family:monospace;font-size:14px;font-weight:700;color:#16192C;">
                  ${escapeHtml(recipientEmail)}
                </div>
                <div style="font-family:monospace;font-size:10px;font-weight:bold;letter-spacing:1.4px;text-transform:uppercase;color:#5E5246;">
                  Temporary Password
                </div>
                <div style="margin:4px 0 0 0;display:inline-block;padding:8px 14px;border:1px solid #16192C;background:#16192C;color:#FAF6EC;font-family:monospace;font-size:16px;font-weight:700;letter-spacing:1.5px;">
                  ${escapeHtml(params.temporaryPassword)}
                </div>
              </td>
            </tr>
          </table>

          <p style="margin:0 0 18px 0;font-size:13px;color:#5E5246;">
            You will be asked to choose a personal password as soon as you sign in. This temporary password expires on <strong>${escapeHtml(formattedExpiry)} (Asia/Manila)</strong>.
          </p>

          <p style="margin:0 0 22px 0;">
            <a href="${escapeHtml(loginUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;background:#0E8F47;color:#FAF6EC;text-decoration:none;font-weight:700;font-size:14px;border:1px solid #09592C;">
              Sign In to RizLife QuestCard &rarr;
            </a>
          </p>

          <p style="margin:0;font-size:12px;color:#7A6B5D;border-top:1px solid #E5DAC6;padding-top:14px;">
            If the button does not open, copy and paste this link into your browser:<br />
            <span style="font-family:monospace;color:#16192C;">${escapeHtml(loginUrl)}</span>
          </p>
        </td>
      </tr>
      <tr>
        <td style="background:#EFE6D2;padding:12px 26px;border-top:1px solid #C6B393;font-family:monospace;font-size:11px;color:#5E5246;">
          Asia Pacific College &bull; Life and Works of Jose Rizal (RIZLIFE)
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const textContent = [
    `Hi ${firstName},`,
    ``,
    `Your instructor (${params.teacherName}) has issued your temporary login credentials for RizLife QuestCard (${params.section.code} - ${params.section.term}).`,
    ``,
    `APC Email: ${recipientEmail}`,
    `Temporary Password: ${params.temporaryPassword}`,
    `Expires: ${formattedExpiry} (Asia/Manila)`,
    ``,
    `Sign in here: ${loginUrl}`,
    `You will be asked to set your own personal password right after signing in.`,
    ``,
    `Asia Pacific College • RizLife QuestCard`,
  ].join("\n");

  const payload = {
    sender: { name: senderName, email: senderEmail },
    to: [{ email: recipientEmail, name: studentDisplayName }],
    subject,
    htmlContent: html,
    textContent,
  };

  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as { messageId?: string };
      return {
        ok: true,
        messageId: data.messageId || null,
        recipientEmail,
      };
    }

    let errorDetail = `HTTP ${res.status}`;
    try {
      const errJson = (await res.json()) as { message?: string; code?: string };
      if (errJson?.message) {
        errorDetail = errJson.message;
      } else if (errJson?.code) {
        errorDetail = `${errJson.code}: ${errJson.message || "Brevo request failed"}`;
      }
    } catch {
      // non-json response body
    }

    return {
      ok: false,
      statusCode: res.status >= 500 ? 502 : 422,
      error: `Brevo email dispatch failed: ${errorDetail}`,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 502,
      error: `Network error connecting to Brevo: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}
