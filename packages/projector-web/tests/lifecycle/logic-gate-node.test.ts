import { afterEach, describe, expect, it } from 'vitest';
import { isLogicGateNode, booleanValue, outputKey } from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — LogicGateNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - operator: 'and' | 'or' | 'xor' | 'not'.
 *   - 입력 0개면 출력 invalid (boolean 게이트는 입력 필수).
 *   - NOT 은 단항 — addEdge 시 두 번째 입력 reject (store 측 가드).
 *   - and/or/xor 는 가변 입력 — 여러 boolean 결합.
 */
describe('L1 LogicGateNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  for (const op of ['and', 'or', 'xor', 'not'] as const) {
    it(`추가 — operator '${op}'`, () => {
      env = createTestModelStore({ paused: true });
      const node = env.modelStore
        .getState()
        .addLogicGateNode({ label: 'g', operator: op });
      if (!node || !isLogicGateNode(node)) throw new Error('add 실패');
      expect(node.operator).toBe(op);

      // initialValidSlots = [] — 입력 없으니 valid/pending 둘 다 미포함.
      const exec = env.modelStore.getState().executionState;
      expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(false);
      expect(exec.pendingOutputs.has(outputKey(node.id, 0))).toBe(false);

      assertStructuralInvariants(env.modelStore);
    });
  }

  it('operator patch — 4 op 순환', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'g', operator: 'and' });
    if (!node) throw new Error('add 실패');

    for (const op of ['or', 'xor', 'not', 'and'] as const) {
      env.modelStore.getState().updateNode(node.id, { operator: op });
      const after = env.modelStore.getState().model.nodes[node.id];
      if (!after || !isLogicGateNode(after)) throw new Error('update 후');
      expect(after.operator).toBe(op);
    }
    assertStructuralInvariants(env.modelStore);
  });

  it('NOT 단항 — 첫 입력 OK, 두 번째 입력 reject', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore.getState().addNode({
      label: 'a',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const b = env.modelStore.getState().addNode({
      label: 'b',
      unitId: 'bool',
      initialValue: booleanValue(false),
    });
    const gate = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'not', operator: 'not' });
    if (!a || !b || !gate) throw new Error('add 실패');

    const e1 = env.modelStore.getState().addEdge({
      from: a.id,
      to: gate.id,
      shape: { kind: 'none', params: {} },
    });
    expect(e1).not.toBeNull();

    // 두 번째 입력 — NOT 은 단항이라 reject.
    const e2 = env.modelStore.getState().addEdge({
      from: b.id,
      to: gate.id,
      shape: { kind: 'none', params: {} },
    });
    expect(e2).toBeNull();

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(1);
    assertStructuralInvariants(env.modelStore);
  });

  it('AND — 두 입력 모두 받음 (단항 제약 없음)', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore.getState().addNode({
      label: 'a',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const b = env.modelStore.getState().addNode({
      label: 'b',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    const gate = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'and', operator: 'and' });
    if (!a || !b || !gate) throw new Error('add 실패');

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

    expect(env.modelStore.getState().model.edgeOrder.length).toBe(2);
    assertStructuralInvariants(env.modelStore);
  });

  it('label / isFocal patch — operator 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addLogicGateNode({ label: 'g', operator: 'xor' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { label: '신', isFocal: true });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isLogicGateNode(after)) throw new Error('update 후');
    expect(after.label).toBe('신');
    expect(after.isFocal).toBe(true);
    expect(after.operator).toBe('xor');

    assertStructuralInvariants(env.modelStore);
  });

  it('재생 중 addLogicGateNode — null', () => {
    env = createTestModelStore({ paused: false });
    const node = env.modelStore.getState().addLogicGateNode({ label: 'g' });
    expect(node).toBeNull();
    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addLogicGateNode({ label: 'g' });
    if (!node) throw new Error('add 실패');
    env.modelStore.getState().removeNode(node.id);
    expect(env.modelStore.getState().model.nodes[node.id]).toBeUndefined();
    assertStructuralInvariants(env.modelStore);
  });
});
