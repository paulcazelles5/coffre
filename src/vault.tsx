import {
  useEffect,
  useState,
  useRef,
  useMemo,
  FormEvent,
} from "react";
import { Link, useNavigate, Navigate } from "react-router";
import { GraphView } from "./graph";
import { SettingsPanel } from "./settings";

type User = { id: number; email: string; name?: string | null };
type Folder = { id: number; parent_id: number | null; name: string; created_at: string };
type Note = {
  id: number;
  folder_id: number | null;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
};

async function api<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any).error || `Erreur ${res.status}`);
  return data as T;
}

function fmtDate(s: string | null | undefined) {
  if (!s) return "—";
  try {
    return new Date(s).toLocaleString("fr-FR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(s);
  }
}

type TreeFolder = Folder & { children: TreeFolder[]; notes: Note[] };

function buildTree(folders: Folder[], notes: Note[]) {
  const map = new Map<number, TreeFolder>();
  folders.forEach((f) => map.set(f.id, { ...f, children: [], notes: [] }));
  const roots: TreeFolder[] = [];
  for (const f of map.values()) {
    if (f.parent_id && map.has(f.parent_id)) map.get(f.parent_id)!.children.push(f);
    else roots.push(f);
  }
  const orphanNotes: Note[] = [];
  for (const n of notes) {
    if (n.folder_id && map.has(n.folder_id)) map.get(n.folder_id)!.notes.push(n);
    else orphanNotes.push(n);
  }
  const sortF = (a: TreeFolder, b: TreeFolder) => a.name.localeCompare(b.name);
  const sortN = (a: Note, b: Note) => (a.title || "").localeCompare(b.title || "");
  function sortTree(list: TreeFolder[]) {
    list.sort(sortF);
    list.forEach((f) => {
      f.children.sort(sortF);
      f.notes.sort(sortN);
      sortTree(f.children);
    });
  }
  sortTree(roots);
  orphanNotes.sort(sortN);
  return { roots, orphanNotes };
}

export function Vault() {
  const nav = useNavigate();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  const [active, setActive] = useState<Note | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<"editor" | "graph" | "settings">("editor");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    type: "folder" | "note" | "root";
    id?: number;
  } | null>(null);
  const [renaming, setRenaming] = useState<{ type: "folder" | "note"; id: number } | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const filteredNotes = useMemo(() => {
    if (!search.trim()) return notes;
    const q = search.toLowerCase();
    return notes.filter(
      (n) => (n.title || "").toLowerCase().includes(q) || (n.content || "").toLowerCase().includes(q),
    );
  }, [notes, search]);

  const { roots, orphanNotes } = useMemo(
    () => buildTree(folders, search.trim() ? filteredNotes : notes),
    [folders, notes, filteredNotes, search],
  );

  async function load() {
    try {
      const me = await api<{ user: User | null }>("/auth/me");
      if (!me.user) {
        nav("/login");
        return;
      }
      setUser(me.user);
      const [fData, nData] = await Promise.all([
        api<{ folders: Folder[] }>("/folders"),
        api<{ notes: Note[] }>("/notes"),
      ]);
      setFolders(fData.folders);
      setNotes(nData.notes);
      setExpanded(new Set(fData.folders.map((f) => f.id)));
      if (nData.notes[0] && !active) selectNote(nData.notes[0]);
    } catch (e: any) {
      setError(e.message);
      setUser(null);
    }
  }

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    const h = () => setCtxMenu(null);
    window.addEventListener("click", h);
    return () => window.removeEventListener("click", h);
  }, []);

  function selectNote(n: Note) {
    if (dirty && active) doSave(active.id, title, content);
    setActive(n);
    setTitle(n.title);
    setContent(n.content);
    setDirty(false);
    setView("editor");
  }

  async function doSave(id: number, t: string, c: string) {
    setSaving(true);
    try {
      const data = await api<{ note: Note }>(`/notes/${id}`, {
        method: "PUT",
        body: JSON.stringify({ title: t, content: c }),
      });
      setNotes((list) => list.map((n) => (n.id === data.note.id ? data.note : n)));
      if (active?.id === id) setActive(data.note);
      setDirty(false);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  function scheduleSave(id: number, t: string, c: string) {
    setDirty(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => doSave(id, t, c), 800);
  }

  async function createFolder(parentId: number | null = null) {
    const name = prompt("Nom du dossier :", "Nouveau dossier");
    if (!name) return;
    const data = await api<{ folder: Folder }>("/folders", {
      method: "POST",
      body: JSON.stringify({ name, parent_id: parentId }),
    });
    setFolders((f) => [...f, data.folder]);
    setExpanded((s) => new Set([...s, data.folder.id]));
  }

  async function createNote(folderId: number | null = null) {
    const data = await api<{ note: Note }>("/notes", {
      method: "POST",
      body: JSON.stringify({ title: "Nouvelle note", content: "", folder_id: folderId }),
    });
    setNotes((n) => [data.note, ...n]);
    selectNote(data.note);
  }

  async function renameFolder(id: number, name: string) {
    const data = await api<{ folder: Folder }>(`/folders/${id}`, {
      method: "PUT",
      body: JSON.stringify({ name }),
    });
    setFolders((list) => list.map((f) => (f.id === id ? data.folder : f)));
  }

  async function renameNote(id: number, name: string) {
    const data = await api<{ note: Note }>(`/notes/${id}`, {
      method: "PUT",
      body: JSON.stringify({ title: name, content: notes.find((n) => n.id === id)?.content || "" }),
    });
    setNotes((list) => list.map((n) => (n.id === id ? data.note : n)));
    if (active?.id === id) {
      setActive(data.note);
      setTitle(data.note.title);
    }
  }

  async function deleteFolder(id: number) {
    if (!confirm("Supprimer ce dossier ?")) return;
    await api(`/folders/${id}`, { method: "DELETE" });
    setFolders((list) => list.filter((f) => f.id !== id && f.parent_id !== id));
    setNotes((list) => list.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n)));
  }

  async function deleteNote(id: number) {
    if (!confirm("Supprimer cette note ?")) return;
    await api(`/notes/${id}`, { method: "DELETE" });
    setNotes((list) => list.filter((n) => n.id !== id));
    if (active?.id === id) {
      setActive(null);
      setTitle("");
      setContent("");
      setDirty(false);
    }
  }

  async function moveNoteToFolder(noteId: number, folderId: number | null) {
    const n = notes.find((x) => x.id === noteId);
    if (!n) return;
    const data = await api<{ note: Note }>(`/notes/${noteId}`, {
      method: "PUT",
      body: JSON.stringify({ title: n.title, content: n.content, folder_id: folderId }),
    });
    setNotes((list) => list.map((x) => (x.id === noteId ? data.note : x)));
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    nav("/login");
  }

  function toggleExpand(id: number) {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function startRename(type: "folder" | "note", id: number, current: string) {
    setRenaming({ type, id });
    setRenameVal(current);
    setCtxMenu(null);
  }

  function commitRename() {
    if (!renaming) return;
    const v = renameVal.trim();
    if (v) {
      if (renaming.type === "folder") renameFolder(renaming.id, v);
      else renameNote(renaming.id, v);
    }
    setRenaming(null);
  }

  function FolderNode({ folder, depth }: { folder: TreeFolder; depth: number }) {
    const open = expanded.has(folder.id);
    const isRenaming = renaming?.type === "folder" && renaming.id === folder.id;
    return (
      <div>
        <div
          className="group flex items-center gap-1 rounded px-1 py-[3px] text-[13px] cursor-pointer hover:bg-white/[0.06]"
          style={{ paddingLeft: 6 + depth * 12 }}
          onClick={() => toggleExpand(folder.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setCtxMenu({ x: e.clientX, y: e.clientY, type: "folder", id: folder.id });
          }}
        >
          <span className="w-4 text-center text-white/40 text-[10px]">{open ? "▼" : "▶"}</span>
          <span className="text-amber-400/90 text-sm">📁</span>
          {isRenaming ? (
            <input
              autoFocus
              className="flex-1 bg-black/40 border border-violet-500/50 rounded px-1 py-0.5 text-[13px] outline-none"
              value={renameVal}
              onChange={(e) => setRenameVal(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") setRenaming(null);
              }}
              onClick={(e) => e.stopPropagation()}
            />
          ) : (
            <span className="flex-1 truncate font-medium text-white/90">{folder.name}</span>
          )}
        </div>
        {open && (
          <div>
            {folder.children.map((c) => (
              <FolderNode key={c.id} folder={c} depth={depth + 1} />
            ))}
            {folder.notes.map((n) => (
              <NoteRow key={n.id} note={n} depth={depth + 1} />
            ))}
          </div>
        )}
      </div>
    );
  }

  function NoteRow({ note, depth }: { note: Note; depth: number }) {
    const isActive = active?.id === note.id;
    const isRenaming = renaming?.type === "note" && renaming.id === note.id;
    return (
      <div
        className={`group flex items-center gap-1 rounded px-1 py-[3px] text-[13px] cursor-pointer ${
          isActive ? "bg-violet-600/25 text-violet-100" : "hover:bg-white/[0.06]"
        }`}
        style={{ paddingLeft: 6 + depth * 12 + 16 }}
        onClick={() => selectNote(note)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setCtxMenu({ x: e.clientX, y: e.clientY, type: "note", id: note.id });
        }}
      >
        <span className="text-sm opacity-70">📄</span>
        {isRenaming ? (
          <input
            autoFocus
            className="flex-1 bg-black/40 border border-violet-500/50 rounded px-1 py-0.5 text-[13px] outline-none"
            value={renameVal}
            onChange={(e) => setRenameVal(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") setRenaming(null);
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="flex-1 truncate">{note.title || "Sans titre"}</span>
        )}
      </div>
    );
  }

  if (user === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde]">
        Chargement…
      </div>
    );
  }

  return (
    <div className="h-screen bg-[#1e1e1e] text-[#dcddde] flex overflow-hidden">
      <div className="w-12 flex-shrink-0 bg-[#151515] border-r border-white/5 flex flex-col items-center py-3 gap-1">
        <button
          title="Explorateur"
          onClick={() => setView("editor")}
          className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg ${
            view === "editor" ? "bg-white/10 text-white" : "text-white/40 hover:bg-white/5"
          }`}
        >
          📂
        </button>
        <button
          title="Graph"
          onClick={() => setView("graph")}
          className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg ${
            view === "graph" ? "bg-white/10 text-white" : "text-white/40 hover:bg-white/5"
          }`}
        >
          🕸
        </button>
        <button
          title="Clés API"
          onClick={() => setView("settings")}
          className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg ${
            view === "settings" ? "bg-white/10 text-white" : "text-white/40 hover:bg-white/5"
          }`}
        >
          🔑
        </button>
        <div className="flex-1" />
        <button title="Déconnexion" onClick={logout} className="w-9 h-9 rounded-lg text-white/30 hover:bg-white/5 text-sm">
          ⎋
        </button>
      </div>

      {view !== "settings" && (
        <aside className="w-64 flex-shrink-0 border-r border-white/5 bg-[#1a1a1a] flex flex-col">
          <div className="px-3 py-2.5 border-b border-white/5 flex items-center gap-2">
            <span className="font-semibold text-sm">Coffre</span>
            <span className="text-[10px] text-white/30 ml-auto">{notes.length} notes</span>
          </div>
          <div className="px-2 py-2">
            <input
              className="w-full rounded-md bg-black/30 border border-white/10 px-2.5 py-1.5 text-xs outline-none focus:border-violet-500/50"
              placeholder="Rechercher…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="px-2 pb-2 flex gap-1">
            <button onClick={() => createFolder(null)} className="flex-1 rounded-md bg-white/5 hover:bg-white/10 py-1.5 text-xs text-white/70">
              📁+
            </button>
            <button onClick={() => createNote(null)} className="flex-1 rounded-md bg-violet-600/80 hover:bg-violet-500 py-1.5 text-xs font-medium">
              📄+
            </button>
          </div>
          <div
            className="flex-1 overflow-auto px-1 pb-3"
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu({ x: e.clientX, y: e.clientY, type: "root" });
            }}
          >
            {roots.map((f) => (
              <FolderNode key={f.id} folder={f} depth={0} />
            ))}
            {orphanNotes.map((n) => (
              <NoteRow key={n.id} note={n} depth={0} />
            ))}
            {notes.length === 0 && <p className="text-xs text-white/30 px-3 py-4">Aucune note.</p>}
          </div>
          <div className="px-3 py-2 border-t border-white/5 text-[11px] text-white/30 truncate">{user?.email}</div>
        </aside>
      )}

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {error && (
          <div className="bg-red-900/40 text-red-200 px-4 py-1.5 text-sm flex justify-between">
            <span>{error}</span>
            <button onClick={() => setError("")}>✕</button>
          </div>
        )}
        {view === "settings" ? (
          <SettingsPanel onClose={() => setView("editor")} />
        ) : view === "graph" ? (
          <GraphView notes={notes} activeId={active?.id ?? null} onSelect={selectNote} />
        ) : active ? (
          <>
            <div className="flex items-center gap-2 px-4 py-2 border-b border-white/5 bg-[#1a1a1a]/60">
              <input
                className="flex-1 bg-transparent text-lg font-semibold outline-none"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (active) scheduleSave(active.id, e.target.value, content);
                }}
                placeholder="Titre"
              />
              <span className="text-[11px] text-white/30">
                {dirty ? <span className="text-amber-400/80">●</span> : saving ? "…" : "✓"}
              </span>
              <span className="text-[11px] text-white/25 hidden sm:inline">{fmtDate(active.updated_at)}</span>
            </div>
            <textarea
              className="flex-1 bg-transparent px-6 py-4 outline-none resize-none text-[15px] leading-relaxed font-mono"
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                if (active) scheduleSave(active.id, title, e.target.value);
              }}
              placeholder="Écris ici… [[Liens wiki]] pour le graphe."
              spellCheck={false}
            />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-white/40 gap-3">
            <div className="text-4xl opacity-40">🗄</div>
            <p className="text-sm">Sélectionne ou crée une note</p>
            <button onClick={() => createNote(null)} className="mt-2 rounded-md bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm text-white">
              + Nouvelle note
            </button>
          </div>
        )}
      </div>

      {ctxMenu && (
        <div
          className="fixed z-50 min-w-[180px] rounded-lg border border-white/10 bg-[#2a2a2a] shadow-2xl py-1 text-sm"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {ctxMenu.type === "root" && (
            <>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createFolder(null); setCtxMenu(null); }}>
                📁 Nouveau dossier
              </button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createNote(null); setCtxMenu(null); }}>
                📄 Nouvelle note
              </button>
            </>
          )}
          {ctxMenu.type === "folder" && ctxMenu.id != null && (
            <>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createNote(ctxMenu.id!); setCtxMenu(null); }}>
                📄 Note ici
              </button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createFolder(ctxMenu.id!); setCtxMenu(null); }}>
                📁 Sous-dossier
              </button>
              <button
                className="w-full text-left px-3 py-1.5 hover:bg-white/10"
                onClick={() => {
                  const f = folders.find((x) => x.id === ctxMenu.id);
                  if (f) startRename("folder", f.id, f.name);
                }}
              >
                Renommer
              </button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-red-900/40 text-red-300" onClick={() => { deleteFolder(ctxMenu.id!); setCtxMenu(null); }}>
                Supprimer
              </button>
            </>
          )}
          {ctxMenu.type === "note" && ctxMenu.id != null && (
            <>
              <button
                className="w-full text-left px-3 py-1.5 hover:bg-white/10"
                onClick={() => {
                  const n = notes.find((x) => x.id === ctxMenu.id);
                  if (n) startRename("note", n.id, n.title);
                }}
              >
                Renommer
              </button>
              {folders.map((f) => (
                <button key={f.id} className="w-full text-left px-3 py-1.5 hover:bg-white/10 text-xs" onClick={() => { moveNoteToFolder(ctxMenu.id!, f.id); setCtxMenu(null); }}>
                  → {f.name}
                </button>
              ))}
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10 text-xs" onClick={() => { moveNoteToFolder(ctxMenu.id!, null); setCtxMenu(null); }}>
                → Racine
              </button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-red-900/40 text-red-300" onClick={() => { deleteNote(ctxMenu.id!); setCtxMenu(null); }}>
                Supprimer
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function Home() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api<{ user: User | null }>("/auth/me")
      .then((d) => setUser(d.user))
      .catch(() => setUser(null));
  }, []);
  if (user === undefined)
    return <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde]">Chargement…</div>;
  if (user) return <Navigate to="/vault" replace />;
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde] p-6">
      <div className="max-w-md text-center space-y-5">
        <div className="text-5xl">🗄</div>
        <h1 className="text-3xl font-bold tracking-tight">Coffre</h1>
        <p className="text-white/50 leading-relaxed">
          Vault de notes en ligne.
          <br />
          Dossiers, liens wiki, graphe, API pour les IA.
        </p>
        <Link to="/login" className="inline-flex rounded-lg bg-violet-600 hover:bg-violet-500 px-5 py-2.5 text-white font-medium">
          Se connecter
        </Link>
      </div>
    </div>
  );
}

export function Login() {
  const nav = useNavigate();
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (mode === "login") {
        await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      } else {
        await api("/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, name: name || undefined }),
        });
      }
      nav("/vault");
    } catch (err: any) {
      setError(err.message || "Erreur");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde] p-6">
      <form onSubmit={onSubmit} className="w-full max-w-sm rounded-xl border border-white/10 bg-[#252525] p-6 space-y-4 shadow-2xl">
        <div className="text-center space-y-1">
          <div className="text-3xl">🗄</div>
          <h1 className="text-xl font-semibold">Coffre</h1>
          <p className="text-sm text-white/50">{mode === "login" ? "Connexion" : "Créer un compte"}</p>
        </div>
        {mode === "register" && (
          <input
            className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
            placeholder="Nom (optionnel)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
        <input
          type="email"
          required
          className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <input
          type="password"
          required
          minLength={6}
          className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
          placeholder="Mot de passe (min 6)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-violet-600 hover:bg-violet-500 disabled:opacity-50 py-2 text-sm font-medium"
        >
          {loading ? "…" : mode === "login" ? "Connexion" : "Créer mon compte"}
        </button>
        <button
          type="button"
          className="w-full text-sm text-white/50 hover:text-white/80"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError("");
          }}
        >
          {mode === "login" ? "Pas de compte ? S'inscrire" : "Déjà un compte ? Se connecter"}
        </button>
        <Link to="/" className="block text-center text-xs text-white/30 hover:text-white/50">
          Retour
        </Link>
      </form>
    </div>
  );
}
