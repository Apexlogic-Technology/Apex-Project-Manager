import {
  BarChart3,
  Building2,
  Clock3,
  FileText,
  FolderKanban,
  LayoutGrid,
  Layers,
  LifeBuoy,
  LogOut,
  Megaphone,
  Menu as MenuIcon,
  MessagesSquare,
  Receipt,
  Search,
  ShieldCheck,
  Settings as SettingsIcon,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'

import { signOut, useMe, usePortalThreads } from '../lib/api'
import { cx } from '../lib/cx'
import { playNotificationSound, setSoundEnabled, soundEnabled } from '../lib/sound'
import { CommandPalette } from './CommandPalette'
import { NotificationBell } from './notification-bell'
import { Avatar } from './ui'

const teamLinks = [
  { to: '/', label: 'Overview', icon: LayoutGrid, end: true },
  { to: '/projects', label: 'Projects', icon: FolderKanban },
  { to: '/board', label: 'Delivery board', icon: Layers },
  { to: '/documents', label: 'Documents', icon: FileText },
  { to: '/risks', label: 'Risks & issues', icon: ShieldAlert },
  { to: '/clients', label: 'Clients', icon: Building2 },
  { to: '/messages', label: 'Messages', icon: MessagesSquare },
  { to: '/time', label: 'Time & invoices', icon: Clock3 },
  { to: '/services', label: 'Support & renewals', icon: LifeBuoy },
  { to: '/marketing', label: 'Marketing & maintenance', icon: Megaphone },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
]

const clientLinks = [
  { to: '/', label: 'Your portal', icon: Sparkles, end: true },
  { to: '/invoices', label: 'Invoices', icon: Receipt },
  { to: '/messages', label: 'Messages & support', icon: MessagesSquare },
]

export function Shell() {
  const { data: me } = useMe()
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  useEffect(() => setMobileOpen(false), [location.pathname])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
  const isClient = me?.membership.role === 'client'
  const links = isClient ? clientLinks : teamLinks
  const title = me?.workspace.name ?? 'Your Studio'
  const logoUrl = me?.branding?.logoUrl ?? null

  // Chime once per newly unread conversation. Internal accounts count unread
  // threads in /me; client accounts count them from their portal conversations.
  const portalThreads = usePortalThreads(isClient)
  const unread = isClient
    ? (portalThreads.data?.items ?? []).reduce((sum, thread) => sum + thread.unread, 0)
    : me?.unreadMessages ?? 0
  const [soundOn, setSoundOn] = useState(soundEnabled)
  const heardUnread = useRef<number | null>(null)

  useEffect(() => {
    if (!me) return
    if (heardUnread.current !== null && unread > heardUnread.current) playNotificationSound()
    heardUnread.current = unread
  }, [unread, me])

  function toggleSound() {
    const next = !soundOn
    setSoundOn(next)
    setSoundEnabled(next)
    if (next) playNotificationSound()
  }

  useEffect(() => {
    if (title) document.title = title
  }, [title])

  const sidebar = (
    <div className="flex h-full flex-col px-3 py-3">
      <div className="flex h-10 items-center gap-2.5 px-2">
        {logoUrl ? (
          <img src={logoUrl} alt="" className="size-7 shrink-0 rounded-[9px] object-contain" />
        ) : (
          <span className="grid size-7 place-items-center rounded-[9px] bg-fg text-white">
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M4 6h16" />
              <path d="M4 12h10" />
              <path d="M4 18h6" />
              <path d="M18 15v6" />
              <path d="M15 18h6" />
            </svg>
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold tracking-tight">{title}</span>
          {me?.branding?.tagline && <span className="block truncate text-[11px] text-faint">{me.branding.tagline}</span>}
        </span>
      </div>

      {!isClient && (
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="mt-3 flex h-9 items-center gap-2 rounded-control border border-line-strong bg-surface px-2.5 text-[13px] text-muted shadow-[0_1px_1px_rgb(20_20_24/0.04)] transition-colors hover:bg-surface-2"
        >
          <Search className="size-4" />
          <span className="flex-1 text-left">Search</span>
          <kbd className="rounded-[6px] border border-line bg-bg px-1.5 py-0.5 font-sans text-[11px] text-faint">{isMac ? '⌘' : 'Ctrl'} K</kbd>
        </button>
      )}

      <nav className="mt-4 flex flex-col gap-0.5">
        {links.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cx(
                'flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] font-medium transition-colors',
                isActive ? 'bg-surface text-fg shadow-card' : 'text-muted hover:bg-raised/60 hover:text-fg',
              )
            }
          >
            <Icon className="size-4" />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {to === '/messages' && !isClient && Boolean(me?.unreadMessages) && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-fg px-1 text-[10.5px] font-semibold text-white tabular-nums">
                {me?.unreadMessages}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-0.5">
        {!isClient && (
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              cx(
                'flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] font-medium transition-colors',
                isActive ? 'bg-surface text-fg shadow-card' : 'text-muted hover:bg-raised/60 hover:text-fg',
              )
            }
          >
            <SettingsIcon className="size-4" />
            Settings
          </NavLink>
        )}
        <NavLink
          to="/security"
          className={({ isActive }) =>
            cx(
              'flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] font-medium transition-colors',
              isActive ? 'bg-surface text-fg shadow-card' : 'text-muted hover:bg-raised/60 hover:text-fg',
            )
          }
        >
          <ShieldCheck className="size-4" />
          Security
        </NavLink>
        {me && (
          <div className="mt-1 flex items-center gap-2 rounded-control px-2 py-2">
            <Avatar name={me.user.name ?? me.user.email ?? 'You'} hue={210} src={me.user.picture} size={28} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-medium">{me.user.name ?? 'Signed in'}</span>
              {me.user.email && <span className="block truncate text-[11.5px] text-faint">{me.user.email}</span>}
            </span>
            {!isClient && <NotificationBell />}
            <button
              type="button"
              aria-label={soundOn ? 'Mute notification sounds' : 'Unmute notification sounds'}
              title={soundOn ? 'Notification sounds on' : 'Notification sounds off'}
              onClick={toggleSound}
              className="grid size-8 shrink-0 place-items-center rounded-tile text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              {soundOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            </button>
            <button
              type="button"
              aria-label="Sign out"
              title="Sign out"
              onClick={() => void signOut()}
              className="grid size-8 shrink-0 place-items-center rounded-tile text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <LogOut className="size-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex h-full">
      <aside className="hidden w-[236px] shrink-0 lg:block">{sidebar}</aside>

      {/* Mobile top bar */}
      <div className="fixed inset-x-0 top-0 z-30 flex h-12 items-center justify-between border-b border-line bg-bg/90 px-3 backdrop-blur lg:hidden">
        <button type="button" aria-label="Open menu" onClick={() => setMobileOpen(true)} className="grid size-9 place-items-center rounded-control">
          <MenuIcon className="size-5" />
        </button>
        <span className="text-[14px] font-semibold">{title}</span>
        {isClient ? (
          <span className="size-9" />
        ) : (
          <button type="button" aria-label="Search" onClick={() => setPaletteOpen(true)} className="grid size-9 place-items-center rounded-control">
            <Search className="size-5" />
          </button>
        )}
      </div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setMobileOpen(false)}>
          <div className="absolute inset-0 bg-fg/20" />
          <aside className="absolute inset-y-0 left-0 w-[280px] bg-bg shadow-dialog" onClick={(e) => e.stopPropagation()}>
            <button type="button" aria-label="Close menu" onClick={() => setMobileOpen(false)} className="absolute right-3 top-3 grid size-9 place-items-center rounded-control">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 pt-12 lg:p-2 lg:pl-0 lg:pt-2">
        <div className="scrollbar-thin h-full overflow-y-auto bg-surface lg:rounded-card lg:border lg:border-line">
          <Outlet />
        </div>
      </main>

      {!isClient && <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />}
    </div>
  )
}
