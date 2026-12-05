import { Routes, Route } from "react-router";
import { Toaster } from "sonner";
import Vault from "./pages/VaultSimple";
import Login from "./pages/Login";
import NotFound from "./pages/NotFound";

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Vault />} />
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Toaster theme="dark" position="bottom-right" richColors />
    </>
  );
}
