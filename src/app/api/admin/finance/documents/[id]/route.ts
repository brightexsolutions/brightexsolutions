import { NextRequest, NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { forbidUnlessRole } from "@/lib/role-guard";

const BUCKET = "finance-docs";


export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const limited = await rateLimit(request, "admin");
  if (limited) return limited;

  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorised" }, { status: 401 });
  const blocked = forbidUnlessRole(user, ["finance"]); if (blocked) return blocked;

  const supabase = createAdminClient();
  const { id } = await params;

  const { data: doc } = await supabase
    .from("finance_documents")
    .select("id, storage_path")
    .eq("id", id)
    .maybeSingle();

  if (!doc) return NextResponse.json({ error: "Document not found" }, { status: 404 });

  await supabase.storage.from(BUCKET).remove([doc.storage_path]);
  await supabase.from("finance_documents").delete().eq("id", id);

  return NextResponse.json({ success: true });
}
