import {
  AxisTelemetryStats,
  BodyProportions,
  JellyConfigPatch,
  JellyPhysicsConfig,
  LivePhysicsSample,
  LoadedMMDModel,
  PhysicsAnalysisFinding,
  PhysicsAnalysisResult,
  PhysicsFindingSeverity,
  PhysicsTelemetryReport,
  PhysicsTestAxis,
} from '../types';

export const ALL_TEST_AXES: PhysicsTestAxis[] = ['x', 'y', 'spin_x', 'spin_y', 'xy', 'tap'];

export const AXIS_DISPLAY_LABELS: Record<PhysicsTestAxis, string> = {
  x: 'X Slide',
  y: 'Y Lift',
  spin_x: '360° X',
  spin_y: '360° Y',
  xy: 'XY Dual',
  tap: 'Tap',
};

interface InternalAxisBucket {
  stats: AxisTelemetryStats;
  chestClampCount: number;
  assClampCount: number;
  chestSignFlips: number;
  assSignFlips: number;
  prevChestSign: number;
  prevAssSign: number;
  rangeMin: number;
  rangeMax: number;
  rangeMinY: number;
  rangeMaxY: number;
}

export interface LiveReactiveWarning {
  code: string;
  axis: PhysicsTestAxis;
  severity: PhysicsFindingSeverity;
  title: string;
  message: string;
}

export function createEmptyLiveSample(): LivePhysicsSample {
  return {
    chestDispMmL: 0,
    chestDispMmR: 0,
    chestAngleDegL: 0,
    chestAngleDegR: 0,
    chestVel: 0,
    chestStretchRatio: 0,
    chestClampHit: false,
    cleavageClipRatio: 0,
    assDispMmL: 0,
    assDispMmR: 0,
    assAngleDegL: 0,
    assAngleDegR: 0,
    assVel: 0,
    assStretchRatio: 0,
    assClampHit: false,
    thighDispMm: 0,
    bellyDispMm: 0,
    hairAngleDeg: 0,
    skirtAngleDeg: 0,
    hasChestBones: false,
    hasHipBones: false,
    chestNodeCount: 0,
    hipNodeCount: 0,
    hairNodeCount: 0,
    skirtNodeCount: 0,
    chestSizeRatio: 1,
    hipSizeRatio: 1,
    chestAngleGuard: 1,
    hipAngleGuard: 1,
    chestVertexGuard: 1,
    hipVertexGuard: 1,
    chestSignX: 0,
    chestSignY: 0,
    assSignY: 0,
    modelInverted: false,
    rootPitchDeg: 0,
    rootYawDeg: 0,
  };
}

