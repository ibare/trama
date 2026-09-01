import type { TramaDocument } from './document.js';

/**
 * lag=0 엣지만으로 이루어진 즉시 사이클을 찾는다. 없으면 null.
 *
 * 파싱(throw) 과 검증(진단) 이 같은 판정을 써야 하므로 순수 함수로 분리했다.
 * 한쪽에서만 걸리면 "파싱은 막는데 진단은 안 나오는" 상태가 생긴다.
 *
 * 반환값은 사이클을 이루는 노드 경로이며 시작 노드가 끝에 한 번 더 붙는다
 * (예: `['a', 'b', 'a']`). 존재하지 않는 노드를 가리키는 엣지는 무시한다 —
 * dangling 은 별도 진단의 몫이다.
 */
export function findInstantaneousCycle(doc: TramaDocument): string[] | null {
  const adj = new Map<string, string[]>();
  for (const n of doc.nodes) adj.set(n.id, []);
  for (const e of doc.edges) {
    if (e.lag !== 0) continue;
    const list = adj.get(e.from);
    if (!list) continue;
    list.push(e.to);
  }
  const WHITE = 0,
    GRAY = 1,
    BLACK = 2;
  const color = new Map<string, number>();
  for (const n of doc.nodes) color.set(n.id, WHITE);
  const stack: { node: string; iter: number; path: string[] }[] = [];
  for (const start of doc.nodes.map((n) => n.id)) {
    if (color.get(start) !== WHITE) continue;
    stack.push({ node: start, iter: 0, path: [start] });
    color.set(start, GRAY);
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const neighbors = adj.get(top.node) ?? [];
      if (top.iter < neighbors.length) {
        const next = neighbors[top.iter]!;
        top.iter++;
        const c = color.get(next);
        if (c === GRAY) {
          const cycleStart = top.path.indexOf(next);
          return cycleStart >= 0 ? top.path.slice(cycleStart).concat(next) : [next];
        } else if (c === WHITE) {
          color.set(next, GRAY);
          stack.push({ node: next, iter: 0, path: [...top.path, next] });
        }
      } else {
        color.set(top.node, BLACK);
        stack.pop();
      }
    }
  }
  return null;
}
