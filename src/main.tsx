import {
  StrictMode,
  useEffect,
  useState,
  useRef,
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
type ApiKeyMeta = {
  id: number;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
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
    return s;
  }
}

type GNode = { id: number; title: string; x: number; y: number; vx: number; vy: number };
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
      for (const link of extractWikiLinks(n.content)) {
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

  useEffect(() => {
    const el = canvasRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    function tick() {
      const nodes = nodesRef.current;
      const edges = edgesRef.current;
      const { w, h } = size;
      for (const n of nodes) {
        n.vx *= 0.85; n.vy *= 0.85;
        n.vx += (w / 2 - n.x) * 0.001;
        n.vy += (h / 2 - n.y) * 0.001;
      }
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          let dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const force = 800 / (dist * dist);
          dx = (dx / dist) * force; dy = (dy / dist) * force;
          a.vx -= dx; a.vy -= dy; b.vx += dx; b.vy += dy;
        }
      }
      for (const e of edges) {
        const a = nodes.find((n) => n.id === e.a);
        const b = nodes.find((n) => n.id === e.b);
        if (!a || !b) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const force = (dist - 140) * 0.008;
        dx = (dx / dist) * force; dy = (dy / dist) * force;
        a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy;
      }
      for (const n of nodes) {
        if (dragRef.current?.id === n.id) continue;
        n.x += n.vx; n.y += n.vy;
        n.x = Math.max(30, Math.min(w - 30, n.x));
        n.y = Math.max(30, Math.min(h - 30, n.y));
      }
      ctx!.clearRect(0, 0, w, h);
      ctx!.strokeStyle = "rgba(255,255,255,0.03)";
      ctx!.lineWidth = 1;
      for (let x = 0; x < w; x += 40) { ctx!.beginPath(); ctx!.moveTo(x, 0); ctx!.lineTo(x, h); ctx!.stroke(); }
      for (let y = 0; y < h; y += 40) { ctx!.beginPath(); ctx!.moveTo(0, y); ctx!.lineTo(w, y); ctx!.stroke(); }
      ctx!.strokeStyle = "rgba(167,139,250,0.35)";
      ctx!.lineWidth = 1.5;
      for (const e of edges) {
        const a = nodes.find((n) => n.id === e.a);
        const b = nodes.find((n) => n.id === e.b);
        if (!a || !b) continue;
        ctx!.beginPath(); ctx!.moveTo(a.x, a.y); ctx!.lineTo(b.x, b.y); ctx!.stroke();
      }
      for (const n of nodes) {
        const isActive = n.id === activeId;
        const r = isActive ? 10 : 7;
        if (isActive) {
          ctx!.beginPath(); ctx!.arc(n.x, n.y, r + 8, 0, Math.PI * 2);
          ctx!.fillStyle = "rgba(167,139,250,0.25)"; ctx!.fill();
        }
        ctx!.beginPath(); ctx!.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx!.fillStyle = isActive ? "#a78bfa" : "#7c3aed"; ctx!.fill();
        ctx!.strokeStyle = "rgba(255,255,255,0.3)"; ctx!.lineWidth = 1; ctx!.stroke();
        ctx!.font = "12px system-ui, sans-serif";
        ctx!.fillStyle = isActive ? "#e9d5ff" : "rgba(220,220,230,0.85)";
        ctx!.textAlign = "center";
        const label = n.title.length > 22 ? n.title.slice(0, 20) + "…" : n.title;
        ctx!.fillText(label, n.x, n.y + r + 14);
      }
      animRef.current = requestAnimationFrame(tick);
    }
    animRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animRef.current);
  }, [size, activeId]);

  function hitTest(mx: number, my: number): GNode | null {
    for (const n of nodesRef.current) {
      const dx = n.x - mx, dy = n.y - my;
      if (dx * dx + dy * dy < 196) return n;
    }
    return null;
  }
  function onDown(e: ReactMouseEvent) {
    const rect = canvasRef.current!.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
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
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    const n = nodesRef.current.find((x) => x.id === dragRef.current!.id);
    if (n) { n.x = mx - dragRef.current.ox; n.y = my - dragRef.current.oy; n.vx = 0; n.vy = 0; }
  }
  function onUp() { dragRef.current = null; }

  return (
    <div className="flex-1 relative bg-[#141218] overflow-hidden">
      <canvas ref={canvasRef} width={size.w} height={size.h}
        className="absolute inset-0 cursor-grab active:cursor-grabbing"
        onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp} />
      <div className="absolute bottom-3 left-3 text-xs text-white/40 pointer-events-none">
        {notes.length} notes · {edgesRef.current.length} liens · tire les nœuds · clique pour ouvrir
      </div>
    </div>
  );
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
    list.forEach((f) => { f.children.sort(sortF); f.notes.sort(sortN); sortTree(f.children); });
  }
  sortTree(roots);
  orphanNotes.sort(sortN);
  return { roots, orphanNotes };
}

