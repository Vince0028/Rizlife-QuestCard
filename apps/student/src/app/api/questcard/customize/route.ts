import { NextRequest, NextResponse } from "next/server";
import { requirePasswordChanged } from "@rizlife/shared/portal-auth";
import {
  resetStudentQuestCardCustomization,
  saveStudentQuestCardCustomization,
  toWorkspaceError,
} from "@rizlife/shared/workspace-service";
import { getStudentSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  const session = await getStudentSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const passwordGate = requirePasswordChanged(session);
  if (passwordGate) return passwordGate;

  try {
    const rawBody = await req.json().catch(() => ({}));
    const customization = await saveStudentQuestCardCustomization({
      studentUserId: session.userId,
      rawBody,
    });
    return NextResponse.json({ ok: true, customization });
  } catch (err) {
    const e = toWorkspaceError(err);
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getStudentSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const passwordGate = requirePasswordChanged(session);
  if (passwordGate) return passwordGate;

  try {
    const sectionId = req.nextUrl.searchParams.get("sectionId") || "";
    const questCardId = req.nextUrl.searchParams.get("questCardId") || "";
    if (!sectionId || !questCardId) {
      return NextResponse.json(
        { error: "sectionId and questCardId are required." },
        { status: 400 }
      );
    }
    const customization = await resetStudentQuestCardCustomization({
      studentUserId: session.userId,
      sectionId,
      questCardId,
    });
    return NextResponse.json({ ok: true, customization });
  } catch (err) {
    const e = toWorkspaceError(err);
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
}
