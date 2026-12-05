import { useEffect, useState, useRef, MouseEvent as ReactMouseEvent } from "react";

type Note = {
  id: number;
  folder_id: number | null;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
};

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

type GNode = { id: number; title: string; x: number; y: number; vx: number; vy: number };
type GEdge = { a: number; b: number };

export function GraphView({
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
        n.vx *= 0.85;
        n.vy *= 0.85;
        n.vx += (w / 2 - n.x) * 0.001;
        n.vy += (h / 2 - n.y) * 0.001;
      }
      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;
          const force = 800 / (dist * dist);
          dx = (dx / dist) * force;
          dy = (dy / dist) * force;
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
        dx = (dx / dist) * force;
        dy = (dy / dist) * force;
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
    if (n) {
      n.x = mx - dragRef.current.ox;
      n.y = my - dragRef.current.oy;
      n.vx = 0; n.vy = 0;
    }
  }
  function onUp() { dragRef.current = null; }

  return (
    <div className="flex-1 relative bg-[#141218] overflow-hidden">
      <canvas ref={canvasRef} width={size.w} height={size.h}
        className="absolute inset-0 cursor-grab active:cursor-grabbing"
        onMouseDown={onDown} onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp} />
      <div className="absolute bottom-3 left-3 text-xs text-white/40 pointer-events-none">
        {notes.length} notes · {edgesRef.current.length} liens
      </div>
    </div>
  );
}
