import type { MaterialDefinition, ModelType } from '@scene/shared';

export const DRAG_MIME = 'application/x-scene-drag';

export type DragPayload =
  | { kind: 'asset-model'; uri: string; name: string }
  | { kind: 'asset-material'; name: string; definition: MaterialDefinition }
  | { kind: 'builtin-model'; type: ModelType; name: string; resourceId?: string }
  | { kind: 'scene-material'; id: string; name: string };

export function setDragPayload(event: DragEvent, payload: DragPayload): void {
  if (!event.dataTransfer) return;
  event.dataTransfer.effectAllowed = 'copy';
  event.dataTransfer.setData(DRAG_MIME, JSON.stringify(payload));
  event.dataTransfer.setData('text/plain', payload.name);
}

export function readDragPayload(event: DragEvent): DragPayload | null {
  const raw = event.dataTransfer?.getData(DRAG_MIME);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as DragPayload;
  } catch {
    return null;
  }
}

export function hasDragPayload(event: DragEvent): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes(DRAG_MIME);
}