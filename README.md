# ~/cove

Offline-first notes, organized in folders. A web app you install from the browser on Windows and iPhone. No app store, no account, no AI.

## Features

- Nested folders, drag-and-drop, per-folder sorting, pinned notes, an Inbox for quick captures
- Smart folders: **Recent** (edited in the last 7 days) and **Has to-dos** (open checklist items)
- **Archive** to hide notes without deleting them; **Delete** sends notes to Recently Deleted for 30 days
- Editor that formats as you type (`#` headings, `-` lists, `[ ]` checklists), images, links
- Type `/` in a note for headings, lists, quotes, code blocks, dividers, tables and images
- Manual sort: set a folder to **Manual** and drag notes into your own order
- Desktop: `Alt`-click a note (or right-click → **Open side by side**) to edit two notes at once
- `Ctrl+K` command bar: typo-tolerant search, filter chips, jump to folders, run actions
- Notes are stored as Markdown; export everything as a `.zip` of `.md` files at any time
- Import Markdown files, a `.zip` (such as an Obsidian vault or a Cove export) or a whole folder from the command bar
- Works fully offline once loaded; dark and light themes

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `N` | New note in the current folder |
| `Ctrl+K` or `/` | Command bar |
| `↑` / `↓` (or `J` / `K`) | Move through notes; hold `Shift` to select several |
| `Enter` / `Esc` | Jump into the note / back to the list |
| `E` | Archive or unarchive |
| `P` | Pin or unpin |
| `M` | Move to folder |
| `Alt+↑` / `Alt+↓` | Move a note up or down (folders sorted manually) |
| `Delete` | Move to Recently Deleted |

Right-click notes and folders for more options. `Ctrl`/`Shift`-click selects multiple notes.

## Develop

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
npm run icons      # regenerate app icons from public/icon.svg
```

## Install on your devices

Hosted on [Vercel](https://vercel.com): import this repo as a new project (it detects Vite, no settings needed). Every push to `main` redeploys.

- **Windows:** open the URL in Edge or Chrome, then use **Install app** in the address bar. Pin it as the first taskbar icon and `Win+1` opens it from anywhere.
- **iPhone:** open the URL in Safari, then **Share → Add to Home Screen**. Always use the home-screen app: iOS keeps its notes separate from Safari's.

Each device keeps its own copy of your notes. To sync them, create a private GitHub repo for your notes and connect it from the sync button at the bottom of the sidebar.
