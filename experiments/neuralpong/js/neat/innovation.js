// Global innovation number tracker
// Map of "inNode->outNode" -> innovationNumber
// Reset per generation so same structural mutations share innovation numbers

export class InnovationTracker {
  constructor() {
    this.counter = 0;
    this.currentGen = new Map(); // key: "in->out", value: innovation number
    this.nodeCounter = 0;
    this.splitNodes = new Map(); // split connection innovation -> new node id (this generation)
  }

  // Make sure freshly allocated node ids never collide with existing ones
  reserveNodes(count) {
    this.nodeCounter = Math.max(this.nodeCounter, count);
  }

  newNode() {
    return this.nodeCounter++;
  }

  // Two genomes splitting the same connection in the same generation get the
  // same node id; different splits always get different ids.
  getSplitNode(connInnovation) {
    if (!this.splitNodes.has(connInnovation)) {
      this.splitNodes.set(connInnovation, this.newNode());
    }
    return this.splitNodes.get(connInnovation);
  }

  getInnovation(inNode, outNode) {
    const key = `${inNode}->${outNode}`;
    if (this.currentGen.has(key)) {
      return this.currentGen.get(key);
    }
    const num = this.counter++;
    this.currentGen.set(key, num);
    return num;
  }

  resetGeneration() {
    this.currentGen.clear();
    this.splitNodes.clear();
  }

  setCounter(value) {
    this.counter = value;
  }

  toJSON() {
    return { counter: this.counter, nodeCounter: this.nodeCounter };
  }

  static fromJSON(obj) {
    const t = new InnovationTracker();
    t.counter = obj.counter;
    t.nodeCounter = obj.nodeCounter || 0;
    return t;
  }
}
