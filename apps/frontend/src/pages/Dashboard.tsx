import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Bell, Clock, Grid2X2, LayoutList, MoreHorizontal, Plus, Search, Star } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import Brand from "../components/Brand";
import CanvasPreview from "../components/Dashboard/CanvasPreview";
import { useAuthContext } from "../contexts/AuthContext/AuthContext";
import { useAppearance, type Appearance } from "../utils/appearance";
import { readDiagramArrays } from "../utils/diagramLoading";
import { getItemLocalStorage, setItemLocalStorage } from "../utils/localStorage";
import { workspaceApi, workspaceError } from "../utils/workspaceApi";

type Document = { id: string; title: string; createdAt: string; updatedAt: string; ownerName: string | null; access: "OWNER" | "EDIT" | "VIEW"; starred: boolean };
type Invitation = {
  id: string; diagram: { id: string | null; title: string | null };
  inviter: { name: string | null; email: string | null };
  accessLevel: "VIEW" | "EDIT"; status: "PENDING" | "ACCEPTED" | "REJECTED"; readAt: string | null; invitedAt: string;
};
type InvitationList = { invitations: Invitation[] };
type Profile = { name: string | null; email: string };
type Preview = ReturnType<typeof readDiagramArrays>;
type Action = { method: "POST" | "PATCH" | "DELETE"; label: string; path: string; kind: "rename" | "share" | "confirm"; doc: Document };
const root = "/diagrams/workspace";
const pageSize = 12;
type SortOrder = "modified" | "created" | "title";
const areas = [
  ["all", "All diagrams"], ["recent", "Recent"], ["starred", "Starred"], ["owned", "Owned by me"],
  ["shared", "Shared with me"], ["invitations", "Invitations"], ["notifications", "Notifications"],
  ["profile", "Profile"], ["settings", "Settings"],
] as const;

function dateLabel(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

function storePreference(key: string, value: string) {
  try { setItemLocalStorage(key, value); } catch { /* The current preference still applies. */ }
}

function ActionDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="fd-dialog" onClose={onClose} aria-labelledby="dialog-title">
    <h2 id="dialog-title">{title}</h2>{children}
  </dialog>;
}

