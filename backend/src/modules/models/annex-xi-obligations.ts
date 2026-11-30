import { WorkspaceAccessError } from "./review-policy.js";

export const ANNEX_XI_OBLIGATIONS = [
  {
    key: "model_overview",
    section: "Annex XI Section 1 point 1",
    title: "General model description",
    description: "Intended tasks and integration, acceptable-use policy, release and distribution, architecture and parameters, input/output modalities and formats, and licence.",
  },
  {
    key: "architecture_design",
    section: "Annex XI Section 1 point 2(b)",
    title: "Architecture and design specifications",
    description: "Architecture, design choices and assumptions, training methods, optimisation targets, and relevant parameters.",
  },
  {
    key: "training_validation_data",
    section: "Annex XI Section 1 point 2(c)",
    title: "Training, testing, and validation data",
    description: "Data type and provenance, curation, scope, key characteristics, selection, and measures for unsuitable sources or identifiable bias.",
  },
  {
    key: "evaluation_testing",
    section: "Annex XI Section 2 point 1 · systemic risk",
    title: "Evaluation and testing",
    description: "Evaluation methods and results, capabilities and limitations, testing procedures, and supporting reports.",
  },
  {
    key: "risk_management",
    section: "Annex XI Section 2 point 1 · Article 55(1)(a)",
    title: "Risk and limitation management",
    description: "Documented systemic-risk assessment and mitigation information where applicable; record scope assumptions and open questions.",
  },
  {
    key: "cybersecurity",
    section: "Article 55(1)(d) · systemic risk",
    title: "Cybersecurity measures",
    description: "Cybersecurity measures applied to the model, including protection of model weights and development assets.",
  },
  {
    key: "compute_training",
    section: "Annex XI Section 1 point 2(d)",
    title: "Training computation",
    description: "Computation used to train the model, with the measurement or estimation method and relevant assumptions.",
  },
  {
    key: "energy_consumption",
    section: "Annex XI Section 1 point 2(e)",
    title: "Training energy consumption",
    description: "Energy consumption associated with training, including estimation approach and relevant assumptions.",
  },
] as const;

export type AnnexXIObligationKey = (typeof ANNEX_XI_OBLIGATIONS)[number]["key"];
export type AnnexXIObligationStatus = "missing" | "in_progress" | "ready_for_review" | "approved";
export type AnnexXIBlocker = "claims_missing" | "evidence_missing" | "evidence_unreviewed" | "evidence_conflicting";

const validTransitions: Record<AnnexXIObligationStatus, readonly AnnexXIObligationStatus[]> = {
  missing: ["in_progress"],
  in_progress: ["missing", "ready_for_review"],
  ready_for_review: ["in_progress", "approved"],
  approved: ["in_progress"],
};

export function resolveObligationTransition(input: {
  role: string;
  fromStatus: AnnexXIObligationStatus;
  toStatus: AnnexXIObligationStatus;
}) {
  if (!validTransitions[input.fromStatus]?.includes(input.toStatus)) {
    throw new WorkspaceAccessError(409, "invalid_obligation_transition");
  }
  if (input.role === "owner") return input.toStatus;
  if (input.role === "editor" && input.toStatus !== "approved" && input.fromStatus !== "approved") return input.toStatus;
  if (input.role === "reviewer" && input.fromStatus === "ready_for_review" && input.toStatus === "approved") return input.toStatus;
  if (input.role === "viewer") throw new WorkspaceAccessError(403, "insufficient_role");
  throw new WorkspaceAccessError(403, "obligation_transition_role_required");
}

export function summarizeObligationBlockers(
  claimIds: readonly string[],
  evidence: readonly { claimId: string; reviewStatus: "unreviewed" | "reviewed" | "conflicting" }[],
): AnnexXIBlocker[] {
  const blockers = new Set<AnnexXIBlocker>();
  if (!claimIds.length) blockers.add("claims_missing");
  for (const claimId of claimIds) {
    const linked = evidence.filter((item) => item.claimId === claimId);
    if (!linked.length) blockers.add("evidence_missing");
    if (linked.some((item) => item.reviewStatus === "unreviewed")) blockers.add("evidence_unreviewed");
    if (linked.some((item) => item.reviewStatus === "conflicting")) blockers.add("evidence_conflicting");
  }
  return [...blockers];
}
