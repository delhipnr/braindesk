"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { DEFAULT, readWeather, THEMES, type Preference } from "@/lib/theme";

const KEY = "bd_theme_v2"; // saved on this device only
const REFRESH_MS = 15 * 60 * 1000;

export default function ThemePicker() {
  const [pref, setPref] = useState<Preference>(DEFAULT);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const request = useRef(0); // ignore replies that arrive after a newer choice

  const refresh = useCallback(async (city: string) => {
    const mine = ++request.current;
    try {
      const reading = await readWeather(city);
      if (mine !== request.current) return;
      setError("");
      setPref((p) => ({ ...p, ...reading }));
    } catch (problem) {
      if (mine !== request.current) return;
      // Keep the last valid theme.
      setError((problem as Error).message === "City not found" ? "City not found." : "Weather unavailable.");
    }
  }, []);

  useEffect(() => {
    try {
      setPref({ ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") });
    } catch {}
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    document.documentElement.dataset.theme = pref.theme;
    try {
      localStorage.setItem(KEY, JSON.stringify(pref));
    } catch {}
  }, [pref, loaded]);

  useEffect(() => {
    if (!loaded || pref.mode !== "auto" || !pref.city) return;
    refresh(pref.city);
    const timer = setInterval(() => refresh(pref.city), REFRESH_MS);
    return () => clearInterval(timer);
  }, [loaded, pref.mode, pref.city, refresh]);

  function choose(mode: Preference["mode"]) {
    request.current++;
    setError("");
    setPref((p) => ({ ...p, mode, theme: mode === "auto" ? p.theme : mode }));
  }

  function setCity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const city = String(new FormData(event.currentTarget).get("city")).trim().slice(0, 60);
    if (!city) return;
    if (city === pref.city) refresh(city);
    else setPref((p) => ({ ...p, city }));
  }

  return (
    <div className="theme">
      <label>Theme{" "}
        <select value={pref.mode} onChange={(e) => choose(e.target.value as Preference["mode"])}>
          {Object.entries(THEMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          <option value="auto">Auto Weather</option>
        </select>
      </label>
      {pref.mode === "auto" && (
        <>
          <form onSubmit={setCity}>
            <input key={pref.city} name="city" aria-label="City" placeholder="City" defaultValue={pref.city} maxLength={60} />
            <button className="link">Update</button>
          </form>
          <span role="status" data-testid="weather">
            {error && `${error} `}
            {pref.updatedAt
              ? `${error ? "Keeping last theme. " : ""}${pref.weather} · updated ${new Date(pref.updatedAt).toLocaleTimeString()} · `
              : "Enter a city. "}
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
          </span>
        </>
      )}
    </div>
  );
}
