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

  it('displays active hover readout and forwards pointer hover index', () => {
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
});
