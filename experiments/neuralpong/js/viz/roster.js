import { speciesColor, fitCanvas } from './colors.js';

// One bar per network, live: height = fitness so far this round,
// colour = species, white outline = the spotlighted leader.
export class Roster {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  draw(slots, focus) {
    if (!fitCanvas(this.canvas)) return;
    const { canvas, ctx } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!slots || slots.length === 0) {
      ctx.fillStyle = '#444';
      ctx.font = '11px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Training paused', canvas.width / 2, canvas.height / 2);
      return;
    }

    const padB = 12, padT = 4;
    const h = canvas.height - padB - padT;
    const sorted = [...slots].sort((a, b) => b.fitness - a.fitness);
    const max = Math.max(100, sorted[0].fitness);
    const bw = canvas.width / sorted.length;

    // 100 = "returns every ball" reference line
    const refY = padT + h - (100 / max) * h;
    ctx.strokeStyle = '#2a2a4a';
    ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(0, refY); ctx.lineTo(canvas.width, refY); ctx.stroke();
    ctx.setLineDash([]);

    sorted.forEach((s, i) => {
      const bh = Math.max(1, (s.fitness / max) * h);
      const x = i * bw;
      ctx.fillStyle = speciesColor(s.genome.species, 55, s.done ? 0.3 : 0.9);
      ctx.fillRect(x + 0.5, padT + h - bh, Math.max(bw - 1.5, 1), bh);
      if (s === focus) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.5, padT + h - bh, Math.max(bw - 1.5, 1), bh);
      }
    });

    ctx.fillStyle = '#555';
    ctx.font = '8px monospace';
    ctx.textAlign = 'left';
    ctx.fillText('best', 0, canvas.height - 2);
    ctx.textAlign = 'right';
    ctx.fillText('worst', canvas.width, canvas.height - 2);
    ctx.fillText('returns every ball', canvas.width, refY + 9);
  }
}
