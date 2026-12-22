// Zero-dependency API key pool parser for comma/semicolon/newline-separated keys.
export function parseKeyPool(rawKey) {
  return [...new Set(
    String(rawKey || '')
      .split(/[,;\n\r]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  )];
}
