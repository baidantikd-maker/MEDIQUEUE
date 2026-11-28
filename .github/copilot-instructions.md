# MediQueue Copilot Instructions

Follow the project context in this repository. Keep the existing API and socket contracts working unless a migration explicitly changes them, and update client and server types together.

## Working style

- Small, demo-able, verified increments.
- TypeScript strict mode.
- Keep queue logic in `server/src/queueEngine.ts` / queue service, not REST or socket handlers.
- Use `/api/v1` existing paths and `{ "error": "message" }` errors.
- Preserve the full-snapshot `queue:updated` socket behavior.
- Do not claim government registry, FCM, SMS, or similar integrations that are only mocked.
