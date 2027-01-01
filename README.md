# bb Dashboards

Ask an agent in [bb](https://getbb.app) for a dashboard once. Keep it, and it stays up to date without asking again.

<img width="3200" height="2000" alt="Nine dashboards in very different styles, all made with this plugin" src="screenshots/any-style.webp" />

## Get started

```sh
bb plugin install dashboards@bb-community
```

1. You need bb 0.49 or later. No account or API key is needed.
2. Ask in any thread: "Build me a dashboard of this week's orders by channel for a small online bakery, with made-up numbers."
3. Click **Open in side panel** on the card in the reply.
4. Ask for a change, such as "add a chart of orders by day, and make it dark green". The open dashboard redraws.

It is also in the [bb marketplace](https://getbb.app/marketplace/dashboards). [More prompts to try](docs/getting-started.md#prompts-to-try)

## What you get

- **Any dashboard you can describe:** 104 components, any style, and eleven sample looks to start from. [Components](docs/components.md)
- **It keeps itself fresh:** from files, git, the pull request, MCP servers, web APIs and scripts you approve. [Live data](docs/data-sources.md)
- **It answers your clicks at once:** filters, tabs, search and drill-down need no model call.
- **You change it by hand or by asking:** drag a part to any size, restyle its text, or point at it and say what you want. [Changing a dashboard](docs/editing.md)
- **It watches while it is closed:** you get one notification when a number passes a limit you set. [While it is closed](docs/data-sources.md#while-it-is-closed)
- **You can go back:** to any of the newest 100 versions, and to a deleted dashboard for 30 days.
- **It only reads:** a dashboard has no way to write, and every card can tell you where its numbers come from. [Security and privacy](docs/security-and-privacy.md)

<img width="3200" height="2000" alt="A prompt in a thread, and the blueprint dashboard the agent made from it, open beside the chat" src="screenshots/ask-and-open.webp" />

| | |
| --- | --- |
| [<img alt="A departures board that reads a local file and refreshes by itself" src="screenshots/live-data.webp" />](docs/data-sources.md) | [<img alt="Edit mode: a picked card with its title, order, width and text controls, and a box to ask an agent" src="screenshots/edit-by-hand.webp" />](docs/editing.md#edit-mode) |
| [<img alt="The Dashboards page: every dashboard shown as it looks" src="screenshots/dashboards-page.webp" />](docs/getting-started.md#reopening-a-dashboard) | [<img alt="Version 3 of a dashboard with the parts it added and changed since version 2, and a button to restore it" src="docs/screenshots/versions.webp" />](docs/editing.md#versions) |
| [<img alt="The Connections section with a help desk server, three read-only tools confirmed, and a web API" src="docs/screenshots/connections.webp" />](docs/connections.md) | [<img alt="The Colours popover with a purple accent picked, and the dashboard's charts following it" src="docs/screenshots/colours.webp" />](docs/themes-and-colours.md) |

## Guides

| Guide | What it covers |
| --- | --- |
| [Getting started](docs/getting-started.md) | Install, your first dashboard, changing it, reopening it, and prompts to try |
| [Changing a dashboard](docs/editing.md) | By prompt, in Edit mode, and going back to an earlier version |
| [Live data](docs/data-sources.md) | What a dashboard can read, how it refreshes, and limits that notify you |
| [Connections](docs/connections.md) | MCP servers and web APIs it reads by itself |
| [Scripts](docs/scripts.md) | Data from a script you approve, and the approval dialog |
| [Themes and colours](docs/themes-and-colours.md) | bb's theme, a dashboard's own look, and the Colours button |
| [Components](docs/components.md) | Every component, with how it is written |
| [Security and privacy](docs/security-and-privacy.md) | What it can reach, secrets, what is stored where, telemetry |
| [Limits](docs/limits.md) | Every known limit and what is untested |

## Good to know

- Desktop testing used macOS with the Claude Code provider. The optional encrypted store was tested on a Linux bb server. Scripts don't run on Windows. [All limits](docs/limits.md)
- An approved script is not sandboxed. Read it before you approve it. [Scripts](docs/scripts.md)
- Viewing and refreshing cost no model call. A change you ask for is one agent turn.
- The plugin has no telemetry of its own. [OpenUI's is off](docs/security-and-privacy.md#openuis-telemetry)

## Development

```sh
npm run setup        # npm ci with install scripts off, then better-sqlite3 for the tests
npm test
bb plugin install .
```

More in [Development](docs/development.md), [Architecture](docs/architecture.md) and [What the agent sees](docs/agents.md).

## Licence and credits

MIT. See [LICENSE](LICENSE).

Dashboards are written in [OpenUI Lang](https://www.openui.com) and drawn with OpenUI's packages: the dashboard component library (`@openuidev/dashboard-library`), the React renderer (`@openuidev/react-lang`) and the language core (`@openuidev/lang-core`), all MIT. Thanks to the OpenUI project for the language and the 45 dashboard components. MCP connections use the Model Context Protocol TypeScript SDK (`@modelcontextprotocol/sdk`, MIT); input checks use `zod` (MIT).

[![M8ven Score](https://m8ven.ai/badge/mcp/ahsan7162-bb-plugin-dashboards-1a6os1?v=2012afb657eab83192f57eb2784762de)](https://m8ven.ai/mcp/ahsan7162-bb-plugin-dashboards-1a6os1?s=readme)
