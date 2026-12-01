const MIN_CANDIDATE_LENGTH = 24;
const MAX_CANDIDATE_LENGTH = 2000;
const MAX_CANDIDATES = 100;
const MAX_CANDIDATE_BYTES = 48 * 1024;

function cleanMarkdownText(value) {
  return value
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\*(.*?)\*/g, "$1")
    .replace(/\[(.*?)\]\([^)]*\)/g, "$1")
    .replace(/\\\|/g, "|")
    .replace(/\s+/g, " ")
    .trim();
}

function markdownLines(markdown) {
  const lines = [];
  let start = 0;
  let number = 1;
  while (start <= markdown.length) {
    const newline = markdown.indexOf("\n", start);
    const next = newline === -1 ? markdown.length : newline;
    const end = next > start && markdown[next - 1] === "\r" ? next - 1 : next;
    lines.push({ text: markdown.slice(start, end), start, end, number });
    if (newline === -1) break;
    start = newline + 1;
    number += 1;
  }
  return lines;
}

/**
 * Extract exact text candidates from generated Markdown. Each candidate's
 * source anchor points back into the original Markdown string; it does not
 * judge whether a statement is material, true, or legally required.
 */
export function extractDraftCandidates(markdown) {
  const original = String(markdown ?? "");
  const lines = markdownLines(original);
  const candidates = [];
  let section = "Unsectioned";
  let paragraph = [];
  let usedBytes = 0;

  const flush = () => {
    const sourceStart = paragraph[0]?.start;
    const sourceEnd = paragraph.at(-1)?.end;
    const text = cleanMarkdownText(paragraph.map((line) => line.candidateText ?? line.text).join(" "));
    paragraph = [];
    if (text.length < MIN_CANDIDATE_LENGTH || text.length > MAX_CANDIDATE_LENGTH || candidates.length >= MAX_CANDIDATES) return;
    const candidate = {
      id: `draft-claim-${String(candidates.length + 1).padStart(3, "0")}`,
      text,
      section,
      origin: "draft_candidate",
      supportState: "needs_evidence",
      source: {
        startLine: lines.find((line) => line.start === sourceStart)?.number ?? 1,
        endLine: lines.find((line) => line.end === sourceEnd)?.number ?? 1,
        startOffset: sourceStart,
        endOffset: sourceEnd,
      },
      rule: {},
      evidence: [],
    };
    const byteLength = Buffer.byteLength(JSON.stringify(candidate), "utf8");
    if (usedBytes + byteLength > MAX_CANDIDATE_BYTES) return;
    candidates.push(candidate);
    usedBytes += byteLength;
  };

  for (const rawLine of lines) {
    const line = rawLine.text.trim();
    const heading = line.match(/^#{1,6}\s+(.+)$/);
    if (heading) {
      flush();
      section = cleanMarkdownText(heading[1]).slice(0, 160) || "Unsectioned";
      continue;
    }
    if (!line || /^\|/.test(line) || /^[-*_]{3,}$/.test(line)) {
      flush();
      continue;
    }
    const listItem = line.match(/^(?:[-+*]|\d+[.)])\s+(.+)$/);
    if (listItem) {
      flush();
      paragraph.push({ ...rawLine, candidateText: rawLine.text.replace(/^\s*(?:[-+*]|\d+[.)])\s+/, "") });
      flush();
      continue;
    }
    paragraph.push({ ...rawLine, candidateText: rawLine.text.replace(/^\s*>\s?/, "") });
  }
  flush();
  return candidates;
}
