import type { Map as MapLibre } from 'maplibre-gl';
import type { Vehicle } from '@/core/types';
import { setSource } from './layers';
import { headingOf, metresBetween, type LineTracker, type LonLat } from './lineTrack';
import { tagId } from './vehicleIcons';

export interface GlidePace {
  glideMs: number;
  
  maxJumpDeg: number;
  
  maxGapMs: number;
  
  along?: (from: [number, number], to: [number, number], vehicle: Vehicle) => [number, number][] | null;

  follow?: (vehicle: Vehicle) => LineTracker | null;
}

export const CITY_PACE: GlidePace = { glideMs: 3_600, maxJumpDeg: 0.01, maxGapMs: 12_000 };

export const TRAIN_PACE: GlidePace = { glideMs: 15_000, maxJumpDeg: 0.05, maxGapMs: 45_000 };

const FRAME_MS = 80;
const HOLD_M = 4;
const BACKTRACK_M = 50;
const MAX_GLIDE_M = 1200;
const HEADING_STEP_M = 15;
const TRUSTED_BEARING_KMH = 8;

interface Track {
  vehicle: Vehicle;
  fromLon: number;
  fromLat: number;
  start: number;
  
  path?: [number, number][];
  share?: number[];

  tracker?: LineTracker;
  shape?: string;
  fromAlong?: number;
  along?: number;
  anchor?: LonLat;
  heading?: number;
}

function sharesOf(path: [number, number][]) {
  const k = Math.cos((path[0][1] * Math.PI) / 180);
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1] + Math.hypot((path[i][0] - path[i - 1][0]) * k, path[i][1] - path[i - 1][1]));
  const total = lengths[lengths.length - 1];
  return total ? lengths.map((length) => length / total) : null;
}

export class VehicleAnimator {
  private tracks = new Map<string, Track>();
  private raf = 0;
  private lastFrame = 0;
  private lastUpdate = 0;
  private pace = CITY_PACE;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(
    private readonly map: MapLibre,
    private readonly paused: () => boolean,
  ) {}

  update(vehicles: Vehicle[], pace: GlidePace = CITY_PACE) {
    const now = performance.now();
    
    const fresh = pace === this.pace && now - this.lastUpdate < pace.maxGapMs;
    this.pace = pace;
    this.lastUpdate = now;
    const next = new Map<string, Track>();
    for (const vehicle of vehicles) {
      const previous = fresh ? this.tracks.get(vehicle.ref) : undefined;
      const tracker = pace.follow?.(vehicle);
      const followed = tracker ? this.follow(vehicle, tracker, previous, now) : null;
      if (followed) {
        next.set(vehicle.ref, followed);
        continue;
      }
      const [lon, lat] = previous ? this.position(previous, now) : [vehicle.lon, vehicle.lat];
      const jump = Math.max(Math.abs(lon - vehicle.lon), Math.abs(lat - vehicle.lat));
      const glide = previous && jump < pace.maxJumpDeg && !this.reducedMotion;
      const path = glide && pace.along ? pace.along([lon, lat], [vehicle.lon, vehicle.lat], vehicle) : null;
      const share = path && path.length > 2 ? sharesOf(path) : null;
      next.set(vehicle.ref, {
        vehicle,
        fromLon: glide ? lon : vehicle.lon,
        fromLat: glide ? lat : vehicle.lat,
        start: now,
        ...(path && share ? { path, share } : {}),
      });
    }
    this.tracks = next;
    this.draw(now);
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  redraw() {
    this.draw(performance.now());
  }

  reset() {
    this.tracks.clear();
    this.lastUpdate = 0;
    setSource(this.map, 'vehicles', { type: 'FeatureCollection', features: [] });
  }

  snapshot() {
    const now = performance.now();
    return [...this.tracks.values()].map((track) => {
      const [lon, lat] = this.position(track, now);
      return { lon, lat, bearing: this.bearing(track, now), mode: track.vehicle.mode, line: track.vehicle.line };
    });
  }

  private follow(vehicle: Vehicle, tracker: LineTracker, previous: Track | undefined, now: number): Track | null {
    const raw: LonLat = [vehicle.lon, vehicle.lat];
    const same = previous?.tracker === tracker ? previous : undefined;
    let anchor = same?.anchor ?? raw;
    let heading = same?.heading;
    if (metresBetween(anchor, raw) >= HEADING_STEP_M) {
      heading = headingOf(anchor, raw);
      anchor = raw;
    }
    if (vehicle.speedKmh >= TRUSTED_BEARING_KMH && Number.isFinite(vehicle.bearing)) heading = vehicle.bearing;
    const on = tracker.project(raw, { dir: vehicle.direction, prefer: same?.shape, heading, near: same?.along });
    if (!on) return null;
    const onSame = same && same.shape === on.shape && same.along !== undefined;
    let target = on.along;
    if (onSame) {
      const delta = on.along - same.along!;
      if (delta < HOLD_M && delta > -BACKTRACK_M) target = same.along!;
    }
    const shown = onSame ? this.alongNow(same, now) : undefined;
    const glide = shown !== undefined && target >= shown && target - shown < MAX_GLIDE_M && !this.reducedMotion;
    return {
      vehicle,
      fromLon: vehicle.lon,
      fromLat: vehicle.lat,
      start: now,
      tracker,
      shape: on.shape,
      fromAlong: glide ? shown : target,
      along: target,
      anchor,
      heading,
    };
  }

  private alongNow(track: Track, now: number) {
    const t = Math.min(1, (now - track.start) / this.pace.glideMs);
    return track.fromAlong! + (track.along! - track.fromAlong!) * t;
  }

  private bearing(track: Track, now: number) {
    return track.tracker && track.shape ? track.tracker.bearingAt(track.shape, this.alongNow(track, now)) : track.vehicle.bearing;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private position(track: Track, now: number): [number, number] {
    if (track.tracker && track.shape) return track.tracker.pointAt(track.shape, this.alongNow(track, now));
    const t = Math.min(1, (now - track.start) / this.pace.glideMs);
    const { path, share } = track;
    if (path && share) {
      let i = 1;
      while (i < share.length - 1 && share[i] < t) i++;
      const part = (t - share[i - 1]) / (share[i] - share[i - 1] || 1);
      return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * part, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * part];
    }
    return [
      track.fromLon + (track.vehicle.lon - track.fromLon) * t,
      track.fromLat + (track.vehicle.lat - track.fromLat) * t,
    ];
  }

  private draw(now: number) {
    if (this.map.isZooming() || this.paused()) return;
    this.lastFrame = now;
    const features: GeoJSON.Feature[] = [];
    for (const track of this.tracks.values()) {
      const { ref, line, mode, direction } = track.vehicle;
      const bearing = this.bearing(track, now);
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: this.position(track, now) },
        
        properties: { ref, line, mode, bearing, dir: direction ?? -1, tag: tagId(mode, line) },
      });
    }
    setSource(this.map, 'vehicles', { type: 'FeatureCollection', features });
  }

  private frame = (now: number) => {
    if (now - this.lastFrame >= FRAME_MS) this.draw(now);
    let moving = false;
    for (const track of this.tracks.values()) {
      if (now - track.start < this.pace.glideMs) {
        moving = true;
        break;
      }
    }
    if (moving) {
      this.raf = requestAnimationFrame(this.frame);
    } else {
      this.draw(now);
      this.raf = 0;
    }
  };
}
