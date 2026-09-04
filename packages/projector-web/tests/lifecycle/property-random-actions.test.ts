import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { serializeTrama, modelToDocument } from '@trama-chain/core';
import { createTestModelStore } from '../helpers/test-model-store.js';
import { assertStructuralInvariants } from '../helpers/invariants.js';
import { applyAction, actionSeqArbitrary } from '../helpers/property-actions.js';

/**
 * L3 — 무작위 액션 시퀀스 property-based 테스트.
 *
 * 의도: L1/L2 가 *사람이 짠 시나리오* 라면 L3 는 *fast-check 가 자동으로 깨는
 * 케이스 찾기*. invariant 가 곧 "trama 의 정상 동작 정의" — 깨지면 미지 버그.
 *
 * 시간 축 (play/advance/pulse cascade) 은 *정적 시점* 만 검증 — fakeTimeline +
 * flushFrame 통합은 후속 단계. 현 버전은 store mutation 시퀀스의 *구조적 정합*
 * 과 *결정론* 자동 사냥.
 *
 * fast-check 가 invariant 위반 발견 시 자동 shrink — 최소 reproducer 액션 시퀀스로
 * 줄여 fail 리포트. 그 시퀀스를 그대로 L1/L2 시나리오로 박제하면 회귀 보호.
 */
/**
 * property 실행 시드. 고정하지 않으면 실행마다 다른 시퀀스가 나와, 깨졌을 때 그대로
 * 재현할 수가 없다 ([[C6-testing]] — 테스트는 결정론적이어야 한다).
 *
 * 대신 랜덤 탐색으로 새 케이스를 사냥하는 성질은 사라진다. 탐색이 필요하면 이 값을
 * 일시적으로 바꿔 돌리고, 그때 깨진 시퀀스는 L1/L2 시나리오로 박제한다 — 시드를
 * 갈아 끼워 초록을 만드는 용도로 쓰지 않는다.
 */
const PROPERTY_SEED = 20260904;

describe('L3 무작위 액션 시퀀스 (fast-check)', () => {
  // ───────────────────────────────────────────────────────────────
  // property 1 — 구조적 invariant
  // ───────────────────────────────────────────────────────────────

  it('어떤 액션 시퀀스를 적용해도 구조적 invariant 유지', () => {
    fc.assert(
      fc.property(actionSeqArbitrary(40), (actions) => {
        const env = createTestModelStore({ paused: true });
        try {
          for (const action of actions) {
            applyAction(env, action);
            // 매 액션 후 8 구조적 invariant 검증 (orphan / 정합 / round-trip 등).
            assertStructuralInvariants(env.modelStore);
          }
        } finally {
          env.dispose();
        }
      }),
      {
        // dev/CI 환경 모두에서 적당히 — 1000 정도면 트리 covered.
        numRuns: 200,
        seed: PROPERTY_SEED,
      },
    );
  });

  // ───────────────────────────────────────────────────────────────
  // property 2 — 결정론 (같은 시퀀스 2회 동일 결과)
  // ───────────────────────────────────────────────────────────────

  it('같은 액션 시퀀스 두 번 실행 — 같은 nodes/edges 구조 (id/timestamp 정규화)', () => {
    fc.assert(
      fc.property(actionSeqArbitrary(20), (actions) => {
        const run = (): string => {
          const env = createTestModelStore({ paused: true });
          try {
            for (const action of actions) {
              applyAction(env, action);
            }
            // createEmptyModel 의 model.id 는 random — wall clock 의 timestamp 도
            // 다름. 두 실행 비교에서는 id/timestamp 정규화 (구조적 동일성만).
            const doc = modelToDocument(env.modelStore.getState().model);
            const normalized = {
              ...doc,
              id: 'mdl-fixed',
              createdAt: 0,
              updatedAt: 0,
            };
            return serializeTrama(normalized);
          } finally {
            env.dispose();
          }
        };

        const a = run();
        const b = run();
        expect(a).toBe(b);
      }),
      { numRuns: 100, seed: PROPERTY_SEED },
    );
  });

  // ───────────────────────────────────────────────────────────────
  // property 3 — reset 후 동일성
  // ───────────────────────────────────────────────────────────────

  it('reset 후 simulationTimeMs === 0, model 무변경', () => {
    fc.assert(
      fc.property(actionSeqArbitrary(20), (actions) => {
        const env = createTestModelStore({ paused: true });
        try {
          for (const action of actions) {
            applyAction(env, action);
          }
          const modelBefore = serializeTrama(
            modelToDocument(env.modelStore.getState().model),
          );

          env.modelStore.getState().resetSimulation();

          // reset 은 model 을 보존 (nodes/edges/initialValue 그대로).
          const modelAfter = serializeTrama(
            modelToDocument(env.modelStore.getState().model),
          );
          // updatedAt / createdAt 정규화 — wall clock drift 차이만 다를 가능성.
          const norm = (s: string) =>
            s
              .replace(/"createdAt":\s*\d+/, '"createdAt":0')
              .replace(/"updatedAt":\s*\d+/, '"updatedAt":0');
          expect(norm(modelAfter)).toBe(norm(modelBefore));

          expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);

          assertStructuralInvariants(env.modelStore);
        } finally {
          env.dispose();
        }
      }),
      { numRuns: 50, seed: PROPERTY_SEED },
    );
  });

  // ───────────────────────────────────────────────────────────────
  // property 4 — paused 중에는 simulationTimeMs 변화 없음
  // ───────────────────────────────────────────────────────────────

  it('paused === true 동안 simulationTimeMs 변화 없음', () => {
    fc.assert(
      fc.property(actionSeqArbitrary(20), (actions) => {
        const env = createTestModelStore({ paused: true });
        try {
          // play 액션은 필터 — paused 유지 보장.
          const safeActions = actions.filter(
            (a) => a.kind !== 'play' && a.kind !== 'reset',
          );
          for (const action of safeActions) {
            applyAction(env, action);
            expect(env.modelStore.getState().executionState.simulationTimeMs).toBe(0);
          }
        } finally {
          env.dispose();
        }
      }),
      { numRuns: 50, seed: PROPERTY_SEED },
    );
  });
});
