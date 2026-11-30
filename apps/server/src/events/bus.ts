import type { DomainEventMap, DomainEventName } from '@asha/domain';

type Handler<K extends DomainEventName> = (payload: DomainEventMap[K]) => void | Promise<void>;
type AnyHandler = <K extends DomainEventName>(name: K, payload: DomainEventMap[K]) => void;

/**
 * In-process event bus (docs/adr/0001). Modules react to events instead of calling each
 * other, so splitting to a queue later is mechanical. A failing handler is reported,
 * never allowed to break the request that raised the event.
 */
export class EventBus {
  private handlers = new Map<DomainEventName, Handler<DomainEventName>[]>();
  private anyHandlers: AnyHandler[] = [];

  constructor(private onError: (err: unknown, event: DomainEventName) => void = () => {}) {}

  on<K extends DomainEventName>(name: K, handler: Handler<K>): () => void {
    const list = this.handlers.get(name) ?? [];
    list.push(handler as Handler<DomainEventName>);
    this.handlers.set(name, list);
    return () => {
      const cur = this.handlers.get(name) ?? [];
      this.handlers.set(
        name,
        cur.filter((h) => h !== handler),
      );
    };
  }

  /** Observe every event (used by the live SSE stream). */
  onAny(handler: AnyHandler): () => void {
    this.anyHandlers.push(handler);
    return () => {
      this.anyHandlers = this.anyHandlers.filter((h) => h !== handler);
    };
  }

  async emit<K extends DomainEventName>(name: K, payload: DomainEventMap[K]): Promise<void> {
    for (const h of this.anyHandlers) {
      try {
        h(name, payload);
      } catch (err) {
        this.onError(err, name);
      }
    }
    for (const h of this.handlers.get(name) ?? []) {
      try {
        await h(payload);
      } catch (err) {
        this.onError(err, name);
      }
    }
  }
}
