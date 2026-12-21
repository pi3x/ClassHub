"use client";
import { LogOut } from "lucide-react";
export default function LogoutButton() {
  return (
    <button
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        window.location.href = "/";
      }}
      className="logout-button"
    >
      <LogOut size={17} aria-hidden="true" /> Abmelden
    </button>
  );
}