function SettingsPanel({ onClose }: { onClose: () => void }) {
  const [keys, setKeys] = useState<ApiKeyMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("Clé pour IA");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  async function loadKeys() {
    setLoading(true);
    try {
      const data = await api<{ keys: ApiKeyMeta[] }>("/keys");
      setKeys(data.keys);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }
  useEffect(() => { loadKeys(); }, []);

  async function createKey() {
    setError(""); setCreatedSecret(null);
    try {
      const data = await api<{ key: ApiKeyMeta & { secret: string } }>("/keys", {
        method: "POST", body: JSON.stringify({ name: newName || "Clé API" }),
      });
      setCreatedSecret(data.key.secret);
      setKeys((k) => [{
        id: data.key.id, name: data.key.name, prefix: data.key.prefix,
        created_at: data.key.created_at, last_used_at: null,
      }, ...k]);
    } catch (e: any) { setError(e.message); }
  }

  async function deleteKey(id: number) {
    if (!confirm("Révoquer cette clé ?")) return;
    await api(`/keys/${id}`, { method: "DELETE" });
    setKeys((k) => k.filter((x) => x.id !== id));
    if (createdSecret) setCreatedSecret(null);
  }

  function copySecret() {
    if (!createdSecret) return;
    navigator.clipboard.writeText(createdSecret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "https://ton-site.vercel.app";

  return (
    <div className="flex-1 overflow-auto p-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Paramètres</h2>
          <p className="text-sm text-white/50 mt-0.5">Clés API pour les IA et outils externes</p>
        </div>
        <button onClick={onClose} className="text-sm text-white/50 hover:text-white px-3 py-1.5 rounded hover:bg-white/5">Fermer</button>
      </div>
      {error && <div className="mb-4 rounded-lg bg-red-900/40 border border-red-500/30 text-red-200 px-4 py-2 text-sm">{error}</div>}
      <div className="rounded-xl border border-white/10 bg-[#252525] p-5 mb-6">
        <h3 className="font-medium mb-3">Créer une clé API</h3>
        <p className="text-sm text-white/50 mb-4">
          Une clé donne accès à ton vault à ChatGPT, Claude, Cursor, scripts… La clé n'est affichée <strong>qu'une seule fois</strong>.
        </p>
        <div className="flex gap-2">
          <input className="flex-1 rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
            placeholder="Nom (ex: Claude, Cursor…)" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <button onClick={createKey} className="rounded-md bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm font-medium whitespace-nowrap">Générer</button>
        </div>
        {createdSecret && (
          <div className="mt-4 rounded-lg bg-violet-950/50 border border-violet-500/40 p-4">
            <p className="text-xs text-violet-300 mb-2 font-medium">⚠️ Copie cette clé maintenant — elle ne sera plus jamais affichée</p>
            <div className="flex gap-2 items-center">
              <code className="flex-1 text-sm bg-black/40 rounded px-3 py-2 break-all font-mono text-violet-200">{createdSecret}</code>
              <button onClick={copySecret} className="rounded-md bg-violet-600 hover:bg-violet-500 px-3 py-2 text-sm">{copied ? "✓ Copié" : "Copier"}</button>
            </div>
          </div>
        )}
      </div>
      <div className="rounded-xl border border-white/10 bg-[#252525] p-5 mb-6">
        <h3 className="font-medium mb-3">Tes clés</h3>
        {loading ? <p className="text-sm text-white/40">Chargement…</p> : keys.length === 0 ? (
          <p className="text-sm text-white/40">Aucune clé pour l'instant.</p>
        ) : (
          <div className="space-y-2">
            {keys.map((k) => (
              <div key={k.id} className="flex items-center gap-3 rounded-lg bg-black/20 px-3 py-2.5 text-sm">
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{k.name}</div>
                  <div className="text-xs text-white/40 font-mono">{k.prefix}</div>
                </div>
                <div className="text-xs text-white/40 text-right hidden sm:block">
                  <div>Créée {fmtDate(k.created_at)}</div>
                  <div>Utilisée {fmtDate(k.last_used_at)}</div>
                </div>
                <button onClick={() => deleteKey(k.id)} className="text-red-400/80 hover:text-red-300 text-xs px-2 py-1 rounded hover:bg-red-900/30">Révoquer</button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="rounded-xl border border-white/10 bg-[#252525] p-5">
        <h3 className="font-medium mb-3">Comment utiliser avec une IA</h3>
        <p className="text-sm text-white/60 mb-3">Donne cette instruction à n'importe quelle IA :</p>
        <pre className="text-xs bg-black/40 rounded-lg p-4 overflow-x-auto text-white/80 leading-relaxed whitespace-pre-wrap">{`Tu as accès à mon vault Coffre via l'API.

Base URL: ${origin}/api
Auth: header  Authorization: Bearer <TA_CLE>
   ou  X-API-Key: <TA_CLE>

Endpoints:
• GET  /vault/summary          → liste dossiers + notes
• GET  /notes                  → toutes les notes
• GET  /notes?q=mot            → recherche
• GET  /notes/by-title?title=X → note par titre
• GET  /notes/:id              → une note
• POST /notes                  → créer { title, content, folder_id? }
• PUT  /notes/:id              → modifier
• DELETE /notes/:id
• GET/POST/PUT/DELETE /folders

Quand je te demande d'ajouter / lire / modifier une note, utilise ces endpoints.`}</pre>
        <p className="text-xs text-white/40 mt-3">Remplace <TA_CLE> par la clé générée. CORS ouvert.</p>
      </div>
    </div>
  );
}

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
  const [view, setView] = useState<"editor" | "graph" | "settings">("editor");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState("");
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; type: "folder" | "note" | "root"; id?: number } | null>(null);
  const [renaming, setRenaming] = useState<{ type: "folder" | "note"; id: number } | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const filteredNotes = useMemo(() => {
    if (!search.trim()) return notes;
    const q = search.toLowerCase();
    return notes.filter((n) => (n.title || "").toLowerCase().includes(q) || (n.content || "").toLowerCase().includes(q));
  }, [notes, search]);

  const { roots, orphanNotes } = useMemo(
    () => buildTree(folders, search.trim() ? filteredNotes : notes),
    [folders, notes, filteredNotes, search],
  );

  async function load() {
    try {
      const me = await api<{ user: User | null }>("/auth/me");
      if (!me.user) { nav("/login"); return; }
      setUser(me.user);
      const [fData, nData] = await Promise.all([
        api<{ folders: Folder[] }>("/folders"),
        api<{ notes: Note[] }>("/notes"),
      ]);
      setFolders(fData.folders);
      setNotes(nData.notes);
      setExpanded(new Set(fData.folders.map((f) => f.id)));
      if (nData.notes[0] && !active) selectNote(nData.notes[0]);
    } catch (e: any) { setError(e.message); setUser(null); }
  }

  useEffect(() => { load(); }, []);
  useEffect(() => {
    const h = () => setCtxMenu(null);
    window.addEventListener("click", h);
    return () => window.removeEventListener("click", h);
  }, []);

  function selectNote(n: Note) {
    if (dirty && active) doSave(active.id, title, content);
    setActive(n); setTitle(n.title); setContent(n.content); setDirty(false); setView("editor");
  }

  async function doSave(id: number, t: string, c: string) {
    setSaving(true);
    try {
      const data = await api<{ note: Note }>(`/notes/${id}`, { method: "PUT", body: JSON.stringify({ title: t, content: c }) });
      setNotes((list) => list.map((n) => (n.id === data.note.id ? data.note : n)));
      if (active?.id === id) setActive(data.note);
      setDirty(false);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  }

  function scheduleSave(id: number, t: string, c: string) {
    setDirty(true);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => doSave(id, t, c), 800);
  }

  function onTitleChange(v: string) { setTitle(v); if (active) scheduleSave(active.id, v, content); }
  function onContentChange(v: string) { setContent(v); if (active) scheduleSave(active.id, title, v); }

  async function createFolder(parentId: number | null = null) {
    const name = prompt("Nom du dossier :", "Nouveau dossier");
    if (!name) return;
    const data = await api<{ folder: Folder }>("/folders", { method: "POST", body: JSON.stringify({ name, parent_id: parentId }) });
    setFolders((f) => [...f, data.folder]);
    setExpanded((s) => new Set([...s, data.folder.id]));
  }

  async function createNote(folderId: number | null = null) {
    const data = await api<{ note: Note }>("/notes", {
      method: "POST", body: JSON.stringify({ title: "Nouvelle note", content: "", folder_id: folderId }),
    });
    setNotes((n) => [data.note, ...n]);
    selectNote(data.note);
  }

  async function renameFolder(id: number, name: string) {
    const data = await api<{ folder: Folder }>(`/folders/${id}`, { method: "PUT", body: JSON.stringify({ name }) });
    setFolders((list) => list.map((f) => (f.id === id ? data.folder : f)));
  }

  async function renameNote(id: number, name: string) {
    const data = await api<{ note: Note }>(`/notes/${id}`, {
      method: "PUT", body: JSON.stringify({ title: name, content: notes.find((n) => n.id === id)?.content || "" }),
    });
    setNotes((list) => list.map((n) => (n.id === id ? data.note : n)));
    if (active?.id === id) { setActive(data.note); setTitle(data.note.title); }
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
    if (active?.id === id) { setActive(null); setTitle(""); setContent(""); setDirty(false); }
  }

  async function moveNoteToFolder(noteId: number, folderId: number | null) {
    const n = notes.find((x) => x.id === noteId);
    if (!n) return;
    const data = await api<{ note: Note }>(`/notes/${noteId}`, {
      method: "PUT", body: JSON.stringify({ title: n.title, content: n.content, folder_id: folderId }),
    });
    setNotes((list) => list.map((x) => (x.id === noteId ? data.note : x)));
  }

  async function logout() { await api("/auth/logout", { method: "POST" }); nav("/login"); }

  function toggleExpand(id: number) {
    setExpanded((s) => { const next = new Set(s); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  function startRename(type: "folder" | "note", id: number, current: string) {
    setRenaming({ type, id }); setRenameVal(current); setCtxMenu(null);
  }

  function commitRename() {
    if (!renaming) return;
    const v = renameVal.trim();
    if (v) { if (renaming.type === "folder") renameFolder(renaming.id, v); else renameNote(renaming.id, v); }
    setRenaming(null);
  }

  function FolderNode({ folder, depth }: { folder: TreeFolder; depth: number }) {
    const open = expanded.has(folder.id);
    const isRenaming = renaming?.type === "folder" && renaming.id === folder.id;
    return (
      <div>
        <div className="group flex items-center gap-1 rounded px-1 py-[3px] text-[13px] cursor-pointer hover:bg-white/[0.06]"
          style={{ paddingLeft: 6 + depth * 12 }} onClick={() => toggleExpand(folder.id)}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setCtxMenu({ x: e.clientX, y: e.clientY, type: "folder", id: folder.id }); }}>
          <span className="w-4 text-center text-white/40 text-[10px] select-none">{open ? "▼" : "▶"}</span>
          <span className="text-amber-400/90 text-sm">📁</span>
          {isRenaming ? (
            <input autoFocus className="flex-1 bg-black/40 border border-violet-500/50 rounded px-1 py-0.5 text-[13px] outline-none"
              value={renameVal} onChange={(e) => setRenameVal(e.target.value)} onBlur={commitRename}
              onKeyDown={(e) => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenaming(null); }}
              onClick={(e) => e.stopPropagation()} />
          ) : <span className="flex-1 truncate font-medium text-white/90">{folder.name}</span>}
        </div>
        {open && (
          <div>
            {folder.children.map((c) => <FolderNode key={c.id} folder={c} depth={depth + 1} />)}
            {folder.notes.map((n) => <NoteRow key={n.id} note={n} depth={depth + 1} />)}
          </div>
        )}
      </div>
    );
  }

  function NoteRow({ note, depth }: { note: Note; depth: number }) {
    const isActive = active?.id === note.id;
    const isRenaming = renaming?.type === "note" && renaming.id === note.id;
    return (
      <div className={`group flex items-center gap-1 rounded px-1 py-[3px] text-[13px] cursor-pointer ${
          isActive ? "bg-violet-600/25 text-violet-100" : "hover:bg-white/[0.06]"}`}
        style={{ paddingLeft: 6 + depth * 12 + 16 }} onClick={() => selectNote(note)}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setCtxMenu({ x: e.clientX, y: e.clientY, type: "note", id: note.id }); }}>
        <span className="text-sm opacity-70">📄</span>
        {isRenaming ? (
          <input autoFocus className="flex-1 bg-black/40 border border-violet-500/50 rounded px-1 py-0.5 text-[13px] outline-none"
            value={renameVal} onChange={(e) => setRenameVal(e.target.value)} onBlur={commitRename}
            onKeyDown={(e) => { if (e.key === "Enter") commitRename(); if (e.key === "Escape") setRenaming(null); }}
            onClick={(e) => e.stopPropagation()} />
        ) : <span className="flex-1 truncate">{note.title || "Sans titre"}</span>}
      </div>
    );
  }

  if (user === undefined) {
    return <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde]">Chargement…</div>;
  }

  return (
    <div className="h-screen bg-[#1e1e1e] text-[#dcddde] flex overflow-hidden">
      <div className="w-12 flex-shrink-0 bg-[#151515] border-r border-white/5 flex flex-col items-center py-3 gap-1">
        <button title="Explorateur" onClick={() => setView("editor")}
          className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg transition ${
            view === "editor" ? "bg-white/10 text-white" : "text-white/40 hover:bg-white/5 hover:text-white/70"}`}>📂</button>
        <button title="Vue graphique" onClick={() => setView("graph")}
          className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg transition ${
            view === "graph" ? "bg-white/10 text-white" : "text-white/40 hover:bg-white/5 hover:text-white/70"}`}>🕸</button>
        <button title="Clés API" onClick={() => setView("settings")}
          className={`w-9 h-9 rounded-lg flex items-center justify-center text-lg transition ${
            view === "settings" ? "bg-white/10 text-white" : "text-white/40 hover:bg-white/5 hover:text-white/70"}`}>🔑</button>
        <div className="flex-1" />
        <button title="Déconnexion" onClick={logout}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-white/30 hover:bg-white/5 hover:text-white/60 text-sm">⎋</button>
      </div>

      {view !== "settings" && (
        <aside className="w-64 flex-shrink-0 border-r border-white/5 bg-[#1a1a1a] flex flex-col">
          <div className="px-3 py-2.5 border-b border-white/5 flex items-center gap-2">
            <span className="font-semibold text-sm tracking-wide">Coffre</span>
            <span className="text-[10px] text-white/30 ml-auto">{notes.length} notes</span>
          </div>
          <div className="px-2 py-2">
            <input className="w-full rounded-md bg-black/30 border border-white/10 px-2.5 py-1.5 text-xs outline-none focus:border-violet-500/50 placeholder:text-white/30"
              placeholder="Rechercher…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="px-2 pb-2 flex gap-1">
            <button onClick={() => createFolder(null)} className="flex-1 rounded-md bg-white/5 hover:bg-white/10 py-1.5 text-xs text-white/70" title="Nouveau dossier">📁+</button>
            <button onClick={() => createNote(null)} className="flex-1 rounded-md bg-violet-600/80 hover:bg-violet-500 py-1.5 text-xs font-medium" title="Nouvelle note">📄+</button>
          </div>
          <div className="flex-1 overflow-auto px-1 pb-3"
            onContextMenu={(e) => { e.preventDefault(); setCtxMenu({ x: e.clientX, y: e.clientY, type: "root" }); }}>
            {roots.map((f) => <FolderNode key={f.id} folder={f} depth={0} />)}
            {orphanNotes.map((n) => <NoteRow key={n.id} note={n} depth={0} />)}
            {notes.length === 0 && <p className="text-xs text-white/30 px-3 py-4">Aucune note. Clique 📄+ ou clic droit.</p>}
          </div>
          <div className="px-3 py-2 border-t border-white/5 text-[11px] text-white/30 truncate">{user?.email}</div>
        </aside>
      )}

      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {error && (
          <div className="bg-red-900/40 text-red-200 px-4 py-1.5 text-sm flex items-center justify-between">
            <span>{error}</span>
            <button onClick={() => setError("")} className="opacity-60 hover:opacity-100">✕</button>
          </div>
        )}
        {view === "settings" ? <SettingsPanel onClose={() => setView("editor")} />
        : view === "graph" ? <GraphView notes={notes} activeId={active?.id ?? null} onSelect={selectNote} />
        : active ? (
          <>
            <div className="flex items-center gap-2 px-4 py-2 border-b border-white/5 bg-[#1a1a1a]/60">
              <input className="flex-1 bg-transparent text-lg font-semibold outline-none placeholder:text-white/20"
                value={title} onChange={(e) => onTitleChange(e.target.value)} placeholder="Titre de la note" />
              <span className="text-[11px] text-white/30 whitespace-nowrap">
                {dirty ? <span className="text-amber-400/80">● non sauvé</span> : saving ? "…" : "✓ sauvé"}
              </span>
              <span className="text-[11px] text-white/25 hidden sm:inline">{fmtDate(active.updated_at)}</span>
            </div>
            <textarea className="flex-1 bg-transparent px-6 py-4 outline-none resize-none text-[15px] leading-relaxed font-mono"
              value={content} onChange={(e) => onContentChange(e.target.value)}
              placeholder="Écris ici… Utilise [[Nom d'une note]] pour créer des liens (visibles dans la vue graphique)."
              spellCheck={false} />
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-white/40 gap-3">
            <div className="text-4xl opacity-40">🗄</div>
            <p className="text-sm">Sélectionne ou crée une note</p>
            <button onClick={() => createNote(null)} className="mt-2 rounded-md bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm text-white">+ Nouvelle note</button>
          </div>
        )}
      </div>

      {ctxMenu && (
        <div className="fixed z-50 min-w-[180px] rounded-lg border border-white/10 bg-[#2a2a2a] shadow-2xl py-1 text-sm"
          style={{ left: ctxMenu.x, top: ctxMenu.y }} onClick={(e) => e.stopPropagation()}>
          {ctxMenu.type === "root" && (
            <>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createFolder(null); setCtxMenu(null); }}>📁 Nouveau dossier</button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createNote(null); setCtxMenu(null); }}>📄 Nouvelle note</button>
            </>
          )}
          {ctxMenu.type === "folder" && ctxMenu.id != null && (
            <>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createNote(ctxMenu.id!); setCtxMenu(null); }}>📄 Nouvelle note ici</button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { createFolder(ctxMenu.id!); setCtxMenu(null); }}>📁 Sous-dossier</button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { const f = folders.find((x) => x.id === ctxMenu.id); if (f) startRename("folder", f.id, f.name); }}>Renommer</button>
              <button className="w-full text-left px-3 py-1.5 hover:bg-red-900/40 text-red-300" onClick={() => { deleteFolder(ctxMenu.id!); setCtxMenu(null); }}>Supprimer</button>
            </>
          )}
          {ctxMenu.type === "note" && ctxMenu.id != null && (
            <>
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10" onClick={() => { const n = notes.find((x) => x.id === ctxMenu.id); if (n) startRename("note", n.id, n.title); }}>Renommer</button>
              {folders.map((f) => (
                <button key={f.id} className="w-full text-left px-3 py-1.5 hover:bg-white/10 text-xs" onClick={() => { moveNoteToFolder(ctxMenu.id!, f.id); setCtxMenu(null); }}>→ {f.name}</button>
              ))}
              <button className="w-full text-left px-3 py-1.5 hover:bg-white/10 text-xs" onClick={() => { moveNoteToFolder(ctxMenu.id!, null); setCtxMenu(null); }}>→ Racine</button>
              <div className="border-t border-white/5 my-1" />
              <button className="w-full text-left px-3 py-1.5 hover:bg-red-900/40 text-red-300" onClick={() => { deleteNote(ctxMenu.id!); setCtxMenu(null); }}>Supprimer</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Home() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api<{ user: User | null }>("/auth/me").then((d) => setUser(d.user)).catch(() => setUser(null));
  }, []);
  if (user === undefined) return <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde]">Chargement…</div>;
  if (user) return <Navigate to="/vault" replace />;
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] text-[#dcddde] p-6">
      <div className="max-w-md text-center space-y-5">
        <div className="text-5xl">🗄</div>
        <h1 className="text-3xl font-bold tracking-tight">Coffre</h1>
        <p className="text-white/50 leading-relaxed">Ton vault de notes personnel, en ligne.<br />Dossiers, liens wiki, vue graphique — et API pour les IA.</p>
        <Link to="/login" className="inline-flex rounded-lg bg-violet-600 hover:bg-violet-500 px-5 py-2.5 text-white font-medium transition">Se connecter</Link>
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
    e.preventDefault(); setError(""); setLoading(true);
    try {
      if (mode === "login") await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
      else await api("/auth/register", { method: "POST", body: JSON.stringify({ email, password, name: name || undefined }) });
      nav("/vault");
    } catch (err: any) { setError(err.message || "Erreur"); }
    finally { setLoading(false); }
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
          <input className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
            placeholder="Nom (optionnel)" value={name} onChange={(e) => setName(e.target.value)} />
        )}
        <input type="email" required className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
          placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input type="password" required minLength={6} className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
          placeholder="Mot de passe (min 6)" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button type="submit" disabled={loading} className="w-full rounded-md bg-violet-600 hover:bg-violet-500 disabled:opacity-50 py-2 text-sm font-medium transition">
          {loading ? "…" : mode === "login" ? "Connexion" : "Créer mon compte"}
        </button>
        <button type="button" className="w-full text-sm text-white/50 hover:text-white/80"
          onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>
          {mode === "login" ? "Pas de compte ? S'inscrire" : "Déjà un compte ? Se connecter"}
        </button>
        <Link to="/" className="block text-center text-xs text-white/30 hover:text-white/50">Retour</Link>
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
