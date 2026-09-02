import { documentToModel, type Model, type NodeId, type TramaDocument } from "@trama-chain/core";
import { getNodeLayout } from "./box.js";

/**
 * 그래프 자동 배치 — 문서에 없는 좌표를 채운다.
 *
 * `position` 은 스키마상 nullable 이지만 편집기 노드뷰는 좌표가 없는 노드를 그리지
 * 않고, 정적 뷰어는 전부 (0,0) 에 겹쳐 놓는다. 좌표를 사람이나 LLM 이 찍게 하는 대신
 * 구조에서 유도한다.
 *
 * 배치는 결정적이다 — 같은 문서를 두 번 넣으면 같은 좌표가 나온다. `nodes` 는
 * Record 라 키 순회 순서를 신뢰할 수 없으므로 `nodeOrder`/`edgeOrder` 만 순회하고,
 * 정렬의 동률은 항상 `nodeOrder` 인덱스로 끊는다.
 */

export interface AutoLayoutOptions {
  /** 레이어(열) 사이 간격. 기본 96. */
  columnGap?: number;
  /** 같은 레이어 안 노드 사이 간격. 기본 48. */
  rowGap?: number;
  /** 배치 영역의 좌상단 기준점. 기본 원점. */
  origin?: { x: number; y: number };
}

export interface Position {
  x: number;
  y: number;
}

const DEFAULT_COLUMN_GAP = 96;
const DEFAULT_ROW_GAP = 48;
/** 무게중심 정렬 패스 수. 늘려도 이득이 급격히 줄어 2 로 고정. */
const ORDERING_PASSES = 2;

/**
 * 노드 중심 좌표를 계산한다. `position` 이 중심 기준이므로 반환값도 중심이다.
 *
 * 흐름은 좌 → 우. lag=0 엣지만 레이어를 만들고 lag=1(되먹임) 은 제외한다 — 되먹임까지
 * 레이어에 넣으면 모든 순환 모델이 한 줄로 늘어진다. 다만 노드 *크기* 산정에는 lag=1
 * 도 포함해 센다. 들어오는 엣지 수가 좌측 핀 소켓 수를 정하고 그것이 높이를 늘리므로,
 * 여기서 빼면 높이를 과소평가해 겹친다.
 */
export function autoLayoutPositions(
  model: Model,
  options: AutoLayoutOptions = {},
): Map<NodeId, Position> {
  const columnGap = options.columnGap ?? DEFAULT_COLUMN_GAP;
  const rowGap = options.rowGap ?? DEFAULT_ROW_GAP;
  const origin = options.origin ?? { x: 0, y: 0 };

  const order = model.nodeOrder.filter((id) => model.nodes[id]);
  const out = new Map<NodeId, Position>();
  if (order.length === 0) return out;

  const indexOf = new Map<NodeId, number>();
  order.forEach((id, i) => indexOf.set(id, i));

  // ── 크기 — 들어오는 엣지 전량을 센다(lag 무관) ─────────────────────────
  const incoming = new Map<NodeId, number>();
  const connected = new Set<NodeId>();
  for (const eid of model.edgeOrder) {
    const e = model.edges[eid];
    if (!e || !indexOf.has(e.from) || !indexOf.has(e.to)) continue;
    incoming.set(e.to, (incoming.get(e.to) ?? 0) + 1);
    connected.add(e.from);
    connected.add(e.to);
  }

  const size = new Map<NodeId, { w: number; h: number }>();
  for (const id of order) {
    const node = model.nodes[id]!;
    // displayMode 는 모델이 이미 들고 있다 — 종류로 추론하지 않는다. 다만 이 필드가
    // 없는 종류(Expression) 가 있어 union 공통 필드가 아니므로 존재 검사로 읽는다.
    const layout = getNodeLayout(node, {
      incomingCount: incoming.get(id) ?? 0,
      displayMode: "displayMode" in node ? node.displayMode : undefined,
    });
    size.set(id, { w: layout.width, h: layout.height });
  }

  // ── 레이어 ──────────────────────────────────────────────────────────────
  const linked = order.filter((id) => connected.has(id));
  const isolated = order.filter((id) => !connected.has(id));
  const layers = buildLayers(linked, model);
  orderWithinLayers(layers, model, indexOf);
  // 엣지가 없는 노드는 흐름에 참여하지 않는다. 마지막 열에 따로 모은다.
  if (isolated.length > 0) layers.push(isolated);

  // ── 좌표 ────────────────────────────────────────────────────────────────
  const widthOf = layers.map((ids) =>
    ids.reduce((max, id) => Math.max(max, size.get(id)!.w), 0),
  );
  const heightOf = layers.map(
    (ids) =>
      ids.reduce((sum, id) => sum + size.get(id)!.h, 0) +
      Math.max(0, ids.length - 1) * rowGap,
  );
  const tallest = heightOf.reduce((max, h) => Math.max(max, h), 0);

  let left = origin.x;
  layers.forEach((ids, i) => {
    const columnWidth = widthOf[i]!;
    const cx = left + columnWidth / 2;
    // 열마다 세로 중앙 정렬 — 흐름이 한 줄로 읽힌다.
    let top = origin.y + (tallest - heightOf[i]!) / 2;
    for (const id of ids) {
      const { h } = size.get(id)!;
      out.set(id, { x: Math.round(cx), y: Math.round(top + h / 2) });
      top += h + rowGap;
    }
    left += columnWidth + columnGap;
  });

  return out;
}

