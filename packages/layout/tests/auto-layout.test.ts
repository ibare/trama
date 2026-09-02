import { describe, expect, it } from "vitest";
import { documentToModel, type TramaDocument, type TramaEdge, type TramaNode } from "@trama-chain/core";
import { autoLayoutPositions, withAutoLayout } from "../src/auto-layout.js";
import { getNodeLayout } from "../src/box.js";

function doc(nodes: TramaNode[], edges: TramaEdge[] = []): TramaDocument {
  return {
    trama: "1",
    id: "m",
    question: null,
    createdAt: 1000,
    updatedAt: 2000,
    execution: { steps: 10, stepUnit: null },
    nodes,
    edges,
  };
}

const value = (id: string, position: { x: number; y: number } | null = null): TramaNode =>
  ({
    kind: "value",
    id,
    label: id,
    initialValue: { kind: "numeric", n: 0, unitId: "kg" },
    position,
    combiner: "sum",
    isFocal: false,
  }) as TramaNode;

const edge = (id: string, from: string, to: string, lag: 0 | 1 = 0): TramaEdge =>
  ({
    id,
    from,
    to,
    shape: { kind: "none", params: {} },
    inverted: false,
    lag,
  }) as TramaEdge;

/** 노드의 바운딩 박스 — position 은 중심 좌표다. */
function boxOf(d: TramaDocument, id: string) {
  const model = documentToModel(d);
  const node = model.nodes[id]!;
  const incoming = d.edges.filter((e) => e.to === id).length;
  const { width, height } = getNodeLayout(node, { incomingCount: incoming });
  const p = d.nodes.find((n) => n.id === id)!.position!;
  return {
    left: p.x - width / 2,
    right: p.x + width / 2,
    top: p.y - height / 2,
    bottom: p.y + height / 2,
  };
}

function overlaps(a: ReturnType<typeof boxOf>, b: ReturnType<typeof boxOf>): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

describe("autoLayoutPositions", () => {
  it("흐름을 좌에서 우로 놓는다", () => {
    const d = doc([value("a"), value("b"), value("c")], [edge("e1", "a", "b"), edge("e2", "b", "c")]);
    const p = autoLayoutPositions(documentToModel(d));
    expect(p.get("a")!.x).toBeLessThan(p.get("b")!.x);
    expect(p.get("b")!.x).toBeLessThan(p.get("c")!.x);
  });

  it("모든 노드에 유한한 좌표를 준다", () => {
    const d = doc([value("a"), value("b")], [edge("e1", "a", "b")]);
    const p = autoLayoutPositions(documentToModel(d));
    expect(p.size).toBe(2);
    for (const { x, y } of p.values()) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });

  it("같은 문서를 두 번 넣으면 같은 좌표가 나온다", () => {
    const d = doc(
      [value("a"), value("b"), value("c"), value("d")],
      [edge("e1", "a", "c"), edge("e2", "b", "c"), edge("e3", "c", "d")],
    );
    const first = autoLayoutPositions(documentToModel(d));
    const second = autoLayoutPositions(documentToModel(d));
    expect([...first.entries()]).toEqual([...second.entries()]);
  });

  it("되먹임(lag=1) 은 열을 늘리지 않는다", () => {
    const forward = doc([value("a"), value("b")], [edge("e1", "a", "b")]);
    const withFeedback = doc(
      [value("a"), value("b")],
      [edge("e1", "a", "b"), edge("e2", "b", "a", 1)],
    );
    const p1 = autoLayoutPositions(documentToModel(forward));
    const p2 = autoLayoutPositions(documentToModel(withFeedback));
    const columns = (m: Map<string, { x: number; y: number }>) =>
      new Set([...m.values()].map((v) => v.x)).size;
    expect(columns(p2)).toBe(columns(p1));
  });

  it("lag=0 사이클 문서에서도 끝나고 모든 노드에 좌표를 준다", () => {
    const d = doc([value("a"), value("b")], [edge("e1", "a", "b"), edge("e2", "b", "a")]);
    const p = autoLayoutPositions(documentToModel(d));
    expect(p.size).toBe(2);
  });

  it("엣지가 없는 노드는 마지막 열에 모인다", () => {
    const d = doc(
      [value("a"), value("b"), value("lonely")],
      [edge("e1", "a", "b")],
    );
    const p = autoLayoutPositions(documentToModel(d));
    expect(p.get("lonely")!.x).toBeGreaterThan(p.get("b")!.x);
  });

  it("빈 문서에서도 죽지 않는다", () => {
    expect(autoLayoutPositions(documentToModel(doc([]))).size).toBe(0);
  });
});

