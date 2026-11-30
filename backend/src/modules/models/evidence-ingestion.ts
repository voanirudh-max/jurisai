import { inflateSync } from "node:zlib";

export type ExtractedPassage = {
  text: string;
  sourceOffset: number;
  endOffset: number;
  lineNumber: number | null;
  pageNumber: number | null;
  section: string | null;
  obligationKey: string | null;
  confidence: number;
};

const SECTION_HINTS: Array<[string, RegExp]> = [
  ["training_validation_data", /training data|dataset|data source|corpus|provenance|curation|web crawl|public.domain|licensed book/i],
  ["compute_training", /compute|computation|gpu|flop|training hours/i],
  ["energy_consumption", /energy|electricity|power consumption|carbon/i],
  ["evaluation_testing", /evaluation|benchmark|testing|validation|performance|accuracy/i],
  ["risk_management", /risk|mitigation|hazard|misuse|safety/i],
  ["cybersecurity", /security|cyber|weight protection|access control/i],
  ["model_overview", /model|intended task|purpose|capabilit|limitation|license|licence|release/i],
  ["architecture_design", /architect|design|parameter|training method|optimisation|optimization/i],
];

function mappedSection(text: string) {
  return SECTION_HINTS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

function cleanCandidate(text: string) {
  return text.replace(/\s+/g, " ").trim().slice(0, 2000);
}

function fromPlainText(text: string, structured = false): ExtractedPassage[] {
  const result: ExtractedPassage[] = [];
  let currentSection: string | null = null;
  for (const [index, match] of [...text.matchAll(/[^\r\n]+/g)].entries()) {
    const rawLine = match[0];
    const candidate = cleanCandidate(rawLine);
    const start = match.index ?? 0;
    const heading = rawLine.match(/^\s{0,3}#{1,6}\s+(.+)$/);
    if (heading) { currentSection = cleanCandidate(heading[1]!); continue; }
    if (candidate.length < 12) continue;
    result.push({
      text: candidate,
      sourceOffset: start,
      endOffset: Math.min(start + rawLine.length, text.length),
      lineNumber: index + 1,
      pageNumber: null,
      section: currentSection,
      obligationKey: mappedSection(candidate),
      confidence: structured ? 0.95 : 0.8,
    });
    if (result.length >= 1000) break;
  }
  return result;
}

function csvPassages(text: string): ExtractedPassage[] {
  const lines = [...text.matchAll(/[^\r\n]+/g)];
  const headers = lines[0]?.[0].split(",").map((header) => header.trim().replace(/^"|"$/g, "")) ?? [];
  return lines.slice(1, 1001).flatMap((match, rowIndex) => {
    const values = match[0].split(",").map((value) => value.trim().replace(/^"|"$/g, ""));
    const fields = values.map((value, index) => `${headers[index] || `column_${index + 1}`}: ${value}`).filter((value) => !value.endsWith(": "));
    const candidate = cleanCandidate(fields.join("; "));
    if (candidate.length < 12) return [];
    const sourceOffset = match.index ?? 0;
    return [{ text: candidate, sourceOffset, endOffset: sourceOffset + match[0].length, lineNumber: rowIndex + 2, pageNumber: null, section: null, obligationKey: mappedSection(candidate), confidence: 0.95 }];
  });
}

function jsonPassages(text: string): ExtractedPassage[] {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return fromPlainText(text); }
  const rows: Array<{ path: string; value: string; offset: number }> = [];
  const visit = (value: unknown, path: string) => {
    if (rows.length >= 1000) return;
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) visit(child, path ? `${path}.${key}` : key);
    } else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      const serialized = JSON.stringify(value);
      const offset = text.indexOf(serialized);
      const candidate = cleanCandidate(`${path}: ${String(value)}`);
      if (candidate.length >= 12) rows.push({ path, value: candidate, offset: Math.max(offset, 0) });
    }
  };
  visit(parsed, "");
  return rows.map(({ path, value, offset }) => ({
    text: value, sourceOffset: offset, endOffset: offset + value.length,
    lineNumber: text.slice(0, offset).split("\n").length, pageNumber: null,
    section: path || null, obligationKey: mappedSection(`${path} ${value}`), confidence: 0.95,
  }));
}

