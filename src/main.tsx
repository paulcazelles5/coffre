import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Link } from "react-router";
import "./index.css";

function Home() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
      <div className="max-w-md text-center space-y-4">
        <h1 className="text-3xl font-bold">Coffre</h1>
        <p className="text-muted-foreground">
          Vault personnel en ligne. Auth et notes arrivent juste après ce déploiement de base.
        </p>
        <Link
          to="/login"
          className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-primary-foreground"
        >
          Aller au login
        </Link>
      </div>
    </div>
  );
}

function Login() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 space-y-4">
        <h1 className="text-2xl font-semibold text-center">Coffre</h1>
        <p className="text-sm text-muted-foreground text-center">
          Page de connexion prête. L’API d’auth sera branchée au prochain commit.
        </p>
        <Link to="/" className="block text-center text-sm text-primary underline">
          Retour
        </Link>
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
        <Route path="*" element={<Home />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
