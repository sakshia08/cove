import { modKey } from './lib/text'

export const WELCOME_TITLE = 'Welcome to Cove'

export const WELCOME_BODY = `Your notes live on this device and work fully offline.

## Getting around

- **N** creates a new note in the current folder
- **${modKey}K** opens the command bar: search notes, jump to folders, run actions
- **E** archives the selected note, **P** pins it, **Delete** moves it to Recently Deleted
- **↑ / ↓** moves through the note list, **Enter** jumps into the note, **Esc** jumps back out

## Writing

Formatting happens as you type:

- Start a line with \`#\` and a space for a heading
- \`-\` and a space for a bullet list, \`1.\` for a numbered list
- \`[ ]\` and a space for a checklist

## Try it

- [x] Open Cove
- [ ] Create your first folder with the **+** next to FOLDERS
- [ ] Drag this note into it
`
