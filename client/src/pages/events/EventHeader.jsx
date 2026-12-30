import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import api from "../../utils/api";
import { useThemeControl } from "../../utils/themeControl";
import { DrawerCloseContext } from "./EventNavigation";
import { hasAdminConsole } from "../../utils/adminSession";
import { useEventScope } from "./eventScope";
import { formatEventDate } from "./eventFormat";
import { eventMeta, persona, typeLabel } from "./eventCatalog";
import UiGlyph from "./UiGlyph";
import { vendorMarketplaceEnabled } from "../../utils/features";
import { useConfirm } from "../../components/ui/alert-dialog";
import Wordmark from "../../components/Wordmark";
import NotificationBell from "./NotificationBell";
import { replayWelcomeTour, useWelcomeAvailable } from "../../components/welcome/welcomeStore";
import { SUPPORT_EMAIL } from "../../utils/support";

const readUser = () => {
  try {
    return JSON.parse(localStorage.getItem("user")) || null;
  } catch {
    return null;
  }
};
const initialsOf = (name) =>
  (name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "V";

// Click-outside and Escape for small popovers. Escape returns focus to the trigger.
function usePopover() {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const close = useCallback((focus = true) => {
    setOpen(false);
    if (focus) trigger.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    const onKey = (event) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close();
      }
    };
    const onFocus = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  }, [open, close]);
  return { open, setOpen, root, trigger, close };
}

function useEventList(open) {
  const isCurrent = useEventScope();
  const [state, setState] = useState({ data: null, error: "" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open) return undefined;
    let active = true;
    setState({ data: null, error: "" });
    api
      .get("/events")
      .then((response) => {
        if (active && isCurrent()) setState({ data: response.data, error: "" });
      })
      .catch(() => {
        if (active && isCurrent())
          setState({ data: null, error: "Could not load your events." });
      });
    return () => {
      active = false;
    };
  }, [open, retry, isCurrent]);
  return { ...state, retry: () => setRetry((value) => value + 1) };
}
const destination = (item) =>
  `/events/${item.id}${item.setupState === "ready" ? "" : "/setup"}`;

// Event list used by the header switcher and the drawer. Plain links, so the
// router's unsaved-change guards still apply when switching events.
export function EventSwitchList({ open, currentId, onChoose }) {
  const { data, error, retry } = useEventList(open);
  if (error)
    return (
      <div className="switch-state">
        <p role="status">{error}</p>
        <button type="button" className="btn" onClick={retry}>
          Retry
        </button>
      </div>
    );
  if (!data)
    return (
      <p className="switch-state" role="status">
        Loading your events…
      </p>
    );
  return (
    <ul className="switch-list">
      {data.events.map((item) => (
        <li key={item.id}>
          <Link
            to={destination(item)}
            onClick={onChoose}
            aria-current={item.id === currentId ? "true" : undefined}
            className={`persona-${persona(item.type)}`}
          >
            <span className="switch-mark" aria-hidden="true">
              <Icon icon={eventMeta(item.type).icon} />
            </span>
            <span className="switch-copy">
              <strong>{item.shared.title}</strong>
              <small>
                {typeLabel(item)} ·{" "}
                {item.setupState === "ready"
                  ? formatEventDate(item.shared.eventDate, "medium")
                  : "Draft"}
              </small>
            </span>
            {item.id === currentId && (
              <UiGlyph
                name="check"
                className="switch-current"
                label="Current event"
              />
            )}
          </Link>
        </li>
      ))}
      {data.legacyWedding && (
        <li>
          <Link to="/admin/dashboard" onClick={onChoose}>
            <span className="switch-mark" aria-hidden="true">
              <Icon icon="lucide:heart" />
            </span>
            <span className="switch-copy">
              <strong>Your wedding</strong>
              <small>Existing wedding dashboard</small>
            </span>
          </Link>
        </li>
      )}
    </ul>
  );
}

