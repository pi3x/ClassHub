export type SearchFilters = { author: string; from: string; to: string; kind: "all" | "files" | "images" | "audio" };
export const emptySearchFilters: SearchFilters = { author: "", from: "", to: "", kind: "all" };

export function searchParams(term: string, filters: SearchFilters) {
  const params = new URLSearchParams({ search: term.trim() });
  if (filters.author.trim()) params.set("author", filters.author.trim());
  if (filters.from) params.set("from", new Date(filters.from + "T00:00:00").toISOString());
  if (filters.to) params.set("to", new Date(filters.to + "T23:59:59.999").toISOString());
  if (filters.kind !== "all") params.set("kind", filters.kind);
  return params;
}

export function hasSearchFilters(filters: SearchFilters) {
  return !!(filters.author.trim() || filters.from || filters.to || filters.kind !== "all");
}
