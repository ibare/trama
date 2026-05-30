/**
 * 엣지를 케이블처럼 매달리게 보여주는 Verlet integration + distance constraint
 * 시뮬레이션. patchbay-js의 코어 알고리즘을 그대로 TS로 옮기되, 렌더링·드래그·snap은
 * 우리 흐름을 그대로 두고 "점 배열"만 다룬다.
 *
 * 책임 경계
 * ---------
 * - 입력: 두 끝점(start/end). 호출자가 매 프레임 갱신한다.
 * - 출력: points 배열. 호출자가 polyline 등으로 그린다.
 * - 부수효과 없음. DOM/React/store 의존 없음.
 *
 * 끝점은 stepCable이 강제로 points[0]·points[N-1]에 대입하므로 노드 이동에
 * 즉시 따라붙는다. 중간 점들은 Verlet 적분 + 5회 반복 거리 제약 해소로 자연스러운
 * sag를 만든다.
 */

export interface CablePoint {
  x: number;
  y: number;
  oldX: number;
  oldY: number;
}

export interface CableConfig {
  /** 매 프레임 y에 더할 가속도(px). 0이면 sag 없음. */
  gravity: number;
  /** 거리 제약 완화 반복 횟수. 많을수록 강체에 가깝다. */
  iterations: number;
  /** 총 점 수(양 끝 포함). 많을수록 부드럽지만 비용 증가. */
  segments: number;
  /** 케이블 길이 배율. 1.0 = taut, 1.05 = 5% 처짐. */
  slack: number;
}

export const DEFAULT_CABLE_CONFIG: CableConfig = {
  gravity: 0.55,
  iterations: 5,
  segments: 24,
  slack: 0.64,
};

export interface Cable {
  config: CableConfig;
  points: CablePoint[];
  start: { x: number; y: number };
  end: { x: number; y: number };
}

export function createCable(
  start: { x: number; y: number },
  end: { x: number; y: number },
  config: CableConfig = DEFAULT_CABLE_CONFIG,
): Cable {
  const points: CablePoint[] = [];
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const totalLength = Math.hypot(dx, dy) * config.slack;
  const segmentLength = totalLength / (config.segments - 1);

  points.push({ x: start.x, y: start.y, oldX: start.x, oldY: start.y });
  // 작은 지터 — 첫 프레임부터 균등 직선이 아닌 곡선으로 풀리게.
  for (let i = 1; i < config.segments - 1; i++) {
    const t = i / (config.segments - 1);
    const x = start.x + dx * t + (Math.random() - 0.5) * segmentLength;
    const y = start.y + dy * t + (Math.random() - 0.5) * segmentLength;
    points.push({ x, y, oldX: x, oldY: y });
  }
  points.push({ x: end.x, y: end.y, oldX: end.x, oldY: end.y });

  return { config, points, start: { ...start }, end: { ...end } };
}

export function setCableEndpoints(
  cable: Cable,
  start: { x: number; y: number },
  end: { x: number; y: number },
): void {
  cable.start.x = start.x;
  cable.start.y = start.y;
  cable.end.x = end.x;
  cable.end.y = end.y;
}

export function stepCable(cable: Cable): void {
  const { points, config, start, end } = cable;
  const n = points.length;

  // 양 끝점은 소켓에 핀. 중간 점만 Verlet 적분으로 움직인다.
  points[0]!.x = start.x;
  points[0]!.y = start.y;
  points[n - 1]!.x = end.x;
  points[n - 1]!.y = end.y;

  for (let i = 1; i < n - 1; i++) {
    const p = points[i]!;
    const vx = p.x - p.oldX;
    const vy = p.y - p.oldY + config.gravity;
    p.oldX = p.x;
    p.oldY = p.y;
    p.x += vx;
    p.y += vy;
  }

  // 거리 제약 완화. 양 끝은 핀이므로 i>0 가드, p2는 i<n-2일 때만 이동.
  const segmentLength = (Math.hypot(end.x - start.x, end.y - start.y) * config.slack) / (n - 1);
  const lastPinned = n - 2;
  for (let it = 0; it < config.iterations; it++) {
    for (let i = 0; i < n - 1; i++) {
      const p1 = points[i]!;
      const p2 = points[i + 1]!;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const d = Math.hypot(dx, dy);
      if (d === 0) continue;
      const diff = (segmentLength - d) / d;
      const ox = dx * 0.5 * diff;
      const oy = dy * 0.5 * diff;
      if (i > 0) {
        p1.x -= ox;
        p1.y -= oy;
      }
      if (i < lastPinned) {
        p2.x += ox;
        p2.y += oy;
      }
    }
  }
}

