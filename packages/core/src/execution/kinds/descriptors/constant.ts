import type { Node } from '../../../model/index.js';
import { outputKey } from '../../state.js';
import { FREE_FALLBACK } from '../context.js';
import type { NodeKindDescriptor } from '../descriptor.js';

export const constantNodeDescriptor: NodeKindDescriptor<Extract<Node, { kind: 'constant' }>> = {
  kind: 'constant',
  outputsRaw: true,
  canBeFeedbackTarget: false,
  initialValue: (node) => node.value,
  initialValidSlots: () => [0],
  // 상수는 입력을 받지 않는다 — addEdge가 target=Constant 엣지를 거부.
  inputAccepts: () => null,
  inputSlotCount: () => 0,
  referencedKeys: (node) =>
    node.constantKey
      ? [{ kind: 'constant', key: node.constantKey, field: 'constantKey' }]
      : [],
  docNote:
    "A fixed value. Takes no input and supplies the same number every step.",
  outputSlots: (node) => [{ index: 0, value: node.value.kind }],
  outputUnit: () => FREE_FALLBACK,
  // 상수는 incoming을 받지 않는다 — 초기값으로 결정되고 매 step 동일.
  // 슬롯/엣지를 통한 입력이 있더라도 무시하고 자기 value를 유지한다.
  propagate: (node, ctx) => {
    ctx.next[node.id] = node.value;
    ctx.setSlotValid(outputKey(node.id, 0));
  },
};
