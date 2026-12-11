import { ACTION_RGB, fitCanvas } from './colors.js';

// "What would this network do if the ball were here?" for the whole field.
// A network that has learned to track shows a clean split at its own paddle
// height: blue (up) above it, pink (down) below it.
export class DecisionMap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
  }

  draw(grid, state) {
    if (!fitCanvas(this.canvas)) return;
    const { canvas, ctx } = this;
    const W = canvas.width, H = canvas.height - 14;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!grid || !grid.valid) return;

    const cw = W / grid.cols, ch = H / grid.rows;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const i = r * grid.cols + c;
        const [R, G, B] = ACTION_RGB[grid.actions[i]];
        const k = 0.35 + 0.65 * grid.conf[i];
        ctx.fillStyle = `rgb(${R * k | 0},${G * k | 0},${B * k | 0})`;
        ctx.fillRect(c * cw, r * ch, cw + 0.5, ch + 0.5);
      }
    }

    if (state) {
      // paddle (right edge) and ball markers
      ctx.fillStyle = '#fff';
      ctx.fillRect(W - 5, state.rightPaddleY * H - H * 0.08, 3, H * 0.16);
      ctx.beginPath();
      ctx.arc(state.ballX * W, state.ballY * H, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, state.rightPaddleY * H);
      ctx.lineTo(W, state.rightPaddleY * H);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // legend
    ctx.font = '9px monospace';
    ctx.textAlign = 'left';
    const y = canvas.height - 3;
    ctx.fillStyle = 'rgb(0,170,255)'; ctx.fillText('■ up', 0, y);
    ctx.fillStyle = 'rgb(255,68,136)'; ctx.fillText('■ down', 42, y);
    ctx.fillStyle = 'rgb(120,120,150)'; ctx.fillText('■ stay', 96, y);
    ctx.fillStyle = '#666'; ctx.textAlign = 'right';
    ctx.fillText('if ball were here', W, y);
  }
}
