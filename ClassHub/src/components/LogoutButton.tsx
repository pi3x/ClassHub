"use client";
import { LogOut } from "lucide-react";
export default function LogoutButton() {
  return (
    <button
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        window.location.href = "/";
      }}
      style={{
        background: "#191f2b",
        border: "1px solid #252d3b",
        color: "#f4f6fb",
        borderRadius: 10,
        padding: "10px 14px",
      }}
    >
      <LogOut size={17} aria-hidden="true" /> Abmelden
    </button>
  );
}
