import {
  addConditionNode,
  addConstantNode,
  addEdge,
  addExpressionNode,
  addGeneratorNode,
  addObserveNode,
  addStockNode,
  addValueNode,
  createEmptyModel,
  setExecution,
  type Model,
} from '@trama-chain/core';

/**
 * 예제 한 개의 메타데이터 + 모델 빌더.
 *
 * - `build()` 는 *결정적* 이어야 한다 — `createEmptyModel(0)` + 모든 노드/엣지 id
 *   명시. 매 마운트마다 같은 직렬화 결과가 나와야 TramaEditor 의 reconciliation
 *   이 안정적으로 동작한다.
 */
export interface ExampleSpec {
  id: string;
  category: string;
  title: string;
  summary: string;
  build: () => Model;
}

const POS = {
  // 단일 노드
  center: { x: 440, y: 180 },
  // 가로 2개
  left2: { x: 220, y: 180 },
  right2: { x: 660, y: 180 },
  // 가로 3개
  left3: { x: 140, y: 180 },
  mid3: { x: 440, y: 180 },
  right3: { x: 740, y: 180 },
  // 위/아래
  topLeft: { x: 220, y: 90 },
  topRight: { x: 660, y: 90 },
  botLeft: { x: 220, y: 270 },
  botRight: { x: 660, y: 270 },
  // 2-2 격자
  midLeft: { x: 220, y: 180 },
  midRight: { x: 660, y: 180 },
  // 추가 격자
  top3Left: { x: 140, y: 90 },
  top3Mid: { x: 440, y: 90 },
  top3Right: { x: 740, y: 90 },
  bot3Mid: { x: 440, y: 270 },
} as const;

function linear(slope = 1, offset = 0) {
  return { kind: 'linear' as const, params: { slope, offset } };
}

function diminishing(curvature = 0.5) {
  return { kind: 'diminishing' as const, params: { curvature } };
}

function sigmoid(mid = 0.5, k = 8) {
  return { kind: 'sigmoid' as const, params: { mid, k } };
}

function accelerating(curvature = 0.6) {
  return { kind: 'accelerating' as const, params: { curvature } };
}

function inverseU(peak = 0.5, width = 0.35, height = 1) {
  return { kind: 'inverseU' as const, params: { peak, width, height } };
}

function decay(rate = 2) {
  return { kind: 'decay' as const, params: { rate } };
}

function inverse(k = 1) {
  return { kind: 'inverse' as const, params: { k } };
}

function none() {
  return { kind: 'none' as const, params: {} };
}

// ───────────────────────────────────────────────────────────────
// 예제 정의
// ───────────────────────────────────────────────────────────────

