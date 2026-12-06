# Project Guidance

## Purpose and architecture

Beli for Vanderbilt helps Vanderbilt students, faculty, and staff discover dining halls and meals through friends' ratings and reviews. The frontend is an Angular and TypeScript application that provides the user interface. The backend is a Python FastAPI service backed by MongoDB Atlas, with asynchronous database access through Motor. Keep presentation logic in Angular, API and business logic in FastAPI, and persistence concerns in the backend database layer.

## Development workflow

- Document any new/modified APIs
- Before pushing any commits, verify that you are working on a branch rather than the default branch.
- Add and commit every notable feature included in a plan.
- Prefer using MCPs and CLIs before Computer User/Control

## Architectural patterns

- Preserve the frontend/backend separation described above.
- Keep MongoDB access isolated in the backend database layer and use asynchronous operations.
- Store review photo bytes in MongoDB GridFS through the backend photo storage controller; keep only photo IDs in review documents. Do not expose photo upload or retrieval routes until requests can be authenticated server-side.
- Select the MongoDB database from the database name in `MONGODB_URI`; use `beli_db` only as the local-development fallback.
- Structure the backend into model, controller, and API layers: models define application data, controllers coordinate application logic and persistence, and API modules define HTTP endpoints.
- Deploy the Angular frontend and FastAPI backend as separate Docker containers. Publish images through the Docker Images GitHub Actions workflow; run the local stack with Docker Compose.
- Deploy `main` to Vercel Preview staging with a separate database. A stable version tag may deploy the same smoke-tested commit to Production after approval; Vercel rebuilds for Production configuration, so the images are not identical.
- Support account creation, username/password login, and password-verified deletion. Authenticate with opaque random sessions whose SHA-256 token hashes, expiration, and account security version are stored in MongoDB. Use a host-only `__Host-` HttpOnly/Secure cookie in production, revoke only the current session on logout, and restrict insecure cookies to explicit development configuration. Require server-enforced CSRF protection for cookie-authenticated unsafe methods.
- Keep secrets and environment-specific configuration in ignored `.env` files; document only safe placeholders in `.env.example`.
- If a new architectural pattern is introduced, explicitly document it in this section.

## Style guide

- Keep custom CSS rules minimal, until a style guide is implemented here.
