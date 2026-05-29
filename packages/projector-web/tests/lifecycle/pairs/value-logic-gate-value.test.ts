import { afterEach, describe, expect, it } from 'vitest';
import { booleanValue, outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../../helpers/invariants.js';

/**
 * L2 — Value → LogicGate → Value 체인.
 *
 * contract:
 *   - and/or/xor 는 다입력 — 두 개 이상의 boolean source 결합.
 *   - not 은 단항 — 첫 입력 등록 후 두 번째 입력 reject (store 가드).
 *   - 게이트 출력은 boolean. boolean ValueNode 가 downstream.
 *   - 정적 시점 — 펄스 cascade 없어 downstream pending.
 */
describe('L2 Value → LogicGate → Value 페어', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  it('AND 게이트 — 두 boolean 입력 + boolean 출력 체인', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore.getState().addNode({
      label: 'A',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const b = env.modelStore.getState().addNode({
      label: 'B',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const gate = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'and', operator: 'and' });
    const out = env.modelStore.getState().addNode({
      label: 'out',
      unitId: 'bool',
      initialValue: booleanValue(false),
    });
    if (!a || !b || !gate || !out) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: gate.id,
        shape: { kind: 'none', params: {} },
      }),
    ).not.toBeNull();
    expect(
      env.modelStore.getState().addEdge({
        from: b.id,
        to: gate.id,
        shape: { kind: 'none', params: {} },
      }),
    ).not.toBeNull();
    expect(
      env.modelStore.getState().addEdge({
        from: gate.id,
        to: out.id,
        shape: { kind: 'none', params: {} },
      }),
    ).not.toBeNull();

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(3);
    // out 은 incoming 있어 pending.
    expect(
      env.modelStore.getState().executionState.pendingOutputs.has(outputKey(out.id, 0)),
    ).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('OR / XOR — 동일하게 다입력 받음', () => {
    for (const op of ['or', 'xor'] as const) {
      env = createTestModelStore({ paused: true });
      const a = env.modelStore.getState().addNode({
        label: 'A',
        unitId: 'bool',
        initialValue: booleanValue(true),
      });
      const b = env.modelStore.getState().addNode({
        label: 'B',
        unitId: 'bool',
        initialValue: booleanValue(false),
      });
      const c = env.modelStore.getState().addNode({
        label: 'C',
        unitId: 'bool',
        initialValue: booleanValue(true),
      });
      const gate = env.modelStore
        .getState()
        .addLogicGateNode({ label: op, operator: op });
      if (!a || !b || !c || !gate) throw new Error('add 실패');

      // 세 입력 모두 OK
      [a, b, c].forEach((src) => {
        expect(
          env!.modelStore.getState().addEdge({
            from: src.id,
            to: gate.id,
            shape: { kind: 'none', params: {} },
          }),
        ).not.toBeNull();
      });

      expect(env.modelStore.getState().model.edgeOrder.length).toBe(3);
      assertStructuralInvariants(env.modelStore);
      env.dispose();
      env = null;
    }
  });

  it('NOT 게이트 — 첫 입력 OK, 두 번째 reject (단항)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore.getState().addNode({
      label: 'A',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const b = env.modelStore.getState().addNode({
      label: 'B',
      unitId: 'bool',
      initialValue: booleanValue(false),
    });
    const gate = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'not', operator: 'not' });
    if (!a || !b || !gate) throw new Error('add 실패');

    expect(
      env.modelStore.getState().addEdge({
        from: a.id,
        to: gate.id,
        shape: { kind: 'none', params: {} },
      }),
    ).not.toBeNull();
    // 두 번째 입력 → reject
    expect(
      env.modelStore.getState().addEdge({
        from: b.id,
        to: gate.id,
        shape: { kind: 'none', params: {} },
      }),
    ).toBeNull();

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(1);
    assertStructuralInvariants(env.modelStore);
  });

  it('operator and→not 전환 — 기존 다입력은 store 모델에 남음 (operator 만 model 갱신)', () => {
    // operator 변경 자체는 단순 attrs patch. 기존 엣지가 두 개 박힌 채로 NOT 으로
    // 바뀌면 모델 상 일관성 책임은 호출자(UI) — store 는 단순 patch.
    env = createTestModelStore({ paused: true });
    const a = env.modelStore.getState().addNode({
      label: 'A',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const b = env.modelStore.getState().addNode({
      label: 'B',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const gate = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'and', operator: 'and' });
    if (!a || !b || !gate) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: gate.id,
      shape: { kind: 'none', params: {} },
    });
    env.modelStore.getState().addEdge({
      from: b.id,
      to: gate.id,
      shape: { kind: 'none', params: {} },
    });

    env.modelStore.getState().updateNode(gate.id, { operator: 'not' });

    // operator 만 patch — edges 그대로 (UI 가 수동 정리 책임).
    expect(env.modelStore.getState().model.edgeOrder.length).toBe(2);

    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode gate — 모든 incoming/outgoing edge 자동 정리', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore.getState().addNode({
      label: 'A',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const gate = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'not', operator: 'not' });
    const out = env.modelStore.getState().addNode({
      label: 'out',
      unitId: 'bool',
      initialValue: booleanValue(false),
    });
    if (!a || !gate || !out) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: a.id,
      to: gate.id,
      shape: { kind: 'none', params: {} },
    });
    env.modelStore.getState().addEdge({
      from: gate.id,
      to: out.id,
      shape: { kind: 'none', params: {} },
    });

    env.modelStore.getState().removeNode(gate.id);

    const state = env.modelStore.getState();
    expect(state.model.nodes[gate.id]).toBeUndefined();
    expect(state.model.edgeOrder.length).toBe(0);
    // out 권위 회복 — incoming edge 사라짐
    expect(state.executionState.validOutputs.has(outputKey(out.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });
});
