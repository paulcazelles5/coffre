import { StrictMode, useEffect, useState, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Link, useNavigate, Navigate } from "react-router";
import "./index.css";

type User = { id: number; email: string; name?: string | null };
type Note = {
  id: number;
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

function Home() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api<{ user: User | null }>("/auth/me")
      .then((d) => setUser(d.user))
      .catch(() => setUser(null));
  }, []);
  if (user === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#1f1a20] text-[#f5f0f6]">
        Chargement…
      </div>
    );
  }
  if (user) return <Navigate to="/vault" replace />;
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#1f1a20] text-[#f5f0f6] p-6">
      <div className="max-w-md text-center space-y-4">
        <h1 className="text-3xl font-bold">Coffre</h1>
        <p className="opacity-75">Ton vault de notes personnel, en ligne.</p>
        <Link
          to="/login"
          className="inline-flex rounded-lg bg-violet-500 hover:bg-violet-400 px-4 py-2 text-white font-medium"
        >
          Se connecter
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
    <div className="min-h-screen flex items-center justify-center bg-[#1f1a20] text-[#f5f0f6] p-6">
      <form
        onSubmit={onSubmit}
        className="w-full max-w-sm rounded-xl border border-white/10 bg-[#2a2430] p-6 space-y-4"
      >
        <h1 className="text-2xl font-semibold text-center">Coffre</h1>
        <p className="text-sm text-center opacity-70">
          {mode === "login" ? "Connexion" : "Créer un compte"}
        </p>
        {mode === "register" && (
          <input
            className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2"
            placeholder="Nom (optionnel)"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        )}
        <input
          type="email"
          required
          className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <input
          type="password"
          required
          minLength={6}
          className="w-full rounded-md bg-black/30 border border-white/10 px-3 py-2"
          placeholder="Mot de passe (min 6)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error && <p className="text-sm text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-md bg-violet-500 hover:bg-violet-400 disabled:opacity-50 py-2 font-medium"
        >
          {loading ? "…" : mode === "login" ? "Connexion" : "Créer mon compte"}
        </button>
        <button
          type="button"
          className="w-full text-sm opacity-70 underline"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
            setError("");
          }}
        >
          {mode === "login" ? "Pas de compte ? S'inscrire" : "Déjà un compte ? Se connecter"}
        </button>
        <Link to="/" className="block text-center text-sm opacity-50">
          Retour
        </Link>
      </form>
    </div>
  );
}

function Vault() {
  const nav = useNavigate();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [notes, setNotes] = useState<Note[]>([]);
  const [active, setActive] = useState<Note | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      const me = await api<{ user: User | null }>("/auth/me");
      if (!me.user) {
        nav("/login");
        return;
      }
      setUser(me.user);
      const data = await api<{ notes: Note[] }>("/notes");
      setNotes(data.notes);
      if (data.notes[0] && !active) {
        setActive(data.notes[0]);
        setTitle(data.notes[0].title);
        setContent(data.notes[0].content);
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

  async function createNote() {
    const data = await api<{ note: Note }>("/notes", {
      method: "POST",
      body: JSON.stringify({ title: "Nouvelle note", content: "" }),
    });
    setNotes((n) => [data.note, ...n]);
    setActive(data.note);
    setTitle(data.note.title);
    setContent(data.note.content);
  }

  async function saveNote() {
    if (!active) return;
    setSaving(true);
    try {
      const data = await api<{ note: Note }>(`/notes/${active.id}`, {
        method: "PUT",
        body: JSON.stringify({ title, content }),
      });
      setNotes((list) => list.map((n) => (n.id === data.note.id ? data.note : n)));
      setActive(data.note);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteNote(id: number) {
    await api(`/notes/${id}`, { method: "DELETE" });
    setNotes((list) => list.filter((n) => n.id !== id));
    if (active?.id === id) {
      setActive(null);
      setTitle("");
      setContent("");
    }
  }

  async function logout() {
    await api("/auth/logout", { method: "POST" });
    nav("/login");
  }

  if (user === undefined) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#1f1a20] text-[#f5f0f6]">
        Chargement…
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#1f1a20] text-[#f5f0f6] flex flex-col">
      <header className="flex items-center justify-between px-4 py-3 border-b border-white/10">
        <div className="font-semibold">Coffre</div>
        <div className="flex items-center gap-3 text-sm">
          <span className="opacity-70">{user?.email}</span>
          <button onClick={logout} className="underline opacity-80">
            Déconnexion
          </button>
        </div>
      </header>
      {error && <div className="bg-red-900/40 text-red-200 px-4 py-2 text-sm">{error}</div>}
      <div className="flex flex-1 min-h-0">
        <aside className="w-64 border-r border-white/10 p-3 flex flex-col gap-2">
          <button
            onClick={createNote}
            className="rounded-md bg-violet-500 hover:bg-violet-400 px-3 py-2 text-sm font-medium"
          >
            + Nouvelle note
          </button>
          <div className="flex-1 overflow-auto space-y-1">
            {notes.map((n) => (
              <div
                key={n.id}
                className={`group flex items-center gap-1 rounded-md px-2 py-1.5 text-sm cursor-pointer ${
                  active?.id === n.id ? "bg-white/10" : "hover:bg-white/5"
                }`}
                onClick={() => {
                  setActive(n);
                  setTitle(n.title);
                  setContent(n.content);
                }}
              >
                <span className="flex-1 truncate">{n.title || "Sans titre"}</span>
                <button
                  className="opacity-0 group-hover:opacity-70 text-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteNote(n.id);
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
            {notes.length === 0 && (
              <p className="text-xs opacity-50 px-1">Aucune note pour l’instant.</p>
            )}
          </div>
        </aside>
        <main className="flex-1 flex flex-col min-w-0">
          {active ? (
            <>
              <div className="flex items-center gap-2 p-3 border-b border-white/10">
                <input
                  className="flex-1 bg-transparent text-lg font-medium outline-none"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Titre"
                />
                <button
                  onClick={saveNote}
                  disabled={saving}
                  className="rounded-md bg-violet-500 hover:bg-violet-400 disabled:opacity-50 px-3 py-1.5 text-sm"
                >
                  {saving ? "…" : "Enregistrer"}
                </button>
              </div>
              <textarea
                className="flex-1 bg-transparent p-4 outline-none resize-none font-mono text-sm leading-relaxed"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="Écris ici… Markdown supporté plus tard."
              />
            </>
          ) : (
            <div className="flex-1 flex items-center justify-center opacity-50 text-sm">
              Sélectionne ou crée une note
            </div>
          )}
        </main>
      </div>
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
