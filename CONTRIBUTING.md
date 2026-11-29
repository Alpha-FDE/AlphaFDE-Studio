# Contributing

## Workflow

1. Fork the repository and create a topic branch.
2. Keep changes focused and explain the motivation in the pull request.
3. Run the full check locally before opening a pull request:

```bash
npm ci
npm run build
npm test
```

4. Do not commit runtime artifacts: `alphafde.db`, `*.jsonl`, `*.log`, media caches or `.env`.

## Code style

- TypeScript with `strict` enabled; no production dependencies.
- Keep the HTTP layer thin and put business rules in `src/services/`.
- Every policy-related claim needs a citation field; never adapt an entry without a source.
- Follow the state machine in `src/services/sopStateMachine.ts` for SOP changes.

## Data contributions

- Company records must be synthetic or fully anonymized. Mask phone numbers.
- Policy entries must quote an official document number or a verifiable public source.
- Do not add screenshots or logs containing real names, phone numbers, emails or account IDs.

## Commit messages

Use a short imperative subject and a body explaining the reason for the change.