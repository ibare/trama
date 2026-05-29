/**
 * 테스트 setup — trama 의 의도된 console.warn 메시지를 silence.
 *
 * assertEditable() 의 "재생 중에는 모델 편집이 잠겨..." 같은 경고는 *정상 동작*
 * 신호이지만, L3 fast-check 가 800+ runs 동안 같은 메시지를 반복 출력해 stderr
 * 가 가독성을 잃는다. 회귀 보호는 시나리오의 *반환값 검증* (예: addNode 가 null)
 * 으로 이미 보장 — 메시지 자체가 회귀 신호는 아니다.
 *
 * 차단 범위는 *정확히 trama 가 의도적으로 발산하는 메시지 prefix* 만. 그 외
 * console.warn / console.error 는 그대로 통과시켜 진짜 회귀나 React/zod 경고
 * 등은 즉시 보이게 둔다.
 */

const SILENCED_PREFIXES: readonly string[] = [
  '[trama] 재생 중에는 모델 편집이 잠겨',
];

const originalWarn = console.warn.bind(console);
console.warn = (...args: unknown[]): void => {
  const first = args[0];
  if (typeof first === 'string' && SILENCED_PREFIXES.some((p) => first.startsWith(p))) {
    return;
  }
  originalWarn(...args);
};
