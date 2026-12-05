// Themes and weather. Weather: Open-Meteo (https://open-meteo.com/en/docs), no API key.
// Only the city name typed by the user leaves the device.
export const THEMES = { horizon: "Horizon", universe: "Universe", ocean: "Ocean", nature: "Nature" } as const;
export type Theme = keyof typeof THEMES;
export type Preference = {
  mode: Theme | "auto";
  city: string;
  theme: Theme; // last valid theme
  weather: string; // last good reading
  updatedAt: string; // ISO time of that reading
};
export const DEFAULT: Preference = { mode: "horizon", city: "", theme: "horizon", weather: "", updatedAt: "" };

// WMO weather codes: drizzle, rain, showers, thunderstorm.
const isRain = (code: number) => (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;

// Rain = Ocean. Otherwise day = Nature, night = Universe.
export const themeFor = (code: number, isDay: boolean): Theme => (isRain(code) ? "ocean" : isDay ? "nature" : "universe");

const describe = (code: number) =>
  isRain(code) ? "Rain" : code <= 1 ? "Clear" : code <= 3 ? "Cloudy" : code <= 48 ? "Fog" : "Snow";

async function getJson(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(6000) });
  if (!response.ok) throw new Error("Weather provider unavailable");
  return response.json();
}

export async function readWeather(city: string) {
  const geo = await getJson(`https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(city)}`);
  const place = geo.results?.[0];
  if (!place) throw new Error("City not found");
  const { current } = await getJson(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=weather_code,is_day`,
  );
  if (typeof current?.weather_code !== "number") throw new Error("Weather provider unavailable");
  const isDay = current.is_day === 1;
  return {
    theme: themeFor(current.weather_code, isDay),
    weather: `${place.name}: ${describe(current.weather_code)}, ${isDay ? "day" : "night"}`,
    updatedAt: new Date().toISOString(),
  };
}
