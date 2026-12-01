import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDraftSections, compareDraftProvenance, extractEvidencePassages } from "./evidence-ingestion.js";

describe("deterministic evidence ingestion and drafting", () => {
  it("extracts UTF-8 text, Markdown, CSV, and JSON facts with offsets and section hints", () => {
    const text = extractEvidencePassages("model.md", "text/plain", Buffer.from("Model architecture: decoder-only transformer with 48 layers.\nTraining data: licensed books and public domain.", "utf8"));
    assert.equal(text.length, 2);
    assert.equal(text[0]?.obligationKey, "model_overview");
    assert.equal(text[1]?.obligationKey, "training_validation_data");
    assert.equal(text[1]?.lineNumber, 2);
    assert.ok(text[1]!.endOffset > text[1]!.sourceOffset);

    const csv = extractEvidencePassages("compute.csv", "text/csv", Buffer.from("method,value\ntraining computation,2.4e25 FLOP"));
    assert.equal(csv.length, 1);
    assert.equal(csv[0]?.obligationKey, "compute_training");

    const json = extractEvidencePassages("summary.json", "application/json", Buffer.from(JSON.stringify({ training_data: "Licensed corpus from three publishers" }), "utf8"));
    assert.equal(json[0]?.obligationKey, "training_validation_data");
    assert.match(json[0]?.text ?? "", /training_data/);
  });

  it("extracts text-layer PDF passages and leaves image-only PDFs as an explicit gap", () => {
    const pdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nstream\nBT (Evaluation benchmark results show 92 percent accuracy.) Tj ET\nendstream\nendobj\n%%EOF", "latin1");
    const passages = extractEvidencePassages("evaluation.pdf", "application/pdf", pdf);
    assert.equal(passages.length, 1);
    assert.equal(passages[0]?.pageNumber, 1);
    assert.equal(passages[0]?.obligationKey, "evaluation_testing");
    assert.equal(extractEvidencePassages("scan.pdf", "application/pdf", Buffer.from("%PDF-1.4\n/image only")).length, 0);
  });

  it("drafts only accepted passages and reports precise source-linked version diffs", () => {
    const facts = [
      { id: "a", text: "Architecture: decoder only with 48 layers.", obligationKey: "architecture_design", reviewStatus: "accepted" },
      { id: "b", text: "Training used licensed text sources.", obligationKey: "training_validation_data", reviewStatus: "pending" },
    ];
    const previous = buildDraftSections(facts);
    assert.equal(previous.length, 1);
    assert.deepEqual(previous[0]?.sourceFactIds, ["a"]);
    const current = buildDraftSections([{ ...facts[0]!, text: "Architecture: decoder only with 64 layers." }, { ...facts[1]!, reviewStatus: "accepted" }]);
    const diff = compareDraftProvenance(previous, current);
    assert.deepEqual(diff.map((item) => item.obligationKey).sort(), ["architecture_design", "training_validation_data"]);
    assert.equal(diff.find((item) => item.obligationKey === "architecture_design")?.contentChanged, true);
  });
});
