import { afterEach, describe, expect, it } from 'vitest';
import {
  booleanValue,
  numericValue,
  outputKey,
  isValueNode,
} from '@trama-chain/core';
import { createTestModelStore, type TestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';

/**
 * L1 — ValueNode 단독 라이프사이클.
 *
 * 의미적 contract:
 *   - 입력 0개면 `initialValue` 가 권위 — validOutputs 즉시 포함.
 *   - 입력 N개로 엣지가 들어오면 *권위 이양* — pendingOutputs 로 강등.
 *   - numeric / boolean 두 ValueKind. numeric 만 unitId/unitOverride/combiner 의미.
 *   - scrubInitialValue 가 매뉴얼 송출 — assertEditable 우회 (paused/play 무관).
 *   - emitValueOutput 은 t>0 에서만 다운스트림 펄스 발사 — t=0 은 첫 ▶ 시드가 책임.
 *   - 첫 ▶ 진입 시 모든 ValueNode 가 일괄 시드 spawn.
 *   - ▶/⏸/▶ 재진입 시 pausedAtValueSnapshot 비교로 변경된 노드만 송출.
 */
describe('L1 ValueNode 라이프사이클', () => {
  let env: TestModelStore | null = null;
  afterEach(() => {
    env?.dispose();
    env = null;
  });

  // ───────────────────────────────────────────────────────────────
  // 추가 — numeric / boolean / combiner / unitOverride
  // ───────────────────────────────────────────────────────────────

  it('numeric 추가 — initialNumber + unitId 로 NumericValue 자동 wrap', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addNode({
      label: '체중',
      unitId: 'mass-kg',
      initialNumber: 70,
    });
    if (!node || !isValueNode(node)) throw new Error('add 실패');

    expect(node.initialValue).toEqual(numericValue(70, 'mass-kg'));
    expect(node.combiner).toBe('sum'); // 기본 combiner
    expect(node.isFocal).toBe(false);

    const exec = env.modelStore.getState().executionState;
    expect(exec.values[node.id]).toEqual(numericValue(70, 'mass-kg'));
    // 입력 0개 — validOutputs 에 즉시 포함
    expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(true);
    expect(exec.pendingOutputs.has(outputKey(node.id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('numeric — initialValue 직접 전달 + 명시 combiner', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addNode({
      label: '잔액',
      unitId: 'krw',
      initialValue: numericValue(10_000_000, 'krw'),
      combiner: 'sum',
      isFocal: true,
    });
    if (!node || !isValueNode(node)) throw new Error('add 실패');

    expect(node.initialValue).toEqual(numericValue(10_000_000, 'krw'));
    expect(node.combiner).toBe('sum');
    expect(node.isFocal).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('boolean ValueNode — booleanValue 그대로', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addNode({
      label: '활성',
      unitId: 'bool',
      initialValue: booleanValue(true),
    });
    if (!node || !isValueNode(node)) throw new Error('add 실패');

    expect(node.initialValue).toEqual(booleanValue(true));

    const exec = env.modelStore.getState().executionState;
    expect(exec.values[node.id]).toEqual(booleanValue(true));
    expect(exec.validOutputs.has(outputKey(node.id, 0))).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('unitOverride — min/max/step/suffix 카탈로그 단위 좁히기', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addNode({
      label: '체중',
      unitId: 'mass-kg',
      unitOverride: { min: 40, max: 110, step: 0.5, suffix: 'kg' },
      initialNumber: 70,
    });
    if (!node || !isValueNode(node)) throw new Error('add 실패');

    expect(node.unitOverride).toEqual({ min: 40, max: 110, step: 0.5, suffix: 'kg' });
    expect(node.initialValue).toEqual(numericValue(70, 'mass-kg'));

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // patch — 영향 분리
  // ───────────────────────────────────────────────────────────────

  it('label 만 patch — initialValue / executionState 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: '구', unitId: 'count', initialNumber: 5 });
    if (!node) throw new Error('add 실패');

    const valuesBefore = env.modelStore.getState().executionState.values[node.id];
    env.modelStore.getState().updateNode(node.id, { label: '신' });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('update 후');
    expect(after.label).toBe('신');
    expect(after.initialValue).toEqual(numericValue(5, 'count'));
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(valuesBefore);

    assertStructuralInvariants(env.modelStore);
  });

  it('initialValue patch — executionState.values 즉시 갱신', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 1 });
    if (!node) throw new Error('add 실패');

    env.modelStore
      .getState()
      .updateNode(node.id, { initialValue: numericValue(42, 'count') });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('update 후');
    expect(after.initialValue).toEqual(numericValue(42, 'count'));
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(42, 'count'),
    );

    assertStructuralInvariants(env.modelStore);
  });

  it('combiner patch — combiner 만 갱신, initialValue 보존', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5, combiner: 'sum' });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().updateNode(node.id, { combiner: 'product' });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('update 후');
    expect(after.combiner).toBe('product');
    expect(after.initialValue).toEqual(numericValue(5, 'count'));

    assertStructuralInvariants(env.modelStore);
  });

  it('unitOverride patch — 입력 없는 단독 노드의 executionState 영향 없음', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });
    if (!node) throw new Error('add 실패');

    env.modelStore
      .getState()
      .updateNode(node.id, { unitOverride: { min: 0, max: 100 } });

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('update 후');
    expect(after.unitOverride).toEqual({ min: 0, max: 100 });
    // 단독 노드라 normalize/denormalize 흐름 무관 — initialValue 그대로 출력.
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(5, 'count'),
    );

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // scrubInitialValue — assertEditable 우회 (매뉴얼 송출)
  // ───────────────────────────────────────────────────────────────

  it('scrubInitialValue paused 중 numeric — model + executionState 동시 박제', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().scrubInitialValue(node.id, 12);

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('scrub 후');
    expect(after.initialValue).toEqual(numericValue(12, 'count'));
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(12, 'count'),
    );
    // valid 유지
    expect(
      env.modelStore.getState().executionState.validOutputs.has(outputKey(node.id, 0)),
    ).toBe(true);

    assertStructuralInvariants(env.modelStore);
  });

  it('scrubInitialValue paused 중 boolean', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addNode({
      label: 'b',
      unitId: 'bool',
      initialValue: booleanValue(false),
    });
    if (!node) throw new Error('add 실패');

    env.modelStore.getState().scrubInitialValue(node.id, true);

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('scrub 후');
    expect(after.initialValue).toEqual(booleanValue(true));
    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      booleanValue(true),
    );

    assertStructuralInvariants(env.modelStore);
  });

  it('scrubInitialValue — 잘못된 type (boolean 노드에 number) 은 no-op', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore.getState().addNode({
      label: 'b',
      unitId: 'bool',
      initialValue: booleanValue(false),
    });
    if (!node) throw new Error('add 실패');

    // boolean ValueNode 에 number 박제 시도 → no-op (descriptors/value.ts 의 시맨틱)
    env.modelStore.getState().scrubInitialValue(node.id, 5);

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('after');
    expect(after.initialValue).toEqual(booleanValue(false)); // 그대로

    assertStructuralInvariants(env.modelStore);
  });

  it('scrubInitialValue 재생 중 — assertEditable 우회로 실행 (매뉴얼 송출기 시맨틱)', () => {
    env = createTestModelStore({ paused: false });
    // paused 일 때 추가
    env.timeSettingsStore.getState().setPaused(true);
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });
    if (!node) throw new Error('add 실패');
    env.timeSettingsStore.getState().setPaused(false); // ▶

    // 재생 중 scrubInitialValue — 가능해야 함 (assertEditable 가드 우회).
    env.modelStore.getState().scrubInitialValue(node.id, 99);

    const after = env.modelStore.getState().model.nodes[node.id];
    if (!after || !isValueNode(after)) throw new Error('scrub 후');
    expect(after.initialValue).toEqual(numericValue(99, 'count'));

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // emitValueOutput — t=0 no-op, t>0 spawn
  // ───────────────────────────────────────────────────────────────

  it('emitValueOutput — simulationTimeMs === 0 일 때 no-op (첫 ▶ 시드가 책임)', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });
    if (!node) throw new Error('add 실패');

    const activeBefore = env.pulseRegistry.getActive().length;
    env.modelStore.getState().emitValueOutput(node.id);
    expect(env.pulseRegistry.getActive().length).toBe(activeBefore);

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // 라이프사이클 — ▶/⏸/▶ 토글, reset
  // ───────────────────────────────────────────────────────────────

  it('첫 ▶ 진입 — 단독 ValueNode 만 있고 다운스트림 없으면 spawn 없음', () => {
    env = createTestModelStore({ paused: true });
    env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });

    // ▶ — 다운스트림 0 이라 spawn 도 0.
    env.timeSettingsStore.getState().setPaused(false);

    expect(env.pulseRegistry.getActive()).toEqual([]);

    assertStructuralInvariants(env.modelStore);
  });

  it('▶/⏸/▶ 재진입 — 변경 없으면 추가 송출 없음', () => {
    env = createTestModelStore({ paused: true });
    env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });

    env.timeSettingsStore.getState().setPaused(false); // ▶
    env.timeSettingsStore.getState().setPaused(true);  // ⏸
    const activeAfterPause = env.pulseRegistry.getActive().length;
    env.timeSettingsStore.getState().setPaused(false); // ▶ 재진입 (값 변경 없음)

    expect(env.pulseRegistry.getActive().length).toBe(activeAfterPause);

    assertStructuralInvariants(env.modelStore);
  });

  it('resetSimulation — executionState.values 가 initialValue 로 복원', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });
    if (!node) throw new Error('add 실패');

    // scrub 으로 박제 후 reset → initialValue 변경된 채라 5가 아니라 12 가 권위.
    env.modelStore.getState().scrubInitialValue(node.id, 12);
    env.modelStore.getState().resetSimulation();

    expect(env.modelStore.getState().executionState.values[node.id]).toEqual(
      numericValue(12, 'count'),
    );
    expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);

    assertStructuralInvariants(env.modelStore);
  });

  // ───────────────────────────────────────────────────────────────
  // 잠금 / 삭제 / 독립성
  // ───────────────────────────────────────────────────────────────

  it('재생 중 addNode — null 반환, 모델 무변경', () => {
    env = createTestModelStore({ paused: false });
    const before = env.modelStore.getState().model.nodeOrder.length;
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });
    expect(node).toBeNull();
    expect(env.modelStore.getState().model.nodeOrder.length).toBe(before);

    assertStructuralInvariants(env.modelStore);
  });

  it('removeNode — nodes/order/executionState 모두 정리', () => {
    env = createTestModelStore({ paused: true });
    const node = env.modelStore
      .getState()
      .addNode({ label: 'v', unitId: 'count', initialNumber: 5 });
    if (!node) throw new Error('add 실패');
    const id = node.id;

    env.modelStore.getState().removeNode(id);

    const state = env.modelStore.getState();
    expect(state.model.nodes[id]).toBeUndefined();
    expect(state.model.nodeOrder).not.toContain(id);
    expect(state.executionState.values[id]).toBeUndefined();
    expect(state.executionState.validOutputs.has(outputKey(id, 0))).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });

  it('여러 ValueNode 독립성 — 한 노드 patch 가 다른 노드 영향 없음', () => {
    env = createTestModelStore({ paused: true });
    const a = env.modelStore
      .getState()
      .addNode({ label: 'a', unitId: 'count', initialNumber: 1 });
    const b = env.modelStore
      .getState()
      .addNode({ label: 'b', unitId: 'count', initialNumber: 2 });
    if (!a || !b) throw new Error('add 실패');

    env.modelStore.getState().scrubInitialValue(b.id, 99);

    const exec = env.modelStore.getState().executionState;
    expect(exec.values[a.id]).toEqual(numericValue(1, 'count'));
    expect(exec.values[b.id]).toEqual(numericValue(99, 'count'));

    assertStructuralInvariants(env.modelStore);
  });

  // L3 property 테스트(seed 22)가 찾아낸 반례를 결정론 시나리오로 박제한 것.
  // 시퀀스: Stock 추가 → boolean ValueNode 추가 → Stock→ValueNode 엣지 →
  // 그 ValueNode 를 scrub. 엣지가 붙어 pending 이 된 슬롯에 scrub 이 valid 를
  // 더하면서 pending 을 남겨 두 집합에 동시에 존재했다.
  it('입력 엣지로 pending 이 된 슬롯을 scrub — valid ∩ pending = ∅ 유지', () => {
    env = createTestModelStore({ paused: true });
    const tank = env.modelStore.getState().addStockNode({ label: '탱크' });
    const flag = env.modelStore.getState().addNode({
      label: '플래그',
      unitId: 'bool',
      initialValue: booleanValue(false),
    });
    if (!tank || !flag) throw new Error('add 실패');

    env.modelStore.getState().addEdge({
      from: tank.id,
      to: flag.id,
      shape: { kind: 'none', params: {} },
    });

    const key = outputKey(flag.id, 0);
    // 전제 — 엣지가 붙은 시점에 이 슬롯은 pending. 전제가 깨지면 이 회귀
    // 테스트가 원래 잡으려던 상황을 더 이상 재현하지 못하므로 함께 고정한다.
    expect(env.modelStore.getState().executionState.pendingOutputs.has(key)).toBe(true);

    env.modelStore.getState().scrubInitialValue(flag.id, false);

    const exec = env.modelStore.getState().executionState;
    expect(exec.validOutputs.has(key)).toBe(true);
    expect(exec.pendingOutputs.has(key)).toBe(false);

    assertStructuralInvariants(env.modelStore);
  });
});
