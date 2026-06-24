import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createUserClient } from "@/lib/supabase";

/**
 * GET /api/notes
 * Returns the notes the caller is allowed to see.
 *
 * Mirrors the documents route: it uses the caller's session (anon key + their
 * JWT), so the `notes` RLS policy decides what comes back. No tenant filtering
 * happens in application code — the database is the source of truth.
 */
export async function GET(req: NextRequest) {
  const supabase = createUserClient(req);

  const { data, error } = await supabase
    .from("notes")
    .select("id, group_id, author_id, body, created_at, updated_at")
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ notes: data });
}

const createNoteSchema = z.object({
  group_id: z.string().uuid(),
  body: z.string().trim().min(1, "body is required").max(10_000),
});

/**
 * POST /api/notes
 * Creates a note. Input is validated with zod; bad input returns 400.
 *
 * author_id is NOT taken from the body — the column defaults to auth.uid() and
 * the RLS policy enforces author_id = auth.uid() AND membership of group_id, so
 * a caller can only create notes in their own groups, as themselves. An RLS
 * rejection surfaces here as a 403.
 */
export async function POST(req: NextRequest) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createNoteSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const supabase = createUserClient(req);

  const { data, error } = await supabase
    .from("notes")
    .insert({ group_id: parsed.data.group_id, body: parsed.data.body })
    .select("id, group_id, author_id, body, created_at, updated_at")
    .single();

  if (error) {
    // 42501 = insufficient_privilege: RLS blocked the insert (not a member).
    const status = error.code === "42501" ? 403 : 400;
    return NextResponse.json({ error: error.message }, { status });
  }

  return NextResponse.json({ note: data }, { status: 201 });
}
