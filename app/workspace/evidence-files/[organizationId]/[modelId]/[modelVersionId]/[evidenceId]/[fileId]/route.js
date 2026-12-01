import { auth } from "@/auth";
import { backendFetch } from "@/lib/backend/api";

export const dynamic = "force-dynamic";

export async function GET(_request, { params }) {
  const session = await auth();
  if (!session?.user) return new Response("Unauthorized", { status: 401 });
  const { organizationId, modelId, modelVersionId, evidenceId, fileId } = await params;
  const path = `/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/evidence/${evidenceId}/files/${fileId}`;
  let upstream;
  try {
    upstream = await backendFetch(path);
  } catch {
    return new Response("Sign-in expired", { status: 401 });
  }
  const headers = new Headers({
    "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
  });
  if (upstream.ok) {
    const length = upstream.headers.get("content-length");
    if (length) headers.set("content-length", length);
    const disposition = upstream.headers.get("content-disposition");
    if (disposition) headers.set("content-disposition", disposition);
  }
  return new Response(upstream.body, { status: upstream.status, headers });
}
