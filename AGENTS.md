# Hosting Moon Table for a player

When a user asks to deploy their own copy and open a room, follow [the setup runbook](docs/agent-setup.md). Reading this repository or reviewing its code alone does not initiate deployment.

1. Use the user's chosen Vercel team and Supabase organization or resource. Prefer the official Vercel Marketplace binding, which supplies the server-side database connection to the project. Use the available MCP actions first, then an authenticated CLI for any missing action. If provider consent or installation needs a browser, guide the owner to the existing project's integration page or the Deploy Button for a fresh installation. Reuse the same projects and database on retries.
2. Use the repository root and its checked-in Vercel configuration. The build applies the bundled schema. Wait for the production deployment and use the stable HTTPS alias assigned to the project.
3. From this checkout with Node.js 24+, run `node scripts/provision-room.mjs --url https://YOUR-PRODUCTION-DOMAIN`. The default is a nine-player classic table. Preserve the same private output directory when retrying.
4. Return the guest room URL, room code and guest QR image. Deliver the private host card separately to the owner. Keep its seat credential and the database URI out of public links, commits, logs and chat text.

If the helper cannot run, use the game web UI in the owner's own persistent browser to create the room and return its lobby's guest invite. The host seat stays in that browser. For a phone host or a link-only client, give the verified production homepage to open on the owner's phone and identify room creation as pending until the lobby exists.

For a Wi-Fi-only or offline game, follow the LAN instructions in the README and use the computer's Wi-Fi address when opening the room. A hosted production domain needs internet access.
