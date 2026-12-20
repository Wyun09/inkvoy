// Optical Shallow-Sea Underwater Caustics Background.
// Renders real-time refractive light-field interference (upscaled bilinearly from a compact buffer)
// for authentic, non-cartoon, pale sunlit underwater ambiance. Zero bubbles, zero flat wave layers.

export function initOceanBackground(canvas) {
  if (!canvas || typeof canvas.getContext !== 'function') return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  const buf = document.createElement('canvas');
  const bctx = buf.getContext('2d');
  if (!bctx) return () => {};

  // Low-res optical field upscaled smoothly -> silky natural caustic refraction, zero aliasing
  const BW = 112;
  const BH = 144;
  buf.width = BW;
  buf.height = BH;
  const img = bctx.createImageData(BW, BH);
  const px = img.data;

  let w = 0, h = 0;
  let rafId = 0;
  let running = true;

  function resize() {
    w = globalThis.innerWidth || 390;
    h = globalThis.innerHeight || 780;
    canvas.width = Math.max(1, Math.floor(w));
    canvas.height = Math.max(1, Math.floor(h));
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }

  function isDark() {
    return document.documentElement.dataset.theme === 'dark';
  }

  function drawFrame(nowMs) {
    const t = nowMs * 0.00055;
    const dark = isDark();

    // Procedural 3-wave optical water-surface interference -> realistic underwater caustic web
    let idx = 0;
    for (let y = 0; y < BH; y++) {
      const ny = y / BH; // 0 = sunlit top water, 1 = slightly deeper pale water
      // Depth attenuation: caustics are clearest in upper-to-mid shallow water
      const depthFade = 1.0 - ny * 0.55;
      const sy = ny * 5.2;

      for (let x = 0; x < BW; x++) {
        const nx = x / BW;
        const sx = nx * 4.4;

        // Domain-warped trigonometric interference (classic real-time optical caustic approximation)
        const u = sx + Math.sin(sy * 1.15 + t * 1.1) * 0.55 + Math.cos((sx + sy) * 0.7 - t * 0.8) * 0.35;
        const v = sy + Math.cos(sx * 1.25 - t * 0.95) * 0.55 + Math.sin((sx - sy) * 0.8 + t * 0.7) * 0.35;

        const w1 = Math.sin(u * 2.1 + t * 1.3) * Math.cos(v * 1.9 - t * 1.05);
        const w2 = Math.sin((u * 1.4 - v * 1.6) + t * 0.9) * Math.cos((u * 1.3 + v * 1.2) - t * 1.2);
        const raw = (w1 + w2) * 0.5; // [-1, 1]

        // Sharp-crested luminous caustic ridges (pow on 1 - |raw| creates bright optical filaments)
        const ridge = Math.pow(Math.max(0, 1.0 - Math.abs(raw) * 1.45), 3.2);
        // Broad gentle underwater light swell
        const swell = (Math.sin(nx * 2.6 + ny * 1.4 + t * 0.6) * 0.5 + 0.5) * 0.35;
        const light = Math.min(1, (ridge * 0.85 + swell * 0.45) * depthFade);

        if (dark) {
          // Quiet translucent deep-coastal night water (#0d1720 -> #142534 with soft silver-aqua caustics)
          const baseR = 10 + (1 - ny) * 5;
          const baseG = 18 + (1 - ny) * 9;
          const baseB = 26 + (1 - ny) * 13;
          px[idx++] = Math.min(255, baseR + light * 21);
          px[idx++] = Math.min(255, baseG + light * 36);
          px[idx++] = Math.min(255, baseB + light * 46);
          px[idx++] = 255;
        } else {
          // Pale, airy sunlit shallow sea (#f4fafd top -> #e3f1f7 lower, luminous white-aqua caustic filaments)
          const baseR = 229 + (1 - ny) * 16;
          const baseG = 242 + (1 - ny) * 10;
          const baseB = 248 + (1 - ny) * 6;
          px[idx++] = Math.min(255, baseR + light * 26);
          px[idx++] = Math.min(255, baseG + light * 15);
          px[idx++] = Math.min(255, baseB + light * 8);
          px[idx++] = 255;
        }
      }
    }

    bctx.putImageData(img, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(buf, 0, 0, w, h);
  }

  let lastFrame = 0;
  function loop(now) {
    if (!running) return;
    // ~30fps is silky-smooth for slow underwater refraction and uses minimal battery
    if (!document.hidden && now - lastFrame >= 32) {
      lastFrame = now;
      drawFrame(now);
    }
    if (!reduced) rafId = requestAnimationFrame(loop);
  }

  resize();
  globalThis.addEventListener('resize', resize);
  drawFrame(performance.now());
  if (!reduced) rafId = requestAnimationFrame(loop);

  return () => {
    running = false;
    cancelAnimationFrame(rafId);
    globalThis.removeEventListener('resize', resize);
  };
}
