# Codex instructions for this project

## Project

This is a private couples website. Browser presentation lives in `public/`; `server.js` provides backend routes and authentication; `database.js` stores accounts, settings, photo records, and anniversaries in SQLite. Private runtime data and uploaded photos under `data/` must stay out of Git.

## Local development

- Requires Node.js 24.15 or newer for the built-in SQLite API.
- Start the local server with `npm start` from the project root.
- Open `http://localhost:3010` in a browser. The admin page is `/admin`.
- The SQLite database is `data/site.db`; uploaded images stay in `data/media/`. Old JSON data is imported once on first database initialization and retained until explicitly cleaned up.
- Keep local runtime data in `data/`; never copy credentials, password hashes, session data, or personal photos into source files, logs, prompts, or Git commits.
- Use prepared SQL statements for every database query that includes values from requests.
- Before changing authentication, account management, image uploads, or access control, explain the impact and preserve the existing privacy protections.

## Design and interaction

- Read and follow `DESIGN.md` for all UI and interaction changes. Reuse the shared tokens in `public/space.css` and the motion helpers in `public/motion.js`.
- Check both directions of transitions, interrupted actions, keyboard focus, mobile layout and reduced motion with synthetic data. Run `node --test` to verify pairing and sharing behavior.
- Keep private daily records out of the common state, admin browser and preview snapshot. Period sharing is opt-in per pair. Presence requires both partners to opt in.

## Deployment

- Production runs on Ubuntu via Docker Compose in /home/ubuntu/couple-site (SSH alias qllq), with Caddy for https://qllq.online. Keep all server data/ files and certificate volumes in place. For a requested deployment, transfer only application files (including together.js), recreate the affected containers and check service health. Keep local development and Git history on Windows.
- Do not connect to, modify, or deploy to the production server unless the user explicitly asks for that in the current request.
- Prefer small, reviewable changes and explain how the user can preview them locally.
