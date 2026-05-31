import fc from 'fast-check';
import { booleanValue, numericValue } from '@trama-chain/core';
import type { TestModelStore } from './test-model-store.js';

/**
 * L3 property-based 테스트의 action DSL.
 *
 * 각 action 은 시리얼화 가능한 데이터 구조 (no closure) — fast-check 가 shrink
 * 시 같은 시퀀스를 재실행해 최소 reproducer 를 찾을 수 있어야 한다.
 *
 * ID 는 모두 명시적 — core 의 makeNodeId/makeEdgeId 가 Math.random 기반이라
 * 결정성을 외부에서 강제해야 같은 시퀀스 2회 실행이 정합.
 */
export type Action =
  | { kind: 'addValueNumeric'; id: string; initialNumber: number }
  | { kind: 'addValueBoolean'; id: string; value: boolean }
  | { kind: 'addConstant'; id: string; value: number }
  | { kind: 'addCondition'; id: string; op: '>' | '<' | '>=' | '<=' | '==' | '!=' ; threshold: number }
  | { kind: 'addLogicGate'; id: string; op: 'and' | 'or' | 'xor' | 'not' }
  | { kind: 'addObserve'; id: string }
  | { kind: 'addAverage'; id: string }
  | { kind: 'addGeneratorCounter'; id: string; start: number; step: number }
  | { kind: 'addStock'; id: string; initialLevel: number }
  | { kind: 'addEdge'; id: string; fromIdx: number; toIdx: number; slope: number; lag: 0 | 1; slotIndex?: number }
  | { kind: 'removeNode'; nodeIdx: number }
  | { kind: 'removeEdge'; edgeIdx: number }
  | { kind: 'updateNodeLabel'; nodeIdx: number; label: string }
  | { kind: 'scrubInitialValue'; nodeIdx: number; value: number | boolean }
  | { kind: 'setExecutionSteps'; steps: number }
  | { kind: 'play' }
  | { kind: 'pause' }
  | { kind: 'reset' };

/**
 * action 을 store 에 적용. 이미 사라진 id 를 가리키는 액션은 no-op (store 의
 * removeNode/removeEdge 가 이미 idempotent — 없는 id 면 그냥 무시). out-of-bounds
 * 인덱스도 no-op. 의미: fast-check 가 shrink 중 일부 액션이 무의미해져도 시퀀스
 * 전체가 깨지지 않음.
 */
export function applyAction(env: TestModelStore, action: Action): void {
  const store = env.modelStore.getState();
  // id 고유성은 호출자 계약(UI 는 makeNodeId/makeEdgeId 로 보장). fast-check 의
  // id arbitrary 는 같은 값을 두 번 뽑을 수 있으므로, 이미 존재하는 id 의 add 는
  // 무시한다 — 계약을 어긴 무효 입력이라 시퀀스에서 no-op 처리(중복 id 가 nodeOrder/
  // edgeOrder 에 들어가 구조 invariant 를 깨는 것을 막는다).
  if (action.kind === 'addEdge') {
    if (store.model.edges[action.id]) return;
  } else if (action.kind.startsWith('add') && 'id' in action && store.model.nodes[action.id]) {
    return;
  }
  switch (action.kind) {
    case 'addValueNumeric':
      store.addNode({
        id: action.id,
        label: action.id,
        unitId: 'count',
        initialNumber: action.initialNumber,
      });
      return;
    case 'addValueBoolean':
      store.addNode({
        id: action.id,
        label: action.id,
        unitId: 'bool',
        initialValue: booleanValue(action.value),
      });
      return;
    case 'addConstant':
      store.addConstantNode({
        id: action.id,
        label: action.id,
        value: numericValue(action.value, 'free'),
      });
      return;
    case 'addCondition':
      store.addConditionNode({
        id: action.id,
        label: action.id,
        operator: action.op,
        threshold: action.threshold,
      });
      return;
    case 'addLogicGate':
      store.addLogicGateNode({ id: action.id, label: action.id, operator: action.op });
      return;
    case 'addObserve':
      store.addObserveNode({ id: action.id, label: action.id });
      return;
    case 'addAverage':
      store.addAverageNode({ id: action.id, label: action.id });
      return;
    case 'addGeneratorCounter':
      store.addGeneratorNode({
        id: action.id,
        label: action.id,
        params: { kind: 'counter', start: action.start, step: action.step },
      });
      return;
    case 'addStock':
      store.addStockNode({
        id: action.id,
        label: action.id,
        initialLevel: action.initialLevel,
      });
      return;
    case 'addEdge': {
      const order = env.modelStore.getState().model.nodeOrder;
      if (order.length < 2) return;
      const from = order[action.fromIdx % order.length]!;
      const to = order[action.toIdx % order.length]!;
      if (from === to) return; // self-loop 은 cycle 위험성 — 시도하되 lag=1 만.
      store.addEdge({
        id: action.id,
        from,
        to,
        shape: { kind: 'linear', params: { slope: action.slope, offset: 0 } },
        lag: action.lag,
        slotIndex: action.slotIndex,
      });
      return;
    }
    case 'removeNode': {
      const order = env.modelStore.getState().model.nodeOrder;
      if (order.length === 0) return;
      const id = order[action.nodeIdx % order.length]!;
      store.removeNode(id);
      return;
    }
    case 'removeEdge': {
      const order = env.modelStore.getState().model.edgeOrder;
      if (order.length === 0) return;
      const id = order[action.edgeIdx % order.length]!;
      store.removeEdge(id);
      return;
    }
    case 'updateNodeLabel': {
      const order = env.modelStore.getState().model.nodeOrder;
      if (order.length === 0) return;
      const id = order[action.nodeIdx % order.length]!;
      store.updateNode(id, { label: action.label });
      return;
    }
    case 'scrubInitialValue': {
      const order = env.modelStore.getState().model.nodeOrder;
      if (order.length === 0) return;
      const id = order[action.nodeIdx % order.length]!;
      store.scrubInitialValue(id, action.value);
      return;
    }
    case 'setExecutionSteps':
      store.setExecution({ steps: action.steps });
      return;
    case 'play':
      env.timeSettingsStore.getState().setPaused(false);
      return;
    case 'pause':
      env.timeSettingsStore.getState().setPaused(true);
      return;
    case 'reset':
      store.resetSimulation();
      return;
  }
}

