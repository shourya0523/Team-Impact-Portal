import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { isDemoAccount, type Role } from '@team-impact/contracts';
import { themePreferences, type ThemePreference } from '@team-impact/ui-tokens';
import { api } from './api';
import { CHANGED } from './forms';
import { DEMO_PATH, useSession } from './session';
import {
  Avatar,
  Button,
  Count,
  fullName,
  Icon,
  IconButton,
  Logo,
  Pill,
  Text,
  useTheme,
  type IconName,
} from './ui';

/** Each role's sidebar. A role never gets a link to a page its routes would refuse. */
const NAV: Partial<Record<Role, { to: string; label: string; icon: IconName }[]>> = {
  recruiter: [
    { to: '/recruiter/search', label: 'Search', icon: 'search' },
    { to: '/recruiter/lists', label: 'Lists', icon: 'list' },
  ],
  staff: [
    { to: '/staff/teams', label: 'Teams', icon: 'team' },
    { to: '/staff/colleges', label: 'Colleges', icon: 'college' },
    { to: '/staff/companies', label: 'Companies', icon: 'company' },
    { to: '/staff/recruiters', label: 'Recruiters', icon: 'person' },
    { to: '/staff/moderation', label: 'Moderation', icon: 'moderation' },
    { to: '/staff/communities', label: 'Communities', icon: 'star' },
    { to: '/staff/announcements', label: 'Announcements', icon: 'megaphone-staff' },
    { to: '/staff/posts', label: 'Posts', icon: 'edit' },
    { to: '/staff/events', label: 'Events', icon: 'calendar' },
  ],
};

const COUNT_NAME: Record<string, string> = {
  '/recruiter/lists': 'lists',
  '/staff/recruiters': 'waiting for approval',
  '/staff/moderation': 'open reports',
};

const SECTION_NAME: Partial<Record<Role, string>> = {
  recruiter: 'Recruiter portal',
  staff: 'Staff',
};

const THEME_LABEL: Record<ThemePreference, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
};

/**
 * The lit edges drift with scroll, never on hover: one CSS variable (--ti-gx) on <html>, written
 * at most once a frame, so no React tree re-renders while scrolling.
 */
const useScrollLight = () => {
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const t = max > 0 ? window.scrollY / max : 0;
      document.documentElement.style.setProperty('--ti-gx', `${Math.round(20 + t * 60)}%`);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
};

/**
 * The numbers that need someone, beside their nav item: a recruiter's lists, and for staff the
 * recruiters waiting and the open reports. Each is the length of a list the pages already load;
 * they refresh on navigation and after any saved action. A failed request just shows no number.
 */
const useNavCounts = (role: Role | undefined, pathname: string) => {
  const [counts, setCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (role !== 'recruiter' && role !== 'staff') return;
    let live = true;
    const load = () => {
      const jobs: [string, Promise<number>][] =
        role === 'recruiter'
          ? [['/recruiter/lists', api.lists().then((l) => l.length)]]
          : [
              ['/staff/recruiters', api.staff.recruiterSignUps().then((r) => r.length)],
              [
                '/staff/moderation',
                api.staff.tickets().then((t) => t.filter((x) => x.status === 'open').length),
              ],
            ];
      for (const [to, job] of jobs) {
        job.then(
          (n) => live && setCounts((c) => (c[to] === n ? c : { ...c, [to]: n })),
          () => undefined,
        );
      }
    };
    load();
    window.addEventListener(CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(CHANGED, load);
    };
  }, [role, pathname]);
  return counts;
};

/** Settings menu in the top bar: the theme choice (System follows the device). */
const Settings = () => {
  const { preference, setPreference } = useTheme();
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  return (
    <div ref={wrap}>
      <IconButton
        icon="settings"
        label="Settings"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      />
      {open && (
        <div className="ti-menu ti-glass ti-glass--blur" role="radiogroup" aria-label="Theme">
          <Text variant="caption" weight="semibold" color="secondary">
            Theme
          </Text>
          {themePreferences.map((p) => (
            <label key={p} className="ti-check">
              <input
                type="radio"
                name="theme"
                checked={preference === p}
                onChange={() => setPreference(p)}
              />
              <span>{THEME_LABEL[p]}</span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * A persona's controls in the top bar (staging demo, a sample person @demo.invalid): a reminder
 * that this is sample data, and back to the persona picker.
 */
const DemoBar = () => {
  const { signOut } = useSession();
  const navigate = useNavigate();
  return (
    <>
      <Pill label="Demo · sample data" tone="act" />
      <Button
        variant="secondary"
        size="sm"
        icon="people"
        label="Switch persona"
        onClick={() => void signOut().then(() => navigate(DEMO_PATH, { replace: true }))}
      />
    </>
  );
};

export const Layout = () => {
  const { me, flags, signOut } = useSession();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useScrollLight();
  const counts = useNavCounts(me?.role, pathname);
  if (!me) return null;

  const items = NAV[me.role] ?? [];
  const here = items.find((item) => pathname.startsWith(item.to));

  return (
    <div className="ti-shell">
      <aside className="ti-nav ti-glass ti-glass--blur">
        <div className="ti-nav__brand">
          <Logo size="xs" variant={theme === 'dark' ? 'dark' : 'light'} />
          <div className="ti-cell-stack">
            <Text as="span" variant="display" size="xs">
              Team Impact
            </Text>
            <Text as="span" variant="caption" weight="semibold" color="act">
              {SECTION_NAME[me.role]}
            </Text>
          </div>
        </div>

        <nav aria-label="Main" className="ti-stack ti-stack--tight">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} className="ti-nav__item">
              <Icon name={item.icon} size={18} />
              {item.label}
              {counts[item.to] ? (
                <Count n={counts[item.to]!} label={`${counts[item.to]} ${COUNT_NAME[item.to]}`} />
              ) : null}
            </NavLink>
          ))}
        </nav>

        <div className="ti-nav__who ti-hair-top">
          <Avatar name={fullName(me)} size="sm" />
          <Text weight="semibold" className="ti-grow ti-ellipsis">
            {fullName(me)}
          </Text>
          <IconButton
            icon="logout"
            label="Sign out"
            onClick={() => signOut().then(() => navigate('/sign-in'))}
          />
        </div>
      </aside>

      <div className="ti-main">
        <header className="ti-topbar ti-glass ti-glass--blur">
          <span className="ti-grow">{here?.label ?? SECTION_NAME[me.role]}</span>
          {flags?.demo && isDemoAccount(me.email) && <DemoBar />}
          <Settings />
          <div aria-hidden="true" className="ti-lit" />
        </header>
        <main className="ti-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