function createEmptyBucket(axis: PhysicsTestAxis): InternalAxisBucket {
  return {
    stats: {
      axis,
      samples: 0,
      activeSec: 0,
      coveragePct: 0,
      peakChestDispMm: 0,
      peakChestAngleDeg: 0,
      peakChestStretchRatio: 0,
      peakChestVel: 0,
      chestClampSatPct: 0,
      peakCleavageClipRatio: 0,
      peakChestAsymmetryDeg: 0,
      chestJitterHz: 0,
      peakAssDispMm: 0,
      peakAssAngleDeg: 0,
      peakAssStretchRatio: 0,
      assClampSatPct: 0,
      assJitterHz: 0,
      peakThighDispMm: 0,
      peakBellyDispMm: 0,
      peakHairAngleDeg: 0,
      peakSkirtAngleDeg: 0,
      invertedSamples: 0,
      peakInvertedChestAngleDeg: 0,
      peakInvertedChestDispMm: 0,
      peakInputSpeed: 0,
    },
    chestClampCount: 0,
    assClampCount: 0,
    chestSignFlips: 0,
    assSignFlips: 0,
    prevChestSign: 0,
    prevAssSign: 0,
    rangeMin: 0,
    rangeMax: 0,
    rangeMinY: 0,
    rangeMaxY: 0,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export class PhysicsTelemetryRecorder {
  private buckets: Record<PhysicsTestAxis, InternalAxisBucket>;
  private startedAtMs = 0;
  private totalSamples = 0;
  private fpsSum = 0;
  private fpsCount = 0;
  private minFps = 60;
  private lastWarnAt = new Map<string, number>();
  private lastSampleSnapshot: LivePhysicsSample = createEmptyLiveSample();
  private lastTapWindowUntilMs = 0;

  constructor() {
    this.buckets = {
      x: createEmptyBucket('x'),
      y: createEmptyBucket('y'),
      spin_x: createEmptyBucket('spin_x'),
      spin_y: createEmptyBucket('spin_y'),
      xy: createEmptyBucket('xy'),
      tap: createEmptyBucket('tap'),
    };
  }

  reset() {
    for (const axis of ALL_TEST_AXES) {
      this.buckets[axis] = createEmptyBucket(axis);
    }
    this.startedAtMs = 0;
    this.totalSamples = 0;
    this.fpsSum = 0;
    this.fpsCount = 0;
    this.minFps = 60;
    this.lastWarnAt.clear();
    this.lastTapWindowUntilMs = 0;
  }

  markTapImpulse(nowMs: number) {
    this.lastTapWindowUntilMs = nowMs + 900;
  }

  isInTapWindow(nowMs: number): boolean {
    return nowMs <= this.lastTapWindowUntilMs;
  }

  recordFps(fps: number) {
    if (fps <= 0 || !Number.isFinite(fps)) return;
    this.fpsSum += fps;
    this.fpsCount++;
    if (fps < this.minFps) this.minFps = fps;
  }

  getTotalSamples(): number {
    return this.totalSamples;
  }

  getOverallCoveragePct(): number {
    // Primary 5 motion axes carry 90% weight, tap carries 10%
    const sum =
      this.buckets.x.stats.coveragePct * 0.2 +
      this.buckets.y.stats.coveragePct * 0.2 +
      this.buckets.spin_x.stats.coveragePct * 0.2 +
      this.buckets.spin_y.stats.coveragePct * 0.2 +
      this.buckets.xy.stats.coveragePct * 0.12 +
      this.buckets.tap.stats.coveragePct * 0.08;
    return Math.min(100, Math.round(sum));
  }

  getAxisCoverageSummary(): Record<PhysicsTestAxis, { coveragePct: number; samples: number; peakStretch: number; peakAngleDeg: number; warning: boolean }> {
    const out = {} as Record<
      PhysicsTestAxis,
      { coveragePct: number; samples: number; peakStretch: number; peakAngleDeg: number; warning: boolean }
    >;
    for (const axis of ALL_TEST_AXES) {
      const s = this.buckets[axis].stats;
      const warn =
        s.peakChestStretchRatio >= 0.42 ||
        s.peakAssStretchRatio >= 0.44 ||
        s.peakChestAngleDeg >= 36 ||
        s.chestClampSatPct >= 28 ||
        s.peakCleavageClipRatio >= 0.65 ||
        s.chestJitterHz >= 9.5;
      out[axis] = {
        coveragePct: Math.round(s.coveragePct),
        samples: s.samples,
        peakStretch: round2(Math.max(s.peakChestStretchRatio, s.peakAssStretchRatio)),
        peakAngleDeg: round1(Math.max(s.peakChestAngleDeg, s.peakAssAngleDeg)),
        warning: warn,
      };
    }
    return out;
  }

  pushSample(
    axis: PhysicsTestAxis,
    sample: LivePhysicsSample,
    dt: number,
    inputNormX: number,
    inputNormY: number,
    inputSpeed: number,
    nowMs: number,
    emitLiveWarnings: boolean
  ): LiveReactiveWarning | null {
    if (this.startedAtMs === 0) this.startedAtMs = nowMs;
    const b = this.buckets[axis];
    const s = b.stats;
    const clampedDt = Math.min(Math.max(dt, 0.004), 0.05);

    this.totalSamples++;
    s.samples++;
    s.activeSec += clampedDt;
    if (inputSpeed > s.peakInputSpeed) s.peakInputSpeed = inputSpeed;

    // Copy latest metadata snapshot
    Object.assign(this.lastSampleSnapshot, sample);

    // Track excursion range for real axis coverage estimation
    if (axis === 'tap') {
      s.coveragePct = Math.min(100, (s.activeSec / 1.4) * 100);
    } else if (axis === 'xy') {
      if (inputNormX < b.rangeMin) b.rangeMin = inputNormX;
      if (inputNormX > b.rangeMax) b.rangeMax = inputNormX;
      if (inputNormY < b.rangeMinY) b.rangeMinY = inputNormY;
      if (inputNormY > b.rangeMaxY) b.rangeMaxY = inputNormY;
      const spanX = Math.min(1, (b.rangeMax - b.rangeMin) / 1.35);
      const spanY = Math.min(1, (b.rangeMaxY - b.rangeMinY) / 1.35);
      const timeFactor = Math.min(1, s.activeSec / 1.2);
      s.coveragePct = Math.min(100, Math.round((spanX * 0.4 + spanY * 0.4 + timeFactor * 0.2) * 100));
    } else {
      const val = axis === 'y' || axis === 'spin_y' ? inputNormY : inputNormX;
      if (val < b.rangeMin) b.rangeMin = val;
      if (val > b.rangeMax) b.rangeMax = val;
      const span = Math.min(1, (b.rangeMax - b.rangeMin) / 1.45);
      const timeFactor = Math.min(1, s.activeSec / 0.9);
      s.coveragePct = Math.min(100, Math.round((span * 0.65 + timeFactor * 0.35) * 100));
    }

    const chestDisp = Math.max(sample.chestDispMmL, sample.chestDispMmR);
    const chestAng = Math.max(sample.chestAngleDegL, sample.chestAngleDegR);
    const chestAsym = Math.abs(sample.chestAngleDegL - sample.chestAngleDegR);
    const assDisp = Math.max(sample.assDispMmL, sample.assDispMmR);
    const assAng = Math.max(sample.assAngleDegL, sample.assAngleDegR);

    if (chestDisp > s.peakChestDispMm) s.peakChestDispMm = chestDisp;
    if (chestAng > s.peakChestAngleDeg) s.peakChestAngleDeg = chestAng;
    if (sample.chestStretchRatio > s.peakChestStretchRatio) s.peakChestStretchRatio = sample.chestStretchRatio;
    if (sample.chestVel > s.peakChestVel) s.peakChestVel = sample.chestVel;
    if (sample.cleavageClipRatio > s.peakCleavageClipRatio) s.peakCleavageClipRatio = sample.cleavageClipRatio;
    if (chestAsym > s.peakChestAsymmetryDeg) s.peakChestAsymmetryDeg = chestAsym;

    if (assDisp > s.peakAssDispMm) s.peakAssDispMm = assDisp;
    if (assAng > s.peakAssAngleDeg) s.peakAssAngleDeg = assAng;
    if (sample.assStretchRatio > s.peakAssStretchRatio) s.peakAssStretchRatio = sample.assStretchRatio;

    if (sample.thighDispMm > s.peakThighDispMm) s.peakThighDispMm = sample.thighDispMm;
    if (sample.bellyDispMm > s.peakBellyDispMm) s.peakBellyDispMm = sample.bellyDispMm;
    if (sample.hairAngleDeg > s.peakHairAngleDeg) s.peakHairAngleDeg = sample.hairAngleDeg;
    if (sample.skirtAngleDeg > s.peakSkirtAngleDeg) s.peakSkirtAngleDeg = sample.skirtAngleDeg;

    if (sample.chestClampHit) b.chestClampCount++;
    if (sample.assClampHit) b.assClampCount++;
    s.chestClampSatPct = (b.chestClampCount / s.samples) * 100;
    s.assClampSatPct = (b.assClampCount / s.samples) * 100;

    // Track high-frequency velocity sign reversals (jitter detector)
    const cSign = axis === 'x' || axis === 'spin_x' ? sample.chestSignX : sample.chestSignY;
    if (cSign !== 0 && b.prevChestSign !== 0 && cSign !== b.prevChestSign && sample.chestVel > 0.25) {
      b.chestSignFlips++;
    }
    if (cSign !== 0) b.prevChestSign = cSign;

    if (sample.assSignY !== 0 && b.prevAssSign !== 0 && sample.assSignY !== b.prevAssSign && sample.assVel > 0.25) {
      b.assSignFlips++;
    }
    if (sample.assSignY !== 0) b.prevAssSign = sample.assSignY;

    if (s.activeSec > 0.25) {
      s.chestJitterHz = b.chestSignFlips / (2 * s.activeSec);
      s.assJitterHz = b.assSignFlips / (2 * s.activeSec);
    }

    if (sample.modelInverted) {
      s.invertedSamples++;
      if (chestAng > s.peakInvertedChestAngleDeg) s.peakInvertedChestAngleDeg = chestAng;
      if (chestDisp > s.peakInvertedChestDispMm) s.peakInvertedChestDispMm = chestDisp;
    }

    if (!emitLiveWarnings) return null;

    const canWarn = (key: string, cooldownMs = 6500) => {
      const prev = this.lastWarnAt.get(key) ?? 0;
      if (nowMs - prev < cooldownMs) return false;
      this.lastWarnAt.set(key, nowMs);
      return true;
    };

    const axLabel = AXIS_DISPLAY_LABELS[axis];
    if (sample.modelInverted && (chestAng >= 34 || sample.chestStretchRatio >= 0.44)) {
      if (canWarn(`inv_${axis}`)) {
        return {
          code: 'INVERSION_OVERSTRETCH',
          axis,
          severity: 'severe',
          title: `Amaran Terbalik (${axLabel})`,
          message: `Dada regang ${round1(chestAng)}° bila model terbalik — tekan Analyze di AI Lab untuk patch graviti.`,
        };
      }
    } else if (sample.chestStretchRatio >= 0.46 || chestAng >= 39) {
      if (canWarn(`tear_${axis}`)) {
        return {
          code: 'CHEST_TEAR_RISK',
          axis,
          severity: 'severe',
          title: `Regangan Tinggi (${axLabel})`,
          message: `Puncak boob cecah ${round1(chestDisp)}mm / ${round1(chestAng)}° — risiko kulit tertarik dikesan!`,
        };
      }
    } else if (sample.cleavageClipRatio >= 0.72) {
      if (canWarn(`clip_${axis}`)) {
        return {
          code: 'CLEAVAGE_CLIP',
          axis,
          severity: 'moderate',
          title: `Tindihan Tengah Dada (${axLabel})`,
          message: `Dada kiri & kanan rapat ${Math.round(sample.cleavageClipRatio * 100)}% ke sternum masa hayun sisi.`,
        };
      }
    } else if (s.samples > 24 && s.chestClampSatPct >= 34) {
      if (canWarn(`clamp_${axis}`, 8500)) {
        return {
          code: 'CLAMP_SATURATION',
          axis,
          severity: 'moderate',
          title: `Had Anti-Tear Penuh (${axLabel})`,
          message: `Limiter dada kena hentam ${Math.round(s.chestClampSatPct)}% masa gerak — lantunan nampak kaku/rata.`,
        };
      }
    } else if (s.activeSec > 0.7 && s.chestJitterHz >= 10.5) {
      if (canWarn(`jitter_${axis}`, 8500)) {
        return {
          code: 'HIGH_FREQ_JITTER',
          axis,
          severity: 'moderate',
          title: `Getaran Halus (${axLabel})`,
          message: `Spring dada bergetar ${round1(s.chestJitterHz)} Hz — damping terlalu rendah untuk kelajuan ini.`,
        };
      }
    }

    return null;
  }

  buildReport(
    model: LoadedMMDModel,
    proportions: BodyProportions,
    config: JellyPhysicsConfig
  ): PhysicsTelemetryReport {
    const snap = this.lastSampleSnapshot;
    const testedAxes: PhysicsTestAxis[] = [];
    const axesOut = {} as Record<PhysicsTestAxis, AxisTelemetryStats>;
    const anomalies: PhysicsTelemetryReport['anomalies'] = [];

    for (const axis of ALL_TEST_AXES) {
      const s = this.buckets[axis].stats;
      const clean: AxisTelemetryStats = {
        axis,
        samples: s.samples,
        activeSec: round2(s.activeSec),
        coveragePct: Math.round(s.coveragePct),
        peakChestDispMm: round1(s.peakChestDispMm),
        peakChestAngleDeg: round1(s.peakChestAngleDeg),
        peakChestStretchRatio: round2(s.peakChestStretchRatio),
        peakChestVel: round2(s.peakChestVel),
        chestClampSatPct: round1(s.chestClampSatPct),
        peakCleavageClipRatio: round2(s.peakCleavageClipRatio),
        peakChestAsymmetryDeg: round1(s.peakChestAsymmetryDeg),
        chestJitterHz: round1(s.chestJitterHz),
        peakAssDispMm: round1(s.peakAssDispMm),
        peakAssAngleDeg: round1(s.peakAssAngleDeg),
        peakAssStretchRatio: round2(s.peakAssStretchRatio),
        assClampSatPct: round1(s.assClampSatPct),
        assJitterHz: round1(s.assJitterHz),
        peakThighDispMm: round1(s.peakThighDispMm),
        peakBellyDispMm: round1(s.peakBellyDispMm),
        peakHairAngleDeg: round1(s.peakHairAngleDeg),
        peakSkirtAngleDeg: round1(s.peakSkirtAngleDeg),
        invertedSamples: s.invertedSamples,
        peakInvertedChestAngleDeg: round1(s.peakInvertedChestAngleDeg),
        peakInvertedChestDispMm: round1(s.peakInvertedChestDispMm),
        peakInputSpeed: round2(s.peakInputSpeed),
      };
      axesOut[axis] = clean;
      if (s.samples >= 3) testedAxes.push(axis);

      if (s.samples >= 4) {
        if (clean.peakInvertedChestAngleDeg >= 32 || (clean.invertedSamples > 4 && clean.peakInvertedChestDispMm >= 22)) {
          anomalies.push({
            axis,
            code: 'INVERSION_OVERSTRETCH',
            severity: clean.peakInvertedChestAngleDeg >= 40 ? 'severe' : 'moderate',
            label: `Upside-down chest droop/stretch on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `${clean.peakInvertedChestAngleDeg}° / ${clean.peakInvertedChestDispMm}mm`,
          });
        }
        if (clean.peakChestStretchRatio >= 0.40 || clean.peakChestAngleDeg >= 36) {
          anomalies.push({
            axis,
            code: 'CHEST_OVERSTRETCH',
            severity: clean.peakChestStretchRatio >= 0.48 || clean.peakChestAngleDeg >= 44 ? 'severe' : 'moderate',
            label: `Chest over-stretch / skin pull on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `ratio ${clean.peakChestStretchRatio}, ${clean.peakChestDispMm}mm, ${clean.peakChestAngleDeg}°`,
          });
        }
        if (clean.peakAssStretchRatio >= 0.42 || clean.peakAssAngleDeg >= 34) {
          anomalies.push({
            axis,
            code: 'ASS_OVERSTRETCH',
            severity: clean.peakAssStretchRatio >= 0.50 || clean.peakAssAngleDeg >= 42 ? 'severe' : 'moderate',
            label: `Glute over-stretch on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `ratio ${clean.peakAssStretchRatio}, ${clean.peakAssDispMm}mm, ${clean.peakAssAngleDeg}°`,
          });
        }
        if (clean.peakCleavageClipRatio >= 0.65) {
          anomalies.push({
            axis,
            code: 'CLEAVAGE_CLIPPING',
            severity: clean.peakCleavageClipRatio >= 0.85 ? 'severe' : 'moderate',
            label: `Inner sternum cleavage clipping risk on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `${Math.round(clean.peakCleavageClipRatio * 100)}% gap consumed`,
          });
        }
        if (clean.chestClampSatPct >= 26) {
          anomalies.push({
            axis,
            code: 'CHEST_CLAMP_SATURATION',
            severity: clean.chestClampSatPct >= 48 ? 'severe' : 'moderate',
            label: `Chest anti-tear clamp pegged (flat bounce) on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `${clean.chestClampSatPct}% frames clamped`,
          });
        }
        if (clean.assClampSatPct >= 28) {
          anomalies.push({
            axis,
            code: 'ASS_CLAMP_SATURATION',
            severity: 'mild',
            label: `Ass anti-tear clamp pegged on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `${clean.assClampSatPct}% frames clamped`,
          });
        }
        if (clean.chestJitterHz >= 9.0) {
          anomalies.push({
            axis,
            code: 'CHEST_JITTER',
            severity: clean.chestJitterHz >= 13.0 ? 'severe' : 'moderate',
            label: `High-frequency chest micro-jitter on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `${clean.chestJitterHz} Hz reversals`,
          });
        }
        if (clean.peakChestAsymmetryDeg >= 16 && (axis === 'y' || axis === 'spin_y')) {
          anomalies.push({
            axis,
            code: 'VERTICAL_ASYMMETRY',
            severity: 'mild',
            label: `Unexpected L/R chest asymmetry on symmetric ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `Δ${clean.peakChestAsymmetryDeg}°`,
          });
        }
        if (clean.peakChestDispMm < 2.2 && clean.peakChestAngleDeg < 2.5 && clean.activeSec >= 0.5 && config.parts.boobs) {
          anomalies.push({
            axis,
            code: 'CHEST_UNDER_RESPONSIVE',
            severity: 'mild',
            label: `Chest feels stiff / barely moving on ${AXIS_DISPLAY_LABELS[axis]}`,
            value: `${clean.peakChestDispMm}mm / ${clean.peakChestAngleDeg}°`,
          });
        }
      }
    }

    const hScale = Math.max(0.25, model.modelHeight / 1.66);
    const sessionDurationSec =
      this.startedAtMs > 0 ? round1((performance.now() - this.startedAtMs) / 1000) : 0;

    return {
      capturedAt: new Date().toISOString(),
      sessionDurationSec,
      totalSamples: this.totalSamples,
      avgFps: this.fpsCount > 0 ? Math.round(this.fpsSum / this.fpsCount) : 60,
      minFps: this.fpsCount > 0 ? Math.round(this.minFps) : 60,
      model: {
        name: model.name,
        source: model.source,
        heightM: round2(model.modelHeight),
        hasChestBones: snap.hasChestBones,
        hasHipBones: snap.hasHipBones,
        chestNodeCount: snap.chestNodeCount,
        hipNodeCount: snap.hipNodeCount,
        hairNodeCount: snap.hairNodeCount,
        skirtNodeCount: snap.skirtNodeCount,
        chestSizeRatio: round2(snap.chestSizeRatio),
        hipSizeRatio: round2(snap.hipSizeRatio),
        chestAngleGuard: round2(snap.chestAngleGuard),
        hipAngleGuard: round2(snap.hipAngleGuard),
        chestVertexGuard: round2(snap.chestVertexGuard),
        hipVertexGuard: round2(snap.hipVertexGuard),
        proportions: { ...proportions },
        anatomy: {
          chestHalfX: round2(model.anatomy.chestHalfX),
          chestRadius: round2(model.anatomy.chestRadius ?? 0.088 * hScale),
          hipHalfX: round2(model.anatomy.hipHalfX),
          hipRadius: round2(model.anatomy.hipRadius ?? 0.105 * hScale),
        },
      },
      config: { ...config, parts: { ...config.parts } },
      testedAxes,
      overallCoveragePct: this.getOverallCoveragePct(),
      axes: axesOut,
      anomalies,
    };
  }
}

function clampField(v: number, min: number, max: number): number {
  return Number(Math.min(max, Math.max(min, v)).toFixed(2));
}

export function buildDeveloperPatchPrompt(
  report: PhysicsTelemetryReport,
  findings: PhysicsAnalysisFinding[],
  patch: JellyConfigPatch,
  userNote?: string
): string {
  const m = report.model;
  const c = report.config;
  const lines: string[] = [];
  lines.push('=== MMD JIGGLE AI PATCH REQUEST ===');
  lines.push(`Model: ${m.name} (${m.source.toUpperCase()}, height ${m.heightM}m)`);
  lines.push(
    `Rig: chestBones=${m.hasChestBones ? m.chestNodeCount : '0 (vertex-only)'} · hipBones=${
      m.hasHipBones ? m.hipNodeCount : '0 (vertex-only)'
    } · hairBones=${m.hairNodeCount} · skirtBones=${m.skirtNodeCount}`
  );
  lines.push(
    `Proportions: boobSize=${m.proportions.boobSize.toFixed(2)} · boobSpacing=${(
      m.proportions.boobSpacing ?? 1
    ).toFixed(2)} · assSize=${m.proportions.assSize.toFixed(2)} · thighSize=${m.proportions.thighSize.toFixed(2)}`
  );
  lines.push(
    `Auto-Guards: chestSizeRatio=${m.chestSizeRatio} (ang=${m.chestAngleGuard}, vtx=${m.chestVertexGuard}) · hipSizeRatio=${m.hipSizeRatio} (ang=${m.hipAngleGuard}, vtx=${m.hipVertexGuard})`
  );
  lines.push(
    `Engine Mode: ${c.engineMode} · FPS: avg ${report.avgFps} / min ${report.minFps} · Tested: ${
      report.testedAxes.map((a) => AXIS_DISPLAY_LABELS[a]).join(', ') || 'None'
    } (${report.overallCoveragePct}% coverage, ${report.totalSamples} samples)`
  );
  if (userNote && userNote.trim()) {
    lines.push(`User Observation: "${userNote.trim()}"`);
  }
  lines.push('');
  lines.push('Current Physics Config:');
  lines.push(
    `  chest: freq=${c.chestFrequency} damp=${c.chestDamping} amp=${c.chestAmplitude} soft=${c.chestSoftness ?? 1.25}`
  );
  lines.push(
    `  hip:   freq=${c.hipFrequency} damp=${c.hipDamping} amp=${c.hipAmplitude} soft=${c.hipSoftness ?? 1.2} lift=${c.assUpwardLift ?? 1.0}`
  );
  lines.push(
    `  other: thigh=${c.thighAmplitude ?? 1.15} grav=${c.gravity} sway=${c.hairSkirtSway} whip=${c.centrifugalWhip}`
  );
  lines.push('');
  lines.push('Measured Per-Axis Peaks:');
  for (const ax of report.testedAxes) {
    const s = report.axes[ax];
    const invNote =
      s.invertedSamples > 0
        ? ` | invChest=${s.peakInvertedChestAngleDeg}°/${s.peakInvertedChestDispMm}mm`
        : '';
    lines.push(
      `  [${AXIS_DISPLAY_LABELS[ax]}] chest=${s.peakChestDispMm}mm/${s.peakChestAngleDeg}° (stretch=${s.peakChestStretchRatio}, clamp=${s.chestClampSatPct}%, clip=${Math.round(
        s.peakCleavageClipRatio * 100
      )}%, jitter=${s.chestJitterHz}Hz) | ass=${s.peakAssDispMm}mm/${s.peakAssAngleDeg}° (stretch=${s.peakAssStretchRatio}, clamp=${s.assClampSatPct}%)${invNote}`
    );
  }
  lines.push('');
  lines.push('Detected Issues & Requested Code Fixes:');
  findings.forEach((f, idx) => {
    lines.push(`${idx + 1}. [${f.severity.toUpperCase()}][${f.axis} · ${f.part}] ${f.symptom}`);
    lines.push(`   Root cause: ${f.rootCause}`);
    lines.push(`   Target fix: ${f.mathFix}`);
  });
  const patchEntries = Object.entries(patch);
  if (patchEntries.length > 0) {
    lines.push('');
    lines.push('Recommended Parameter Delta (live-tested candidate):');
    for (const [k, v] of patchEntries) {
      const prev = (c as unknown as Record<string, unknown>)[k];
      lines.push(`  - ${k}: ${typeof prev === 'number' ? prev.toFixed(2) : prev} -> ${Number(v).toFixed(2)}`);
    }
  }
  lines.push('');
  lines.push(
    'Instruction: Please inspect JellyJiggleEngine.ts and ShaderLibrary.ts and apply clean source-code improvements addressing the issues above while keeping normal-sized models bouncy and natural.'
  );
  lines.push('=== END PATCH REQUEST ===');
  return lines.join('\n');
}

export function runLocalPhysicsAudit(
  report: PhysicsTelemetryReport,
  userNote?: string
): PhysicsAnalysisResult {
  const c = report.config;
  const m = report.model;
  const findings: PhysicsAnalysisFinding[] = [];
  const patch: JellyConfigPatch = {};
  let score = 100;

  const isLargeBoob = m.proportions.boobSize > 1.28 || m.chestSizeRatio > 1.18;
  const isLargeAss = m.proportions.assSize > 1.28 || m.hipSizeRatio > 1.18;

  const hasCode = (code: string) => report.anomalies.filter((a) => a.code === code);

  const invIssues = hasCode('INVERSION_OVERSTRETCH');
  if (invIssues.length > 0) {
    score -= invIssues.some((a) => a.severity === 'severe') ? 24 : 14;
    findings.push({
      axis: invIssues.map((a) => AXIS_DISPLAY_LABELS[a.axis]).join(', '),
      part: 'Boobs',
      severity: invIssues.some((a) => a.severity === 'severe') ? 'severe' : 'moderate',
      symptom: `Regangan melampau bila model terbalik (${invIssues[0].value})`,
      rootCause: 'Tarikan graviti tempatan penuh + tork pitch 360°Y menarik puncak tulang/mesh dada melebihi lengkung kulit semula jadi.',
      mathFix: 'Tambah cosine inversion guard pada gravity droop & soft-tanh cap pitch apabila dot(upWorld, torsoUp) < 0 dalam JellyJiggleEngine.ts.',
    });
    patch.gravity = clampField(c.gravity * 0.78, 0.2, 1.4);
    patch.chestDamping = clampField(Math.max(c.chestDamping, 0.11) + 0.04, 0.04, 0.45);
  }

  const chestStretch = hasCode('CHEST_OVERSTRETCH');
  if (chestStretch.length > 0) {
    const sev: PhysicsFindingSeverity = chestStretch.some((a) => a.severity === 'severe') ? 'severe' : 'moderate';
    score -= sev === 'severe' ? 25 : 14;
    findings.push({
      axis: chestStretch.map((a) => AXIS_DISPLAY_LABELS[a.axis]).join(', '),
      part: 'Boobs',
      severity: sev,
      symptom: `Dada terlebih regang / risiko skin tear (${chestStretch[0].value})`,
      rootCause: isLargeBoob
        ? `Lever-arm model besar (boobSize=${m.proportions.boobSize.toFixed(2)}, ratio=${m.chestSizeRatio}) menggandakan anjakan hujung permukaan dada.`
        : 'chestAmplitude / chestSoftness terlalu agresif terhadap pecutan mendadak pada paksi ujian.',
      mathFix: 'Ketatkan chestAngleGuard & cubic hardening (1 + k*d²) pada hujung regangan + kurangkan chestAmplitude sedikit.',
    });
    patch.chestAmplitude = clampField(c.chestAmplitude * (sev === 'severe' ? 0.76 : 0.86), 0.35, 2.0);
    patch.chestDamping = clampField((patch.chestDamping ?? c.chestDamping) + 0.04, 0.05, 0.48);
  }

  const assStretch = hasCode('ASS_OVERSTRETCH');
  if (assStretch.length > 0) {
    const sev: PhysicsFindingSeverity = assStretch.some((a) => a.severity === 'severe') ? 'severe' : 'moderate';
    score -= sev === 'severe' ? 20 : 11;
    findings.push({
      axis: assStretch.map((a) => AXIS_DISPLAY_LABELS[a.axis]).join(', '),
      part: 'Ass',
      severity: sev,
      symptom: `Pinggul terlebih regang (${assStretch[0].value})`,
      rootCause: isLargeAss
        ? `Saiz pinggul besar (assSize=${m.proportions.assSize.toFixed(2)}, ratio=${m.hipSizeRatio}) menolak vertex luar terlalu jauh.`
        : 'hipAmplitude dan assUpwardLift bergabung melebihi had regangan kulit selesa.',
      mathFix: 'Ketatkan hipVertexGuard & soft-clip uAssUpWave dalam JellyJiggleEngine.ts / ShaderLibrary.ts.',
    });
    patch.hipAmplitude = clampField(c.hipAmplitude * 0.82, 0.4, 2.2);
    patch.hipDamping = clampField(c.hipDamping + 0.04, 0.06, 0.50);
  }

  const clipIssues = hasCode('CLEAVAGE_CLIPPING');
  if (clipIssues.length > 0) {
    const sev: PhysicsFindingSeverity = clipIssues.some((a) => a.severity === 'severe') ? 'severe' : 'moderate';
    score -= sev === 'severe' ? 18 : 10;
    findings.push({
      axis: clipIssues.map((a) => AXIS_DISPLAY_LABELS[a.axis]).join(', '),
      part: 'Boobs',
      severity: sev,
      symptom: `Dada kiri & kanan hampir bertindih di tengah (${clipIssues[0].value})`,
      rootCause: 'Anjakan sisi ke dalam (medial X) tidak disekat secara asimetri berbanding anjakan keluar (lateral X).',
      mathFix: 'Tambah asymmetric inward medial X clamp berkadaran dengan boobSpacing & chestHalfX supaya dada melantun lembut bila bertemu sternum.',
    });
    patch.centrifugalWhip = clampField(c.centrifugalWhip * 0.82, 0.25, 1.8);
  }

  const clampIssues = hasCode('CHEST_CLAMP_SATURATION');
  if (clampIssues.length > 0) {
    score -= 12;
    findings.push({
      axis: clampIssues.map((a) => AXIS_DISPLAY_LABELS[a.axis]).join(', '),
      part: 'Boobs',
      severity: clampIssues.some((a) => a.severity === 'severe') ? 'severe' : 'moderate',
      symptom: `Limiter anti-tear asyik penuh (${clampIssues[0].value})`,
      rootCause: 'Hard clamp disp.clampLength(0, maxChestDisp) terlalu kerap dicapai, menyebabkan lantunan kelihatan tersekat/rata di puncak.',
      mathFix: 'Ganti hard clamp kepada lengkung soft-knee tanh(len / maxDisp) * maxDisp dan kurangkan chestAmplitude supaya kekal anjal.',
    });
    patch.chestAmplitude = clampField((patch.chestAmplitude ?? c.chestAmplitude) * 0.85, 0.4, 2.0);
  }

  const jitterIssues = hasCode('CHEST_JITTER');
  if (jitterIssues.length > 0) {
    score -= 14;
    findings.push({
      axis: jitterIssues.map((a) => AXIS_DISPLAY_LABELS[a.axis]).join(', '),
      part: 'Boobs',
      severity: jitterIssues.some((a) => a.severity === 'severe') ? 'severe' : 'moderate',
      symptom: `Getaran halus / micro-jitter dikesan (${jitterIssues[0].value})`,
      rootCause: `chestDamping rendah (${c.chestDamping.toFixed(2)}) dengan kekerapan spring tinggi (${c.chestFrequency.toFixed(2)} Hz) mencetuskan osilasi pantas.`,
      mathFix: 'Naikkan velocity-proportional damping semasa halaju kecil & tingkatkan chestDamping.',
    });
    patch.chestDamping = clampField((patch.chestDamping ?? c.chestDamping) + 0.06, 0.08, 0.48);
    patch.chestFrequency = clampField(c.chestFrequency * 0.9, 0.9, 3.2);
  }

  const stiffIssues = hasCode('CHEST_UNDER_RESPONSIVE');
  if (stiffIssues.length > 0 && chestStretch.length === 0) {
    score -= 6;
    findings.push({
      axis: stiffIssues.map((a) => AXIS_DISPLAY_LABELS[a.axis]).join(', '),
      part: 'Boobs',
      severity: 'mild',
      symptom: `Reaksi dada terlalu perlahan / kaku (${stiffIssues[0].value})`,
      rootCause: 'chestAmplitude rendah atau damping tinggi menyekat lantunan awal pada paksi tersebut.',
      mathFix: 'Naikkan sedikit chestAmplitude dan longgarkan chestDamping untuk gerak lebih hidup.',
    });
    patch.chestAmplitude = clampField(c.chestAmplitude * 1.18, 0.5, 2.2);
    patch.chestDamping = clampField(c.chestDamping * 0.86, 0.05, 0.45);
  }

  if (findings.length === 0) {
    findings.push({
      axis: report.testedAxes.map((a) => AXIS_DISPLAY_LABELS[a]).join(', ') || 'Global',
      part: 'Full Body',
      severity: 'optimal',
      symptom: `Fizik stabil pada semua ${report.testedAxes.length} paksi yang diuji (avg ${report.avgFps} FPS)`,
      rootCause: 'Regangan, sudut puncak, had anti-tear, dan kestabilan getaran semua berada dalam julat sihat.',
      mathFix:
        report.overallCoveragePct < 60
          ? 'Cuba uji baki paksi lain (terutamanya Y & 360°Y flip) untuk pemeriksaan 360° penuh.'
          : 'Tiada patch mendesak diperlukan; boleh simpan tetapan ini melalui butang Apply.',
    });
  }

  const clampedScore = Math.max(15, Math.min(100, Math.round(score)));
  const overallGrade: PhysicsAnalysisResult['overallGrade'] =
    findings.some((f) => f.severity === 'severe')
      ? 'severe'
      : findings.some((f) => f.severity === 'moderate')
      ? 'needs_tuning'
      : findings.some((f) => f.severity === 'mild')
      ? 'mild'
      : 'optimal';

  const issueCount = findings.filter((f) => f.severity !== 'optimal').length;
  const developerPatchPrompt = buildDeveloperPatchPrompt(report, findings, patch, userNote);

  const cutePopupTitle =
    issueCount === 0
      ? 'Analisis Selesai — Cun!'
      : overallGrade === 'severe'
      ? `Siap! Jumpa ${issueCount} Isu Penting`
      : `Analisis Selesai (${issueCount} Cadangan)`;

  const cutePopupMessage =
    issueCount === 0
      ? `Semua paksi diuji nampak stabil (skor ${clampedScore}/100). Laporan sedia untuk disalin jika perlu!`
      : `Saya dah siapkan patch kod & live auto-tune untuk ${m.name}. Sila copy keseluruhan patch di AI Lab!`;

  const summary =
    issueCount === 0
      ? `Berdasarkan ${report.totalSamples} sampel (${report.testedAxes.map((a) => AXIS_DISPLAY_LABELS[a]).join(', ')}), tindak balas jiggle ${m.name} stabil dengan skor ${clampedScore}/100 pada purata ${report.avgFps} FPS.`
      : `Analisis tempatan mengesan ${issueCount} perkara merentasi ${report.testedAxes.length} paksi (${report.totalSamples} sampel). ${findings[0].symptom} — kau boleh cuba Preview Live Tune dulu atau terus copy patch kod di bawah.`;

  return {
    id: `local_${Date.now()}`,
    createdAt: Date.now(),
    modelName: m.name,
    source: 'local',
    modelUsed: 'Offline Physics Audit',
    includedScreenshot: false,
    userNote: userNote?.trim() || undefined,
    cutePopupTitle,
    cutePopupMessage,
    overallGrade,
    healthScore: clampedScore,
    summary,
    findings,
    suggestedConfigPatch: patch,
    developerPatchPrompt,
    testedAxes: [...report.testedAxes],
  };
}

export async function requestGeminiPhysicsAnalysis(
  report: PhysicsTelemetryReport,
  userNote?: string,
  screenshotDataUrl?: string | null
): Promise<PhysicsAnalysisResult> {
  const res = await fetch('/api/physics-analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      telemetry: report,
      userNote: userNote?.trim() || '',
      screenshotDataUrl: screenshotDataUrl || null,
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg =
      (data && typeof data.error === 'string' && data.error) ||
      `Permintaan analisis AI gagal (HTTP ${res.status}).`;
    throw new Error(errMsg);
  }

  const findings: PhysicsAnalysisFinding[] = Array.isArray(data.findings) ? data.findings : [];
  const patch: JellyConfigPatch = data.suggestedConfigPatch || {};
  const promptBlock =
    typeof data.developerPatchPrompt === 'string' && data.developerPatchPrompt.trim().length > 20
      ? data.developerPatchPrompt.trim()
      : buildDeveloperPatchPrompt(report, findings, patch, userNote);

  return {
    id: `ai_${Date.now()}`,
    createdAt: Date.now(),
    modelName: report.model.name,
    source: 'gemini',
    modelUsed: String(data.modelUsed || 'gemini-4-hydrogen'),
    includedScreenshot: Boolean(data.includedScreenshot),
    userNote: userNote?.trim() || undefined,
    cutePopupTitle: String(data.cutePopupTitle || 'Analisis AI Selesai!'),
    cutePopupMessage: String(
      data.cutePopupMessage ||
        'Saya dah siapkan patch kod penuh untuk awak. Tekan Copy Patch di seksyen AI Lab!'
    ),
    overallGrade: data.overallGrade || 'mild',
    healthScore: Math.max(0, Math.min(100, Math.round(Number(data.healthScore) || 75))),
    summary: String(data.summary || ''),
    findings,
    suggestedConfigPatch: patch,
    developerPatchPrompt: promptBlock,
    testedAxes: [...report.testedAxes],
  };
}
