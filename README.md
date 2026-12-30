# AI Assistant

A private AI chat for your team: each member talks to the workspace's AI model and keeps their own chats, projects and preferences.

Inspired by https://chatgpt.com

Built with [oss.new](https://oss.new) for [EveryApp](https://github.com/every-app/every-app).

## Features

- Chat with the workspace's AI model, with streamed Markdown replies you can stop, regenerate and copy.
- Find, rename and delete your past chats from a sidebar, newest first.
- Group chats into projects that share instructions and reference files.
- Attach images and text files to a message for the model to read.
- Set custom instructions and saved memories that shape every reply.

Left out: accounts and sign-in, which your Gateway handles; image generation; web search and deep research; voice; plugins, custom assistants and agents; model choice and plans; native apps and extensions; memory gathered automatically from past chats.

## Setup

- Install: `pnpm everyapp install <release url>`, or from source `pnpm install` then `pnpm run deploy`.
- Run locally: `pnpm dev`, with a provider key such as `OPENROUTER_API_KEY` in `.dev.vars` for replies.
- Test: `pnpm test` for the queries; the release checks are in `checks/`.
- AI: the app uses the workspace's default model (`ai.chat`). Set one on the Gateway with `everyapp ai default` or a provider key; until then each chat shows that no model is set up.
- Storage: a D1 database and an R2 bucket (`files`) for attachments, created by the deploy. R2 must be enabled on the Cloudflare account once.
- No secrets or settings.

## Limitations

- Attachments: up to 5 per message; images (png, jpeg, webp, gif) up to 5 MB and text or code files up to 1 MB. Project files are text only, up to 20 per project.
- Very long chats send only the most recent part of the conversation to the model.
- Replies use whatever model the workspace default points at; image input needs a model that accepts images.
- Third-party model calls were not exercised against a live provider here; the checks use a local stand-in.
