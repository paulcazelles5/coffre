import { useEffect, useState } from "react";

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
  if (!res.ok) throw new Error((data as any).error || `Erreur ${res.status}`);
  return data as T;
}

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const [keys, setKeys] = useState<ApiKeyMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [newName, setNewName] = useState("Clé pour IA");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const data = await api<{ keys: ApiKeyMeta[] }>("/keys");
        setKeys(data.keys);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function createKey() {
    setError("");
    setCreatedSecret(null);
    try {
      const data = await api<{ key: ApiKeyMeta & { secret: string } }>("/keys", {
        method: "POST",
        body: JSON.stringify({ name: newName || "Clé API" }),
      });
      setCreatedSecret(data.key.secret);
      setKeys((k) => [
        {
          id: data.key.id,
          name: data.key.name,
          prefix: data.key.prefix,
          created_at: data.key.created_at,
          last_used_at: null,
        },
        ...k,
      ]);
    } catch (e: any) {
      setError(e.message);
    }
  }

  async function deleteKey(id: number) {
    if (!confirm("Révoquer cette clé ?")) return;
    await api(`/keys/${id}`, { method: "DELETE" });
    setKeys((k) => k.filter((x) => x.id !== id));
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="flex-1 overflow-auto p-6 max-w-3xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Paramètres</h2>
          <p className="text-sm text-white/50 mt-0.5">Clés API pour les IA</p>
        </div>
        <button onClick={onClose} className="text-sm text-white/50 hover:text-white px-3 py-1.5 rounded hover:bg-white/5">
          Fermer
        </button>
      </div>
      {error && (
        <div className="mb-4 rounded-lg bg-red-900/40 border border-red-500/30 text-red-200 px-4 py-2 text-sm">{error}</div>
      )}
      <div className="rounded-xl border border-white/10 bg-[#252525] p-5 mb-6">
        <h3 className="font-medium mb-3">Créer une clé API</h3>
        <p className="text-sm text-white/50 mb-4">
          Une clé donne accès à ton vault à ChatGPT, Claude, Cursor… Affichée une seule fois.
        </p>
        <div className="flex gap-2">
          <input
            className="flex-1 rounded-md bg-black/30 border border-white/10 px-3 py-2 text-sm outline-none focus:border-violet-500/60"
            placeholder="Nom"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button onClick={createKey} className="rounded-md bg-violet-600 hover:bg-violet-500 px-4 py-2 text-sm font-medium">
            Générer
          </button>
        </div>
        {createdSecret && (
          <div className="mt-4 rounded-lg bg-violet-950/50 border border-violet-500/40 p-4">
            <p className="text-xs text-violet-300 mb-2 font-medium">Copie cette clé maintenant</p>
            <div className="flex gap-2 items-center">
              <code className="flex-1 text-sm bg-black/40 rounded px-3 py-2 break-all font-mono text-violet-200">
                {createdSecret}
              </code>
              <button
                onClick={() => {
                  navigator.clipboard.writeText(createdSecret);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="rounded-md bg-violet-600 hover:bg-violet-500 px-3 py-2 text-sm"
              >
                {copied ? "OK" : "Copier"}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="rounded-xl border border-white/10 bg-[#252525] p-5 mb-6">
        <h3 className="font-medium mb-3">Tes clés</h3>
        {loading ? (
          <p className="text-sm text-white/40">…</p>
        ) : keys.length === 0 ? (
          <p className="text-sm text-white/40">Aucune clé.</p>
        ) : (
          <div className="space-y-2">
            {keys.map((k) => (
              <div key={k.id} className="flex items-center gap-3 rounded-lg bg-black/20 px-3 py-2.5 text-sm">
                <div className="flex-1 min-w-0">
                  <div className="font-medium truncate">{k.name}</div>
                  <div className="text-xs text-white/40 font-mono">{k.prefix}</div>
                </div>
                <button
                  onClick={() => deleteKey(k.id)}
                  className="text-red-400/80 hover:text-red-300 text-xs px-2 py-1 rounded hover:bg-red-900/30"
                >
                  Révoquer
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="rounded-xl border border-white/10 bg-[#252525] p-5">
        <h3 className="font-medium mb-3">Utilisation IA</h3>
        <pre className="text-xs bg-black/40 rounded-lg p-4 overflow-x-auto text-white/80 leading-relaxed whitespace-pre-wrap">
{`Base URL: ${origin}/api
Header: Authorization: Bearer TA_CLE
   ou  X-API-Key: TA_CLE

GET  /vault/summary
GET  /notes  |  /notes?q=mot  |  /notes/by-title?title=X  |  /notes/:id
POST /notes  { title, content, folder_id? }
PUT  /notes/:id
DELETE /notes/:id
GET/POST/PUT/DELETE /folders`}
        </pre>
      </div>
    </div>
  );
}
