// Quiet matte canvas (Arena-style clean surface, zero visual noise behind typography)
export function initOceanBackground(canvas) {
  if (!canvas) return () => {};
  canvas.style.display = 'none';
  return () => {};
}
