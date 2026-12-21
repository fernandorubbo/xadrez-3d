export const DIFFICULTY_LEVELS = [
  { level: 1, name: 'Aprendiz', elo: '~450', desc: 'Tranquilo e acolhedor, ideal para jogar relaxado e aprender.' },
  { level: 2, name: 'Casual', elo: '~700', desc: 'Desenvolve peças, mas ainda cai em táticas simples.' },
  { level: 3, name: 'Clube', elo: '~1000', desc: 'Partida equilibrada para quem joga sem decorar teoria.' },
  { level: 4, name: 'Estrategista', elo: '~1300', desc: 'Planeja golpes curtos e pune descuidos graves.' },
  { level: 5, name: 'Mestre', elo: '~1650', desc: 'Jogo sólido, poucos deslizes e bons finais.' },
  { level: 6, name: 'Grão-Mestre', elo: '~1950', desc: 'Desafio forte e profundo para testar seu melhor.' },
];

export class AIClient {
  constructor() {
    this.worker = null;
    this.nextId = 1;
    this.pending = new Map();
    this._initWorker();
  }

  _initWorker() {
    if (this.worker) this.worker.terminate();
    this.worker = new Worker(new URL('./chessWorker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = (event) => {
      const { id, ok, error, ...rest } = event.data;
      const entry = this.pending.get(id);
      if (!entry) return;
      this.pending.delete(id);
      if (ok) entry.resolve(rest);
      else entry.reject(new Error(error || 'AI worker error'));
    };
    const handleFatal = (err) => {
      for (const entry of this.pending.values()) {
        entry.reject(err);
      }
      this.pending.clear();
      // Recreate worker after crash so subsequent AI turns don't stay dead
      try { this._initWorker(); } catch {}
    };
    this.worker.onerror = handleFatal;
    this.worker.onmessageerror = handleFatal;
  }

  cancelAll() {
    for (const entry of this.pending.values()) {
      entry.resolve({ cancelled: true, move: null, candidates: [] });
    }
    this.pending.clear();
    this._initWorker();
  }

  _request(payload, timeoutMs = 0) {
    return new Promise((resolve, reject) => {
      const id = this.nextId++;
      let timer = null;
      if (timeoutMs > 0) {
        timer = window.setTimeout(() => {
          if (!this.pending.has(id)) return;
          this.pending.delete(id);
          try { this._initWorker(); } catch {}
          resolve({ timedOut: true, move: null, candidates: [] });
        }, timeoutMs);
      }
      this.pending.set(id, {
        resolve: (v) => { if (timer) clearTimeout(timer); resolve(v); },
        reject: (e) => { if (timer) clearTimeout(timer); reject(e); },
      });
      try {
        this.worker.postMessage({ id, ...payload });
      } catch (err) {
        const entry = this.pending.get(id);
        this.pending.delete(id);
        if (entry) entry.reject(err);
      }
    });
  }

  async getBestMove(fen, level) {
    const capMs = Math.max(1800, Number(level || 2) * 650);
    return this._request({ type: 'bestMove', fen, level }, capMs);
  }

  async analyze(fen, { topN = 3, depth = 3, timeMs = 420 } = {}) {
    return this._request({ type: 'analyze', fen, topN, depth, timeMs }, Math.max(1800, timeMs * 3));
  }
}
