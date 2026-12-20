import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Bot,
  CalendarClock,
  CircleAlert,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MessageSquareText,
  Network,
  Plus,
  Settings,
} from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { auth } from '../../lib/auth';
import { qk, useMe, useNotifications, useSystem } from '../../lib/hooks';
import { timeAgo } from '../../lib/format';
import { Avatar, Button, ProviderBadge, cx } from '../ui';
import { Logo } from './Logo';

const NAV = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/app/capture', label: 'Capture', icon: MessageSquareText },
  { to: '/app/commitments', label: 'Commitments', icon: ListChecks },
  { to: '/app/graph', label: 'Graph', icon: Network },
  { to: '/app/projects', label: 'Projects', icon: FolderKanban },
  { to: '/app/assistant', label: 'Assistant', icon: Bot },
];

function Notifications() {
  const { data = [] } = useNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const markRead = useMutation({ mutationFn: () => api.markRead(), onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }) });
  const unread = data.filter((n) => !n.read).length;

  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative flex size-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800"
        aria-label={`Notifications (${unread} unread)`}
      >
        <Bell className="size-[18px]" />
        {unread > 0 && (
          <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold leading-4 text-white">
            {unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-96 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-pop animate-fade-in">
          <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
            <p className="text-sm font-semibold">Reminders</p>
            {unread > 0 && (
              <button className="text-xs font-medium text-brand-600 hover:text-brand-700" onClick={() => markRead.mutate()}>
                Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {data.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-500">No reminders yet. The deadline monitor will notify you about due-soon and overdue promises.</p>
            ) : (
              data.map((n) => (
                <button
                  key={n.notificationId}
                  onClick={() => {
                    setOpen(false);
                    navigate(`/app/commitments?focus=${n.commitmentId}`);
                  }}
                  className={cx('flex w-full gap-3 border-b border-zinc-50 px-4 py-3 text-left hover:bg-zinc-50', !n.read && 'bg-brand-50/40')}
                >
                  {n.kind === 'overdue' ? (
                    <CircleAlert className="mt-0.5 size-4 shrink-0 text-rose-500" />
                  ) : (
                    <CalendarClock className="mt-0.5 size-4 shrink-0 text-amber-500" />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between text-xs font-semibold text-zinc-800">
                      {n.title}
                      <span className="font-normal text-zinc-400">{timeAgo(n.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-zinc-600">{n.body}</span>
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function AppShell() {
  const { data: system } = useSystem();
  const { data: me } = useMe();
  const location = useLocation();
  const navigate = useNavigate();
  const current = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));

  return (
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-zinc-200/80 bg-white lg:flex">
        <div className="flex h-14 items-center px-5">
          <Logo />
        </div>
        <div className="px-3 pb-2">
          <Button variant="primary" className="w-full" icon={<Plus className="size-4" />} onClick={() => navigate('/app/capture')}>
            New conversation
          </Button>
        </div>
        <nav className="flex-1 space-y-0.5 px-3 py-2">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cx(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                  isActive ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800',
                )
              }
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-2 border-t border-zinc-100 p-3">
          {system && (
            <div className="rounded-lg bg-zinc-50 px-3 py-2.5 text-[11px] text-zinc-500">
              <div className="mb-1.5 font-medium uppercase tracking-wide text-zinc-400">Engine</div>
              <ProviderBadge provider={system.aiProvider} modelId={system.modelId} compact />
              <div className="mt-1.5">
                {system.storage === 'dynamodb' ? 'DynamoDB' : 'Local JSON store'} · {system.fileStorage === 's3' ? 'S3' : 'Local disk'}
              </div>
            </div>
          )}
          <NavLink
            to="/profile/create"
            className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-zinc-50"
          >
            <Avatar name={me?.name ?? me?.settings.displayName ?? 'You'} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold text-zinc-800">
                {me?.name || me?.settings.displayName || 'Create profile'}
              </span>
              <span className="block truncate text-[11px] text-zinc-400">
                {me?.settings.role || (me?.settings.profileCompleted ? 'Edit profile' : 'Complete profile setup')}
              </span>
            </span>
          </NavLink>
          <NavLink
            to="/app/settings"
            className={({ isActive }) =>
              cx('flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium', isActive ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800')
            }
          >
            <Settings className="size-4" />
            Settings
          </NavLink>
          <button
            onClick={async () => {
              await auth.signOut();
              navigate('/signin');
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
          >
            <LogOut className="size-4" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-zinc-200/80 bg-white/85 px-4 backdrop-blur lg:px-8">
          <div className="flex items-center gap-3">
            <span className="lg:hidden">
              <Logo compact />
            </span>
            <h1 className="text-sm font-semibold text-zinc-800">{current?.label ?? (location.pathname.includes('settings') ? 'Settings' : location.pathname.includes('conversations') ? 'Review extraction' : '')}</h1>
          </div>
          <div className="flex items-center gap-2">
            {me?.settings.displayName && <span className="hidden text-xs text-zinc-500 sm:block">Signed in as {me.settings.displayName}</span>}
            <Notifications />
          </div>
        </header>
        {/* mobile nav */}
        <nav className="flex gap-1 overflow-x-auto border-b border-zinc-200 bg-white px-3 py-2 lg:hidden">
          {[...NAV, { to: '/app/settings', label: 'Settings', icon: Settings, end: false }].map(({ to, label, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => cx('whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium', isActive ? 'bg-zinc-900 text-white' : 'text-zinc-600')}
            >
              {label}
            </NavLink>
          ))}
        </nav>
        <main className="flex-1 px-4 py-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
