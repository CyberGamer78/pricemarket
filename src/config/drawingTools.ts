import type { DrawingToolId } from '../drawings/types';

export interface DrawingToolItem {
  id: string;
  toolId?: DrawingToolId;
  utilityAction?: 'magnet' | 'lock' | 'hide' | 'trash';
  label: string;
  iconName:
    | 'crosshair'
    | 'trendline'
    | 'ray'
    | 'horizontal'
    | 'vertical'
    | 'channel'
    | 'fib'
    | 'pitchfork'
    | 'gann'
    | 'rectangle'
    | 'brush'
    | 'pattern'
    | 'shape'
    | 'text'
    | 'annotation'
    | 'measure'
    | 'long'
    | 'short'
    | 'magnet'
    | 'lock'
    | 'hide'
    | 'trash';
  available: boolean;
}

export interface DrawingToolGroup {
  id: string;
  label: string;
  items: DrawingToolItem[];
}

export const DRAWING_TOOL_GROUPS: readonly DrawingToolGroup[] = [
  {
    id: 'cursor',
    label: 'Cursor & Selection',
    items: [
      {
        id: 'cursor',
        toolId: 'cursor',
        label: 'Cursor / Select',
        iconName: 'crosshair',
        available: true,
      },
    ],
  },
  {
    id: 'lines',
    label: 'Trend Line Tools',
    items: [
      { id: 'trendline', toolId: 'trendline', label: 'Trendline', iconName: 'trendline', available: true },
      { id: 'ray', toolId: 'ray', label: 'Ray', iconName: 'ray', available: true },
      { id: 'horizontal', toolId: 'horizontal', label: 'Horizontal Line', iconName: 'horizontal', available: true },
      { id: 'vertical', toolId: 'vertical', label: 'Vertical Line', iconName: 'vertical', available: true },
      { id: 'channel', toolId: 'channel', label: 'Parallel Channel', iconName: 'channel', available: true },
    ],
  },
  {
    id: 'fib-gann',
    label: 'Fib & Gann Tools',
    items: [
      { id: 'fib', toolId: 'fib', label: 'Fibonacci Retracement', iconName: 'fib', available: true },
      { id: 'pitchfork', label: 'Pitchfork', iconName: 'pitchfork', available: false },
      { id: 'gann', label: 'Gann Box', iconName: 'gann', available: false },
    ],
  },
  {
    id: 'shapes',
    label: 'Geometric Shapes & Brush',
    items: [
      { id: 'rectangle', toolId: 'rectangle', label: 'Rectangle', iconName: 'rectangle', available: true },
      { id: 'brush', toolId: 'brush', label: 'Brush', iconName: 'brush', available: true },
      { id: 'shape', label: 'Shapes', iconName: 'shape', available: false },
      { id: 'pattern', label: 'Patterns', iconName: 'pattern', available: false },
    ],
  },
  {
    id: 'annotations',
    label: 'Text & Annotations',
    items: [
      { id: 'text', toolId: 'text', label: 'Text', iconName: 'text', available: true },
      { id: 'annotation', label: 'Annotations', iconName: 'annotation', available: false },
    ],
  },
  {
    id: 'measure-positions',
    label: 'Measure & Projection',
    items: [
      { id: 'measure', toolId: 'measure', label: 'Measure', iconName: 'measure', available: true },
      { id: 'long', toolId: 'long', label: 'Long Position', iconName: 'long', available: true },
      { id: 'short', toolId: 'short', label: 'Short Position', iconName: 'short', available: true },
    ],
  },
  {
    id: 'controls',
    label: 'Drawing Controls',
    items: [
      { id: 'magnet', utilityAction: 'magnet', label: 'Magnet Mode', iconName: 'magnet', available: true },
      { id: 'lock', utilityAction: 'lock', label: 'Lock All Drawings', iconName: 'lock', available: true },
      { id: 'hide', utilityAction: 'hide', label: 'Hide All Drawings', iconName: 'hide', available: true },
      { id: 'trash', utilityAction: 'trash', label: 'Remove All Drawings', iconName: 'trash', available: true },
    ],
  },
];
