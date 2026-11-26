import { CommandBar } from './components/CommandBar'
import { EditorPane } from './components/EditorPane'
import { Logo } from './components/Logo'
import { MenuProvider } from './components/Menu'
import { NoteList } from './components/NoteList'
import { SetupHandoff } from './components/SetupHandoff'
import { Sidebar } from './components/Sidebar'
import { SyncPanel } from './components/SyncPanel'
import { StoreProvider, useStore } from './store'
import { useShortcuts } from './useShortcuts'

export default function App() {
  return (
    <StoreProvider>
      <MenuProvider>
        <Shell />
      </MenuProvider>
    </StoreProvider>
  )
}

function Shell() {
  const s = useStore()
  if (!s.ready) {
    return (
      <div className="boot">
        <Logo size="lg" />
      </div>
    )
  }
  return <Workspace />
}

function Workspace() {
  const s = useStore()
  useShortcuts()
  return (
    <div className="app" data-screen={s.mobileScreen}>
      <Sidebar />
      <NoteList />
      <EditorPane />
      <CommandBar />
      <SyncPanel />
      <SetupHandoff />
    </div>
  )
}
