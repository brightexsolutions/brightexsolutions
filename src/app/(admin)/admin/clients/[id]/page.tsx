import type { Metadata } from "next";
import { ClientRecord } from "./client-record";

export const metadata: Metadata = { title: "Client record" };

export default async function ClientRecordPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClientRecord clientId={id} />;
}
