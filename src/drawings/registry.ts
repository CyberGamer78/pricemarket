import type { DrawingToolId, DrawingToolPlugin } from './types';

interface ToolModule {
  default?: DrawingToolPlugin;
}

const modules = import.meta.glob<ToolModule>('./tools/*.ts', { eager: true });

const registry = new Map<DrawingToolId, DrawingToolPlugin>();

for (const mod of Object.values(modules)) {
  if (mod.default && mod.default.id) {
    registry.set(mod.default.id, mod.default);
  }
}

export function getDrawingTool(id: DrawingToolId): DrawingToolPlugin | undefined {
  return registry.get(id);
}

export function getRegisteredTools(): DrawingToolPlugin[] {
  return Array.from(registry.values());
}
