// One colour per species id, shared by every panel so a species looks the
// same in the arena, the roster and the diversity chart.
export function speciesColor(id, lightness = 55, alpha = 1) {
  const hue = ((id || 0) * 47 + 15) % 360;
  return `hsla(${hue}, 75%, ${lightness}%, ${alpha})`;
}

// Action colours used by the decision map / overlay
export const ACTION_RGB = {
  '-1': [0, 170, 255],  // up
  '1': [255, 68, 136],  // down
  '0': [70, 70, 95],    // stay
};

// Size a panel canvas to its panel; returns false if it has no room yet
export function fitCanvas(canvas) {
  const panel = canvas.parentElement;
  const title = panel.querySelector('.panel-title');
  const titleH = title ? title.offsetHeight + 8 : 0;
  const w = panel.clientWidth - 20;
  const h = panel.clientHeight - 20 - titleH;
  if (w <= 0 || h <= 0) return false;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return true;
}