export const EXAMPLES: ReadonlyArray<ExampleSpec> = [
  // 01. 수학 — 비례
  {
    id: 'proportion',
    category: '수학',
    title: '정비례 — 가장 단순한 관계',
    summary:
      '두 값을 비례 엣지(slope=1)로 잇는다. 노력을 늘리면 성과도 같은 비율로 늘어난다. 트라마의 “가장 작은 단위”.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_effort',
        label: '노력',
        unitId: 'rating-10',
        initialNumber: 5,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_result',
        label: '성과',
        unitId: 'rating-10',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_effort',
        to: 'n_result',
        shape: linear(1, 0),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 02. 수학·기하 — 원의 넓이
  {
    id: 'circle-area',
    category: '수학·기하',
    title: '원의 넓이 — 상수 × 식 노드',
    summary:
      '반지름 r 과 상수 π 를 식 노드 “π · r²” 에 흘려보낸다. 식 노드의 자유 변수가 그래프 위 다른 노드와 묶이는 가장 기본적인 패턴.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_r',
        label: '반지름 r',
        unitId: 'm',
        initialNumber: 2,
        position: { x: 140, y: 90 },
      });
      m = addConstantNode(m, {
        id: 'n_pi',
        label: 'π',
        value: 3.141592653589793,
        constantKey: 'pi',
        position: { x: 140, y: 270 },
      });
      m = addExpressionNode(m, {
        id: 'n_area',
        label: '면적',
        latex: '\\pi \\cdot r^{2}',
        // fizzex 분석 순서 [...required, ...constants] 와 동일하게 둔다 — `\pi` 는
        // 자유변수가 아니라 상수로 파싱되며 바인딩 이름은 유니코드 'π' (ascii 'pi'
        // 아님). 슬롯 0=r (자유변수), 슬롯 1=π (상수). register-default-kinds.ts 참고.
        variables: ['r', 'π'],
        position: { x: 440, y: 180 },
      });
      m = addValueNode(m, {
        id: 'n_result',
        label: '면적',
        unitId: 'm2',
        initialNumber: 0,
        position: { x: 740, y: 180 },
      });
      m = addEdge(m, { id: 'e_r', from: 'n_r', to: 'n_area', shape: none(), slotIndex: 0 });
      m = addEdge(m, { id: 'e_pi', from: 'n_pi', to: 'n_area', shape: none(), slotIndex: 1 });
      // 식 출력 → 결과 값 노드.
      m = addEdge(m, {
        id: 'e_area',
        from: 'n_area',
        to: 'n_result',
        shape: none(),
        sourceSlotIndex: 0,
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 03. 수학·통계 — 평균 (식 노드)
  {
    id: 'exam-average',
    category: '수학·통계',
    title: '시험 평균 — 식 노드',
    summary:
      '세 과목 점수를 식 노드 “(a + b + c) / 3” 으로 평균낸다. 스칼라 입력 여럿을 한 식에 묶는 가장 단순한 패턴.',
    build: () => {
      let m = createEmptyModel(0);
      // 입력 노드는 박스 아래 슬라이더가 붙으므로 세로 간격을 넉넉히(160px) 둬
      // 슬라이더가 아래 노드 라벨과 겹쳐 조작이 막히지 않게 한다. 중앙은 y=200.
      m = addValueNode(m, {
        id: 'n_kor',
        label: '국어',
        unitId: 'rating-100',
        initialNumber: 82,
        position: { x: 140, y: 40 },
      });
      m = addValueNode(m, {
        id: 'n_eng',
        label: '영어',
        unitId: 'rating-100',
        initialNumber: 74,
        position: { x: 140, y: 200 },
      });
      m = addValueNode(m, {
        id: 'n_math',
        label: '수학',
        unitId: 'rating-100',
        initialNumber: 91,
        position: { x: 140, y: 360 },
      });
      m = addExpressionNode(m, {
        id: 'n_avg',
        label: '평균',
        // 자유변수 a,b,c — 슬롯 0=a(국어), 1=b(영어), 2=c(수학). e 는 오일러 상수로
        // 파싱되므로 변수명에서 회피한다.
        latex: '\\frac{a + b + c}{3}',
        variables: ['a', 'b', 'c'],
        position: { x: 460, y: 200 },
      });
      m = addValueNode(m, {
        id: 'n_result',
        label: '평균',
        unitId: 'rating-100',
        initialNumber: 0,
        position: { x: 740, y: 200 },
      });
      m = addEdge(m, { id: 'e1', from: 'n_kor', to: 'n_avg', shape: none(), slotIndex: 0 });
      m = addEdge(m, { id: 'e2', from: 'n_eng', to: 'n_avg', shape: none(), slotIndex: 1 });
      m = addEdge(m, { id: 'e3', from: 'n_math', to: 'n_avg', shape: none(), slotIndex: 2 });
      m = addEdge(m, {
        id: 'e_avg',
        from: 'n_avg',
        to: 'n_result',
        shape: none(),
        sourceSlotIndex: 0,
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 04. 물리·역학 — 자유낙하 (가속)
  {
    id: 'free-fall',
    category: '물리·역학',
    title: '자유낙하 — accelerating shape',
    summary:
      '시간이 지날수록 속도가 점점 더 빨리 증가한다. 가속 곡선으로 “일정한 외력이 누적되는” 감각을 표현.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_t',
        label: '시간',
        unitId: 'minute',
        initialNumber: 4,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_v',
        label: '낙하 속도',
        unitId: 'mps',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_t',
        to: 'n_v',
        shape: accelerating(0.7),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 05. 물리·광학 — 거리와 밝기 (역제곱 근사)
  {
    id: 'inverse-square-light',
    category: '물리·광학',
    title: '거리와 밝기 — inverse',
    summary:
      '광원으로부터 멀어질수록 체감 밝기는 급격히 줄어든다. inverse shape 으로 역제곱 근사를 표현.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_dist',
        label: '거리',
        unitId: 'm',
        initialNumber: 1,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_bright',
        label: '체감 밝기',
        unitId: 'percentage',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_dist',
        to: 'n_bright',
        shape: inverse(1),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 06. 경제 — 수요와 가격 (반비례)
  {
    id: 'demand-price',
    category: '경제',
    title: '가격이 오르면 수요가 줄어든다',
    summary:
      '가격 → 수요는 일반적으로 우하향. decay shape 으로 “가격이 올라갈수록 수요가 빠르게 식어가는” 모양을 만든다.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_price',
        label: '가격',
        unitId: 'krw',
        initialNumber: 6000,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_demand',
        label: '수요',
        unitId: 'count',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_price',
        to: 'n_demand',
        shape: decay(2.5),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 07. 경제 — 복리 저축 (stock 자기참조 순환)
  {
    id: 'compound-interest',
    category: '경제',
    title: '복리 — 잔액이 잔액을 부른다',
    summary:
      '원금이 잔액(stock)에 들어오고, 잔액은 매 주기 자기 5% 를 이자로 t+1 되먹여 누적한다. 잔액 → 이자(×0.05) → 잔액 유입의 순환 — 펄스가 한 바퀴 돌 때마다 불어난다.',
    build: () => {
      let m = createEmptyModel(0);
      // 원금(value) — ▶ 시 시드되어 잔액에 초기 자본을 한 번 주입하며 순환을 시작시킨다.
      m = addValueNode(m, {
        id: 'n_seed',
        label: '원금',
        unitId: 'krw',
        initialNumber: 1_000_000,
        position: { x: 120, y: 180 },
      });
      // 잔액(stock) — 유입을 누적. 원금 + 매 주기 이자가 slot 0(가산)으로 들어온다.
      m = addStockNode(m, {
        id: 'n_bal',
        label: '잔액',
        unitId: 'krw',
        initialLevel: 0,
        position: { x: 440, y: 180 },
        isFocal: true,
      });
      // 이자 = 잔액 × 0.05.
      m = addExpressionNode(m, {
        id: 'n_interest',
        label: '이자',
        latex: 'b \\cdot 0.05',
        variables: ['b'],
        position: { x: 740, y: 320 },
      });
      // 원금 → 잔액 유입(lag0, 1회 주입).
      m = addEdge(m, { id: 'e_seed', from: 'n_seed', to: 'n_bal', shape: none(), slotIndex: 0 });
      // 잔액 level → 이자식 b (lag0).
      m = addEdge(m, {
        id: 'e_lvl',
        from: 'n_bal',
        to: 'n_interest',
        shape: none(),
        slotIndex: 0,
        sourceSlotIndex: 0,
      });
      // 이자 → 잔액 유입(slot 0 가산), t+1 되먹임 — 이 엣지가 순환을 닫는다.
      m = addEdge(m, {
        id: 'e_int',
        from: 'n_interest',
        to: 'n_bal',
        shape: none(),
        slotIndex: 0,
        sourceSlotIndex: 0,
        lag: 1,
      });
      return setExecution(m, { steps: 1, stepUnit: 'year' });
    },
  },

  // 08. 심리·학습 — 학습 곡선 (체감)
  {
    id: 'learning-curve',
    category: '심리·학습',
    title: '학습 곡선 — 처음엔 빨리, 나중엔 천천히',
    summary:
      '연습량이 늘수록 숙련도 향상폭은 줄어든다. diminishing shape 으로 한계 효용을 표현.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_practice',
        label: '연습량',
        unitId: 'hour',
        initialNumber: 6,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_skill',
        label: '숙련도',
        unitId: 'rating-10',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_practice',
        to: 'n_skill',
        shape: diminishing(0.6),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 09. 심리 — Yerkes-Dodson (역U)
  {
    id: 'yerkes-dodson',
    category: '심리',
    title: 'Yerkes-Dodson — 너무 긴장해도, 너무 풀어도 안 된다',
    summary:
      '각성/긴장이 적당해야 성과가 최고치. inverseU shape 으로 “중간이 가장 좋은” 관계를 시각화.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_arousal',
        label: '긴장도',
        unitId: 'stress',
        initialNumber: 5,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_perf',
        label: '수행 성과',
        unitId: 'rating-10',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_arousal',
        to: 'n_perf',
        shape: inverseU(0.5, 0.4, 1),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 10. 공부 — 공부시간 vs 점수 (S자)
  {
    id: 'study-score',
    category: '공부·일상',
    title: '공부시간 vs 점수 — S자 곡선',
    summary:
      '안 하면 0 점, 어느 시점에 급상승, 그 뒤 만점에 수렴. sigmoid 가 “어느 순간 폭발하는” 학습 임계를 표현.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_study',
        label: '공부 시간',
        unitId: 'hour',
        initialNumber: 5,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_score',
        label: '점수',
        unitId: 'rating-100',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_study',
        to: 'n_score',
        shape: sigmoid(0.5, 10),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 11. 요리 — 면 익힘 (조건 분기)
  {
    id: 'noodle-cook',
    category: '요리·일상',
    title: '면 익힘 — condition 노드',
    summary:
      '조리 시간이 3분을 넘으면 “익음” 으로 바뀐다. condition 노드로 임계 기반 분기를 표현하는 가장 작은 예.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_time',
        label: '조리 시간',
        unitId: 'minute',
        initialNumber: 4,
        position: POS.left3,
      });
      m = addConditionNode(m, {
        id: 'n_cond',
        label: '3분 초과?',
        operator: '>',
        threshold: 3,
        position: POS.mid3,
      });
      m = addValueNode(m, {
        id: 'n_done',
        label: '익음 여부',
        unitId: 'percentage',
        initialNumber: 0,
        position: POS.right3,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_time',
        to: 'n_cond',
        shape: none(),
      });
      m = addEdge(m, {
        id: 'e2',
        from: 'n_cond',
        to: 'n_done',
        shape: linear(1, 0),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 12. 운동 — 칼로리 누적 (generator + stock)
  {
    id: 'calorie-burn',
    category: '운동·일상',
    title: '칼로리 누적 — generator 가 stock 에 흘러든다',
    summary:
      'generator 가 매 틱 일정 칼로리를 발산하고, stock 노드가 시간에 따라 그 합을 쌓는다. 흐름→저장 의 가장 흔한 패턴.',
    build: () => {
      let m = createEmptyModel(0);
      m = addGeneratorNode(m, {
        id: 'n_gen',
        label: '분당 소모',
        params: { kind: 'counter', start: 8, step: 0 },
        position: POS.left2,
      });
      m = addStockNode(m, {
        id: 'n_stock',
        label: '누적 칼로리',
        unitId: 'count',
        initialLevel: 0,
        position: POS.right2,
        isFocal: true,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_gen',
        to: 'n_stock',
        shape: linear(1, 0),
      });
      return setExecution(m, { steps: 30, stepUnit: 'minute' });
    },
  },

  // 13. 비즈니스 — 광고비 vs 매출
  {
    id: 'ad-spend',
    category: '비즈니스',
    title: '광고비 vs 매출 — 결국 둔해진다',
    summary:
      '광고비가 늘수록 매출도 늘지만, 어느 지점부터 추가 효과는 미미. diminishing 으로 한계 효용을 표현.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_ad',
        label: '월 광고비',
        unitId: 'krw',
        initialNumber: 3_000_000,
        position: POS.left2,
      });
      m = addValueNode(m, {
        id: 'n_rev',
        label: '월 매출',
        unitId: 'krw',
        initialNumber: 0,
        position: POS.right2,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_ad',
        to: 'n_rev',
        shape: diminishing(0.55),
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },

  // 14. 게임/RPG — HP/MP 회복과 피격
  {
    id: 'rpg-hp',
    category: '게임·RPG',
    title: 'RPG HP — 회복과 피격이 동시에 들어오는 stock',
    summary:
      '매 틱 일정 회복량이 들어오고, 피격이 발생하면 빠지는 typical 풀(pool) 구조. generator 두 개가 같은 stock 으로 합쳐진다.',
    build: () => {
      let m = createEmptyModel(0);
      m = addGeneratorNode(m, {
        id: 'n_heal',
        label: '자연 회복',
        params: { kind: 'counter', start: 3, step: 0 },
        position: POS.topLeft,
      });
      m = addGeneratorNode(m, {
        id: 'n_dmg',
        label: '피격',
        params: { kind: 'counter', start: 5, step: 0 },
        position: POS.botLeft,
      });
      m = addStockNode(m, {
        id: 'n_hp',
        label: 'HP',
        unitId: 'count',
        initialLevel: 100,
        capacity: { min: 0, max: 100 },
        position: POS.right2,
        isFocal: true,
      });
      m = addEdge(m, { id: 'e_heal', from: 'n_heal', to: 'n_hp', shape: linear(1, 0) });
      m = addEdge(m, {
        id: 'e_dmg',
        from: 'n_dmg',
        to: 'n_hp',
        shape: linear(1, 0),
        inverted: true,
      });
      return setExecution(m, { steps: 20, stepUnit: null });
    },
  },

  // 15. 수학·수열 — 등차수열 (공차 누적)
  {
    id: 'arithmetic-sequence',
    category: '수학·수열',
    title: '등차수열 — 공차가 매 항 쌓인다',
    summary:
      '초항(stock 초기값)에 매 항 공차 d 가 더해진다. generator 가 일정한 d 를 발산하고 stock 이 누적 — aₙ = a₁ + (n−1)d 가 항별로 자란다.',
    build: () => {
      let m = createEmptyModel(0);
      // 공차 d=2 를 매 틱 일정하게 발산 (step=0 이면 매번 같은 값).
      m = addGeneratorNode(m, {
        id: 'n_d',
        label: '공차 d',
        params: { kind: 'counter', start: 2, step: 0 },
        position: POS.left2,
      });
      // 초항 a₁=3 을 stock 초기값으로. 매 항 d 가 누적되어 등차수열을 만든다.
      m = addStockNode(m, {
        id: 'n_an',
        label: '항 aₙ',
        unitId: 'count',
        initialLevel: 3,
        position: POS.right2,
        isFocal: true,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_d',
        to: 'n_an',
        shape: linear(1, 0),
      });
      return setExecution(m, { steps: 7, stepUnit: null });
    },
  },

  // 16. 수학·삼각함수 — 단진동 (sine generator)
  {
    id: 'harmonic-motion',
    category: '수학·삼각함수',
    title: '단진동 — y = A·sin(ωt)',
    summary:
      'sine generator 가 진폭 A, 각속도 ω 의 사인파를 발산하고 observe 노드가 파형을 비춘다. 주기 T = 2π/ω — 진동·주기현상의 기본형.',
    build: () => {
      let m = createEmptyModel(0);
      m = addGeneratorNode(m, {
        id: 'n_wave',
        label: '사인파',
        params: { kind: 'sine', amplitude: 5, omega: 0.4 },
        position: POS.left2,
      });
      m = addObserveNode(m, {
        id: 'n_obs',
        label: '변위',
        position: POS.right2,
        isFocal: true,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_wave',
        to: 'n_obs',
        shape: none(),
      });
      return setExecution(m, { steps: 32, stepUnit: null });
    },
  },

  // 17. 수학·미적분 — 적분으로서의 거리 (가속도→속도→위치)
  {
    id: 'integral-distance',
    category: '수학·미적분',
    title: '적분 = 거리 — 가속도→속도→위치 2단 누적',
    summary:
      '일정 가속도가 속도(stock)에 쌓여 v=at, 그 속도가 다시 위치(stock)에 쌓여 x=½at². stock 누적이 곧 적분 — 두 번 적분하면 거리가 나온다.',
    build: () => {
      let m = createEmptyModel(0);
      // 일정 가속도 a=2 를 매 틱 발산.
      m = addGeneratorNode(m, {
        id: 'n_a',
        label: '가속도 a',
        params: { kind: 'counter', start: 2, step: 0 },
        position: POS.left3,
      });
      // 속도 = ∫a dt (가속도 누적).
      m = addStockNode(m, {
        id: 'n_v',
        label: '속도 v',
        unitId: 'mps',
        initialLevel: 0,
        position: POS.mid3,
      });
      // 위치 = ∫v dt (속도 누적).
      m = addStockNode(m, {
        id: 'n_x',
        label: '위치 x',
        unitId: 'm',
        initialLevel: 0,
        position: POS.right3,
        isFocal: true,
      });
      m = addEdge(m, { id: 'e_av', from: 'n_a', to: 'n_v', shape: linear(1, 0) });
      // 속도 stock level → 위치 stock 누적. stock→stock 직접 적분.
      m = addEdge(m, {
        id: 'e_vx',
        from: 'n_v',
        to: 'n_x',
        shape: none(),
        slotIndex: 0,
        sourceSlotIndex: 0,
      });
      return setExecution(m, { steps: 12, stepUnit: null });
    },
  },

  // 18. 수학·지수 — 반감기 (stock self-loop 감산)
  {
    id: 'half-life',
    category: '수학·지수',
    title: '반감기 — 매 주기 절반이 사라진다',
    summary:
      '잔존량(stock)이 매 주기 자기 절반을 덜어낸다. 잔존량 → “n·0.5” → 잔존량 감산(t+1)의 순환 — Nₜ = N₀·(½)ᵗ 의 지수 감소.',
    build: () => {
      let m = createEmptyModel(0);
      // 초기량 N₀=1024 — 매 주기 절반씩 줄어 7스텝이면 8 까지 떨어진다.
      m = addStockNode(m, {
        id: 'n_amount',
        label: '잔존량 N',
        unitId: 'count',
        initialLevel: 1024,
        position: POS.left2,
        isFocal: true,
      });
      // 감소량 = N · 0.5.
      m = addExpressionNode(m, {
        id: 'n_half',
        label: '감소량',
        latex: 'n \\cdot 0.5',
        variables: ['n'],
        position: POS.right2,
      });
      // 잔존량 level → 감소량식 n (lag0).
      m = addEdge(m, {
        id: 'e_lvl',
        from: 'n_amount',
        to: 'n_half',
        shape: none(),
        slotIndex: 0,
        sourceSlotIndex: 0,
      });
      // 감소량 → 잔존량 감산(inverted), t+1 되먹임 — 이 엣지가 순환을 닫는다.
      m = addEdge(m, {
        id: 'e_dec',
        from: 'n_half',
        to: 'n_amount',
        shape: none(),
        slotIndex: 0,
        sourceSlotIndex: 0,
        inverted: true,
        lag: 1,
      });
      return setExecution(m, { steps: 7, stepUnit: null });
    },
  },

  // 19. 수학·확률통계 — 정규분포 샘플링
  {
    id: 'normal-sampling',
    category: '수학·확률통계',
    title: '정규분포 — 평균 근처에 모이는 난수',
    summary:
      'normal generator 가 평균 μ, 표준편차 σ 의 종 모양 난수를 매 틱 뽑고 observe 가 시계열로 비춘다. 대부분 μ 근처, 가끔 멀리 — 무작위지만 seed 로 재현 가능.',
    build: () => {
      let m = createEmptyModel(0);
      m = addGeneratorNode(m, {
        id: 'n_rng',
        label: '정규난수',
        params: { kind: 'normal', mean: 50, stdev: 12, seed: 42 },
        position: POS.left2,
      });
      m = addObserveNode(m, {
        id: 'n_obs',
        label: '표본값',
        position: POS.right2,
        isFocal: true,
      });
      m = addEdge(m, {
        id: 'e1',
        from: 'n_rng',
        to: 'n_obs',
        shape: none(),
      });
      return setExecution(m, { steps: 40, stepUnit: null });
    },
  },

  // 20. 수학·함수 — 이차함수 (식 노드)
  {
    id: 'quadratic',
    category: '수학·함수',
    title: '이차함수 — y = x²',
    summary:
      'x 를 식 노드 “x²” 에 흘려보낸다. x 를 키우면 y 는 제곱으로 가파르게 자란다 — 가장 단순한 비선형 함수.',
    build: () => {
      let m = createEmptyModel(0);
      m = addValueNode(m, {
        id: 'n_x',
        label: 'x',
        unitId: 'count',
        initialNumber: 3,
        position: POS.left3,
      });
      m = addExpressionNode(m, {
        id: 'n_sq',
        label: 'x²',
        latex: 'x^{2}',
        variables: ['x'],
        position: POS.mid3,
      });
      m = addValueNode(m, {
        id: 'n_y',
        label: 'y',
        unitId: 'count',
        initialNumber: 0,
        position: POS.right3,
      });
      m = addEdge(m, { id: 'e_x', from: 'n_x', to: 'n_sq', shape: none(), slotIndex: 0 });
      m = addEdge(m, {
        id: 'e_y',
        from: 'n_sq',
        to: 'n_y',
        shape: none(),
        sourceSlotIndex: 0,
      });
      return setExecution(m, { steps: 1, stepUnit: null });
    },
  },
];
