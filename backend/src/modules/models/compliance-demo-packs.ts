import { withUserContext } from "../../db/index.js";
import { workspaceObligations } from "../../db/schema.js";
import { createWorkspaceForUser } from "../workspaces/service.js";
import { createModelForWorkspace, createModelVersion, createDocumentDraft, attachClaimEvidence, uploadEvidenceFile, updateAnnexXIObligation, createReviewTask, addReviewComment, configureReviewSignoffs } from "./service.js";
import { localDevAuthEnabled } from "../../auth/local-dev.js";
import { validateEvidenceFile, validateEvidenceStorageEnvironment } from "./evidence-storage.js";
import { createWorkspaceInvitation, acceptWorkspaceInvitation } from "../workspaces/invitations.js";

export const COMPLIANCE_DEMO_PACKS = [
  { id: "gpai-annex-xi", title: "GPAI Model Dossier (Art. 53(1)(a) & Annex XI §1)", documentType: "annex_xi" as const, description: "Architecture, modalities, training provenance, compute, and energy, with one open bias-method gap." },
  { id: "annex-xii-downstream", title: "Downstream Deployer Disclosure (Art. 53(1)(b) & Annex XII)", documentType: "annex_xii" as const, description: "Integration specifications, capability boundaries, formats, and IP-safe limitations." },
  { id: "annex-iv-high-risk", title: "High-Risk SaaS Technical File (Art. 11 & Annex IV)", documentType: "annex_iv" as const, description: "Human oversight, accuracy evaluation, risk controls, and post-market monitoring." },
];

const PACK_CONTENT = {
  "gpai-annex-xi": {
    obligations: [
      ["model_overview", "Annex XI §1(1)", "General model description", "Intended tasks, release, and acceptable use."],
      ["architecture_design", "Annex XI §1(2)(b)", "Architecture and modalities", "Core architecture, parameters, and input/output modalities."],
      ["training_validation_data", "Annex XI §1(2)(c)", "Training data and curation", "Data sources, provenance, and curation choices."],
      ["compute_training", "Annex XI §1(2)(d)", "Training compute", "Compute resources and estimated FLOPs."],
      ["energy_consumption", "Annex XI §1(2)(e)", "Energy consumption", "Training energy estimates and measurement boundary."],
      ["bias_detection_methodology", "Annex XI §1 · demo gap", "Bias detection methodology", "Describe methods and limitations used to detect bias. This intentional demo gap needs evidence and reviewer resolution."],
    ],
    claims: [
      ["arch", "Architecture", "Synthetic model uses a decoder-only transformer with 48 layers and accepts text input."],
      ["data", "Training provenance", "Synthetic training mixture combines licensed material, public-domain sources, and a filtered web crawl."],
      ["compute", "Compute and energy", "Synthetic training run estimates 3.2e24 FLOPs and 1.8 GWh of energy."],
    ],
    evidence: [
      ["architecture.md", "text/plain", "# Architecture\nSynthetic demo fixture.\nThe model uses a decoder-only transformer with 48 layers and accepts text input.\nThis is fictional and must be independently validated."],
      ["training-provenance.md", "text/plain", "# Training provenance\nSynthetic demo fixture.\nTraining mixture combines licensed material, public-domain sources, and a filtered web crawl.\nThe sources are illustrative only."],
      ["compute-energy.txt", "text/plain", "Synthetic demo fixture.\nTraining run estimate: 3.2e24 FLOPs.\nEstimated energy consumption: 1.8 GWh."],
    ],
    gap: true,
  },
  "annex-xii-downstream": {
    obligations: [["model_overview", "Annex XII §1", "System and integration overview", "Describe model capabilities, release, and system interaction."], ["architecture_design", "Annex XII §1", "Integration specifications", "List interfaces, supported formats, and hardware/software assumptions."], ["evaluation_testing", "Annex XII §1", "Capabilities and limitations", "State intended capabilities and known limitations."], ["risk_management", "Art. 53(1)(b) · Annex XII", "IP-safe disclosure limits", "Record non-confidential disclosure boundaries without exposing protected material."]],
    claims: [["integration", "Integration", "Synthetic service accepts UTF-8 text up to 32,000 tokens through a versioned HTTPS API."], ["limits", "Capabilities and boundaries", "The illustrative model produces text summaries and may omit context; human review is required for consequential use."]],
    evidence: [["integration-spec.md", "text/plain", "# Integration\nSynthetic demo fixture.\nIntegration architecture: versioned HTTPS API accepts UTF-8 text up to 32,000 tokens.\nIllustrative configuration only."], ["limitations.md", "text/plain", "# Capabilities and limitations\nSynthetic demo fixture.\nModel capabilities and limitations: produces text summaries and may omit context; human review is required for consequential use."]], gap: false,
  },
  "annex-iv-high-risk": {
    obligations: [["model_overview", "Annex IV §1", "System purpose and design", "Describe intended purpose, design choices, and system components."], ["risk_management", "Annex IV §2", "Human oversight controls", "Explain human oversight measures and operator interfaces."], ["evaluation_testing", "Annex IV §3", "Accuracy and evaluation", "Record evaluation metrics, datasets, and limitations."], ["cybersecurity", "Art. 11 · Annex IV", "Post-market monitoring plan", "Describe monitoring signals, incident handling, and review cadence."]],
    claims: [["oversight", "Human oversight", "Operators can inspect source references and escalate low-confidence outputs for review."], ["evaluation", "Accuracy evaluation", "Synthetic evaluation set achieved 0.91 macro-F1 across the stated test split."], ["monitoring", "Post-market monitoring", "Monthly drift review and incident triage are planned for the fictional service."]],
    evidence: [["oversight.md", "text/plain", "# Human oversight\nSynthetic demo fixture.\nRisk controls: human oversight lets operators inspect source references and escalate low-confidence outputs for review."], ["evaluation.csv", "text/csv", "evaluation_metric,value\nmacro_f1,0.91\ntest_split,synthetic holdout"], ["monitoring.md", "text/plain", "# Post-market monitoring\nSynthetic demo fixture.\nCybersecurity incident monitoring and monthly drift review are planned."]], gap: false,
  },
};