/**
 * longest-path 레이어링. 사이클에 갇힌 노드(위상 정렬이 소진하지 못한 것) 는 마지막
 * 레이어 뒤로 몰아 둔다 — 사이클 문서에서도 끝나야 하고, 좌표가 비면 안 된다.
 */
function buildLayers(order: NodeId[], model: Model): NodeId[][] {
  const successors = new Map<NodeId, NodeId[]>();
  const indegree = new Map<NodeId, number>();
  const present = new Set(order);
  for (const id of order) {
    successors.set(id, []);
    indegree.set(id, 0);
  }
  for (const eid of model.edgeOrder) {
    const e = model.edges[eid];
    if (!e || e.lag !== 0) continue;
    if (!present.has(e.from) || !present.has(e.to) || e.from === e.to) continue;
    successors.get(e.from)!.push(e.to);
    indegree.set(e.to, indegree.get(e.to)! + 1);
  }

  const depth = new Map<NodeId, number>();
  for (const id of order) depth.set(id, 0);

  const queue = order.filter((id) => indegree.get(id) === 0);
  for (let head = 0; head < queue.length; head++) {
    const id = queue[head]!;
    for (const to of successors.get(id)!) {
      depth.set(to, Math.max(depth.get(to)!, depth.get(id)! + 1));
      const left = indegree.get(to)! - 1;
      indegree.set(to, left);
      if (left === 0) queue.push(to);
    }
  }

  const settled = depth;
  const deepest = order.reduce((max, id) => Math.max(max, settled.get(id)!), 0);
  for (const id of order) {
    if ((indegree.get(id) ?? 0) > 0) settled.set(id, deepest + 1);
  }

  const layers: NodeId[][] = [];
  for (const id of order) {
    const d = settled.get(id)!;
    while (layers.length <= d) layers.push([]);
    layers[d]!.push(id);
  }
  return layers.filter((ids) => ids.length > 0);
}

/**
 * 레이어 안의 세로 순서를 무게중심으로 정렬한다. 선행 노드들의 현재 행 위치 평균을
 * 기준으로 삼아 엣지 교차를 줄인다. 선행이 없으면 원래 자리를 지키고, 동률은
 * `nodeOrder` 인덱스로 끊는다 — 정렬 안정성에 기대지 않기 위함이다.
 */
function orderWithinLayers(
  layers: NodeId[][],
  model: Model,
  indexOf: Map<NodeId, number>,
): void {
  const predecessors = new Map<NodeId, NodeId[]>();
  for (const eid of model.edgeOrder) {
    const e = model.edges[eid];
    if (!e || e.lag !== 0 || e.from === e.to) continue;
    const list = predecessors.get(e.to);
    if (list) list.push(e.from);
    else predecessors.set(e.to, [e.from]);
  }

  const row = new Map<NodeId, number>();
  for (const ids of layers) ids.forEach((id, i) => row.set(id, i));

  for (let pass = 0; pass < ORDERING_PASSES; pass++) {
    for (let i = 1; i < layers.length; i++) {
      const ids = layers[i]!;
      const weight = new Map<NodeId, number>();
      for (const id of ids) {
        const preds = (predecessors.get(id) ?? []).filter((p) => row.has(p));
        // 선행이 없으면 제자리 — 평균을 내려다 NaN 이 되는 자리다.
        weight.set(
          id,
          preds.length === 0
            ? row.get(id)!
            : preds.reduce((sum, p) => sum + row.get(p)!, 0) / preds.length,
        );
      }
      ids.sort((a, b) => {
        const diff = weight.get(a)! - weight.get(b)!;
        return diff !== 0 ? diff : indexOf.get(a)! - indexOf.get(b)!;
      });
      ids.forEach((id, index) => row.set(id, index));
    }
  }
}

export interface WithAutoLayoutOptions extends AutoLayoutOptions {
  /**
   * 'fill-missing'(기본) 은 좌표가 없는 노드만 채우고 이미 놓인 노드는 그대로 둔다.
   * 'all' 은 전부 다시 배치한다.
   */
  mode?: "fill-missing" | "all";
}

/**
 * 문서에 좌표를 채워 새 문서를 반환한다. 원본은 바뀌지 않는다.
 *
 * `updatedAt` 을 비롯한 시간 필드는 건드리지 않는다 — 배치는 내용의 변경이 아니고,
 * 시간을 넣는 순간 "같은 입력 → 같은 출력" 이 깨진다.
 *
 * 입력은 `parseTrama` 를 통과한 문서여야 한다. 검증되지 않은 JSON 을 그대로 넣지 말 것.
 */
export function withAutoLayout(
  doc: TramaDocument,
  options: WithAutoLayoutOptions = {},
): TramaDocument {
  const mode = options.mode ?? "fill-missing";
  if (mode === "fill-missing" && doc.nodes.every((n) => n.position !== null)) {
    return doc;
  }
  const positions = autoLayoutPositions(documentToModel(doc), options);
  return {
    ...doc,
    nodes: doc.nodes.map((n) => {
      if (mode === "fill-missing" && n.position !== null) return n;
      const position = positions.get(n.id);
      return position ? { ...n, position } : n;
    }),
  };
}
