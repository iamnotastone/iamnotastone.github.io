import { fitCanvas } from './colors.js';

// Generic per-generation line chart.
// options.series: [{ key, label, color, width }] read from the history object
// options.max:    fixed top of the Y axis (omit to auto-scale)
// options.format: tick label formatter
export class LineChart {
  constructor(canvas, options) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.options = options;
  }

  draw(history) {
    if (!fitCanvas(this.canvas)) return;
    const { canvas, ctx } = this;
    const { series, max, format = v => v.toFixed(0) } = this.options;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const data = series.map(s => history[s.key] || []);
    const len = Math.max(...data.map(d => d.length));
    if (len === 0) {
      ctx.fillStyle = '#444';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('No data yet', canvas.width / 2, canvas.height / 2);
      return;
    }

    const padding = { top: 10, right: 10, bottom: 20, left: 40 };
    const w = canvas.width - padding.left - padding.right;
    const h = canvas.height - padding.top - padding.bottom;

    // Visible window (last 100 generations)
    const maxVisible = 100;
    const startIdx = Math.max(0, len - maxVisible);
    const visible = data.map(d => d.slice(startIdx));
    const n = Math.max(...visible.map(d => d.length));

    const maxVal = max !== undefined ? max : Math.max(1, ...visible.flat());
    const range = maxVal || 1;

    const toX = (i) => padding.left + (i / Math.max(n - 1, 1)) * w;
    const toY = (v) => padding.top + h - (Math.min(v, maxVal) / range) * h;

    ctx.strokeStyle = '#1a1a2e';
    ctx.lineWidth = 0.5;
    for (let i = 0; i <= 4; i++) {
      const y = padding.top + (i / 4) * h;
      ctx.beginPath();
      ctx.moveTo(padding.left, y);
      ctx.lineTo(padding.left + w, y);
      ctx.stroke();

      ctx.fillStyle = '#555';
      ctx.font = '8px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(format(maxVal - (i / 4) * range), padding.left - 4, y + 3);
    }

    // Legend sits under the plot, between the generation labels
    ctx.font = '9px monospace';
    const legendW = series.reduce((sum, s) => sum + ctx.measureText(s.label).width + 12, -12);
    let legendX = padding.left + (w - legendW) / 2;
    series.forEach((s, si) => {
      const d = visible[si];
      if (d.length === 1) {
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(toX(0), toY(d[0]), 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.length > 1) {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width || 1.5;
        ctx.beginPath();
        ctx.moveTo(toX(0), toY(d[0]));
        for (let i = 1; i < d.length; i++) ctx.lineTo(toX(i), toY(d[i]));
        ctx.stroke();
      }
      ctx.font = '9px monospace';
      ctx.fillStyle = s.color;
      ctx.textAlign = 'left';
      ctx.fillText(s.label, legendX, canvas.height - 4);
      legendX += ctx.measureText(s.label).width + 12;
    });

    ctx.fillStyle = '#555';
    ctx.font = '8px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`Gen ${startIdx}`, padding.left, canvas.height - 4);
    ctx.textAlign = 'right';
    ctx.fillText(`Gen ${len - 1}`, canvas.width - padding.right, canvas.height - 4);
  }
}
