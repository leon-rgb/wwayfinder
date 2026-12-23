import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ElevationProfile } from './ElevationProfile';
import type { SurfaceBreakdown, SurfaceCategory } from '../types';

const COORDS: [number, number, number][] = [
  [9.18, 48.86, 280],
  [9.19, 48.87, 310],
  [9.20, 48.88, 295],
];
const SURFACES_PER_COORD: SurfaceCategory[] = ['asphalt', 'gravel', 'asphalt'];
const CUM_DIST = [0, 1.0, 2.2];
const SURFACE_BREAKDOWN: SurfaceBreakdown = {
  asphalt: 6000,
  paved: 0,
  gravel: 4000,
  unpaved: 0,
  cobbles: 0,
  other: 0,
};

function makeHillyTrack(): {
  coords: [number, number, number][];
  surfaces: SurfaceCategory[];
  cumDistKm: number[];
} {
  // 200 m flat -> 300 m 10% climb (+30 m) -> 300 m -6% descent (-18 m)
  const coords: [number, number, number][] = [];
  const surfaces: SurfaceCategory[] = [];
  const cumDistKm: number[] = [];
  for (let i = 0; i <= 80; i++) {
    const dM = i * 10;
    let ele = 200;
    if (dM > 200 && dM <= 500) ele = 200 + (dM - 200) * 0.1;
    else if (dM > 500) ele = 230 - (dM - 500) * 0.06;
    coords.push([9.0 + i * 0.0001, 48.0, ele]);
    surfaces.push('asphalt');
    cumDistKm.push(dM / 1000);
  }
  return { coords, surfaces, cumDistKm };
}

describe('ElevationProfile', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders nothing when fewer than 2 points are provided', () => {
    const { container } = render(
      <ElevationProfile
        coords={[[9.18, 48.86, 280]]}
        coordSurfaces={['asphalt']}
        cumDistKm={[0]}
        surfaces={SURFACE_BREAKDOWN}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        selectedSurface={null}
        onSelectSurface={vi.fn()}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it('renders surface percentages and calls onSelectSurface on pill click', () => {
    const onSelectSurface = vi.fn();
    render(
      <ElevationProfile
        coords={COORDS}
        coordSurfaces={SURFACES_PER_COORD}
        cumDistKm={CUM_DIST}
        surfaces={SURFACE_BREAKDOWN}
        hoverIndex={null}
        onHoverIndex={vi.fn()}
        selectedSurface={null}
        onSelectSurface={onSelectSurface}
      />
    );

    expect(screen.getByText('Asphalt 60%')).toBeTruthy();
    const gravelBtn = screen.getByText('Gravel 40%').closest('button');
    expect(gravelBtn).toBeTruthy();
    fireEvent.click(gravelBtn!);
    expect(onSelectSurface).toHaveBeenCalledWith('gravel');
  });

  it('displays active hover readout with signed gradient % and forwards pointer hover index', () => {
    const onHoverIndex = vi.fn();
    const { container } = render(
      <ElevationProfile
        coords={COORDS}
        coordSurfaces={SURFACES_PER_COORD}
        cumDistKm={CUM_DIST}
        surfaces={SURFACE_BREAKDOWN}
        hoverIndex={1}
        onHoverIndex={onHoverIndex}
        selectedSurface={null}
        onSelectSurface={vi.fn()}
      />
    );

    expect(screen.getByText(/1\.0 km · 310 m/)).toBeTruthy();
    expect(screen.getByTestId('elevation-hover-grade').textContent).toMatch(/^[+-]?\d+\.\d%$/);
    expect(screen.getByText('Gravel')).toBeTruthy();

    const svg = container.querySelector('svg')!;
    svg.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 440,
        height: 128,
        right: 440,
        bottom: 128,
        x: 0,
        y: 0,
        toJSON: () => {},
      }) as DOMRect;

    fireEvent.mouseMove(svg, { clientX: 420 });
    expect(onHoverIndex).toHaveBeenCalledWith(2);

    fireEvent.mouseLeave(svg);
    expect(onHoverIndex).toHaveBeenCalledWith(null);
  });

  it('renders a single gradient-colored SVG profile, Max % summary, ramp count, legend, and climb/descent tooltip', () => {
    const { coords, surfaces, cumDistKm } = makeHillyTrack();
    const onHoverIndex = vi.fn();

    const { container, rerender } = render(
      <ElevationProfile
        coords={coords}
        coordSurfaces={surfaces}
        cumDistKm={cumDistKm}
        surfaces={SURFACE_BREAKDOWN}
        hoverIndex={35} // midpoint of 10% climb
        onHoverIndex={onHoverIndex}
        selectedSurface={null}
        onSelectSurface={vi.fn()}
      />
    );

    // Strictly ONE SVG elevation graph (no second separate gradient chart)
    const svgs = container.querySelectorAll('svg');
    expect(svgs).toHaveLength(1);

    // Horizontal linearGradients along x-axis for both stroke and area fill
    const linearGrads = container.querySelectorAll('linearGradient');
    expect(linearGrads).toHaveLength(2);
    const stopColors = Array.from(linearGrads[0].querySelectorAll('stop')).map((s) =>
      s.getAttribute('stop-color')
    );
    expect(stopColors).toContain('#34d399'); // flat / descent
    expect(stopColors).toContain('#f43f5e'); // 8-12% steep ramp

    // Header summary: Max +10.0% & 1 ramp >=8%
    const maxBtn = screen.getByTestId('elevation-max-grade');
    expect(maxBtn.textContent).toBe('Max +10.0%');
    expect(screen.getByTestId('elevation-steep-ramps').textContent).toBe('1 ramp ≥8%');

    // Clicking Max % jumps hover to steepest point
    fireEvent.click(maxBtn);
    expect(onHoverIndex).toHaveBeenCalled();

    // Climb tooltip shows +10.0% in steep color class
    const climbGrade = screen.getByTestId('elevation-hover-grade');
    expect(climbGrade.textContent).toBe('+10.0%');
    expect(climbGrade.className).toContain('text-rose-400');

    // Compact legend shows all 5 gradient classes
    const legend = screen.getByTestId('elevation-gradient-legend');
    expect(legend.textContent).toContain('<3%');
    expect(legend.textContent).toContain('3–5%');
    expect(legend.textContent).toContain('5–8%');
    expect(legend.textContent).toContain('8–12%');
    expect(legend.textContent).toContain('>12%');

    // Descent tooltip shows negative -6.0% in calm emerald class
    rerender(
      <ElevationProfile
        coords={coords}
        coordSurfaces={surfaces}
        cumDistKm={cumDistKm}
        surfaces={SURFACE_BREAKDOWN}
        hoverIndex={65} // midpoint of -6% descent
        onHoverIndex={onHoverIndex}
        selectedSurface={null}
        onSelectSurface={vi.fn()}
      />
    );
    const descentGrade = screen.getByTestId('elevation-hover-grade');
    expect(descentGrade.textContent).toBe('-6.0%');
    expect(descentGrade.className).toContain('text-emerald-400');
  });
});
