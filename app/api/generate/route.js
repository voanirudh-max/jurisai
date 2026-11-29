import { NextResponse } from "next/server";
import { auth, isCognitoConfigured } from "../../../auth.js";
import { backendRequest } from "../../../lib/backend/api.js";
import { extractDraftCandidates } from "../../../lib/extractDraftCandidates.js";
import {
  ANNEX_XI_PROMPT_VERSION,
  ANTHROPIC_MODEL_ID,
  GenerateAnnexXiError,
  generateAnnexXiDocument,
} from "../../../lib/generateAnnexXiDocument.js";

export const maxDuration = 300;

const MAX_BODY_BYTES = 96 * 1024;
const MAX_GENERATED_DOCUMENT_BYTES = 256 * 1024;
const MAX_TEXT_LENGTH = 12_000;
const MAX_LIST_LENGTH = 24;

const STRING_FIELDS = [
  "modelName", "providerName", "versionNumber", "releaseDate", "modelArchitecture",
  "numberOfParameters", "preTrainingDescription", "fineTuningDescription",
  "alignmentTechniques", "totalFlopsEstimate", "dataSources", "dataCollectionMethod",
  "filteringPreprocessing", "humanVsSyntheticRatio", "benchmarksUsed",
  "evaluationResultsSummary", "knownLimitations",
];
const IDENTITY_FIELDS = [
  "legalName", "tradeName", "legalForm", "registeredAddress", "countryOfEstablishment",
  "contactEmail", "companyRegistrationNumber", "vatNumber", "complianceContactName",
  "complianceContactRole", "complianceContactEmail",
];
const ENERGY_FIELDS = [
  "totalTrainingEnergyKwh", "trainingComputeValue", "trainingComputeUnit",
  "trainingInfrastructureLocations", "estimatedCo2eTonnes", "energyMethodology",
  "inferenceEnergyPerQuery",
];
const RED_TEAM_FIELDS = [
  "approach", "customAdversarialCategories", "teamComposition", "methodologySummary",
  "findingsAndMitigations", "residualRisks", "exerciseDates",
];
const USE_CASE_FIELDS = ["customDescription"];
const HIGH_RISK_FIELDS = ["notHighRiskJustification"];
const PRIVATE_RESPONSE_HEADERS = { "Cache-Control": "no-store" };

function json(data, status) {
  return NextResponse.json(data, { status, headers: PRIVATE_RESPONSE_HEADERS });
}

