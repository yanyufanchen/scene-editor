import type { SceneEventMap, SceneEventName } from '@scene/shared';

type AnyHandler = (payload: never) => void;

export class EventHub {
  private handlers = new Map<SceneEventName, Set<AnyHandler>>();

  on<K extends SceneEventName>(name: K, handler: (payload: SceneEventMap[K]) => void): () => void {
    const set = this.handlers.get(name) ?? new Set<AnyHandler>();
    const wrapped = handler as unknown as AnyHandler;
    set.add(wrapped);
    this.handlers.set(name, set);
    return () => {
      set.delete(wrapped);
    };
  }

  emit<K extends SceneEventName>(name: K, payload: SceneEventMap[K]): void {
    const set = this.handlers.get(name);
    if (!set) return;
    set.forEach((handler) => (handler as unknown as (p: SceneEventMap[K]) => void)(payload));
  }

  clear(): void {
    this.handlers.clear();
  }
}