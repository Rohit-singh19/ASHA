type State = 'closed' | 'open' | 'half-open';

interface Breaker {
  state: State;
  failures: number;
  openedAt: number;
  trialInFlight: boolean;
}

/**
 * Circuit breakers, one per model. After `failureThreshold` failures in a row the circuit
 * opens and the model is skipped for `cooldownMs`; then one trial call is let through
 * (half-open): success closes it, failure opens it again. This stops a dead provider from
 * making every request wait for a timeout.
 */
export class BreakerBoard {
  private breakers = new Map<string, Breaker>();

  constructor(
    private now: () => number = Date.now,
    private opts: { failureThreshold: number; cooldownMs: number } = {
      failureThreshold: 3,
      cooldownMs: 30_000,
    },
  ) {}

  private get(id: string): Breaker {
    let b = this.breakers.get(id);
    if (!b) {
      b = { state: 'closed', failures: 0, openedAt: 0, trialInFlight: false };
      this.breakers.set(id, b);
    }
    return b;
  }

  /** May a call go to this model right now? Reserves the single half-open trial. */
  allow(id: string): boolean {
    const b = this.get(id);
    if (b.state === 'closed') return true;
    if (b.state === 'open') {
      if (this.now() - b.openedAt < this.opts.cooldownMs) return false;
      b.state = 'half-open';
    }
    if (b.trialInFlight) return false;
    b.trialInFlight = true;
    return true;
  }

  success(id: string): void {
    const b = this.get(id);
    b.state = 'closed';
    b.failures = 0;
    b.trialInFlight = false;
  }

  failure(id: string): void {
    const b = this.get(id);
    b.trialInFlight = false;
    b.failures += 1;
    if (b.state === 'half-open' || b.failures >= this.opts.failureThreshold) {
      b.state = 'open';
      b.openedAt = this.now();
    }
  }

  /** Models to exclude from routing right now. A circuit past its cooldown may be tried again. */
  openIds(): string[] {
    const out: string[] = [];
    for (const [id, b] of this.breakers) {
      if (b.state === 'open' && this.now() - b.openedAt < this.opts.cooldownMs) out.push(id);
    }
    return out;
  }

  snapshot(): Record<string, { state: State; failures: number }> {
    return Object.fromEntries(
      [...this.breakers].map(([id, b]) => [id, { state: b.state, failures: b.failures }]),
    );
  }
}
