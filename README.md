# Webtel

Support chat for all your websites, in one inbox you host yourself.

Add a small widget to each site. Every visitor message reaches you on Telegram, and you reply from a web inbox that works on desktop and phone. It runs on the Cloudflare Workers free plan.

- **Many websites, one inbox.** Add sites from the inbox, each with its own allowed addresses and widget.
- **Customizable widget.** Color, position, theme, texts and email field, with a live preview.
- **Telegram notifications.** Each message arrives with its text and an **Open chat** button.
- **Live updates** over WebSockets, with images, video, audio and files up to 10 MiB.
- **Built for the free plan.** Idle chats cost nothing, and a daily cap protects your quota.

Webtel has a single admin. There are no teams or user accounts.

## Deploy

You need Node 22.18 or later, a domain on Cloudflare, and a new bot from [@BotFather](https://t.me/BotFather) (press **Start** in it). [@userinfobot](https://t.me/userinfobot) shows your Telegram user ID.

```sh
git clone https://github.com/oladapodev/webtel.git
cd webtel
npm ci
npm run setup
```

Setup asks for your chat domain and bot details, generates the secrets, creates the database, deploys everything and connects Telegram. It is safe to run again, and asks before replacing a Worker, database or DNS record it did not create.

Then open your chat domain, sign in with `ADMIN_TOKEN` from `.dev.vars`, go to **Websites**, add a site and paste its snippet before `</body>`.

To update later, pull the changes and run `npm run setup` again.

## Customize the widget

Change colors, texts and position in the inbox, or take full control from your own website with CSS variables, your own stylesheet, a JavaScript API and events. See the [widget guide](docs/widget.md), also published at `/docs` on your chat domain with a live playground. That page is public and needs no sign-in.

## Run locally

```sh
cp .dev.vars.example .dev.vars   # set ADMIN_TOKEN to at least 32 characters
npm run db:local
npm run dev                      # http://localhost:8799
```

Telegram needs a public address, so notifications work only when deployed.

| Command                           | Purpose                                               |
| --------------------------------- | ----------------------------------------------------- |
| `npm test`                        | Worker and D1 integration tests, with Telegram mocked |
| `npm run check`                   | Type checks                                           |
| `npm run lint` / `npm run format` | Biome                                                 |
| `npm run build`                   | Build the inbox and widget into `dist`                |

## Settings

Set in `wrangler.jsonc`, then run `npm run setup`. Your domain and database ID are kept in `deploy.local.json`, which Git ignores.

| Variable              | Default  | Meaning                                                                                                     |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| `TELEGRAM_MODE`       | `notify` | `notify` sends you every visitor message; you reply in the inbox. `chat` also lets you reply from Telegram. |
| `DAILY_VISITOR_LIMIT` | `3000`   | New visitor messages, files and chats per UTC day, across all sites. Your replies are never limited.        |
| `RETENTION_DAYS`      | `90`     | Deletes resolved chats after this many days without activity. `0` keeps them.                               |

In `chat` mode with a Telegram group, make the bot an admin or turn off its privacy mode.

## How it works

| Path            | Contents                                       |
| --------------- | ---------------------------------------------- |
| `src/worker`    | API, Telegram and scheduled cleanup (Hono, D1) |
| `src/dashboard` | The inbox (React, Tailwind)                    |
| `src/widget`    | The embedded widget, with no dependencies      |
| `src/shared`    | API contract shared by all three               |

D1 stores conversations. One hibernating Durable Object pushes live updates.

## Limits

- Files are stored by Telegram, so they also appear in the bot chat, and Telegram may recompress photos. Deleting a chat does not delete its files there.
- Cloudflare's free limits are shared by everything in your account. A deliberate flood of requests can still use them up.
- If a Telegram request times out, a notification can arrive twice.

MIT licensed.
