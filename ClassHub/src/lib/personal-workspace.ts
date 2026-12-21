export function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem("classhub:" + key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem("classhub:" + key, JSON.stringify(value));
  } catch {
    /* Speicher nicht verfügbar */
  }
}
