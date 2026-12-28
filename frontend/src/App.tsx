import { useEffect, useState } from "react";
import { BrowserRouter, Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useMatch, useNavigate, useParams } from "react-router-dom";
import { api } from "./api";
import { ErrorBox, Loading } from "./components/ui";
import Devices from "./pages/Devices";
import Groups from "./pages/Groups";
import Integrations from "./pages/Integrations";
import Logs from "./pages/Logs";
import Overview from "./pages/Overview";
import { DomainListPage, Parental, Privacy, Rewrites, Security, SettingsPage, Setup } from "./pages/ProfilePages";
import Profiles from "./pages/Profiles";
import { AppProvider, useApp } from "./state";

const NAV = [
  { to: "overview", label: "Overview" },
  { to: "logs", label: "Logs" },
  { to: "devices", label: "Devices" },
  { to: "groups", label: "Groups" },
  { to: "security", label: "Security" },
  { to: "privacy", label: "Privacy" },
  { to: "parental", label: "Parental control" },
  { to: "denylist", label: "Denylist" },
  { to: "allowlist", label: "Allowlist" },
  { to: "rewrites", label: "Rewrites" },
  { to: "settings", label: "Settings" },
  { to: "setup", label: "Setup" },
];

function useTheme() {
  const [theme, setTheme] = useState<string>(() => localStorage.getItem("theme") ?? "system");
  useEffect(() => {
    if (theme === "system") document.documentElement.removeAttribute("data-theme");
    else document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
  }, [theme]);
  return [theme, setTheme] as const;
}

function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function Credit() {
  return (
    <a className="credit" href="https://github.com/iambrayden" target="_blank" rel="noreferrer">
      Built with <span aria-label="love">❤️</span> by iambrayden
    </a>
  );
}

function Shell({ authEnabled }: { authEnabled: boolean }) {
  const { profiles, profilesError, reloadProfiles, config } = useApp();
  const pid = useMatch("/p/:pid/*")?.params.pid;
  const navigate = useNavigate();
  const location = useLocation();
  const [theme, setTheme] = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => setMenuOpen(false), [location.pathname]);

  const current = pid ?? localStorage.getItem("profile") ?? profiles?.[0]?.id;
  const active = profiles?.find((p) => p.id === current) ? current : profiles?.[0]?.id;
  useEffect(() => {
    if (pid) localStorage.setItem("profile", pid);
  }, [pid]);

  const section = location.pathname.split("/")[3] ?? "overview";

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" });
    window.location.reload();
  };

  return (
    <div className="shell">
      <aside className={`sidebar${menuOpen ? " open" : ""}`}>
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" width={24} height={24} />
          NextDNS Manager
        </Link>
        {profiles && profiles.length > 0 && (
          <select
            className="profile-select"
            value={active}
            aria-label="Profile"
            onChange={(e) => navigate(`/p/${e.target.value}/${section}`)}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        {active && (
          <nav>
            {NAV.map((n) => (
              <NavLink key={n.to} to={`/p/${active}/${n.to}`}>
                {n.label}
              </NavLink>
            ))}
          </nav>
        )}
        <nav className="nav-bottom">
          <NavLink to="/profiles">Profiles</NavLink>
          <NavLink to="/integrations">Integrations</NavLink>
          <div className="row gap-s sidebar-foot">
            <select value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
              <option value="system">System theme</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
            {authEnabled && (
              <button className="btn small ghost" onClick={logout}>
                Sign out
              </button>
            )}
          </div>
          <Credit />
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <button className="icon-btn" onClick={() => setMenuOpen(!menuOpen)} aria-label="Menu">
            ☰
          </button>
          <span>NextDNS Manager</span>
        </header>
        <main className="content">
          {config && !config.nextdnsKey && !location.pathname.startsWith("/integrations") ? (
            <div className="card">
              <h2>Connect NextDNS</h2>
              <p className="muted">Add your NextDNS API key to get started.</p>
              <Link className="btn primary" to="/integrations">
                Add API key
              </Link>
            </div>
          ) : profilesError && !location.pathname.startsWith("/integrations") ? (
            <ErrorBox message={profilesError} onRetry={reloadProfiles} />
          ) : (
            <Outlet />
          )}
        </main>
      </div>
      <Toasts />
    </div>
  );
}

function Home() {
  const { profiles } = useApp();
  if (!profiles) return <Loading />;
  if (!profiles.length) return <Navigate to="/profiles" replace />;
  const saved = localStorage.getItem("profile");
  const id = profiles.find((p) => p.id === saved)?.id ?? profiles[0].id;
  return <Navigate to={`/p/${id}/overview`} replace />;
}

function ProfileRoutes() {
  const { reloadProfiles } = useApp();
  const { pid } = useParams();
  return (
    <Routes>
      <Route path="overview" element={<Overview key={pid} />} />
      <Route path="logs" element={<Logs key={pid} />} />
      <Route path="devices" element={<Devices key={pid} />} />
      <Route path="groups" element={<Groups key={pid} />} />
      <Route path="security" element={<Security key={pid} />} />
      <Route path="privacy" element={<Privacy key={pid} />} />
      <Route path="parental" element={<Parental key={pid} />} />
      <Route path="denylist" element={<DomainListPage key={`${pid}-deny`} list="denylist" />} />
      <Route path="allowlist" element={<DomainListPage key={`${pid}-allow`} list="allowlist" />} />
      <Route path="rewrites" element={<Rewrites key={pid} />} />
      <Route path="settings" element={<SettingsPage key={pid} onRenamed={reloadProfiles} />} />
      <Route path="setup" element={<Setup key={pid} />} />
      <Route path="*" element={<Navigate to="overview" replace />} />
    </Routes>
  );
}

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="login">
      <form
        className="card login-card"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api("/api/auth/login", { method: "POST", body: { password } });
            onDone();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="brand">
          <img src="/favicon.svg" alt="" width={28} height={28} />
          NextDNS Manager
        </div>
        <label className="stack gap-xs">
          <span className="small muted">Password</span>
          <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </label>
        {error && <div className="error-text">{error}</div>}
        <button className="btn primary" disabled={busy || !password}>
          Sign in
        </button>
      </form>
      <Credit />
    </div>
  );
}

export default function App() {
  const [auth, setAuth] = useState<{ authEnabled: boolean; authenticated: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const check = () =>
    api<{ authEnabled: boolean; authenticated: boolean }>("/api/auth/status")
      .then((a) => {
        setAuth(a);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));

  useEffect(() => {
    check();
    const onUnauthorized = () => setAuth((a) => (a ? { ...a, authenticated: false } : a));
    window.addEventListener("ndm:unauthorized", onUnauthorized);
    return () => window.removeEventListener("ndm:unauthorized", onUnauthorized);
  }, []);

  if (error) return <div className="content"><ErrorBox message={error} onRetry={check} /></div>;
  if (!auth) return <Loading />;
  if (!auth.authenticated) return <Login onDone={check} />;

  return (
    <BrowserRouter>
      <AppProvider>
        <Routes>
          <Route element={<Shell authEnabled={auth.authEnabled} />}>
            <Route index element={<Home />} />
            <Route path="profiles" element={<Profiles />} />
            <Route path="integrations" element={<Integrations />} />
            <Route path="p/:pid/*" element={<ProfileRoutes />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </AppProvider>
    </BrowserRouter>
  );
}
