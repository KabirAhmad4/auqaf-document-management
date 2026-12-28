"use client";

export function LangSwitch({ current, label }: { current: "en" | "ur"; label: string }) {
  const toggle = () => {
    document.cookie = `lang=${current === "ur" ? "en" : "ur"}; path=/; max-age=31536000; samesite=strict`;
    window.location.reload();
  };
  return <button type="button" className="btn secondary sm" onClick={toggle} aria-label="Switch language">{label}</button>;
}