export default function Dashboard() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const { user, handleSignOut } = useAuthContext();
  const params = new URLSearchParams(search);
  const section = pathname === "/invitations" ? "invitations" : params.get("section") ?? "all";
  const current = areas.find(([key]) => key === section) ?? areas[0];
  const [appearance, setAppearance] = useAppearance();
  const [rows, setRows] = useState<Document[]>([]);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [profile, setProfile] = useState<Profile>();
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<SortOrder>(() => {
    const stored = getItemLocalStorage("flowdraw.sort");
    return stored === "title" || stored === "created" ? stored : "modified";
  });
  const [view, setView] = useState<"grid" | "list">(() => getItemLocalStorage("flowdraw.view") === "list" ? "list" : "grid");
  const [page, setPage] = useState(0);
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  const [previewFailed, setPreviewFailed] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [invitationLoading, setInvitationLoading] = useState(true);
  const [loadIssue, setLoadIssue] = useState("");
  const [invitationIssue, setInvitationIssue] = useState("");
  const [issue, setIssue] = useState("");
  const [feedback, setFeedback] = useState("");
  const [working, setWorking] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  const loadDocuments = useCallback(async (signal?: AbortSignal) => {
    setLoadIssue("");
    try {
      const result = await workspaceApi<Document[]>(root, { signal });
      if (!signal?.aborted) setRows(result);
    } catch (error) {
      if (!signal?.aborted) setLoadIssue(workspaceError(error));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);
  const invitationRequest = useRef(0);
  const loadInvitations = useCallback(async (signal?: AbortSignal) => {
    const request = ++invitationRequest.current;
    try {
      const result = await workspaceApi<InvitationList>("/invitations/all-user-invitations", { signal });
      if (!signal?.aborted && request === invitationRequest.current) {
        setInvitations(result.invitations);
        setInvitationIssue("");
      }
    } catch (error) {
      if (!signal?.aborted && request === invitationRequest.current) setInvitationIssue(workspaceError(error));
    } finally {
      if (!signal?.aborted && request === invitationRequest.current) setInvitationLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadDocuments(controller.signal);
    void loadInvitations(controller.signal);
    void workspaceApi<Profile>("/users/profile", { signal: controller.signal }).then(setProfile).catch(() => {});
    const refresh = () => { if (!document.hidden) void loadInvitations(controller.signal); };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [loadDocuments, loadInvitations]);

  const filtered = rows.filter(row =>
    row.title.toLowerCase().includes(query.trim().toLowerCase()) &&
    (current[0] !== "starred" || row.starred) &&
    (current[0] !== "owned" || row.access === "OWNER") &&
    (current[0] !== "shared" || row.access !== "OWNER"),
  ).sort((a, b) => {
    if (current[0] === "recent" || order === "modified") return b.updatedAt.localeCompare(a.updatedAt);
    if (order === "created") return b.createdAt.localeCompare(a.createdAt);
    return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
  });
  const documents = current[0] === "recent" ? filtered.slice(0, 24) : filtered;
  const pageIndex = Math.min(page, Math.max(0, Math.ceil(documents.length / pageSize) - 1));
  const visible = documents.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
  const documentSection = ["all", "recent", "starred", "owned", "shared"].includes(current[0]);
  const previewKey = documentSection && view === "grid" ? JSON.stringify(visible.map(({ id, updatedAt }) => [id, updatedAt])) : "";
  useEffect(() => {
    if (!previewKey || previewKey === "[]") return;
    const controller = new AbortController();
    setPreviews({});
    setPreviewFailed(false);
    setPreviewReady(false);
    const ids = (JSON.parse(previewKey) as [string, string][]).map(([id]) => id);
    void workspaceApi<{ id: string; elements: unknown; connections: unknown }[]>(`${root}/previews`, {
      method: "POST", data: { ids }, signal: controller.signal,
    }).then(snapshots => {
      if (controller.signal.aborted) return;
      const available: Record<string, Preview> = {};
      for (const { id, elements, connections } of snapshots) {
        try { available[id] = readDiagramArrays(elements, connections); } catch { /* Keep malformed previews isolated. */ }
      }
      setPreviews(available);
      setPreviewReady(true);
    }).catch(() => { if (!controller.signal.aborted) setPreviewFailed(true); });
    return () => controller.abort();
  }, [previewKey]);

  useEffect(() => {
    if (current[0] === "invitations" && hash.startsWith("#invite-")) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: "center" });
    }
  }, [current, hash, invitations]);

  useEffect(() => {
    if (!openMenu) return;
    const closeOutside = (event: MouseEvent) => {
      if (event.target instanceof Element && !event.target.closest(".fd-doc-actions")) setOpenMenu(null);
    };
    document.addEventListener("click", closeOutside);
    return () => document.removeEventListener("click", closeOutside);
  }, [openMenu]);

  async function perform(operation: () => Promise<void>, success?: string) {
    if (working) return;
    setWorking(true);
    setIssue("");
    setFeedback("");
    try { await operation(); if (success) setFeedback(success); }
    catch (error) { setIssue(workspaceError(error)); }
    finally { setWorking(false); }
  }

  async function star(doc: Document) {
    if (working) return;
    setRows(previous => previous.map(row => row.id === doc.id ? { ...row, starred: !doc.starred } : row));
    await perform(async () => {
      try {
        await workspaceApi(`${root}/${encodeURIComponent(doc.id)}/star`, { method: "PUT", data: { starred: !doc.starred } });
      } catch (error) {
        setRows(previous => previous.map(row => row.id === doc.id ? { ...row, starred: doc.starred } : row));
        throw error;
      }
    });
  }

  function openDocument(id: string) { navigate(`/draw?id=${encodeURIComponent(id)}`); }

  function runAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action) return;
    const fields = new FormData(event.currentTarget);
    const data = action.kind === "rename" ? { title: fields.get("title") } : action.kind === "share" ?
      { diagramId: action.doc.id, email: fields.get("email"), access: fields.get("access") } : undefined;
    void perform(async () => {
      await workspaceApi(action.path, { method: action.method, data });
      setAction(null);
      if (action.kind !== "share") await loadDocuments();
    }, action.kind === "share" ? "Invitation sent." : "Workspace updated.");
  }

  const validInvitations = invitations.filter(item => item.diagram.id);
  const unread = validInvitations.filter(item => !item.readAt).length;
  function markRead(id?: string) {
    return perform(async () => {
      await workspaceApi("/invitations/notifications/read", { method: "PATCH", data: id ? { id } : {} });
      await loadInvitations();
    });
  }
  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    void perform(async () => setProfile(await workspaceApi<Profile>("/users/profile", { method: "PATCH", data: { name } })), "Profile saved.");
  }

  return <div className="fd-product fd-workspace">
    <aside className="fd-sidebar">
      <Brand />
      <button className="fd-button fd-primary" type="button" disabled={working} onClick={() => void perform(async () => {
        const result = await workspaceApi<{ id: string }>("/diagrams/create", { method: "POST" });
        openDocument(result.id);
      })}><Plus size={16} /> New diagram</button>
      <nav aria-label="Workspace">{areas.map(([key, label]) => <Link key={key} to={key === "all" ? "/dashboard" : `/dashboard?section=${key}`}
        aria-current={current[0] === key ? "page" : undefined} onClick={() => { setPage(0); setOpenMenu(null); }}>
        {key === "notifications" && <Bell size={15} aria-hidden="true" />}{label}
        {key === "notifications" && unread > 0 && <span className="fd-badge" aria-label={`${unread} unread`}>{unread}</span>}
      </Link>)}</nav>
      <div className="fd-account"><strong>{profile?.name || user?.email || "Account"}</strong><button type="button" onClick={handleSignOut}>Sign out</button></div>
    </aside>
    <main className="fd-workspace-main">
      <h1>{current[1]}</h1>
      {issue && <p role="alert" className="fd-error">{issue}</p>}
      {feedback && <p role="status" className="fd-notice">{feedback}</p>}
      {documentSection && <>
        <div className="fd-controls">
          <label className="fd-search"><Search size={16} aria-hidden="true" />
            <input aria-label="Search diagrams" placeholder="Search diagrams" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
          </label>
          {query && <button className="fd-button" onClick={() => { setQuery(""); setPage(0); }}>Clear</button>}
          {current[0] !== "recent" && <select aria-label="Sort diagrams" value={order} onChange={event => {
            const value = event.target.value as SortOrder; setOrder(value); storePreference("flowdraw.sort", value); setPage(0);
          }}>
            <option value="modified">Last modified</option><option value="created">Date created</option><option value="title">Name</option>
          </select>}
          {(["grid", "list"] as const).map(mode => <button key={mode} className="fd-button" type="button" aria-pressed={view === mode}
            aria-label={`${mode} view`} onClick={() => { setView(mode); storePreference("flowdraw.view", mode); }}>
            {mode === "grid" ? <Grid2X2 size={16} /> : <LayoutList size={16} />}
          </button>)}
        </div>
        {loading && <p role="status">Loading diagrams…</p>}
        {loadIssue && <div className="fd-notice"><p role="alert">{loadIssue}</p><button className="fd-button" onClick={() => void loadDocuments()}>Retry</button></div>}
        {!loading && !loadIssue && !visible.length && <div className="fd-card">
          <h2>{query ? "No matching diagrams" : current[0] === "starred" ? "No starred diagrams" :
            current[0] === "shared" ? "No shared diagrams yet" : "No diagrams here yet"}</h2>
          <p>{query ? "Try a different title." : current[0] === "starred" ? "Star a diagram to find it here." :
            current[0] === "shared" ? "Accepted invitations will appear here." : "Create a diagram to get started."}</p>
        </div>}
        <div className={view === "grid" ? "fd-doc-grid" : "fd-doc-list"}>
          {visible.map(doc => {
            const path = `${root}/${encodeURIComponent(doc.id)}`;
            const preview = previews[doc.id];
            return <article key={doc.id} className="fd-doc">
              <Link to={`/draw?id=${encodeURIComponent(doc.id)}`} className="fd-doc-link">
                {view === "grid" && <div className="fd-doc-preview" aria-hidden="true">
                  {preview?.elements.some(element => !element.isDeleted) || preview?.connections.length ?
                    <CanvasPreview elements={preview.elements} connections={preview.connections} /> :
                    <span>{preview ? "Blank canvas" : previewFailed || previewReady ? "Preview unavailable" : "Loading preview…"}</span>}
                </div>}
                <div className="fd-doc-meta"><strong>{doc.title}</strong><span><Clock size={12} /> {dateLabel(doc.updatedAt)}
                  {doc.access !== "OWNER" ? ` · ${doc.ownerName || "Shared"} · ${doc.access === "EDIT" ? "Editor" : "Viewer"}` : ""}</span></div>
              </Link>
              <div className="fd-doc-actions">
                <button type="button" className="fd-button" aria-label={`${doc.starred ? "Unstar" : "Star"} ${doc.title}`}
                  aria-pressed={doc.starred} disabled={working} onClick={() => void star(doc)}><Star size={15} fill={doc.starred ? "currentColor" : "none"} /></button>
                <button type="button" className="fd-button" aria-label={`Actions for ${doc.title}`} aria-expanded={openMenu === doc.id}
                  onKeyDown={event => { if (event.key === "Escape") setOpenMenu(null); }}
                  onClick={() => setOpenMenu(openMenu === doc.id ? null : doc.id)}><MoreHorizontal size={16} /></button>
                {openMenu === doc.id && <div className="fd-menu" onKeyDown={event => { if (event.key === "Escape") setOpenMenu(null); }}>
                  <button onClick={() => openDocument(doc.id)}>Open</button>
                  <button disabled={working} onClick={() => { setOpenMenu(null); void star(doc); }}>{doc.starred ? "Unstar" : "Star"}</button>
                  {doc.access !== "VIEW" && <>
                    <button onClick={() => { setOpenMenu(null); setAction({ method: "PATCH", label: "Rename diagram", path: `${path}/title`, kind: "rename", doc }); }}>Rename</button>
                    <button disabled={working} onClick={() => { setOpenMenu(null); void perform(async () => {
                      await workspaceApi(`${path}/duplicate`, { method: "POST" }); await loadDocuments();
                    }, "Diagram duplicated."); }}>Duplicate</button>
                  </>}
                  {doc.access === "OWNER" && <button onClick={() => { setOpenMenu(null); setAction({ method: "POST", label: "Share diagram", path: "/invitations/invite", kind: "share", doc }); }}>Share</button>}
                  <button className="fd-error" onClick={() => {
                    setOpenMenu(null); setAction({ method: "DELETE", label: doc.access === "OWNER" ? "Delete diagram" : "Leave shared diagram",
                      path: doc.access === "OWNER" ? path : `${path}/membership`, kind: "confirm", doc });
                  }}>{doc.access === "OWNER" ? "Delete" : "Remove from workspace"}</button>
                </div>}
              </div>
            </article>;
          })}
        </div>
        {documents.length > pageSize && <div className="fd-actions fd-pagination">
          <button className="fd-button" disabled={!pageIndex} onClick={() => setPage(pageIndex - 1)}>Previous</button>
          <span>Page {pageIndex + 1} of {Math.ceil(documents.length / pageSize)}</span>
          <button className="fd-button" disabled={(pageIndex + 1) * pageSize >= documents.length} onClick={() => setPage(pageIndex + 1)}>Next</button>
        </div>}
      </>}
      {(current[0] === "notifications" || current[0] === "invitations") && <>
        {invitationLoading && <p role="status">Loading invitations…</p>}
        {invitationIssue && <div className="fd-notice"><p role="alert">{invitationIssue}</p><button className="fd-button" onClick={() => void loadInvitations()}>Retry</button></div>}
        {current[0] === "notifications" && unread > 0 && <button className="fd-button" disabled={working} onClick={() => void markRead()}>Mark all as read</button>}
        {!invitationLoading && !validInvitations.length && !invitationIssue && <p className="fd-card">{current[0] === "notifications" ? "No notifications yet." : "No invitations yet."}</p>}
        <div className="fd-invitations">
          {[...validInvitations].sort((a, b) => b.invitedAt.localeCompare(a.invitedAt)).map(item => <article key={item.id} className="fd-card" id={`invite-${item.id}`}>
            <h2>{item.diagram.title}</h2>
            <p>{item.inviter.name || item.inviter.email || "A collaborator"} invited you with {item.accessLevel === "EDIT" ? "edit" : "view"} access.</p>
            <p>{dateLabel(item.invitedAt)} · {item.status.toLowerCase()}</p>
            <div className="fd-actions">
              {current[0] === "notifications" ? <>
                {!item.readAt && <button className="fd-button" disabled={working} onClick={() => void markRead(item.id)}>Mark as read</button>}
                <Link className="fd-button" to={`/dashboard?section=invitations#invite-${item.id}`}>View invitation</Link>
              </> : item.status === "PENDING" ? [true, false].map(accept =>
                <button key={String(accept)} className={accept ? "fd-button fd-primary" : "fd-button"} disabled={working}
                  onClick={() => void perform(async () => {
                    await workspaceApi("/invitations/update-invitation-status", { method: "PATCH", data: { invitationId: item.id, accept } });
                    await Promise.all([loadInvitations(), loadDocuments()]);
                  }, accept ? "Invitation accepted." : "Invitation declined.")}>{accept ? "Accept" : "Decline"}</button>
              ) : item.status === "ACCEPTED" && item.diagram.id && rows.some(row => row.id === item.diagram.id) &&
              <Link className="fd-button" to={`/draw?id=${encodeURIComponent(item.diagram.id)}`}>Open diagram</Link>}
            </div>
          </article>)}
        </div>
      </>}
      {current[0] === "profile" && <section className="fd-card fd-preferences">
        <p>Email <strong>{profile?.email ?? user?.email}</strong></p>
        <p>Sign-in provider <strong>{user?.app_metadata.provider === "google" ? "Google" : "Email"}</strong></p>
        {profile ? <form className="fd-form" onSubmit={saveProfile}>
          <label htmlFor="profile-name">Display name</label>
          <input key={profile.name} id="profile-name" name="name" defaultValue={profile.name ?? ""} required maxLength={100} />
          <button className="fd-button fd-primary" disabled={working}>Save profile</button>
        </form> : <button className="fd-button" onClick={() => void perform(async () => setProfile(await workspaceApi<Profile>("/users/profile")))}>Load profile</button>}
      </section>}
      {current[0] === "settings" && <section className="fd-card fd-preferences">
        <label htmlFor="appearance">Appearance</label>
        <select id="appearance" value={appearance} onChange={event => setAppearance(event.target.value as Appearance)}>
          <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
        </select>
        <label htmlFor="default-view">Default diagram view</label>
        <select id="default-view" value={view} onChange={event => {
          const value = event.target.value === "list" ? "list" : "grid"; setView(value); storePreference("flowdraw.view", value);
        }}><option value="grid">Grid</option><option value="list">List</option></select>
      </section>}
    </main>
    {action && <ActionDialog title={action.label} onClose={() => setAction(null)}>
      <form className="fd-form" onSubmit={runAction}>
        {action.kind === "rename" && <><label htmlFor="diagram-title">Title</label><input id="diagram-title" name="title" required maxLength={120} defaultValue={action.doc.title} /></>}
        {action.kind === "share" && <><label htmlFor="recipient">Recipient email</label><input id="recipient" name="email" type="email" required />
          <label htmlFor="access">Access</label><select id="access" name="access"><option value="VIEW">Can view</option><option value="EDIT">Can edit</option></select></>}
        {action.kind === "confirm" && <p>{action.doc.access === "OWNER" ? "Permanently delete" : "Remove your access to"} <strong>{action.doc.title}</strong>?</p>}
        {issue && <p className="fd-error" role="alert">{issue}</p>}
        <div className="fd-actions"><button type="button" className="fd-button" onClick={() => { setIssue(""); setAction(null); }}>Cancel</button>
          <button className="fd-button fd-primary" disabled={working}>{action.kind === "share" ? "Send invitation" : action.label}</button></div>
      </form>
    </ActionDialog>}
  </div>;
}
