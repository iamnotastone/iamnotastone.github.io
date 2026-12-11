import { GAME, TRAINING } from '../config.js';
import { speciesColor, ACTION_RGB } from './colors.js';

// Draws the training arena: every network in the population playing at once
// as translucent "ghosts" coloured by species, with the leader spotlighted.
export class Arena {
  constructor(ctx) {
    this.ctx = ctx;
    this.sparks = [];
    this.banner = null;
  }

  // Faint tint of the field showing what the spotlighted network would do
  // if the ball were in each cell (blue = move up, pink = move down)
  drawDecisionOverlay(grid, strength = 0.16) {
    if (!grid || !grid.valid) return;
    const { ctx } = this;
    const cw = GAME.WIDTH / grid.cols;
    const ch = GAME.HEIGHT / grid.rows;
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        const a = grid.actions[r * grid.cols + c];
        if (a === 0) continue;
        const [R, G, B] = ACTION_RGB[a];
        const alpha = strength * (0.4 + 0.6 * grid.conf[r * grid.cols + c]);
        ctx.fillStyle = `rgba(${R},${G},${B},${alpha})`;
        // integer cell edges: overlapping translucent cells would show as a grid
        const x0 = Math.round(c * cw), y0 = Math.round(r * ch);
        ctx.fillRect(x0, y0, Math.round((c + 1) * cw) - x0, Math.round((r + 1) * ch) - y0);
      }
    }
  }

  drawField() {
    const { ctx } = this;
    ctx.fillStyle = GAME.BG_COLOR;
    ctx.fillRect(0, 0, GAME.WIDTH, GAME.HEIGHT);
  }

  drawCenterLine() {
    const { ctx } = this;
    ctx.setLineDash([8, 8]);
    ctx.strokeStyle = GAME.LINE_COLOR;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(GAME.WIDTH / 2, 0);
    ctx.lineTo(GAME.WIDTH / 2, GAME.HEIGHT);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  addEvents(events) {
    for (const e of events) {
      if (this.sparks.length > 160) break;
      this.sparks.push({ ...e, life: 1 });
    }
    events.length = 0;
  }

  showBanner(text, sub) {
    this.banner = { text, sub, life: 1 };
  }

  _drawSparks() {
    const { ctx } = this;
    for (const s of this.sparks) {
      const a = s.life;
      if (s.kind === 'miss') {
        // red tick on the right wall where a ball got past
        ctx.fillStyle = `rgba(255, 70, 70, ${a * 0.8})`;
        ctx.fillRect(GAME.WIDTH - 5 - (1 - a) * 6, s.y - 5, 5, 10);
      } else if (s.kind === 'hit') {
        ctx.strokeStyle = speciesColor(s.species, 70, a * 0.9);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(s.x - 10, s.y, 4 + (1 - a) * 14, 0, Math.PI * 2);
        ctx.stroke();
      } else if (s.kind === 'point') {
        // green flash on the left wall: the opponent was beaten
        ctx.fillStyle = `rgba(0, 255, 136, ${a * 0.9})`;
        ctx.fillRect(0, s.y - 12, 6 + (1 - a) * 10, 24);
      }
      s.life -= s.kind === 'point' ? 0.03 : 0.06;
    }
    this.sparks = this.sparks.filter(s => s.life > 0);
  }

  drawTraining(trainer, population, grid, showOverlay) {
    const { ctx } = this;
    const W = GAME.WIDTH, H = GAME.HEIGHT;
    const pw = GAME.PADDLE_WIDTH, ph = GAME.PADDLE_HEIGHT;
    const focus = trainer.focus;

    this.drawField();
    if (showOverlay) this.drawDecisionOverlay(grid);
    this.drawCenterLine();

    // Ghosts: everyone except the spotlighted network
    for (const s of trainer.slots) {
      if (s.done || s === focus) continue;
      const g = s.game;
      const sp = s.genome.species;
      ctx.fillStyle = speciesColor(sp, 55, 0.22);
      ctx.fillRect(g.rightPaddle.x - pw / 2, g.rightPaddle.y - ph / 2, pw, ph);
      ctx.fillStyle = 'rgba(0, 170, 255, 0.05)';
      ctx.fillRect(g.leftPaddle.x - pw / 2, g.leftPaddle.y - ph / 2, pw, ph);
      ctx.fillStyle = speciesColor(sp, 65, 0.55);
      ctx.beginPath();
      ctx.arc(g.ball.x, g.ball.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    this.addEvents(trainer.events);
    this._drawSparks();

    // Spotlight
    if (focus && !focus.done) {
      const g = focus.game;
      g.leftPaddle.draw(ctx);
      g.rightPaddle.draw(ctx);
      g.ball.draw(ctx);
      ctx.strokeStyle = speciesColor(focus.genome.species, 70);
      ctx.lineWidth = 2;
      ctx.strokeRect(g.rightPaddle.x - pw / 2 - 3, g.rightPaddle.y - ph / 2 - 3, pw + 6, ph + 6);

      // spotlight score
      ctx.fillStyle = GAME.TEXT_COLOR;
      ctx.font = '48px monospace';
      ctx.textAlign = 'center';
      ctx.globalAlpha = 0.25;
      ctx.fillText(g.leftScore, W / 2 - 60, 60);
      ctx.fillText(g.rightScore, W / 2 + 60, 60);
      ctx.globalAlpha = 1;
    }

    // Round progress bar
    const progress = trainer.tickCount / TRAINING.TICKS_PER_EVAL;
    ctx.fillStyle = '#1a1a3a';
    ctx.fillRect(0, 0, W, 3);
    ctx.fillStyle = '#00ff88';
    ctx.fillRect(0, 0, W * progress, 3);

    // HUD
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8a8aa8';
    ctx.fillText(`GEN ${population.generation}`, 10, 20);
    let returning = 0;
    for (const s of trainer.slots) {
      if (s.game.rightHits > s.game.leftScore) returning++;
    }
    ctx.fillText(`${returning}/${trainer.slots.length} networks returning more than they miss`, 10, 36);
    ctx.fillStyle = '#555';
    ctx.fillText('SCRIPTED OPPONENT', 10, H - 10);
    ctx.textAlign = 'right';
    ctx.fillText(`${trainer.slots.length} NETWORKS  (leader outlined)`, W - 10, H - 10);
    if (focus) {
      ctx.fillStyle = '#8a8aa8';
      ctx.fillText(`LEADER  ${focus.game.rightHits} returned / ${focus.game.leftScore} missed`, W - 10, 20);
    }

    this._drawBanner();
  }

  _drawBanner() {
    const b = this.banner;
    if (!b || b.life <= 0) return;
    const { ctx } = this;
    ctx.globalAlpha = Math.min(1, b.life * 2);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#00ff88';
    ctx.font = 'bold 22px monospace';
    ctx.fillText(b.text, GAME.WIDTH / 2, GAME.HEIGHT / 2 - 8);
    if (b.sub) {
      ctx.fillStyle = '#e0e0e0';
      ctx.font = '13px monospace';
      ctx.fillText(b.sub, GAME.WIDTH / 2, GAME.HEIGHT / 2 + 16);
    }
    ctx.globalAlpha = 1;
    b.life -= 0.012;
  }
}
