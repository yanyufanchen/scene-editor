import { invertEditorAction, type EditorAction } from '@scene/shared';

export interface HistoryStep {
  label: string;
  actions: EditorAction[];
}

export class History {
  private undoSteps: HistoryStep[] = [];
  private redoSteps: HistoryStep[] = [];
  private readonly limit: number;

  constructor(limit: number) {
    this.limit = Math.max(1, limit);
  }

  get canUndo(): boolean {
    return this.undoSteps.length > 0;
  }

  get canRedo(): boolean {
    return this.redoSteps.length > 0;
  }

  get undoLabel(): string | null {
    return this.undoSteps[this.undoSteps.length - 1]?.label ?? null;
  }

  get redoLabel(): string | null {
    return this.redoSteps[this.redoSteps.length - 1]?.label ?? null;
  }

  get depth(): number {
    return this.undoSteps.length;
  }

  push(step: HistoryStep): void {
    this.undoSteps.push(step);
    if (this.undoSteps.length > this.limit) this.undoSteps.shift();
    this.redoSteps = [];
  }

  undo(): HistoryStep | null {
    const step = this.undoSteps.pop();
    if (!step) return null;
    this.redoSteps.push(step);
    return {
      label: step.label,
      actions: [...step.actions].reverse().map(invertEditorAction),
    };
  }

  redo(): HistoryStep | null {
    const step = this.redoSteps.pop();
    if (!step) return null;
    this.undoSteps.push(step);
    return { label: step.label, actions: [...step.actions] };
  }

  clear(): void {
    this.undoSteps = [];
    this.redoSteps = [];
  }
}