function generationConfigured() {
  return isCognitoConfigured() && process.env.GENERATION_ENABLED === "true";
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasOnlyKeys(value, keys) {
  return isPlainObject(value) && Object.keys(value).every((key) => keys.includes(key));
}

function validStrings(value, fields) {
  return fields.every((key) =>
    value[key] === undefined ||
    (typeof value[key] === "string" && value[key].length <= MAX_TEXT_LENGTH),
  );
}

function validStringList(value, allowedValues) {
  return Array.isArray(value) && value.length <= MAX_LIST_LENGTH &&
    value.every((item) => typeof item === "string" && item.length <= 160 && allowedValues.includes(item));
}

function validForm(body) {
  const allowedTopLevel = [
    ...STRING_FIELDS, "modalities", "providerLegalIdentity", "energyDisclosures", "redTeaming",
    "intendedUseCases", "prohibitedUseCases", "highRiskClassification",
  ];
  if (!hasOnlyKeys(body, allowedTopLevel) || !validStrings(body, STRING_FIELDS)) return false;

  const identity = body.providerLegalIdentity;
  const energy = body.energyDisclosures;
  const redTeam = body.redTeaming;
  const intended = body.intendedUseCases;
  const prohibited = body.prohibitedUseCases;
  const highRisk = body.highRiskClassification;
  const modalities = body.modalities;

  if (!hasOnlyKeys(identity, [...IDENTITY_FIELDS, "authorisedRepresentative"]) || !validStrings(identity, IDENTITY_FIELDS)) return false;
  if (!hasOnlyKeys(identity.authorisedRepresentative, ["name", "address", "contactEmail"]) ||
      !validStrings(identity.authorisedRepresentative, ["name", "address", "contactEmail"])) return false;
  if (!hasOnlyKeys(energy, ENERGY_FIELDS) || !validStrings(energy, ENERGY_FIELDS)) return false;
  if (!hasOnlyKeys(redTeam, [...RED_TEAM_FIELDS, "adversarialCategories"]) || !validStrings(redTeam, RED_TEAM_FIELDS) ||
      !validStringList(redTeam.adversarialCategories, ["Bias", "Jailbreak", "Prompt injection", "Harmful content", "Factuality", "CBRN", "Cybersecurity", "Persuasion"])) return false;

  const useCaseCategories = [
    "Text generation", "Code generation", "Conversational AI", "Question answering", "Summarization",
    "Translation", "Classification", "Information retrieval", "Content moderation", "Creative writing",
    "Embedding generation", "Domain-specific applications", "Subliminal manipulation",
    "Exploitation of vulnerabilities", "Social scoring by public authorities", "Real-time remote biometric ID",
    "Predictive policing", "Emotion recognition in workplace/education",
    "Biometric categorisation inferring protected characteristics", "Untargeted facial scraping",
    "Medical diagnosis without clinical oversight", "Legal advice without legal supervision",
    "Autonomous weapons", "CSAM/non-consensual imagery",
  ];
  for (const group of [intended, prohibited]) {
    if (!hasOnlyKeys(group, [...USE_CASE_FIELDS, "selectedCategories"]) || !validStrings(group, USE_CASE_FIELDS) ||
        !validStringList(group.selectedCategories, useCaseCategories)) return false;
  }

  if (!hasOnlyKeys(highRisk, [...HIGH_RISK_FIELDS, "isHighRisk", "applicableCategories", "justifications"]) ||
      !validStrings(highRisk, HIGH_RISK_FIELDS) ||
      ![null, true, false].includes(highRisk.isHighRisk) ||
      !validStringList(highRisk.applicableCategories, ["Biometric ID", "Critical infrastructure", "Education/vocational training", "Employment/workers management", "Essential services access", "Law enforcement", "Migration/asylum/border", "Justice/democratic processes"])) return false;
  if (!hasOnlyKeys(modalities, ["text", "image", "audio", "video", "code"]) ||
      Object.values(modalities).some((value) => typeof value !== "boolean")) return false;
  if (!isPlainObject(highRisk.justifications) || Object.keys(highRisk.justifications).length > 8 ||
      Object.entries(highRisk.justifications).some(([key, value]) =>
        !highRisk.applicableCategories.includes(key) || typeof value !== "string" || value.length > MAX_TEXT_LENGTH,
      )) return false;

  return ["internal", "external", "both", "none"].includes(redTeam.approach) &&
    ["GPU-hours", "FLOPs"].includes(energy.trainingComputeUnit);
}

function validGenerationRequest(body) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  return hasOnlyKeys(body, ["context", "form"]) &&
    hasOnlyKeys(body.context, ["organizationId", "modelId", "modelVersionId"]) &&
    [body.context.organizationId, body.context.modelId, body.context.modelVersionId].every(
      (value) => typeof value === "string" && uuid.test(value),
    ) &&
    validForm(body.form);
}

function collectGenerationIntake(form) {
  const answers = [];
  const add = (field, value) => {
    if (answers.length >= 100) return;
    const bytes = Buffer.byteLength(JSON.stringify(answers), "utf8");
    if (bytes >= 120 * 1024) return;
    answers.push({ field: field.slice(0, 160), value: String(value).slice(0, 12_000) });
  };
  const visit = (value, field) => {
    if (answers.length >= 100 || !field) return;
    if (typeof value === "string") {
      if (value.trim()) add(field, value);
      return;
    }
    if (typeof value === "boolean") {
      add(field, String(value));
      return;
    }
    if (Array.isArray(value)) {
      if (value.length) add(field, JSON.stringify(value));
      return;
    }
    if (isPlainObject(value)) {
      for (const [key, child] of Object.entries(value)) visit(child, field ? `${field}.${key}` : key);
    }
  };
  visit(form, "form");
  return answers;
}

