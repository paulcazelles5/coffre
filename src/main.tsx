import {
  StrictMode,
  useEffect,
  useState,
  useRef,
  useCallback,
  useMemo,
  FormEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  useNavigate,
  Navigate,
} from "react-router";
import "./index.css";

type User = { id: number; email: string; name?: string | null };
type Folder = {
  id: number;
  parent_id: number | null;
  name: string;
  created_at: string;
};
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
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data as T;
}

/* ───────────── helpers ───────────── */

function extractWikiLinks(content: string): string[] {
  const re = /\[\[([^\]]+)\]\]/g;
  const out: string[] = [];
  let m;
  while ((m = re.exec(content))) {
    const t = m[1].trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/* ───────────── Graph View ───────────── */

type GNode = {
  id: number;
  title: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
};
type GEdge = { a: number; b: number };

function GraphView({
  notes,
  activeId,
  onSelect,
}: {
  notes: Note[];
  activeId: number | null;
  onSelect: (n: Note) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nodesRef = useRef<GNode[]>([]);
  const edgesRef = useRef<GEdge[]>([]);
  const animRef = useRef(0);
  const dragRef = useRef<{ id: number; ox: number; oy: number } | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });

  // Build graph from notes + [[wiki links]]
  useEffect(() => {
    const titleMap = new Map<string, Note>();
    notes.forEach((n) => titleMap.set(n.title.toLowerCase(), n));

    const nodes: GNode[] = notes.map((n, i) => {
      const angle = (i / Math.max(notes.length, 1)) * Math.PI * 2;
      const r = 120 + (i % 5) * 30;
      return {
        id: n.id,
        title: n.title || "Sans titre",
        x: size.w / 2 + Math.cos(angle) * r,
        y: size.h / 2 + Math.sin(angle) * r,
        vx: 0,
        vy: 0,
      };
    });

    const edges: GEdge[] = [];
    const seen = new Set<string>();
    for (const n of notes) {
      const links = extractWikiLinks(n.content);
      for (const link of links) {
        const target = titleMap.get(link.toLowerCase());
        if (target && target.id !== n.id) {
          const key = [Math.min(n.id, target.id), Math.max(n.id, target.id)].join("-");
          if (!seen.has(key)) {
            seen.add(key);
            edges.push({ a: n.id, b: target.id });
          }
        }
      }
    }

    nodesRef.current = nodes;
    edgesRef.current = edges;
  }, [notes, size.w, size.h]);

  // Resize observer
  useEffect(() => {
    const el = canvasRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Force simulation + draw
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    function tick() {
      const nodes = nodesRef.current;
      const edges = edgesRef.current;
      const { w, h } = size;

      // Forces
      for (const n of nodes) {
        n.vx *= 0.85;
        n.vy *= 0.85;
        // center gravity
        n.vx += (w / 2 - n.x) * 0.001;
        n.vy += (h / 2 - n.y) * 0.001;
      }
      // repulsion
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i],
            b = nodes[j];
          let dx = b.x - a.x,
            dy = b.y - a.y;
          let dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const force = 800 / (dist * dist);
          dx = (dx / dist) * force;
          dy = (dy / dist) * force;
          a.vx -= dx;
          a.vy -= dy;
          b.vx += dx;
          b.vy += dy;
        }
      }
      // attraction on edges
      for (const e of edges) {
        const a = nodes.find((n) => n.id === e.a);
        const b = nodes.find((n) => n.id === e.b);
        if (!a || !b) continue;
        let dx = b.x - a.x,
          dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = (dist - 140) * 0.008;
        dx = (dx / dist) * force;
        dy = (dy / dist) * force;
        a.vx += dx;
        a.vy += dy;
        b.vx -= dx;
        b.vy -= dy;
      }

      // apply + bounds
      for (const n of nodes) {
        if (dragRef.current?.id === n.id) continue;
        n.x += n.vx;
        n.y += n.vy;
        n.x = Math.max(30, Math.min(w - 30, n.x));
        n.y = Math.max(30, Math.min(h - 30, n.y));
      }

      // draw
      ctx!.clearRect(0, 0, w, h);
      // subtle grid
      ctx!.strokeStyle = "rgba(255,255,255,0.03)";
      ctx!.lineWidth = 1;
      for (let x = 0; x < w; x += 40) {
        ctx!.beginPath();
        ctx!.moveTo(x, 0);
        ctx!.lineTo(x, h);
        ctx!.stroke();
      }
      for (let y = 0; y < h; y += 40) {
        ctx!.beginPath();
        ctx!.moveTo(0, y);
        ctx!.lineTo(w, y);
        ctx!.stroke();
      }

      // edges
      ctx!.strokeStyle = "rgba(167,139,250,0.35)";
      ctx!.lineWidth = 1.5;
      for (const e of edges) {
        const a = nodes.find((n) => n.id === e.a);
        const b = nodes.find((n) => n.id === e.b);
        if (!a || !b) continue;
        ctx!.beginPath();
        ctx!.moveTo(a.x, a.y);
        ctx!.lineTo(b.x, b.y);
        ctx!.stroke();
      }

      // nodes
      for (const n of nodes) {
        const isActive = n.id === activeId;
        const r = isActive ? 10 : 7;
        // glow
        if (isActive) {
          ctx!.beginPath();
          ctx!.arc(n.x, n.y, r + 8, 0, Math.PI * 2);
          ctx!.fillStyle = "rgba(167,139,250,0.25)";
          ctx!.fill();
        }
        ctx!.beginPath();
        ctx!.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx!.fillStyle = isActive ? "#a78bfa" : "#7c3aed";
        ctx!.fill();
        ctx!.strokeStyle = "rgba(255,255,255,0.3)";
        ctx!.lineWidth = 1;
        ctx!.stroke();

        // label
        ctx!.font = "12px system-ui, sans-serif";
        ctx!.fillStyle = isActive ? "#e9d5ff" : "rgba(220,220,230,0.85)";
        ctx!.textAlign = "center";
        const label =
          n.title.length > 22 ? n.title.slice(0, 20) + "…" : n.title;
        ctx!.fillText(label, n.x, n.y + r + 14);
      }

      animRef.current = requestAnimationFrame(tick);
    }

    animRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animRef.current);
  }, [size, activeId]);

  function hitTest(mx: number, my: number): GNode | null {
    for (const n of nodesRef.current) {
      const dx = n.x - mx,
        dy = n.y - my;
      if (dx * dx + dy * dy < 14 * 14) return n;
    }
    return null;
  }

  function onDown(e: ReactMouseEvent) {
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left,
      my = e.clientY - rect.top;
    const n = hitTest(mx, my);
    if (n) {
      dragRef.current = { id: n.id, ox: mx - n.x, oy: my - n.y };
      const note = notes.find((x) => x.id === n.id);
      if (note) onSelect(note);
    }
  }
  function onMove(e: ReactMouseEvent) {
    if (!dragRef.current) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left,
      my = e.clientY - rect.top;
    const n = nodesRef.current.find((x) => x.id === dragRef.current!.id);
    if (n) {
      n.x = mx - dragRef.current.ox;
      n.y = my - dragRef.current.oy;
      n.vx = 0;
      n.vy = 0;
    }
  }
  function onUp() {
    dragRef.current = null;
  }

  return (
    <div className="flex-1 relative bg-[#141218] overflow-hidden">
      <canvas
        ref={canvasRef}
        width={size.w}
        height={size.h}
        className="absolute inset-0 cursor-grab active:cursor-grabbing"
        onMouseDown={onDown}
        onMouseMove={onMove}
        onMouseUp={onUp}
        onMouseLeave={onUp}
      />
      <div className="absolute bottom-3 left-3 text-xs text-white/40 pointer-events-none">
        {notes.length} notes · {edgesRef.current.length} liens · tire les nœuds ·
        clique pour ouvrir
      </div>
    </div>
  );
}

