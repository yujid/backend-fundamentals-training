export function normalize(value: unknown) {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export function normalizeActions({ value }: { value: unknown }) {
  return Array.isArray(value) ? value.map(normalize) : value;
}
