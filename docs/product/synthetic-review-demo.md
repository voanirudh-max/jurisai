# Synthetic review demo

The local review walkthrough is available at `/workspace/demo` while running the Next.js development server (`npm run dev`). It is linked from the homepage hero.

The server route returns 404 in production. The client component uses fabricated claims and source excerpts held in React state only. It does not call the API, database, authentication provider, or document-generation provider. Refreshing resets all state.

## Manual walkthrough

1. Open `/workspace/demo` and confirm the synthetic-data notice.
2. Link the example model card to the architecture claim and the data-source register to the training-data claim.
3. Submit the draft. The interface switches to the separate demo reviewer state.
4. Mark the model-card evidence reviewed. Optionally flag a source as conflicting and enter a rationale; the rationale appears in review history.
5. Request changes with feedback, return to the model-team state, and link the training-run summary to the compute claim.
6. Resubmit, review the evidence, and approve the workflow state. Confirm the readiness counters and audit history update.
7. Reset or refresh to restore the original sample.

All company, model, claim, and evidence details are fictional. The demo exercises interaction design only; it does not establish facts or legal compliance and does not replace the signed-in API workflow.

## Signed-in workflow follow-through

The persisted workspace supports the same revision loop: when a reviewer requests changes, the latest feedback is shown on the draft, editors can update claim/evidence links, and an editor can resubmit the document for review. Each transition remains an API-authorized, database-backed action recorded in the audit history. Reviewers can then approve or request another change.

End-to-end use still requires Cognito setup and sign-in. The local workflow remains a prototype; use synthetic/public information only until the authentication, storage, retention, and production security gates are complete.