/* ───────────── Tree helpers ───────────── */

type TreeFolder = Folder & { children: TreeFolder[]; notes: Note[] };

function buildTree(folders: Folder[], notes: Note[]): {
  roots: TreeFolder[];
  orphanNotes: Note[];
} {
  const map = new Map<number, TreeFolder>();
  folders.forEach((f) =>
    map.set(f.id, { ...f, children: [], notes: [] }),
  );
  const roots: TreeFolder[] = [];
  for (const f of map.values()) {
    if (f.parent_id && map.has(f.parent_id)) {
      map.get(f.parent_id)!.children.push(f);
    } else {
      roots.push(f);
    }
  }
  const orphanNotes: Note[] = [];
  for (const n of notes) {
    if (n.folder_id && map.has(n.folder_id)) {
      map.get(n.folder_id)!.notes.push(n);
    } else {
      orphanNotes.push(n);
    }
  }
  // sort
  const sortF = (a: TreeFolder, b: TreeFolder) => a.name.localeCompare(b.name);
  const sortN = (a: Note, b: Note) =>
    (a.title || "").localeCompare(b.title || "");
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

/* ───────────── Vault ───────────── */

function Vault() {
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
  const [view, setView] = useState<"editor" | "graph">("editor");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [ctxMenu, setCtxMenu] = useState<{
    x: number;
    y: number;
    type: "folder" | "note" | "root";
    id?: number;
  } | null>(null);
  const [renaming, setRenaming] = useState<{
    type: "folder" | "note";
    id: number;
  } | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { roots, orphanNotes } = useMemo(
    () => buildTree(folders, notes),
    [folders, notes],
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
      // expand all by default first time
      setExpanded(new Set(fData.folders.map((f) => f.id)));
      if (nData.notes[0] && !active) {
        selectNote(nData.notes[0]);
      }
    } catch (e: any) {
      setError(e.message);
      setUser(null);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // close context menu on click outside
  useEffect(() => {
    const h = () => setCtxMenu(null);
    window.addEventListener("click", h);
    return () => window.removeEventListener("click", h);
  }, []);

  function selectNote(n: Note) {
    if (dirty && active) {
      // flush pending save
      doSave(active.id, title, content);
    }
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

  function onTitleChange(v: string) {
    setTitle(v);
    if (active) scheduleSave(active.id, v, content);
  }
  function onContentChange(v: string) {
    setContent(v);
    if (active) scheduleSave(active.id, title, v);
  }

  async function createFolder(parentId: number | null = null) {
    const name = prompt("Nom du dossier / catégorie :", "Nouveau dossier");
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
      body: JSON.stringify({
        title: "Nouvelle note",
        content: "",
        folder_id: folderId,
      }),
    });
    setNotes((n) => [data.note, ...n]);
    selectNote(data.note);
  }

  async function renameFolder(id: number, name: string) {
    const data = await api<{ folder: Folder }>(`/folders/${id}`, {
      method: "PUT",
      body: JSON.stringify({ name }),
    });
    setFolders((list) =>
      list.map((f) => (f.id === id ? data.folder : f)),
    );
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
    if (!confirm("Supprimer ce dossier ? Les notes à l'intérieur resteront (sans dossier).")) return;
    await api(`/folders/${id}`, { method: "DELETE" });
    setFolders((list) => list.filter((f) => f.id !== id && f.parent_id !== id));
    // notes that were in this folder become orphans (API sets folder_id null on cascade? we set ON DELETE SET NULL)
    setNotes((list) =>
      list.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n)),
    );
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
      body: JSON.stringify({
        title: n.title,
        content: n.content,
        folder_id: folderId,
      }),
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

  /* ── render tree node ── */
  function FolderNode({ folder, depth }: { folder: TreeFolder; depth: number }) {
    const open = expanded.has(folder.id);
    const isRenaming =
      renaming?.type === "folder" && renaming.id === folder.id;

    return (
      <div>
        <div
          className="group flex items-center gap-1 rounded px-1 py-[3px] text-[13px] cursor-pointer hover:bg-white/[0.06]"
          style={{ paddingLeft: 6 + depth * 12 }}
          onClick={() => toggleExpand(folder.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setCtxMenu({
              x: e.clientX,
              y: e.clientY,
              type: "folder",
              id: folder.id,
            });
          }}
        >
          <span className="w-4 text-center text-white/40 text-[10px] select-none">
            {open ? "▼" : "▶"}
          </span>
          <span className="text-amber-400/90 text-sm">📁</span>
          {isRenaming ? (
            <input
              autoFocus
              className="flex-1 bg-[#2a2430] border border-violet-500/50 rounded px-1 py-0.5 text-[13px] outline-none"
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
            <span className="flex-1 truncate font-medium text-white/90">
              {folder.name}
            </span>
          )}
        </div>
        {open && (
          <div>
            {folder.children.map((c) => (
              <FolderNode key={c.id} folder={c} depth={depth + 1} />
            ))}
            {folder.notes.map((n) => (
              <NoteNode key={n.id} note={n} depth={depth + 1} />
            ))}
          </div>
        )}
      </div>
    );
  }

  function NoteNode({ note, depth }: { note: Note; depth: number }) {
    const isActive = active?.id === note.id;
    const isRenaming = renaming?.type === "note" && renaming.id === note.id;

    return (
      <div
        className={`group flex items-center gap-1 rounded px-1 py-[3px] text-[13px] cursor-pointer ${
          isActive ? "bg-violet-500/25 text-violet-100" : "hover:bg-white/[0.06]"
        }`}
        style={{ paddingLeft: 6 + depth * 12 }}
        onClick={() => selectNote(note)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setCtxMenu({
            x: e.clientX,
            y: e.clientY,
            type: "note",
            id: note.id,
          });
        }}
      >
        <span className="w-4" />
        <span className="text-sky-400/80 text-sm">📄</span>
        {isRenaming ? (
          <input
            autoFocus
            className="flex-1 bg-[#2a2430] border border-violet-500/50 rounded px-1 py-0.5 text-[13px] outline-none"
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
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-sm opacity-60">Chargement du coffre…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen bg-[#1e1e1e] text-[#dcddde] flex overflow-hidden select-none">
      {/* ── Ribbon ── */}
      <div className="w-11 bg-[#151515] border-r border-white/5 flex flex-col items-center py-2 gap-1 shrink-0">
        <button
          title="Explorateur de fichiers"
          onClick={() => {
            setSidebarOpen(true);
            setView("editor");
          }}
          className={`w-8 h-8 rounded flex items-center justify-center text-lg ${
            view === "editor" && sidebarOpen
              ? "bg-white/10 text-violet-300"
              : "text-white/50 hover:bg-white/5 hover:text-white/80"
          }`}
        >
          📂
        </button>
        <button
          title="Vue graphique"
          onClick={() => setView("graph")}
          className={`w-8 h-8 rounded flex items-center justify-center text-lg ${
            view === "graph"
              ? "bg-white/10 text-violet-300"
              : "text-white/50 hover:bg-white/5 hover:text-white/80"
          }`}
        >
          🕸
        </button>
        <div className="flex-1" />
        <button
          title="Déconnexion"
          onClick={logout}
          className="w-8 h-8 rounded flex items-center justify-center text-sm text-white/40 hover:bg-white/5 hover:text-white/70"
        >
          ⎋
        </button>
      </div>

      {/* ── Sidebar ── */}
      {sidebarOpen && view === "editor" && (
        <aside className="w-64 bg-[#1a1a1a] border-r border-white/5 flex flex-col shrink-0">
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/5">
            <span className="text-xs font-semibold tracking-wide uppercase text-white/50">
              Coffre
            </span>
            <div className="flex gap-0.5">
              <button
                title="Nouveau dossier"
                onClick={() => createFolder(null)}
                className="w-6 h-6 rounded text-xs text-white/50 hover:bg-white/10 hover:text-white"
              >
                📁+
              </button>
              <button
                title="Nouvelle note"
                onClick={() => createNote(null)}
                className="w-6 h-6 rounded text-xs text-white/50 hover:bg-white/10 hover:text-white"
              >
                📄+
              </button>
            </div>
          </div>

          <div
            className="flex-1 overflow-y-auto py-1 px-1"
            onContextMenu={(e) => {
              e.preventDefault();
              setCtxMenu({ x: e.clientX, y: e.clientY, type: "root" });
            }}
          >
            {roots.map((f) => (
              <FolderNode key={f.id} folder={f} depth={0} />
            ))}
            {orphanNotes.map((n) => (
              <NoteNode key={n.id} note={n} depth={0} />
            ))}
            {roots.length === 0 && orphanNotes.length === 0 && (
              <p className="text-xs text-white/30 px-3 py-4 leading-relaxed">
                Aucune note.
                <br />
                Clique 📄+ ou clic-droit pour commencer.
              </p>
            )}
          </div>

          <div className="px-3 py-2 border-t border-white/5 text-[11px] text-white/30 truncate">
            {user?.email}
          </div>
        </aside>
      )}

      {/* ── Main ── */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* tab bar */}
        <div className="h-9 bg-[#1a1a1a] border-b border-white/5 flex items-center px-2 gap-1 shrink-0">
          {view === "editor" && active && (
            <div className="flex items-center gap-2 px-3 py-1 rounded-t bg-[#1e1e1e] border border-b-0 border-white/5 text-xs">
              <span className="text-sky-400/70">📄</span>
              <span className="truncate max-w-[200px]">
                {title || "Sans titre"}
              </span>
              {dirty && <span className="text-amber-400/80">●</span>}
              {saving && <span className="text-white/40">…</span>}
            </div>
          )}
          {view === "graph" && (
            <div className="flex items-center gap-2 px-3 py-1 rounded-t bg-[#1e1e1e] border border-b-0 border-white/5 text-xs">
              <span>🕸</span>
              <span>Vue graphique</span>
            </div>
          )}
          <div className="flex-1" />
          {view === "editor" && active && (
            <button
              onClick={() => active && doSave(active.id, title, content)}
              disabled={saving || !dirty}
              className="text-xs px-2 py-1 rounded text-white/50 hover:bg-white/10 disabled:opacity-30"
            >
              {saving ? "Enregistrement…" : dirty ? "Enregistrer" : "✓"}
            </button>
          )}
        </div>

        {error && (
          <div className="bg-red-900/40 text-red-200 px-4 py-1.5 text-xs flex justify-between">
            <span>{error}</span>
            <button onClick={() => setError("")} className="opacity-60">
              ✕
            </button>
          </div>
        )}

        {view === "graph" ? (
          <GraphView
            notes={notes}
            activeId={active?.id ?? null}
            onSelect={selectNote}
          />
        ) : active ? (
          <div className="flex-1 flex flex-col min-h-0">
            <div className="px-8 pt-6 pb-2">
              <input
                className="w-full bg-transparent text-2xl font-semibold outline-none text-[#e8e6e3] placeholder:text-white/20"
                value={title}
                onChange={(e) => onTitleChange(e.target.value)}
                placeholder="Titre de la note"
              />
            </div>
            <textarea
              className="flex-1 bg-transparent px-8 pb-8 outline-none resize-none text-[15px] leading-7 text-[#dcddde] placeholder:text-white/20 font-[system-ui]"
              value={content}
              onChange={(e) => onContentChange(e.target.value)}
              placeholder={
                "Écris en Markdown…\n\nUtilise [[Nom d'une note]] pour créer des liens.\nIls apparaîtront dans la vue graphique."
              }
              spellCheck={false}
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-white/30 gap-3">
            <span className="text-4xl opacity-40">🗄</span>
            <p className="text-sm">Sélectionne ou crée une note</p>
            <button
              onClick={() => createNote(null)}
              className="mt-2 text-xs px-3 py-1.5 rounded bg-violet-600/80 hover:bg-violet-500 text-white"
            >
              + Nouvelle note
            </button>
          </div>
        )}
      </div>

      {/* ── Context menu ── */}
      {ctxMenu && (
        <div
          className="fixed z-50 min-w-[160px] bg-[#2a2a2a] border border-white/10 rounded-md shadow-xl py-1 text-[13px]"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {ctxMenu.type === "root" && (
            <>
              <MenuItem
                label="Nouveau dossier"
                onClick={() => {
                  createFolder(null);
                  setCtxMenu(null);
                }}
              />
              <MenuItem
                label="Nouvelle note"
                onClick={() => {
                  createNote(null);
                  setCtxMenu(null);
                }}
              />
            </>
          )}
          {ctxMenu.type === "folder" && ctxMenu.id != null && (
            <>
              <MenuItem
                label="Nouvelle note ici"
                onClick={() => {
                  createNote(ctxMenu.id!);
                  setCtxMenu(null);
                }}
              />
              <MenuItem
                label="Nouveau sous-dossier"
                onClick={() => {
                  createFolder(ctxMenu.id!);
                  setCtxMenu(null);
                }}
              />
              <MenuItem
                label="Renommer"
                onClick={() => {
                  const f = folders.find((x) => x.id === ctxMenu.id);
                  if (f) startRename("folder", f.id, f.name);
                }}
              />
              <div className="h-px bg-white/10 my-1" />
              <MenuItem
                label="Supprimer"
                danger
                onClick={() => {
                  deleteFolder(ctxMenu.id!);
                  setCtxMenu(null);
                }}
              />
            </>
          )}
          {ctxMenu.type === "note" && ctxMenu.id != null && (
            <>
              <MenuItem
                label="Renommer"
                onClick={() => {
                  const n = notes.find((x) => x.id === ctxMenu.id);
                  if (n) startRename("note", n.id, n.title);
                }}
              />
              {folders.length > 0 && (
                <>
                  <div className="h-px bg-white/10 my-1" />
                  <div className="px-3 py-1 text-[11px] text-white/40">
                    Déplacer vers…
                  </div>
                  <MenuItem
                    label="(racine)"
                    onClick={() => {
                      moveNoteToFolder(ctxMenu.id!, null);
                      setCtxMenu(null);
                    }}
                  />
                  {folders.map((f) => (
                    <MenuItem
                      key={f.id}
                      label={f.name}
                      onClick={() => {
                        moveNoteToFolder(ctxMenu.id!, f.id);
                        setCtxMenu(null);
                      }}
                    />
                  ))}
                </>
              )}
              <div className="h-px bg-white/10 my-1" />
              <MenuItem
                label="Supprimer"
                danger
                onClick={() => {
                  deleteNote(ctxMenu.id!);
                  setCtxMenu(null);
                }}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function MenuItem({
  label,
  onClick,
  danger,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      className={`w-full text-left px-3 py-1.5 hover:bg-white/10 ${
        danger ? "text-red-400" : ""
      }`}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

/* ───────────── Auth pages ───────────── */

function Home() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api<{ user: User | null }>("/auth/me")
      .then((d) => setUser(d.user))
      .catch(() => setUser(null));
  }, []);
  if (user === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde]">
        Chargement…
      </div>
    );
  }
  if (user) return <Navigate to="/vault" replace />;
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde] p-6">
      <div className="max-w-md text-center space-y-6">
        <div className="text-5xl">🗄</div>
        <h1 className="text-3xl font-bold tracking-tight">Coffre</h1>
        <p className="text-white/50 leading-relaxed">
          Ton vault de notes personnel, en ligne.
          <br />
          Dossiers, liens wiki, vue graphique — façon Obsidian.
        </p>
        <Link
          to="/login"
          className="inline-flex rounded-lg bg-violet-600 hover:bg-violet-500 px-5 py-2.5 text-white font-medium transition"
        >
          Ouvrir le coffre
        </Link>
      </div>
    </div>
  );
}

function Login() {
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
        await api("/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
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
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm rounded-xl border border-white/10 bg-[#252525] p-6 space-y-4 shadow-2xl"
      >
        <div className="text-center space-y-1">
          <div className="text-3xl">🗄</div>
          <h1 className="text-xl font-semibold">Coffre</h1>
          <p className="text-sm text-white/50">
            {mode === "login" ? "Connexion" : "Créer un compte"}
          </p>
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
          className="w-full rounded-md bg-violet-600 hover:bg-violet-500 disabled:opacity-50 py-2 text-sm font-medium transition"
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
          {mode === "login"
            ? "Pas de compte ? S'inscrire"
            : "Déjà un compte ? Se connecter"}
        </button>
        <Link to="/" className="block text-center text-xs text-white/30 hover:text-white/50">
          Retour
        </Link>
      </form>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/vault" element={<Vault />} />
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
