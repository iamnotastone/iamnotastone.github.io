import { NetworkGraph } from './network-graph.js';
import { InputPanel } from './input-panel.js';
import { LineChart } from './line-chart.js';
import { SpeciesChart } from './species-chart.js';
import { Heatmap } from './heatmap.js';
import { DecisionMap } from './decision-map.js';
import { Roster } from './roster.js';

const $ = id => document.getElementById(id);

export class Dashboard {
  constructor() {
    this.networkGraph = new NetworkGraph($('network-canvas'));
    this.inputPanel = new InputPanel($('input-canvas'));
    this.decisionMap = new DecisionMap($('decision-canvas'));
    this.roster = new Roster($('roster-canvas'));
    this.skillChart = new LineChart($('skill-canvas'), {
      max: 1,
      format: v => `${Math.round(v * 100)}%`,
      series: [
        { key: 'returnBest', label: 'Champion', color: 'rgba(0, 255, 136, 0.95)', width: 2 },
        { key: 'returnAvg', label: 'Average', color: 'rgba(120, 120, 255, 0.9)' },
      ],
    });
    this.fitnessChart = new LineChart($('fitness-canvas'), {
      series: [
        { key: 'best', label: 'Best', color: 'rgba(0, 255, 136, 0.95)', width: 2 },
        { key: 'avg', label: 'Avg', color: 'rgba(120, 120, 255, 0.9)' },
      ],
    });
    this.speciesChart = new SpeciesChart($('species-canvas'));
    this.heatmap = new Heatmap($('heatmap-canvas'));
    this._milestoneCount = -1;
  }

  update(viz, population) {
    if (viz.genome) this.networkGraph.draw(viz.genome);
    this.inputPanel.draw(viz.inputs);
    this.decisionMap.draw(viz.decision, viz.state);
    this.roster.draw(viz.slots, viz.focus);
    this.skillChart.draw(population.history);
    this.fitnessChart.draw(population.history);
    this.speciesChart.draw(population.history.speciesCounts);
    this.heatmap.draw(viz.heatmap);
    this._renderMilestones(population.milestones);
  }

  _renderMilestones(milestones) {
    if (milestones.length === this._milestoneCount) return;
    this._milestoneCount = milestones.length;
    const list = $('milestones');
    list.textContent = '';
    if (milestones.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'Nothing yet. Milestones appear here as the networks improve.';
      list.appendChild(li);
      return;
    }
    for (const m of [...milestones].reverse()) {
      const li = document.createElement('li');
      const gen = document.createElement('span');
      gen.className = 'gen';
      gen.textContent = `Gen ${m.gen}`;
      li.append(gen, ` ${m.text}`);
      list.appendChild(li);
    }
  }

  updateStats(population) {
    const h = population.history;
    const last = arr => (arr && arr.length ? arr[arr.length - 1] : 0);
    $('stat-gen').textContent = population.generation;
    $('stat-pop').textContent = population.genomes.length;
    $('stat-species').textContent = population.species.length;
    $('stat-best').textContent = `${Math.round(last(h.returnBest) * 100)}%`;
    $('stat-avg').textContent = `${Math.round(last(h.returnAvg) * 100)}%`;
    const champ = population.champion;
    $('stat-genome').textContent = champ
      ? `${champ.nodes.size} nodes / ${champ.connections.filter(c => c.enabled).length} links`
      : '-';
  }
}