function EventSwitcher({ currentEvent }) {
  const { open, setOpen, root, trigger, close } = usePopover();
  const panelId = useId();
  return (
    <div className="hdr-switcher" ref={root}>
      <button
        ref={trigger}
        type="button"
        className={`hdr-switcher-btn persona-${currentEvent ? persona(currentEvent.type) : "wedding"} h-4`}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        aria-label={
          currentEvent
            ? `Current event: ${currentEvent.shared.title}. Switch event`
            : "Switch event"
        }
      >
        {currentEvent ? (
          <>
            <span className="switch-mark" aria-hidden="true">
              <Icon icon={eventMeta(currentEvent.type).icon} />
            </span>
            <span className="hdr-switcher-copy">
              <small>{typeLabel(currentEvent)}</small>
              <strong>{currentEvent.shared.title}</strong>
            </span>
          </>
        ) : (
          <span className="hdr-switcher-copy ml-1.5">
            <strong>Switch event</strong>
          </span>
        )}
        <UiGlyph name="chevrons" className="hdr-chevron" />
      </button>
      {open && (
        <div
          id={panelId}
          className="hdr-popover hdr-switch-panel"
          role="region"
          aria-label="Switch event"
        >
          <p className="popover-title">Your events</p>
          <EventSwitchList
            open={open}
            currentId={currentEvent?.id}
            onChoose={() => close()}
          />
          <div className="popover-foot">
            <Link to="/events" onClick={() => close()}>
              <UiGlyph name="grid" />
              All events
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

function ThemeSwitch({ compact = false }) {
  const control = useThemeControl();
  if (!control) return null;
  const light = control.theme === "light";
  return (
    <button
      type="button"
      className={compact ? "menu-item" : "hdr-icon-btn"}
      onClick={control.toggleTheme}
      aria-pressed={light}
      aria-label={
        compact ? undefined : `Switch to ${light ? "dark" : "light"} theme`
      }
    >
      <UiGlyph name={light ? "moon" : "sun"} />
      {compact && <span>{light ? "Dark theme" : "Light theme"}</span>}
    </button>
  );
}

// One account, two workspaces (Milestone 4): organizer tools and the vendor business.
// Switching is a link; there is no second login.
export const WORKSPACES = [
  {
    key: "events",
    to: "/events",
    icon: "lucide:calendar-heart",
    label: "Organizer",
    hint: "Your events",
  },
  {
    key: "vendor",
    to: "/vendor",
    icon: "lucide:store",
    label: "Vendor",
    hint: "Your business",
  },
];
function WorkspaceLinks({ workspace, onChoose }) {
  if (!vendorMarketplaceEnabled) return null;
  return (
    <div className="menu-workspaces" role="group" aria-label="Switch workspace">
      {WORKSPACES.map((item) => (
        <Link
          key={item.key}
          className="menu-item menu-workspace"
          to={item.to}
          onClick={onChoose}
          aria-current={workspace === item.key ? "true" : undefined}
        >
          <Icon icon={item.icon} aria-hidden="true" />
          <span>
            <strong>{item.label}</strong>
            <small>{item.hint}</small>
          </span>
          {workspace === item.key && (
            <UiGlyph
              name="check"
              className="switch-current"
              label="Current workspace"
            />
          )}
        </Link>
      ))}
      <Link className="menu-item" to="/vendors" onClick={onChoose}>
        <Icon icon="lucide:search" aria-hidden="true" />
        <span>Find vendors</span>
      </Link>
    </div>
  );
}
// Shown in place of the event switcher outside event pages.
const WORKSPACE_LABELS = {
  vendor: {
    to: "/vendor",
    icon: "lucide:store",
    small: "Workspace",
    label: "Vendor workspace",
  },
  review: {
    to: "/vendor-review",
    icon: "lucide:shield-check",
    small: "VowLink team",
    label: "Vendor review",
  },
  marketplace: {
    to: "/vendors",
    icon: "lucide:search",
    small: "Marketplace",
    label: "Find vendors",
  },
  admin: {
    to: "/super-admin",
    icon: "lucide:shield-check",
    small: "VowLink team",
    label: "Super Admin",
  },
  notifications: {
    to: "/notifications",
    icon: "lucide:bell",
    small: "Your account",
    label: "Notifications",
  },
};
function WorkspaceLabel({ workspace }) {
  const item = WORKSPACE_LABELS[workspace] || WORKSPACE_LABELS.marketplace;
  return (
    <Link to={item.to} className="hdr-switcher-btn hdr-workspace-label">
      <span className="switch-mark" aria-hidden="true">
        <Icon icon={item.icon} />
      </span>
      <span className="hdr-switcher-copy">
        <small>{item.small}</small>
        <strong>{item.label}</strong>
      </span>
    </Link>
  );
}

function AccountMenu({ workspace, onSignOut }) {
  const { open, setOpen, root, trigger, close } = usePopover();
  const user = readUser();
  const canReplayWelcome = useWelcomeAvailable();
  const panelId = useId();
  const name = user?.displayName || user?.email || "Your account";
  return (
    <div className="hdr-account" ref={root}>
      <button
        ref={trigger}
        type="button"
        className="hdr-avatar"
        data-tour="welcome-account"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Account menu for ${name}`}
        onClick={() => setOpen((value) => !value)}
      >
        {initialsOf(name)}
      </button>
      {open && (
        <div
          id={panelId}
          className="hdr-popover hdr-account-panel"
          role="region"
          aria-label="Account"
        >
          <div className="account-id">
            <strong>{name}</strong>
            {user?.email && user.email !== name && <small>{user.email}</small>}
          </div>
          <WorkspaceLinks workspace={workspace} onChoose={() => close()} />
          <Link
            className="menu-item"
            to="/notifications"
            onClick={() => close()}
          >
            <Icon icon="lucide:bell" aria-hidden="true" />
            <span>Notifications</span>
          </Link>
          {hasAdminConsole(user) && (
            <Link
              className="menu-item"
              to="/super-admin"
              onClick={() => close()}
            >
              <Icon icon="lucide:shield-check" aria-hidden="true" />
              <span>Super Admin</span>
            </Link>
          )}
          <Link
            className="menu-item"
            to={user?.accountMode === "events" ? "/events/account" : "/admin/settings"}
            onClick={() => close()}
          >
            <Icon icon="lucide:user-cog" aria-hidden="true" />
            <span>Account settings</span>
          </Link>
          <a
            className="menu-item"
            href={`mailto:${SUPPORT_EMAIL}?subject=VowLink%20support%20request`}
            onClick={() => close()}
          >
            <Icon icon="lucide:headphones" aria-hidden="true" />
            <span>Contact support</span>
          </a>
          {canReplayWelcome && (
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                close();
                replayWelcomeTour();
              }}
            >
              <Icon icon="lucide:map" aria-hidden="true" />
              <span>Tour the new VowLink</span>
            </button>
          )}
          <div className="menu-only-mobile">
            <ThemeSwitch compact />
          </div>
          <button
            type="button"
            className="menu-item is-danger"
            onClick={() => {
              close();
              onSignOut();
            }}
          >
            <UiGlyph name="logout" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  );
}

// Modal drawer for mobile and tablet. Native <dialog> gives a real focus trap,
// Escape handling and an inert background; we add scroll locking, closing on
// navigation and focus return to the menu button.
// Event pages remount the header on navigation. Remember a drawer navigation
// briefly so the next page can put focus back on its own menu button.
let drawerNavigatedAt = 0;
function NavDrawer({
  open,
  onClose,
  currentEvent,
  children,
  returnFocus,
  workspace,
  onSignOut,
  label = "Event navigation",
}) {
  const dialog = useRef(null);
  const closeButton = useRef(null);
  const [switching, setSwitching] = useState(false);
  const closeDrawer = useCallback(() => dialog.current?.close(), []);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return undefined;
    if (open && !element.open) {
      element.showModal();
      closeButton.current?.focus();
      document.documentElement.classList.add("drawer-open");
    }
    if (!open && element.open) element.close();
    return undefined;
  }, [open]);
  useEffect(
    () => () => document.documentElement.classList.remove("drawer-open"),
    [],
  );
  const handleClose = () => {
    document.documentElement.classList.remove("drawer-open");
    setSwitching(false);
    onClose();
    returnFocus.current?.focus();
  };
  return (
    <dialog
      ref={dialog}
      className="nav-drawer"
      aria-label={label}
      onClose={handleClose}
      onCancel={(event) => {
        event.preventDefault();
        dialog.current.close();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) dialog.current.close();
      }}
    >
      <div className="drawer-inner">
        <div className="drawer-head">
          <Link to="/events" className="event-brand" onClick={closeDrawer}>
            <img src="/vowlink-mark.webp" alt="" />
            <Wordmark />
          </Link>
          <button
            ref={closeButton}
            type="button"
            className="hdr-icon-btn"
            onClick={closeDrawer}
            aria-label="Close menu"
          >
            <UiGlyph name="close" />
          </button>
        </div>
        {currentEvent && (
          <div className={`drawer-event persona-${persona(currentEvent.type)}`}>
            <span className="switch-mark" aria-hidden="true">
              <Icon icon={eventMeta(currentEvent.type).icon} />
            </span>
            <div className="switch-copy">
              <small>
                {typeLabel(currentEvent)} ·{" "}
                {formatEventDate(currentEvent.shared.eventDate, "medium")}
              </small>
              <strong>{currentEvent.shared.title}</strong>
            </div>
            <button
              type="button"
              className="btn is-ghost"
              aria-expanded={switching}
              onClick={() => setSwitching((value) => !value)}
            >
              {switching ? "Done" : "Switch"}
            </button>
          </div>
        )}
        {switching && (
          <div className="drawer-switch">
            <EventSwitchList
              open={switching}
              currentId={currentEvent?.id}
              onChoose={closeDrawer}
            />
          </div>
        )}
        <nav
          className="drawer-nav"
          aria-label={
            workspace === "vendor"
              ? "Vendor pages"
              : workspace === "admin"
                ? "Admin pages"
                : "Event pages"
          }
          onClick={(event) => {
            if (event.target.closest("a")) drawerNavigatedAt = Date.now();
          }}
        >
          <DrawerCloseContext.Provider value={closeDrawer}>
            {children}
          </DrawerCloseContext.Provider>
        </nav>
        <div className="drawer-foot">
          <WorkspaceLinks workspace={workspace} onChoose={closeDrawer} />
          <ThemeSwitch compact />
          <button
            type="button"
            className="menu-item is-danger"
            onClick={() => {
              // The drawer is a modal <dialog>; close it so the warning is on top.
              dialog.current?.close();
              onSignOut();
            }}
          >
            <UiGlyph name="logout" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}

export default function EventHeader({
  currentEvent,
  drawerNav,
  workspace = "events",
}) {
  const signedIn = Boolean(localStorage.getItem("token"));
  const [drawer, setDrawer] = useState(false);
  const menuButton = useRef(null);
  const hasDrawer = Boolean(drawerNav);
  const navigate = useNavigate();
  const [confirm, confirmElement] = useConfirm();
  // The sign-in page clears the session once this navigation goes through, so
  // the unsaved-changes prompt can still stop it.
  async function signOut() {
    const approved = await confirm({
      title: "Sign out of VowLink?",
      description:
        "You will need your email and password to sign back in on this device. Your saved events and data are not affected.",
      confirmLabel: "Sign out",
      cancelLabel: "Stay signed in",
      icon: "lucide:log-out",
      tone: "danger",
    });
    if (approved) navigate("/admin/login", { state: { eventSignOut: true } });
  }
  useEffect(() => {
    if (hasDrawer && Date.now() - drawerNavigatedAt < 10000) {
      drawerNavigatedAt = 0;
      menuButton.current?.focus();
    }
  }, [hasDrawer]);
  return (
    <header className={`app-header${drawerNav ? " has-drawer" : ""}`}>
      {confirmElement}
      <div className="app-header-row">
        {drawerNav && (
          <button
            ref={menuButton}
            type="button"
            className="hdr-icon-btn hdr-menu"
            aria-label="Open menu"
            aria-expanded={drawer}
            aria-haspopup="dialog"
            onClick={() => setDrawer(true)}
          >
            <UiGlyph name="menu" />
          </button>
        )}
        <Link
          to={signedIn ? "/events" : "/"}
          className="event-brand"
          aria-label="VowLink, your events"
        >
          <img src="/vowlink-mark.webp" alt="" />
          <Wordmark className="brand-word" />
        </Link>
        {signedIn ? (
          <>
            <span className="hdr-divider" aria-hidden="true" />
            {workspace === "events" ? (
              <EventSwitcher currentEvent={currentEvent} />
            ) : (
              <WorkspaceLabel workspace={workspace} />
            )}
            <div className="hdr-actions">
              <NotificationBell />
              <span className="hdr-theme">
                <ThemeSwitch />
              </span>
              <AccountMenu workspace={workspace} onSignOut={signOut} />
            </div>
          </>
        ) : (
          <div className="hdr-actions">
            <ThemeSwitch />
            <Link className="btn" to="/admin/login">
              Sign in
            </Link>
          </div>
        )}
      </div>
      {drawerNav && (
        <NavDrawer
          open={drawer}
          onClose={() => setDrawer(false)}
          currentEvent={currentEvent}
          returnFocus={menuButton}
          workspace={workspace}
          onSignOut={signOut}
          label={
            workspace === "vendor"
              ? "Vendor navigation"
              : workspace === "admin"
                ? "Admin navigation"
                : "Event navigation"
          }
        >
          {drawerNav}
        </NavDrawer>
      )}
    </header>
  );
}