function pdfText(bytes: Buffer): ExtractedPassage[] {
  const source = bytes.toString("latin1");
  const chunks: string[] = [];
  const streamPattern = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of source.matchAll(streamPattern)) {
    const raw = Buffer.from(match[1]!, "latin1");
    let decoded = raw;
    try { decoded = inflateSync(raw); } catch { /* uncompressed PDF stream */ }
    chunks.push(decoded.toString("latin1"));
  }
  if (!chunks.length) chunks.push(source);
  const pages = chunks.map((chunk) => {
    const pieces: string[] = [];
    for (const match of chunk.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) pieces.push(unescapePdf(match[1]!));
    for (const match of chunk.matchAll(/\[((?:.|\n)*?)\]\s*TJ/g)) {
      for (const text of match[1]!.matchAll(/\(((?:\\.|[^\\)])*)\)/g)) pieces.push(unescapePdf(text[1]!));
    }
    return pieces.join(" ");
  }).filter((page) => page.trim());
  if (!pages.length) return [];
  const passages: ExtractedPassage[] = [];
  let offset = 0;
  pages.forEach((page, pageIndex) => {
    for (const passage of fromPlainText(page.replace(/\s+/g, " "))) {
      passages.push({ ...passage, sourceOffset: passage.sourceOffset + offset, endOffset: passage.endOffset + offset, lineNumber: null, pageNumber: pageIndex + 1, confidence: 0.72 });
    }
    offset += page.length + 1;
  });
  return passages.slice(0, 1000);
}

function unescapePdf(value: string) {
  return value.replace(/\\([nrtbf()\\])/g, (_match, escaped: string) => ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }[escaped] ?? escaped)).replace(/\\([0-7]{1,3})/g, (_match, octal: string) => String.fromCharCode(parseInt(octal, 8)));
}

export function extractEvidencePassages(fileName: string, mimeType: string, bytes: Buffer) {
  const extension = fileName.split(".").at(-1)?.toLowerCase();
  if (extension === "pdf" || mimeType === "application/pdf") return pdfText(bytes);
  const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (extension === "json" || mimeType === "application/json") return jsonPassages(text);
  if (extension === "csv" || mimeType === "text/csv") return csvPassages(text);
  if (["txt", "md"].includes(extension ?? "") || mimeType === "text/plain" || mimeType === "text/markdown") return fromPlainText(text);
  return [];
}

export function buildDraftSections(facts: Array<{ id: string; text: string; obligationKey: string | null; reviewStatus: string }>) {
  const sections = new Map<string, Array<{ id: string; text: string }>>();
  for (const fact of facts) {
    if (fact.reviewStatus !== "accepted" || !fact.obligationKey) continue;
    const bucket = sections.get(fact.obligationKey) ?? [];
    bucket.push({ id: fact.id, text: fact.text });
    sections.set(fact.obligationKey, bucket);
  }
  return [...sections].map(([obligationKey, sources]) => ({
    obligationKey,
    content: sources.map((source) => source.text).join("\n\n"),
    sourceFactIds: sources.map((source) => source.id),
    warning: "Draft assembled only from human-accepted extracted facts; verify context and completeness before use.",
  }));
}

export function compareDraftProvenance(previous: Array<{ obligationKey: string; content: string; sourceFactIds: string[] }>, current: Array<{ obligationKey: string; content: string; sourceFactIds: string[] }>) {
  const prev = new Map(previous.map((item) => [item.obligationKey, item]));
  const next = new Map(current.map((item) => [item.obligationKey, item]));
  const keys = new Set([...prev.keys(), ...next.keys()]);
  return [...keys].map((key) => {
    const before = prev.get(key);
    const after = next.get(key);
    const beforeSources = before?.sourceFactIds ?? [];
    const afterSources = after?.sourceFactIds ?? [];
    return { obligationKey: key, contentChanged: before?.content !== after?.content, sourcesAdded: afterSources.filter((id) => !beforeSources.includes(id)), sourcesRemoved: beforeSources.filter((id) => !afterSources.includes(id)) };
  }).filter((diff) => diff.contentChanged || diff.sourcesAdded.length || diff.sourcesRemoved.length);
}
