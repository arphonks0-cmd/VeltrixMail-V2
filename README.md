# VeltrixMail V2

Public homepage, individual access codes, private receive-only inboxes, plain-text email reader, search, optional 60-second refresh and copy address. No common owner password. Access is restricted to approved users to protect private mail and avoid abuse of the provider account. Supports at most ten individual access codes, one mailbox per code. Do not share a code between users.

## Render setup

1. Extract ZIP. Replace `server.js`, `package.json`, `README.md`, `.gitignore`, `.env.example` and the three files in `public/` in the existing repository. Keep the folder structure. Never upload an actual `.env` file or mail data.
2. Render Dashboard > VeltrixMail > Environment. Keep `DRX_API_KEY` configured. Remove the obsolete `VELTRIX_OWNER_PASSWORD`. Add `VELTRIX_INVITES` with one or more unique random codes (comma-separated, 24+ characters each). Generate each securely on a trusted device; do not reuse a password or share these codes in public. Node can generate a random code with `node -e "console.log(require('node:crypto').randomBytes(24).toString('hex'))"`.
3. Build command: `npm install`. Start command: `npm start`. Node 22 or newer.
4. Save changes, then Manual Deploy > Deploy latest commit. The homepage is public; give each approved user their own code privately.

## Storage and limits

Render's free filesystem is ephemeral. Mailbox associations stored in `.data/` can disappear when the service restarts or redeploys. For real multi-user operation, use a persistent disk and set `VELTRIX_DATA_DIR` to a directory on it. Do not treat free Render as durable mail hosting. Browser sessions and rate counters are in memory and reset when the process restarts. Sessions expire after 12 hours. One active session per code. A failed or uncertain mailbox creation is reserved rather than retried automatically. Review the provider dashboard before resolving it; do not blindly delete reservation files. The server displays mail as text, not executable HTML. Attachment names only. Provider responses have not been live-tested. No bulk generation, anonymous unrestricted access, custom usernames, domain listing, or mailbox deletion.

Local test: copy `.env.example` to `.env`, configure your own credentials, and run `npm start`. Open http://localhost:3000. `npm run check` checks JavaScript syntax. Do not send sensitive or important messages to temporary addresses.
