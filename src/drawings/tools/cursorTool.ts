import type { DrawingToolPlugin } from '../types';

const cursorTool: DrawingToolPlugin = {
  id: 'cursor',
  label: 'Cursor',
  interactionMode: 'cursor',
  defaultStyle: {
    color: '#38BDF8',
    lineWidth: 2,
    lineStyle: 'solid',
  },
  render: () => {},
  getHandles: () => [],
  hitTest: () => ({ hit: false, distance: Infinity }),
};

export default cursorTool;
