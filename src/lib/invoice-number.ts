/**
 * The next invoice number: {PREFIX}-{YEAR}-{SEQUENCE}, sequence restarting
 * each year.
 *
 * Taken from the highest number already issued this year, not from a count of
 * rows. Counting breaks the moment an invoice is deleted: with 001 to 006
 * issued and 003 deleted, a count of live rows says the next is 006, which
 * exists, and invoices.invoice_number is unique, so the insert fails. Deleted
 * invoices are included here on purpose, because a number that has been issued
 * to a client is never reused.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { INVOICE_PREFIX } from "@/lib/constants";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any, any, any>;

export async function nextInvoiceNumber(supabase: Db, offset = 0): Promise<string> {
  const stem = `${INVOICE_PREFIX}-${new Date().getFullYear()}-`;
  const { data } = await supabase.from("invoices").select("invoice_number").like("invoice_number", `${stem}%`);
  const highest = (data ?? []).reduce((max, row) => {
    const n = parseInt(String(row.invoice_number).slice(stem.length), 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `${stem}${String(highest + 1 + offset).padStart(3, "0")}`;
}

/** True when an insert failed because another invoice took the number first. */
export function isInvoiceNumberClash(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "23505" && /invoice_number/.test(error.message ?? "");
}

/**
 * Inserts an invoice, taking the next number and trying again with a fresh one
 * if two invoices are raised at the same moment and collide.
 */
export async function insertNumberedInvoice<T>(
  supabase: Db,
  row: Record<string, unknown>,
  select: string
): Promise<{ data: T | null; error: { code?: string; message: string } | null }> {
  let last: { code?: string; message: string } | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const { data, error } = await supabase
      .from("invoices")
      .insert({ ...row, invoice_number: await nextInvoiceNumber(supabase, attempt) })
      .select(select)
      .single();
    if (!error) return { data: data as T, error: null };
    last = error;
    if (!isInvoiceNumberClash(error)) break;
  }
  return { data: null, error: last };
}
