import { describe, expect, it } from 'vitest';
import { haversineDistanceMeters, isWithinRadiusMeters } from './haversine';

describe('haversineDistanceMeters', () => {
  it('returns 0 for identical coordinates', () => {
    expect(haversineDistanceMeters(18.4861, -69.9312, 18.4861, -69.9312)).toBe(0);
  });

  it('computes a known short distance (Santo Domingo approx)', () => {
    // ~1.11 km north approx (0.01 deg lat)
    const d = haversineDistanceMeters(18.4861, -69.9312, 18.4961, -69.9312);
    expect(d).toBeGreaterThan(1000);
    expect(d).toBeLessThan(1200);
  });

  it('computes a long distance (SD to NYC approx)', () => {
    const d = haversineDistanceMeters(18.4861, -69.9312, 40.7128, -74.0060);
    expect(d).toBeGreaterThan(2_300_000);
    expect(d).toBeLessThan(2_600_000);
  });

  it('is symmetric', () => {
    const a = haversineDistanceMeters(10, 20, 30, 40);
    const b = haversineDistanceMeters(30, 40, 10, 20);
    expect(Math.abs(a - b)).toBeLessThan(0.0001);
  });
});

describe('isWithinRadiusMeters', () => {
  it('returns inside for point within radius', () => {
    const r = isWithinRadiusMeters(18.4861, -69.9312, 18.4862, -69.9312, 200);
    expect(r.inside).toBe(true);
    expect(r.distanceMeters).toBeGreaterThan(0);
  });

  it('returns outside for far point', () => {
    const r = isWithinRadiusMeters(18.4861, -69.9312, 40.7128, -74.0060, 1000);
    expect(r.inside).toBe(false);
  });

  it('treats identical point as inside any non-negative radius', () => {
    const r = isWithinRadiusMeters(0, 0, 0, 0, 0);
    expect(r.inside).toBe(true);
    expect(r.distanceMeters).toBe(0);
  });
});