/** polyline points 속성용 문자열. */
export function cableToPoints(cable: Cable): string {
  let s = '';
  for (let i = 0; i < cable.points.length; i++) {
    const p = cable.points[i]!;
    if (i > 0) s += ' ';
    s += `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  }
  return s;
}

/** 화살촉 위치·방향 — 마지막 점과 직전 점으로 계산. */
export function cableEndTangent(cable: Cable): {
  tip: { x: number; y: number };
  tangent: { x: number; y: number };
} {
  const n = cable.points.length;
  const tip = cable.points[n - 1]!;
  const prev = cable.points[n - 2] ?? cable.points[0]!;
  const dx = tip.x - prev.x;
  const dy = tip.y - prev.y;
  const len = Math.hypot(dx, dy) || 1;
  return { tip: { x: tip.x, y: tip.y }, tangent: { x: dx / len, y: dy / len } };
}

/** 중간 affordance(엣지에 함수 끼우기 핀) 위치 — 가장 처진 지점에 가까움. */
export function cableMidpoint(cable: Cable): { x: number; y: number } {
  const n = cable.points.length;
  const p = cable.points[Math.floor(n / 2)]!;
  return { x: p.x, y: p.y };
}

/**
 * 끝점에서 arc-length 기준 `inset` px 만큼 물러난 지점에서 케이블을 잘라낸 결과.
 *
 * 입력 화살표가 소켓(노드 위 레이어) 뒤에 가려지는 걸 피하려고, 물리는 실제 소켓에
 * 그대로 핀해 둔 채(안정) *렌더링만* 끝을 당긴다. tip·tangent 가 안정된 케이블에서
 * 순수 파생되므로 — 끝점을 tangent 로 되먹이던 자기진동(주기-2 한계 진동)이 없다.
 *
 * - `tip`: 잘린 끝점(화살표가 놓일 자리). 소켓에서 inset 만큼 케이블을 따라 물러난 점.
 * - `tangent`: tip → 소켓 방향 단위벡터(진입 방향).
 * - `points`: tip 에서 끝나는 polyline 좌표 문자열.
 */
export function cableTrimmedEnd(
  cable: Cable,
  inset: number,
): { tip: { x: number; y: number }; tangent: { x: number; y: number }; points: string } {
  const pts = cable.points;
  const n = pts.length;
  const end = pts[n - 1]!;
  if (inset <= 0 || n < 2) {
    return {
      tip: { x: end.x, y: end.y },
      tangent: cableEndTangent(cable).tangent,
      points: cableToPoints(cable),
    };
  }
  // 끝에서부터 segment 를 거꾸로 소비하며 inset arc-length 지점을 찾는다.
  let remaining = inset;
  let cut = n - 1; // tip 이 놓이는 segment 의 소켓쪽 인덱스 (pts[cut] ↔ pts[cut-1])
  let tipX = end.x;
  let tipY = end.y;
  for (let i = n - 1; i > 0; i--) {
    const a = pts[i]!;
    const b = pts[i - 1]!;
    const segLen = Math.hypot(a.x - b.x, a.y - b.y);
    if (segLen >= remaining) {
      const f = segLen === 0 ? 0 : remaining / segLen;
      tipX = a.x + (b.x - a.x) * f;
      tipY = a.y + (b.y - a.y) * f;
      cut = i;
      break;
    }
    remaining -= segLen;
    cut = i - 1;
  }
  let tx = end.x - tipX;
  let ty = end.y - tipY;
  const tl = Math.hypot(tx, ty) || 1;
  tx /= tl;
  ty /= tl;
  // tip 보다 start 쪽 점들(pts[0..cut-1]) + tip 으로 polyline 구성.
  let s = '';
  for (let i = 0; i < cut; i++) {
    const p = pts[i]!;
    s += `${p.x.toFixed(2)},${p.y.toFixed(2)} `;
  }
  s += `${tipX.toFixed(2)},${tipY.toFixed(2)}`;
  return { tip: { x: tipX, y: tipY }, tangent: { x: tx, y: ty }, points: s };
}

/** fraction ∈ [0,1] 위치의 케이블 점. 마커처럼 비대칭 위치에 부착할 때 사용. */
export function cablePointAt(cable: Cable, fraction: number): { x: number; y: number } {
  const n = cable.points.length;
  const clamped = Math.max(0, Math.min(1, fraction));
  const idx = Math.max(0, Math.min(n - 1, Math.round((n - 1) * clamped)));
  const p = cable.points[idx]!;
  return { x: p.x, y: p.y };
}
