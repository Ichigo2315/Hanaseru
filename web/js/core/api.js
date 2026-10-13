// fetch wrapper for the local server's JSON API.
import { tm } from "./i18n.js";
export async function api(path, body) {
  const res = await fetch(path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(tm(data.error) || res.statusText);
  return data;
}