describe("겹침", () => {
  it("같은 열의 노드끼리 겹치지 않는다", () => {
    const d = withAutoLayout(
      doc(
        [value("a"), value("b"), value("c"), value("sink")],
        [edge("e1", "a", "sink"), edge("e2", "b", "sink"), edge("e3", "c", "sink")],
      ),
    );
    const boxes = ["a", "b", "c"].map((id) => boxOf(d, id));
    expect(overlaps(boxes[0]!, boxes[1]!)).toBe(false);
    expect(overlaps(boxes[1]!, boxes[2]!)).toBe(false);
    expect(overlaps(boxes[0]!, boxes[2]!)).toBe(false);
  });

  it("다른 열의 노드끼리 겹치지 않는다 — 입력이 많아 높아진 노드 포함", () => {
    const d = withAutoLayout(
      doc(
        [value("a"), value("b"), value("c"), value("sink")],
        [edge("e1", "a", "sink"), edge("e2", "b", "sink"), edge("e3", "c", "sink")],
      ),
    );
    const sink = boxOf(d, "sink");
    for (const id of ["a", "b", "c"]) {
      expect(overlaps(boxOf(d, id), sink)).toBe(false);
    }
  });
});

describe("withAutoLayout", () => {
  it("좌표가 없는 노드만 채운다", () => {
    const placed = { x: 999, y: 999 };
    const d = withAutoLayout(doc([value("a", placed), value("b")], [edge("e1", "a", "b")]));
    expect(d.nodes.find((n) => n.id === "a")!.position).toEqual(placed);
    expect(d.nodes.find((n) => n.id === "b")!.position).not.toBeNull();
  });

  it("mode: 'all' 이면 이미 놓인 노드도 다시 배치한다", () => {
    const placed = { x: 999, y: 999 };
    const d = withAutoLayout(doc([value("a", placed), value("b")], [edge("e1", "a", "b")]), {
      mode: "all",
    });
    expect(d.nodes.find((n) => n.id === "a")!.position).not.toEqual(placed);
  });

  it("좌표가 이미 다 있으면 문서를 그대로 돌려준다", () => {
    const original = doc([value("a", { x: 1, y: 2 })]);
    expect(withAutoLayout(original)).toBe(original);
  });

  it("원본 문서를 바꾸지 않는다", () => {
    const original = doc([value("a"), value("b")], [edge("e1", "a", "b")]);
    withAutoLayout(original);
    expect(original.nodes.every((n) => n.position === null)).toBe(true);
  });

  it("시간 필드를 건드리지 않는다 — 배치는 내용의 변경이 아니다", () => {
    const original = doc([value("a")]);
    const laid = withAutoLayout(original);
    expect(laid.createdAt).toBe(original.createdAt);
    expect(laid.updatedAt).toBe(original.updatedAt);
  });

  it("간격 옵션이 좌표에 반영된다", () => {
    const base = doc([value("a"), value("b")], [edge("e1", "a", "b")]);
    const tight = autoLayoutPositions(documentToModel(base), { columnGap: 10 });
    const wide = autoLayoutPositions(documentToModel(base), { columnGap: 400 });
    expect(wide.get("b")!.x - wide.get("a")!.x).toBeGreaterThan(
      tight.get("b")!.x - tight.get("a")!.x,
    );
  });
});
