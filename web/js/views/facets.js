// Card filter options (sources, types, tags) shared by the review and card views.
import { api } from "../core/api.js";

export let facets = null;
export async function loadFacets() {
  facets = (await api("/api/cards")).facets;
  return facets;
}
export function resetFacets() { facets = null; }
