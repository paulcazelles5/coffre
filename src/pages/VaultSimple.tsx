import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Gem, LogOut, Loader2 } from "lucide-react";

export default function Vault() {
  const { user, isLoading, logout } = useAuth({ redirectOnUnauthenticated: true });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground p-6">
      <header className="flex items-center justify-between max-w-3xl mx-auto mb-10">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Gem className="h-5 w-5 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-semibold">Coffre</h1>
            <p className="text-sm text-muted-foreground">{user?.email}</p>
          </div>
        </div>
        <Button variant="outline" size="sm" onClick={() => logout()}>
          <LogOut className="h-4 w-4 mr-2" />
          Déconnexion
        </Button>
      </header>
      <main className="max-w-3xl mx-auto space-y-4">
        <div className="rounded-2xl border border-border/60 p-6 bg-card">
          <h2 className="text-lg font-medium mb-2">Bienvenue dans ton coffre</h2>
          <p className="text-muted-foreground text-sm leading-relaxed">
            L’authentification et la base de données fonctionnent.
            L’éditeur de notes, l’arborescence et le graphe seront activés au prochain déploiement.
          </p>
        </div>
      </main>
    </div>
  );
}
