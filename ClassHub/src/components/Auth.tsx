"use client";
import { useState } from "react";
import Image from "next/image";

export default function Auth() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");
    setBusy(true);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Das hat leider nicht geklappt.");
      setMessage(data.message || "Erfolgreich.");
      if (mode === "login") window.location.href = "/hub";
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Unbekannter Fehler.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="hero">
        <div className="brand">
          <Image
            className="brand-mark brand-logo"
            src="/brand/logo.svg"
            alt=""
            width={38}
            height={38}
          />
          <span>ClassHub</span>
        </div>
        <div>
          <h1>
            Your class.
            <br />
            Your space.
          </h1>
          <p>
            Ein Ort für eure Gruppen, Gespräche und Ideen. Einfach zusammenarbeiten – alles an einem
            Platz.
          </p>
        </div>
        <div className="hero-foot">CLASSHUB · GEMEINSAM MEHR ERREICHEN</div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <div className="eyebrow">
            {mode === "login" ? "Willkommen zurück" : "Werde Teil davon"}
          </div>
          <h2>{mode === "login" ? "Anmelden" : "Konto erstellen"}</h2>
          <p className="sub">
            {mode === "login"
              ? "Melde dich mit deinem Benutzernamen an."
              : "Erstelle dein ClassHub-Konto. Ein Admin muss es anschließend freischalten."}
          </p>
          <form onSubmit={submit}>
            <div className="field">
              <label htmlFor="username">Benutzername</label>
              <input
                id="username"
                autoComplete="username"
                minLength={3}
                maxLength={24}
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="z. B. piet07"
              />
            </div>
            <div className="field">
              <label htmlFor="password">Passwort</label>
              <input
                id="password"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mindestens 8 Zeichen"
              />
            </div>
            <button className="primary" disabled={busy}>
              {busy ? "Einen Moment…" : mode === "login" ? "Anmelden" : "Registrieren"}
            </button>
          </form>
          {message && (
            <div className="error" role="status">
              {message}
            </div>
          )}
          <button
            className="switch"
            onClick={() => {
              setMode(mode === "login" ? "register" : "login");
              setMessage("");
            }}
          >
            {mode === "login" ? "Noch kein Konto? Registrieren" : "Schon ein Konto? Anmelden"}
          </button>
          <p className="notice">
            Neue Konten werden erst nach der Freigabe durch einen Administrator aktiviert. Teile
            dein Passwort niemals mit anderen.
          </p>
        </div>
      </section>
    </main>
  );
}
