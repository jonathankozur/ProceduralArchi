import { describe, expect, it } from 'vitest';
import type { RectilinearPartitionGraph } from '../../../src/core/types.js';
import { renderSvgTechnical } from '../../../src/render/svgTechnical.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

/**
 * Minimal two-room graph (LIVING_ROOM left, BEDROOM right) with one door
 * on the interior wall and one window on the bedroom's exterior wall.
 * Envelope 10×4 m, no origin offset.
 */
function makeTwoRoomWithOpenings(): RectilinearPartitionGraph {
  return {
    faces: {
      'face-left': {
        id: 'face-left',
        roomInstanceId: 'living-1',
        roomType: 'LIVING_ROOM',
        category: 'SOCIAL',
        boundary: ['wall-bl', 'wall-interior', 'wall-tl', 'wall-left'],
      },
      'face-right': {
        id: 'face-right',
        roomInstanceId: 'bedroom-1',
        roomType: 'BEDROOM',
        category: 'PRIVATE',
        boundary: ['wall-br', 'wall-right', 'wall-tr', 'wall-interior'],
      },
    },
    walls: {
      'wall-bl': {
        id: 'wall-bl',
        from: { x: 0, y: 0 },
        to: { x: 5, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-left',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-br': {
        id: 'wall-br',
        from: { x: 5, y: 0 },
        to: { x: 10, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-right',
        boundaryType: 'FRONT',
        openings: [],
      },
      'wall-right': {
        id: 'wall-right',
        from: { x: 10, y: 0 },
        to: { x: 10, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-right',
        boundaryType: 'EXTERIOR',
        openings: [
          {
            id: 'win-1',
            kind: 'WINDOW',
            wallSegmentId: 'wall-right',
            offset: 1.6,
            width: 0.8,
          },
        ],
      },
      'wall-tr': {
        id: 'wall-tr',
        from: { x: 5, y: 4 },
        to: { x: 10, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-right',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-tl': {
        id: 'wall-tl',
        from: { x: 0, y: 4 },
        to: { x: 5, y: 4 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-left',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-left': {
        id: 'wall-left',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 4 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-left',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-interior': {
        id: 'wall-interior',
        from: { x: 5, y: 0 },
        to: { x: 5, y: 4 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-left',
        positiveSideFaceId: 'face-right',
        boundaryType: 'INTERIOR',
        openings: [
          {
            id: 'door-1',
            kind: 'DOOR',
            wallSegmentId: 'wall-interior',
            offset: 1.55,
            width: 0.9,
            connects: ['face-left', 'face-right'],
          },
        ],
      },
    },
    entryPoint: { x: 1, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 10, height: 4 },
    unit: 'meter',
    eps: 0.001,
  };
}

/** Single-room minimal graph for structural tests. */
function makeSingleRoomGraph(): RectilinearPartitionGraph {
  return {
    faces: {
      'face-0': {
        id: 'face-0',
        roomInstanceId: 'kitchen-1',
        roomType: 'KITCHEN',
        category: 'SERVICE',
        boundary: ['wall-b', 'wall-r', 'wall-t', 'wall-l'],
      },
    },
    walls: {
      'wall-b': {
        id: 'wall-b',
        from: { x: 0, y: 0 },
        to: { x: 4, y: 0 },
        orientation: 'HORIZONTAL',
        positiveSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-r': {
        id: 'wall-r',
        from: { x: 4, y: 0 },
        to: { x: 4, y: 3 },
        orientation: 'VERTICAL',
        negativeSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-t': {
        id: 'wall-t',
        from: { x: 0, y: 3 },
        to: { x: 4, y: 3 },
        orientation: 'HORIZONTAL',
        negativeSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
      'wall-l': {
        id: 'wall-l',
        from: { x: 0, y: 0 },
        to: { x: 0, y: 3 },
        orientation: 'VERTICAL',
        positiveSideFaceId: 'face-0',
        boundaryType: 'EXTERIOR',
        openings: [],
      },
    },
    entryPoint: { x: 0.5, y: 0 },
    buildableEnvelope: { x: 0, y: 0, width: 4, height: 3 },
    unit: 'meter',
    eps: 0.001,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('renderSvgTechnical', () => {
  it('returns a string starting with <svg and containing the closing tag', () => {
    const graph = makeSingleRoomGraph();
    const svg = renderSvgTechnical(graph);

    expect(typeof svg).toBe('string');
    expect(svg.trimStart()).toMatch(/^<svg /);
    expect(svg).toContain('</svg>');
  });

  it('SVG root element includes xmlns and required attributes', () => {
    const graph = makeSingleRoomGraph();
    const svg = renderSvgTechnical(graph);

    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('width=');
    expect(svg).toContain('height=');
    expect(svg).toContain('viewBox=');
  });

  it('each face produces a <rect> with its data-face attribute', () => {
    const graph = makeTwoRoomWithOpenings();
    const svg = renderSvgTechnical(graph);

    // Two faces → two rects with data-face
    expect(svg).toContain('data-face="face-left"');
    expect(svg).toContain('data-face="face-right"');
  });

  it('each wall produces a <line> with its data-wall attribute', () => {
    const graph = makeSingleRoomGraph();
    const svg = renderSvgTechnical(graph);

    for (const wallId of Object.keys(graph.walls)) {
      expect(svg).toContain(`data-wall="${wallId}"`);
    }
  });

  it('room labels appear as <text> elements with correct content', () => {
    const graph = makeTwoRoomWithOpenings();
    const svg = renderSvgTechnical(graph);

    // LIVING_ROOM → "Living Room"
    expect(svg).toContain('Living Room');
    // BEDROOM → "Bedroom"
    expect(svg).toContain('Bedroom');
  });

  it('renders a DOOR opening as a <g data-kind="DOOR"> element', () => {
    const graph = makeTwoRoomWithOpenings();
    const svg = renderSvgTechnical(graph);

    expect(svg).toContain('data-kind="DOOR"');
    expect(svg).toContain('data-opening="door-1"');
  });

  it('renders a WINDOW opening as a <g data-kind="WINDOW"> element', () => {
    const graph = makeTwoRoomWithOpenings();
    const svg = renderSvgTechnical(graph);

    expect(svg).toContain('data-kind="WINDOW"');
    expect(svg).toContain('data-opening="win-1"');
  });

  it('dimension annotations are present (data-dim attributes)', () => {
    const graph = makeSingleRoomGraph();
    const svg = renderSvgTechnical(graph);

    expect(svg).toContain('data-dim="width"');
    expect(svg).toContain('data-dim="height"');
  });

  it('scale option changes the SVG viewport dimensions proportionally', () => {
    const graph = makeSingleRoomGraph();

    const svg50 = renderSvgTechnical(graph, { scalePx: 50, paddingPx: 0 });
    const svg100 = renderSvgTechnical(graph, { scalePx: 100, paddingPx: 0 });

    // Extract width from SVG string (first occurrence)
    const extractWidth = (s: string): number => {
      const m = /width="(\d+)"/.exec(s);
      return m ? parseInt(m[1]!, 10) : 0;
    };

    const w50 = extractWidth(svg50);
    const w100 = extractWidth(svg100);

    // 100px/m should be exactly 2× wider than 50px/m
    expect(w100).toBe(w50 * 2);
  });

  it('graph with no openings still produces valid SVG', () => {
    const graph = makeSingleRoomGraph();
    const svg = renderSvgTechnical(graph);

    // No opening elements should be present
    expect(svg).not.toContain('data-kind="DOOR"');
    expect(svg).not.toContain('data-kind="WINDOW"');

    // But the SVG itself is still well-formed
    expect(svg).toContain('<svg ');
    expect(svg).toContain('</svg>');
  });

  // ── Golden test ────────────────────────────────────────────────────────────

  it('golden: fixed layout produces byte-for-byte deterministic output', () => {
    const graph = makeTwoRoomWithOpenings();
    const opts = {
      scalePx: 50,
      wallThickness: 0.1,
      paddingPx: 40,
      doorArcRadius: 0.8,
      windowDepth: 0.06,
      labelFontSizePx: 12,
    };

    const first = renderSvgTechnical(graph, opts);
    const second = renderSvgTechnical(graph, opts);

    expect(first).toBe(second);
  });
});
