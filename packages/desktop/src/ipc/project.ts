import { app, dialog, shell } from 'electron';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import {
  EDITOR_TOOL_DEFINITIONS,
  ERROR_CODES,
  IPC_CHANNELS,
  createDefaultScene,
  createDefaultViewState,
  migrateSceneJson,
  parseSceneJson,
  safeParseSceneJson,
  type CameraSettings,
  type EditorViewState,
  type ProjectCreateRequest,
  type ProjectOpenResult,
  type ProjectSaveRequest,
  type ProjectSummary,
  type SceneJSON,
} from '@scene/shared';
import { fail, handle, ok } from './util';

interface ProjectFile {
  json: SceneJSON;
  view: EditorViewState;
}

function projectsRoot(): string {
  return join(app.getPath('userData'), 'projects');
}

function projectDir(id: string): string {
  return join(projectsRoot(), id);
}

function projectFile(id: string): string {
  return join(projectDir(id), 'project.json');
}

function summaryOf(json: SceneJSON): ProjectSummary {
  return {
    id: json.meta.id,
    name: json.meta.name,
    desc: json.meta.desc,
    createdAt: json.meta.createdAt,
    updatedAt: json.meta.updatedAt,
    cover: json.meta.cover,
    stats: {
      models: json.models.length,
      materials: json.materials.length,
    },
  };
}

function isVec3(value: unknown): value is { x: number; y: number; z: number } {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.x === 'number' && typeof record.y === 'number' && typeof record.z === 'number'
  );
}

function normalizeCamera(value: unknown, fallback: CameraSettings): CameraSettings {
  if (!value || typeof value !== 'object') return fallback;
  const record = value as Record<string, unknown>;
  return {
    position: isVec3(record.position) ? record.position : fallback.position,
    target: isVec3(record.target) ? record.target : fallback.target,
    fov: typeof record.fov === 'number' ? record.fov : fallback.fov,
    near: typeof record.near === 'number' ? record.near : fallback.near,
    far: typeof record.far === 'number' ? record.far : fallback.far,
  };
}

function normalizeView(raw: unknown, json: SceneJSON): EditorViewState {
  const fallback = createDefaultViewState(json);
  if (!raw || typeof raw !== 'object') return fallback;
  const record = raw as Record<string, unknown>;
  const toolSource = record.tool ?? record.activeTool;
  const tool = EDITOR_TOOL_DEFINITIONS.find((item) => item.id === toolSource)?.id ?? fallback.tool;
  return {
    camera: normalizeCamera(record.camera, fallback.camera),
    tool,
    selection: typeof record.selection === 'string' ? record.selection : null,
  };
}

function normalize(raw: unknown): ProjectFile | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const source = record.json ?? record.doc;
  if (!source || typeof source !== 'object') return null;

  const migrated = migrateSceneJson(source as Record<string, unknown>);
  const parsed = safeParseSceneJson(migrated);
  if (!parsed.ok) return null;

  return {
    json: parsed.json,
    view: normalizeView(record.view, parsed.json),
  };
}

async function readProject(id: string): Promise<ProjectFile | null> {
  try {
    const raw = await fs.readFile(projectFile(id), 'utf8');
    return normalize(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function listProjects(): Promise<ProjectSummary[]> {
  try {
    const entries = await fs.readdir(projectsRoot(), { withFileTypes: true });
    const summaries = await Promise.all(
      entries
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const file = await readProject(entry.name);
          return file ? summaryOf(file.json) : null;
        }),
    );
    return summaries.filter((item): item is ProjectSummary => item !== null);
  } catch {
    return [];
  }
}

export function registerProjectHandlers(): void {
  handle<void, ProjectSummary[]>(IPC_CHANNELS.projectList, async () => ok(await listProjects()));

  handle<ProjectCreateRequest, ProjectSummary>(IPC_CHANNELS.projectCreate, async (req) => {
    const json = createDefaultScene(req.name || '未命名场景', { withDemoContent: false });
    const view = createDefaultViewState(json);
    await fs.mkdir(projectDir(json.meta.id), { recursive: true });
    await fs.writeFile(
      projectFile(json.meta.id),
      JSON.stringify({ json, view }, null, 2),
      'utf8',
    );
    return ok(summaryOf(json));
  });

  handle<string, ProjectOpenResult>(IPC_CHANNELS.projectOpen, async (id) => {
    const file = await readProject(id);
    if (!file) return fail(ERROR_CODES.NOT_FOUND, '工程不存在或已损坏');
    return ok({
      summary: summaryOf(file.json),
      json: file.json,
      view: file.view ?? null,
    });
  });

  handle<ProjectSaveRequest, ProjectSummary>(IPC_CHANNELS.projectSave, async (req) => {
    let json: SceneJSON;
    try {
      json = parseSceneJson(req.json);
    } catch (error) {
      return fail(ERROR_CODES.VALIDATION, '场景数据校验失败', (error as Error).message);
    }
    json.meta.id = req.id;
    await fs.mkdir(projectDir(req.id), { recursive: true });
    await fs.writeFile(
      projectFile(req.id),
      JSON.stringify({ json, view: req.view }, null, 2),
      'utf8',
    );
    return ok(summaryOf(json));
  });

  handle<string, void>(IPC_CHANNELS.projectRemove, async (id) => {
    await fs.rm(projectDir(id), { recursive: true, force: true });
    return ok(undefined);
  });

  handle<string, void>(IPC_CHANNELS.projectReveal, async (id) => {
    shell.showItemInFolder(projectFile(id));
    return ok(undefined);
  });

  handle<string, string | null>(IPC_CHANNELS.projectExportJson, async (id) => {
    const file = await readProject(id);
    if (!file) return fail(ERROR_CODES.NOT_FOUND, '工程不存在或已损坏');
    const picked = await dialog.showSaveDialog({
      title: '导出场景 JSON',
      defaultPath: `${file.json.meta.name || 'scene'}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (picked.canceled || !picked.filePath) return ok(null);
    await fs.writeFile(picked.filePath, JSON.stringify(file.json, null, 2), 'utf8');
    return ok(picked.filePath);
  });
}