export async function GET() {
  if (!generationConfigured()) {
    return json({ available: false, contexts: [], reason: "not_configured" }, 200);
  }
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return json({ available: false, contexts: [], reason: "sign_in_required" }, 200);
    }
    const contexts = await backendRequest("/v1/generation-contexts");
    return json({
      available: contexts.length > 0,
      contexts,
      reason: contexts.length > 0 ? null : "no_editable_model_version",
    }, 200);
  } catch {
    return json({ available: false, contexts: [], reason: "authorization_service_unavailable" }, 200);
  }
}

export async function POST(request) {
  if (!generationConfigured()) {
    return json(
      { error: "Draft generation is disabled until sign-in, organization authorization, and data handling controls are ready." },
      503,
    );
  }

  let session;
  try {
    session = await auth();
  } catch {
    return json({ error: "Unable to verify your sign-in." }, 503);
  }
  if (!session?.user?.id) {
    return json({ error: "Sign in to generate a draft." }, 401);
  }

  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return json({ error: "Content-Type must be application/json." }, 415);
  }

  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) {
    return json({ error: "Request is too large." }, 413);
  }

  let body;
  try {
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > MAX_BODY_BYTES) {
      return json({ error: "Request is too large." }, 413);
    }
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }

  if (!validGenerationRequest(body)) {
    return json({ error: "Request fields are invalid or exceed allowed limits." }, 400);
  }

  const { organizationId, modelId, modelVersionId } = body.context;
  let authorizedContext;
  try {
    authorizedContext = await backendRequest(
      `/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/generation-access`,
    );
  } catch (error) {
    if (error?.status === 401) {
      return json({ error: "Sign in again before generating a draft." }, 401);
    }
    if (error?.status === 403 || error?.status === 404) {
      return json({ error: "You do not have edit access to this model version." }, 403);
    }
    return json({ error: "Could not verify workspace access. Draft generation was not started." }, 503);
  }

  try {
    const document = await generateAnnexXiDocument({
      ...body.form,
      modelName: authorizedContext.modelName,
      providerName: authorizedContext.providerName || body.form.providerName,
      versionNumber: authorizedContext.versionLabel,
      releaseDate: authorizedContext.releaseDate || body.form.releaseDate,
    });
    if (new TextEncoder().encode(document).byteLength > MAX_GENERATED_DOCUMENT_BYTES) {
      return json({ error: "Generated draft exceeds the storage limit and was not saved." }, 502);
    }
    const evidenceMap = {
      schemaVersion: 1,
      extraction: "markdown_paragraph_candidates",
      claims: extractDraftCandidates(document),
    };
    const content = { markdown: document, evidenceMap };
    while (Buffer.byteLength(JSON.stringify(content), "utf8") > MAX_GENERATED_DOCUMENT_BYTES && evidenceMap.claims.length) {
      evidenceMap.claims.pop();
    }
    if (Buffer.byteLength(JSON.stringify(content), "utf8") > MAX_GENERATED_DOCUMENT_BYTES) {
      return json({ error: "Generated draft exceeds the storage limit and was not saved." }, 502);
    }

    let savedDraft;
    try {
      savedDraft = await backendRequest(
        `/v1/workspaces/${organizationId}/models/${modelId}/versions/${modelVersionId}/documents`,
        {
          method: "POST",
          body: JSON.stringify({
            documentType: "annex_xi",
            content,
            evidenceIntake: collectGenerationIntake(body.form),
            generationMetadata: {
              provider: "anthropic",
              providerModel: ANTHROPIC_MODEL_ID,
              promptVersion: ANNEX_XI_PROMPT_VERSION,
              organizationId,
              modelId,
              modelVersionId,
              generatedAt: new Date().toISOString(),
            },
          }),
        },
      );
    } catch {
      return json({ error: "The draft was generated but could not be saved to the workspace. No draft was returned." }, 503);
    }

    return json({
      document,
      documentId: savedDraft.id,
      documentVersionNumber: savedDraft.versionNumber,
      documentStatus: savedDraft.status,
    }, 200);
  } catch (err) {
    const status = err instanceof GenerateAnnexXiError ? err.status : 500;
    if (!(err instanceof GenerateAnnexXiError)) {
      console.error("[api/generate] Unexpected generation failure");
    }
    return json(
      { error: status === 429 ? "Draft generation is temporarily rate limited. Try again later." : "Draft generation failed. Please try again later." },
      status === 429 ? 429 : 502,
    );
  }
}
