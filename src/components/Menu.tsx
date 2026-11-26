import { Check, type LucideIcon } from 'lucide-react'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export type MenuItem =
  | {
      label: string
      icon?: LucideIcon
      onSelect: () => void
      danger?: boolean
      checked?: boolean
      hint?: string
    }
  | 'separator'
  | { heading: string }

interface MenuState {
  x: number
  y: number
  items: MenuItem[]
}

type OpenMenu = (at: { x: number; y: number } | HTMLElement, items: MenuItem[]) => void

const MenuContext = createContext<OpenMenu>(() => {})

export const useMenu = () => useContext(MenuContext)

export function MenuProvider({ children }: { children: ReactNode }) {
  const [menu, setMenu] = useState<MenuState | null>(null)

  const open = useCallback<OpenMenu>((at, items) => {
    if (at instanceof HTMLElement) {
      const r = at.getBoundingClientRect()
      setMenu({ x: r.right, y: r.bottom + 4, items })
    } else {
      setMenu({ ...at, items })
    }
  }, [])

  return (
    <MenuContext.Provider value={open}>
      {children}
      {menu && <MenuPopup menu={menu} onClose={() => setMenu(null)} />}
    </MenuContext.Provider>
  )
}

function MenuPopup({ menu, onClose }: { menu: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: menu.x, top: menu.y })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setPos({
      left: Math.max(8, Math.min(menu.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - height - 8)),
    })
    el.querySelector<HTMLButtonElement>('button')?.focus()
  }, [menu])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const buttons = [...(ref.current?.querySelectorAll('button') ?? [])]
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
        const next = buttons[(i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]
        next?.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="menu-backdrop" onPointerDown={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <div
        ref={ref}
        className="menu"
        role="menu"
        style={pos}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {menu.items.map((item, i) => {
          if (item === 'separator') return <div key={i} className="menu-sep" />
          if ('heading' in item) return <div key={i} className="menu-heading">{item.heading}</div>
          const Icon = item.icon
          return (
            <button
              key={i}
              role="menuitem"
              className={'menu-item' + (item.danger ? ' danger' : '')}
              onClick={() => {
                onClose()
                item.onSelect()
              }}
            >
              <span className="menu-icon">{item.checked ? <Check size={14} /> : Icon ? <Icon size={14} /> : null}</span>
              <span className="menu-label">{item.label}</span>
              {item.hint && <span className="menu-hint mono">{item.hint}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