// ───────────────────────────────────────────────────────────────
// fast-check arbitrary
// ───────────────────────────────────────────────────────────────

/**
 * action arbitrary. id 는 단조 증가 카운터를 외부에서 주입 — fast-check 의 shrink
 * 가 id 공간을 망가뜨리지 않도록.
 */
export function actionArbitrary(opts?: {
  idPrefix?: string;
}): fc.Arbitrary<Action> {
  const prefix = opts?.idPrefix ?? 't';
  // 각 action 종류마다 별도 arbitrary. id 는 fast-check 의 nat 으로 — 같은 시퀀스
  // 재실행 시 같은 id 생성.
  const id = (kind: string) => fc.nat({ max: 9999 }).map((n) => `${prefix}-${kind}-${n}`);

  const safeNumber = fc.float({
    min: Math.fround(-1000),
    max: Math.fround(1000),
    noNaN: true,
  });

  return fc.oneof(
    id('val').chain((nid) =>
      safeNumber.map(
        (n): Action => ({ kind: 'addValueNumeric', id: nid, initialNumber: n }),
      ),
    ),
    id('vbool').chain((nid) =>
      fc.boolean().map((b): Action => ({ kind: 'addValueBoolean', id: nid, value: b })),
    ),
    id('const').chain((nid) =>
      safeNumber.map((n): Action => ({ kind: 'addConstant', id: nid, value: n })),
    ),
    id('cond').chain((nid) =>
      fc
        .record({
          op: fc.constantFrom('>', '<', '>=', '<=', '==', '!=') as fc.Arbitrary<
            '>' | '<' | '>=' | '<=' | '==' | '!='
          >,
          threshold: safeNumber,
        })
        .map(({ op, threshold }): Action => ({ kind: 'addCondition', id: nid, op, threshold })),
    ),
    id('lg').chain((nid) =>
      (fc.constantFrom('and', 'or', 'xor', 'not') as fc.Arbitrary<
        'and' | 'or' | 'xor' | 'not'
      >).map((op): Action => ({ kind: 'addLogicGate', id: nid, op })),
    ),
    id('obs').map((nid): Action => ({ kind: 'addObserve', id: nid })),
    id('avg').map((nid): Action => ({ kind: 'addAverage', id: nid })),
    id('gen').chain((nid) =>
      fc
        .record({
          start: safeNumber,
          step: fc.float({ min: Math.fround(0.1), max: Math.fround(10), noNaN: true }),
        })
        .map(({ start, step }): Action => ({ kind: 'addGeneratorCounter', id: nid, start, step })),
    ),
    id('stock').chain((nid) =>
      safeNumber.map((n): Action => ({ kind: 'addStock', id: nid, initialLevel: n })),
    ),
    id('e').chain((eid) =>
      fc
        .record({
          fromIdx: fc.nat({ max: 99 }),
          toIdx: fc.nat({ max: 99 }),
          slope: fc.float({ min: Math.fround(-10), max: Math.fround(10), noNaN: true }),
          lag: fc.constantFrom(0, 1) as fc.Arbitrary<0 | 1>,
          slotIndex: fc.option(fc.nat({ max: 2 }), { nil: undefined }),
        })
        .map((p): Action => ({ kind: 'addEdge', id: eid, ...p })),
    ),
    fc.record({ kind: fc.constant('removeNode' as const), nodeIdx: fc.nat({ max: 99 }) }),
    fc.record({ kind: fc.constant('removeEdge' as const), edgeIdx: fc.nat({ max: 99 }) }),
    fc.record({
      kind: fc.constant('updateNodeLabel' as const),
      nodeIdx: fc.nat({ max: 99 }),
      label: fc.string({ minLength: 0, maxLength: 8 }),
    }),
    fc
      .record({
        nodeIdx: fc.nat({ max: 99 }),
        value: fc.oneof(safeNumber, fc.boolean()) as fc.Arbitrary<number | boolean>,
      })
      .map((p): Action => ({ kind: 'scrubInitialValue', ...p })),
    fc.record({
      kind: fc.constant('setExecutionSteps' as const),
      steps: fc.integer({ min: 1, max: 20 }),
    }),
    fc.constant({ kind: 'play' as const }),
    fc.constant({ kind: 'pause' as const }),
    fc.constant({ kind: 'reset' as const }),
  );
}

/** 시퀀스 길이 1~maxLen 의 action array arbitrary. */
export function actionSeqArbitrary(maxLen: number = 30): fc.Arbitrary<Action[]> {
  return fc.array(actionArbitrary(), { minLength: 1, maxLength: maxLen });
}
