# Contributing

Thanks for helping improve `crypto-graphql-api`.

## Setup

```bash
npm install
npm run typecheck
npm run build
npm run smoke
```

`npm run smoke` runs the live zero-key suite against public endpoints on all 10 exchanges. All checks must pass before a pull request is merged.

## Guidelines

- Use the Siebly SDKs for every exchange call. Do not hardcode exchange REST or WebSocket URLs, add raw `fetch` calls to exchanges, or add base URL overrides.
- Reuse the cached clients from `src/clients.ts` instead of creating SDK clients per request.
- Validate all resolver input with the helpers in `src/validation.ts` so bad input returns `BAD_USER_INPUT`.
- Prefer the SDKs' exported types over casts, and keep TypeScript strict.
- Add verification to `src/smoke.ts` rather than separate test files.
- Keep docs in UK English.

## Pull Requests

Keep pull requests focused, describe the change and paste the `npm run smoke` summary.
