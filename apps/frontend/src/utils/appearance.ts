import { useEffect, useState } from "react";
import { loadLayout } from "../editor/layout";
import { getItemLocalStorage, setItemLocalStorage } from "./localStorage";

export type Appearance = "system" | "light" | "dark";
const key = "flowdraw.appearance";
const changeEvent = "flowdraw-appearance";

function getAppearance(): Appearance {
  const stored = getItemLocalStorage(key);
  if (stored === "system" || stored === "light" || stored === "dark") return stored;
  return loadLayout().theme === "dark" ? "dark" : "system";
}

let current = getAppearance();

export function useAppearance() {
  const [appearance, setAppearance] = useState(current);
  useEffect(() => {
    const update = () => setAppearance(current);
    window.addEventListener(changeEvent, update);
    return () => window.removeEventListener(changeEvent, update);
  }, []);
  return [appearance, (value: Appearance) => {
    current = value;
    try { setItemLocalStorage(key, value); } catch { /* Apply for this session. */ }
    window.dispatchEvent(new Event(changeEvent));
  }] as const;
}

export function useApplyAppearance() {
  const [appearance] = useAppearance();
  useEffect(() => {
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.classList.toggle("dark", appearance === "dark" || (appearance === "system" && system.matches));
    apply();
    system.addEventListener("change", apply);
    return () => system.removeEventListener("change", apply);
  }, [appearance]);
}
