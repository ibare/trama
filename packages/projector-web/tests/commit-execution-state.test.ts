import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExecutionState } from '@trama-chain/core';
import { numericValue } from '@trama-chain/core';
import { commitExecutionState } from '../src/store/execution-commit.js';

/**
 * `commitExecutionState` 의 핵심 invariant — partial 갱신은 명시되지 않은 필드를
 * prev 에서 그대로 이어받는다. 이 보존 보장이 깨지면 model-store 의 11 자리
 * setState 호출이 누적 상태(observeBuffers, generatorRuntime, stockRuntime,
 * simulationTimeMs 등) 를 리셋하는 사고로 이어진다.
 *
 * ExecutionState 에 새 필드가 추가될 때 호출자가 한 군데라도 명시를 빼먹으면,
 * 그 자리만 silent reset 이 발생하던 패턴 (감사 §6.2 (e)) 의 회귀 방지망.
 */
function makeFullState(): ExecutionState {
  return {
    values: { n1: numericValue(1) },
    sequenceOutputs: { 'n1:1': { kind: 'sequence', samples: [] } },
    validOutputs: new Set(['n1:0']),
    pendingOutputs: new Set(['n2:0']),
    invalidReasons: {},
    observeBuffers: {},
    observeExtractionRuntime: { n1: { lastEmitTimeMs: 42 } },
    generatorRuntime: {},
    stockRuntime: {},
    simulationTimeMs: 1000,
  };
}

describe('commitExecutionState', () => {
  it('빈 partial — prev 의 모든 필드를 그대로 반환', () => {
    const prev = makeFullState();
    const next = commitExecutionState(prev, {});
    expect(next.values).toBe(prev.values);
    expect(next.sequenceOutputs).toBe(prev.sequenceOutputs);
    expect(next.validOutputs).toBe(prev.validOutputs);
    expect(next.pendingOutputs).toBe(prev.pendingOutputs);
    expect(next.invalidReasons).toBe(prev.invalidReasons);
    expect(next.observeBuffers).toBe(prev.observeBuffers);
    expect(next.observeExtractionRuntime).toBe(prev.observeExtractionRuntime);
    expect(next.generatorRuntime).toBe(prev.generatorRuntime);
    expect(next.stockRuntime).toBe(prev.stockRuntime);
    expect(next.simulationTimeMs).toBe(prev.simulationTimeMs);
  });

  it('partial 명시 필드만 교체, 그 외는 prev 와 동일 참조', () => {
    const prev = makeFullState();
    const newValues = { n1: numericValue(2) };
    const next = commitExecutionState(prev, { values: newValues });
    expect(next.values).toBe(newValues);
    // 나머지 9 필드는 prev 참조 그대로
    expect(next.sequenceOutputs).toBe(prev.sequenceOutputs);
    expect(next.validOutputs).toBe(prev.validOutputs);
    expect(next.pendingOutputs).toBe(prev.pendingOutputs);
    expect(next.invalidReasons).toBe(prev.invalidReasons);
    expect(next.observeBuffers).toBe(prev.observeBuffers);
    expect(next.observeExtractionRuntime).toBe(prev.observeExtractionRuntime);
    expect(next.generatorRuntime).toBe(prev.generatorRuntime);
    expect(next.stockRuntime).toBe(prev.stockRuntime);
    expect(next.simulationTimeMs).toBe(prev.simulationTimeMs);
  });

  it('10 필드 각각 단독 갱신 — 명시된 필드만 교체, 나머지 보존', () => {
    const prev = makeFullState();
    const updates: Array<{ key: keyof ExecutionState; value: unknown }> = [
      { key: 'values', value: { x: numericValue(9) } },
      { key: 'sequenceOutputs', value: {} },
      { key: 'validOutputs', value: new Set<string>() },
      { key: 'pendingOutputs', value: new Set(['z:0']) },
      { key: 'invalidReasons', value: {} },
      { key: 'observeBuffers', value: {} },
      { key: 'observeExtractionRuntime', value: {} },
      { key: 'generatorRuntime', value: {} },
      { key: 'stockRuntime', value: {} },
      { key: 'simulationTimeMs', value: 9999 },
    ];
    for (const { key, value } of updates) {
      const next = commitExecutionState(prev, {
        [key]: value,
      } as Partial<ExecutionState>);
      expect(next[key]).toBe(value);
      for (const otherKey of Object.keys(prev) as Array<keyof ExecutionState>) {
        if (otherKey === key) continue;
        expect(next[otherKey]).toBe(prev[otherKey]);
      }
    }
  });

  it('prev 객체는 mutate 되지 않는다 — 새 객체 반환', () => {
    const prev = makeFullState();
    const snapshot = { ...prev };
    const next = commitExecutionState(prev, { simulationTimeMs: 5 });
    expect(next).not.toBe(prev);
    // prev 의 모든 키가 snapshot 시점 값과 같음
    for (const k of Object.keys(snapshot) as Array<keyof ExecutionState>) {
      expect(prev[k]).toBe(snapshot[k]);
    }
  });

  // ── valid ↔ pending 상호 배타 (core ExecutionState 규약) ──────────────
  //
  // 한 슬롯이 두 집합에 동시에 들어가면 다운스트림이 같은 슬롯을 "값 있음" 과
  // "첫 신호 미도착" 으로 동시에 읽는다. commitExecutionState 가 결합 시점에
  // 정리하고, 정리했다는 사실을 경고로 남긴다.
  describe('valid ↔ pending 상호 배타', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('겹침이 없으면 두 집합의 참조를 그대로 둔다', () => {
      const prev = makeFullState();
      const validOutputs = new Set(['n1:0', 'n3:0']);
      const next = commitExecutionState(prev, { validOutputs });
      expect(next.validOutputs).toBe(validOutputs);
      expect(next.pendingOutputs).toBe(prev.pendingOutputs);
    });

    it('이번에 valid 가 붙은 슬롯 — pending 에서 뺀다', () => {
      const prev = makeFullState(); // pending: n2:0
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const next = commitExecutionState(prev, {
        validOutputs: new Set(['n1:0', 'n2:0']),
      });

      expect(next.validOutputs.has('n2:0')).toBe(true);
      expect(next.pendingOutputs.has('n2:0')).toBe(false);
      expect(warn).toHaveBeenCalledOnce();
    });

    it('이번에 pending 이 붙은 슬롯 — valid 에서 뺀다', () => {
      const prev = makeFullState(); // valid: n1:0
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const next = commitExecutionState(prev, {
        pendingOutputs: new Set(['n1:0']),
      });

      expect(next.pendingOutputs.has('n1:0')).toBe(true);
      expect(next.validOutputs.has('n1:0')).toBe(false);
      expect(warn).toHaveBeenCalledOnce();
    });

    it('두 집합을 건드리지 않는 partial 은 검사도 하지 않는다', () => {
      // prev 가 이미 어긋나 있어도 관여하지 않는다 — 이 커밋의 책임이 아니다.
      const prev: ExecutionState = {
        ...makeFullState(),
        validOutputs: new Set(['n9:0']),
        pendingOutputs: new Set(['n9:0']),
      };
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const next = commitExecutionState(prev, { simulationTimeMs: 7 });

      expect(next.validOutputs).toBe(prev.validOutputs);
      expect(next.pendingOutputs).toBe(prev.pendingOutputs);
      expect(warn).not.toHaveBeenCalled();
    });
  });
});