export async function createComplianceDemoPack(userSubject: string, packId: string, workspaceName?: string) {
  if (!localDevAuthEnabled()) throw new Error("demo_pack_local_auth_required");
  if (validateEvidenceStorageEnvironment(process.env).driver !== "local") throw new Error("demo_pack_local_storage_required");
  const pack = COMPLIANCE_DEMO_PACKS.find((item) => item.id === packId);
  const content = PACK_CONTENT[packId as keyof typeof PACK_CONTENT];
  if (!pack || !content) throw new Error("demo_pack_not_found");
  for (const [fileName, mimeType, fileText] of content.evidence) validateEvidenceFile(fileName!, mimeType!, Buffer.from(fileText!));
  const workspace = await createWorkspaceForUser(userSubject, (workspaceName?.trim() || pack.title).slice(0, 160));
  for (const [subject, role] of [["local-dev-editor", "editor"], ["local-dev-reviewer", "reviewer"], ["local-dev-counsel", "reviewer"]] as const) {
    const email = `${subject}@jurisai.invalid`;
    const invitation = await createWorkspaceInvitation(userSubject, workspace.id, email, role);
    await acceptWorkspaceInvitation(subject, email, invitation.token);
  }
  const model = await createModelForWorkspace(userSubject, workspace.id, { name: pack.title, providerName: "JurisAI synthetic demo" });
  const version = await createModelVersion(userSubject, workspace.id, model.id, { versionLabel: "demo-1.0", templatePackId: pack.id });
  const obligations = await withUserContext(userSubject, (tx) => tx.insert(workspaceObligations).values(content.obligations.map(([key, section, title, description]) => ({ organizationId: workspace.id, modelId: model.id, modelVersionId: version.id, obligationKey: key!, sectionLabel: section!, title: title!, description: description!, updatedBySubject: userSubject }))).returning({ id: workspaceObligations.id, key: workspaceObligations.obligationKey }));
  const claims = content.claims.map(([claimId, section, claimText]) => ({ id: claimId!, section: section!, text: claimText!, origin: "draft_candidate" }));
  const document = await createDocumentDraft(userSubject, workspace.id, model.id, version.id, { documentType: pack.documentType, content: { markdown: `# ${pack.title}\n\nSynthetic, editable demo template.\n\n${claims.map((claim) => `## ${claim.section}\n${claim.text}`).join("\n\n")}`, evidenceMap: { claims } }, generationMetadata: { templatePackId: pack.id, synthetic: true } });
  for (let index = 0; index < content.claims.length; index += 1) {
    const [claimId, section, claimText] = content.claims[index]!;
    const preferredKey = ({ "gpai-annex-xi": ["architecture_design", "training_validation_data", "compute_training"], "annex-xii-downstream": ["architecture_design", "model_overview"], "annex-iv-high-risk": ["risk_management", "evaluation_testing", "cybersecurity"] } as const)[pack.id as keyof typeof PACK_CONTENT]?.[index];
    const obligation = (preferredKey ? obligations.find((item) => item.key === preferredKey) : undefined) ?? obligations[Math.min(index, obligations.length - 1)]!;
    await updateAnnexXIObligation(userSubject, workspace.id, model.id, version.id, obligation.key, { documentId: document.id, claimIds: [claimId!] });
    const evidence = await attachClaimEvidence(userSubject, workspace.id, model.id, version.id, document.id, { claimId: claimId!, sourceName: `${section}.md`, sourceLocation: "Synthetic demo artifact" });
    const [artifact] = content.evidence[index] ?? content.evidence[content.evidence.length - 1]!;
    const mime = content.evidence[index]?.[1] ?? "text/plain";
    const bytes = Buffer.from(content.evidence[index]?.[2] ?? content.evidence[content.evidence.length - 1]![2]!);
    await uploadEvidenceFile(userSubject, workspace.id, model.id, version.id, evidence.evidenceId, { fileName: artifact!, mimeType: mime!, bytes });
    void section; void claimText;
  }
  if (content.gap) {
    const gap = obligations.find((item) => item.key === "bias_detection_methodology")!;
    await addReviewComment(userSubject, workspace.id, model.id, version.id, document.id, { targetType: "obligation", targetId: gap.id, body: "Demo gap: add the bias-detection methods, evaluation coverage, and limitations. Attach a source and have a reviewer resolve this thread.", blocking: true });
    await createReviewTask(userSubject, workspace.id, model.id, version.id, document.id, { targetType: "obligation", targetId: gap.id, assigneeSubject: userSubject });
  }
  await configureReviewSignoffs(userSubject, workspace.id, model.id, version.id, [{ roleKey: "technical", requiredCount: 1 }, { roleKey: "legal", requiredCount: 1 }]);
  return { ...workspace, packId: pack.id, modelId: model.id, modelVersionId: version.id, documentId: document.id };
}
