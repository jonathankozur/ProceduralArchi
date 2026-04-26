import { describe, it, expect } from 'vitest';
import { makeSiteContext } from '../../../src/model/site.js';

describe('Site Model', () => {
  it('debería crear un SiteContext con valores por defecto', () => {
    const site = makeSiteContext({});
    expect(site.lot.width).toBe(10);
    expect(site.lot.height).toBe(20);
    expect(site.hemisphere).toBe('SOUTH');
    expect(site.setbacks.front).toBe(3);
  });

  it('debería sobrescribir campos específicos', () => {
    const site = makeSiteContext({
      hemisphere: 'NORTH',
      setbacks: {
        front: 5,
        rear: 5,
        side: 2,
        windowToPartyWallMin: 1.5,
      }
    });
    expect(site.hemisphere).toBe('NORTH');
    expect(site.setbacks.front).toBe(5);
    expect(site.lot.width).toBe(10); // Se mantiene el default
  });

  it('debería respetar el entryPoint pasado', () => {
    const site = makeSiteContext({
      entryPoint: { x: 2, y: 2 }
    });
    expect(site.entryPoint).toEqual({ x: 2, y: 2 });
  });
});
