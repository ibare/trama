import { createDefaultCombinerRegistry, type CombinerRegistry } from './combiners/index.js';
import { createDefaultConstantRegistry, type ConstantRegistry } from './constants/index.js';
import { defaultNodeKindRegistry, type NodeKindRegistry } from './execution/index.js';
import { createDefaultShapeRegistry, type ShapeRegistry } from './functions/index.js';
import {
  ConditionOperatorSchema,
  EdgeSchema,
  GeneratorParamsSchema,
  LogicGateOperatorSchema,
  NodeSchema,
  ObserveCapacitySchema,
  ObserveExtractionSchema,
  TramaDocumentSchema,
  ValueSchema,
  type TramaDocument,
} from './schema/document.js';
import { serializeTrama } from './schema/serialize.js';
import { defaultUnitCatalog, type UnitCatalog } from './units/index.js';

/**
 * '@trama-chain/core/spec' — LLM 프롬프트에 그대로 주입하는 문서 명세.
 *
 * 표는 전부 스키마와 레지스트리에서 **파생**한다. 손으로 적은 표가 없으므로 어휘가
 * 바뀌면 문서가 따라 바뀐다 — 문서와 구현이 어긋나는 것을 구조적으로 없앤다. 노드
 * 종류의 의미는 각 디스크립터의 `docNote` 에서 온다.
 *
 * 서술은 영어다(프롬프트 토큰 효율). 예제의 `question`·`label` 은 한국어로 둔다 —
 * 해석되지 않는 자유 문자열이고, 실제로 쓰이는 언어를 보여주는 편이 낫다.
 */

export interface SpecOptions {
  shapeRegistry?: ShapeRegistry;
  combinerRegistry?: CombinerRegistry;
  constantRegistry?: ConstantRegistry;
  unitCatalog?: UnitCatalog;
  nodeKindRegistry?: NodeKindRegistry;
}

export interface SpecExample {
  /** 이 예제가 무엇을 보여주는지(영문 한 줄). */
  title: string;
  doc: TramaDocument;
}

// ── 예제 ────────────────────────────────────────────────────────────────────
// 전부 validateTrama 의 error 진단 0 을 통과해야 한다(테스트로 강제). spec 의
// few-shot 이자 회귀 기준이다. position 은 전부 null — 호스트가 자동 배치로 채운다.

const example = (
  id: string,
  question: string,
  nodes: TramaDocument['nodes'],
  edges: TramaDocument['edges'],
): TramaDocument => ({
  trama: '1',
  id,
  question,
  createdAt: 0,
  updatedAt: 0,
  execution: { steps: 24, stepUnit: null },
  nodes,
  edges,
});

export const SPEC_EXAMPLES: readonly SpecExample[] = [
  {
    title: 'Minimal — a constant feeding a value',
    doc: example(
      'ex-minimal',
      '광고비를 올리면 매출은?',
      [
        {
          kind: 'constant',
          id: 'spend',
          label: '광고비',
          value: { kind: 'numeric', n: 300, unitId: 'free' },
          position: null,
          isFocal: false,
        },
        {
          kind: 'value',
          id: 'sales',
          label: '매출',
          initialValue: { kind: 'numeric', n: 0, unitId: 'free' },
          position: null,
          combiner: 'sum',
          isFocal: true,
        },
      ],
      [
        {
          id: 'e1',
          from: 'spend',
          to: 'sales',
          shape: { kind: 'diminishing', params: { curvature: 0.5 } },
          inverted: false,
          lag: 0,
        },
      ],
    ),
  },
  {
    title: 'Feedback — lag=1 lets a value depend on its own previous step',
    doc: example(
      'ex-feedback',
      '입소문은 어떻게 스스로 커지나?',
      [
        {
          kind: 'value',
          id: 'users',
          label: '사용자',
          initialValue: { kind: 'numeric', n: 100, unitId: 'count' },
          position: null,
          combiner: 'sum',
          isFocal: true,
        },
        {
          kind: 'value',
          id: 'wom',
          label: '입소문',
          initialValue: { kind: 'numeric', n: 0, unitId: 'free' },
          position: null,
          combiner: 'sum',
          isFocal: false,
        },
      ],
      [
        {
          id: 'e1',
          from: 'users',
          to: 'wom',
          shape: { kind: 'linear', params: { slope: 1, offset: 0 } },
          inverted: false,
          lag: 0,
        },
        {
          id: 'e2',
          from: 'wom',
          to: 'users',
          shape: { kind: 'accelerating', params: { curvature: 0.6 } },
          inverted: false,
          lag: 1,
        },
      ],
    ),
  },
  {
    title: 'Stock — slot 0 fills, slot 1 drains, both written as positive amounts',
    doc: example(
      'ex-stock',
      '저수지 수위는 어떻게 변하나?',
      [
        {
          kind: 'generator',
          id: 'rain',
          label: '강수',
          params: { kind: 'pulse', periodMs: 1000, value: 12 },
          position: null,
          isFocal: false,
        },
        {
          kind: 'constant',
          id: 'use',
          label: '취수량',
          value: { kind: 'numeric', n: 5, unitId: 'free' },
          position: null,
          isFocal: false,
        },
        {
          kind: 'stock',
          id: 'reservoir',
          label: '저수지',
          unitId: 'liter',
          initialLevel: 200,
          capacity: { min: 0, max: 1000 },
          position: null,
          isFocal: true,
        },
      ],
      [
        {
          id: 'e1',
          from: 'rain',
          to: 'reservoir',
          shape: { kind: 'none', params: {} },
          inverted: false,
          lag: 0,
          slotIndex: 0,
        },
        {
          id: 'e2',
          from: 'use',
          to: 'reservoir',
          shape: { kind: 'none', params: {} },
          inverted: false,
          lag: 0,
          slotIndex: 1,
        },
      ],
    ),
  },
];

// ── 파생 헬퍼 ───────────────────────────────────────────────────────────────

/**
 * zod object 의 필드를 필수/선택으로 가른다.
 *
 * zod 내부 표현을 읽는 유일한 자리다. 캐스팅을 이 함수 안에 가둬 두어 호출부가
 * 내부 타입을 알 필요가 없게 한다.
 */
function fieldsOf(schema: {
  shape: Record<string, { isOptional(): boolean }>;
}): { required: string[]; optional: string[] } {
  const required: string[] = [];
  const optional: string[] = [];
  for (const [name, field] of Object.entries(schema.shape)) {
    (field.isOptional() ? optional : required).push(name);
  }
  return { required, optional };
}

/** discriminatedUnion 의 각 갈래에서 kind 리터럴과 필드를 뽑는다. */
function nodeKindFields(): Map<string, { required: string[]; optional: string[] }> {
  const out = new Map<string, { required: string[]; optional: string[] }>();
  for (const option of NodeSchema.options) {
    const kind = option.shape.kind.value;
    out.set(kind, fieldsOf(option));
  }
  return out;
}

/**
 * discriminated union 의 갈래들을 `kind` 와 나머지 필드로 적는다. 필드 이름만으로는
 * LLM 이 값의 모양을 알 수 없어서, 스키마가 아는 형태를 그대로 꺼내 보여준다.
 */
function variantsOf(union: {
  options: readonly {
    shape: Record<string, { isOptional(): boolean }> & { kind: { value: string } };
  }[];
}): string[] {
  return union.options.map((option) => {
    const kind = option.shape.kind.value;
    const rest = Object.keys(option.shape).filter((n) => n !== 'kind');
    return rest.length > 0
      ? `\`{ kind: "${kind}", ${rest.join(', ')} }\``
      : `\`{ kind: "${kind}" }\``;
  });
}

const code = (s: string): string => '`' + s + '`';
const list = (xs: readonly string[]): string => xs.map(code).join(', ');

// ── 명세 ────────────────────────────────────────────────────────────────────

/**
 * 안 되는 것의 경계. 형식만 보고는 알 수 없고, LLM 이 반복해서 틀리는 자리들이다.
 * 전부 실제 동작 기준이며 예제와 테스트가 뒷받침한다.
 */
const CONSTRAINTS: readonly string[] = [
  'Edges with `lag: 0` must not form a cycle. A value that depends on itself feeds back with `lag: 1`, which reads the previous step.',
  'Set `position` to `null`. The host lays the graph out; coordinates you invent will overlap.',
  'Every `shape` needs its full params. An empty `{}` is rejected for every shape except `none` — copy the defaults from the Shapes table.',
  'A Condition node does not produce a boolean. It passes its input through when the comparison holds and emits nothing otherwise.',
  'An Average node only accepts a sequence, which comes from output slot 1 of an Observe node. A plain number will not connect.',
  'An Expression node binds nothing automatically. Every free variable *and* every math constant listed in `variables` needs its own incoming edge, and `slotIndex` is that variable position in the array.',
  'A Stock node takes inflow on `slotIndex: 0` and outflow on `slotIndex: 1`. Write both as positive amounts — the slot decides the sign.',
  'Constant and Generator nodes take no data input. An edge into a Constant is rejected outright.',
  'Units are catalog ids, not free text. A `numeric` value with an unknown `unitId` fails validation. Use `free` when the quantity has no natural unit.',
  '`skin` and `visualization` belong to the renderer, not to this schema. The core validates them only when the host supplies a list of allowed keys, so prefer omitting `skin` entirely.',
  'Mark the nodes the reader should look at with `isFocal: true`. A model where nothing is focal has no entry point.',
];

/** 명세 마크다운을 만든다. 레지스트리를 주입하면 확장된 어휘가 그대로 반영된다. */
export function buildTramaSpec(options: SpecOptions = {}): string {
  const shapes = options.shapeRegistry ?? createDefaultShapeRegistry();
  const combiners = options.combinerRegistry ?? createDefaultCombinerRegistry();
  const constants = options.constantRegistry ?? createDefaultConstantRegistry();
  const units = options.unitCatalog ?? defaultUnitCatalog;
  const kinds = options.nodeKindRegistry ?? defaultNodeKindRegistry;

  const fields = nodeKindFields();
  const doc = fieldsOf(TramaDocumentSchema);
  const edge = fieldsOf(EdgeSchema);

  const out: string[] = [];
  const push = (...lines: string[]): void => {
    out.push(...lines);
  };

  push(
    '# Trama document format',
    '',
    'A Trama document is a JSON graph that models how quantities affect one another. Nodes hold values; edges carry a value from one node to another, reshaped by a function. Running the model steps the graph forward and watches the numbers move.',
    '',
    'Emit a single JSON object, nothing else.',
    '',
    '## Top level',
    '',
    `Required: ${list(doc.required)}. ${code('trama')} is always ${code('"1"')}. ${code('question')} is the question the model answers, or ${code('null')}. ${code('createdAt')} and ${code('updatedAt')} are epoch milliseconds. ${code('execution')} is ${code('{ steps, stepUnit }')} — how many steps to run and what one step means (${code('null')} if unitless).`,
    '',
    `Leave out ${list(doc.optional)} — the host fills that in when it renders.`,
    '',
    '## Value and enum shapes',
    '',
    `A value is one of ${variantsOf(ValueSchema).join(' or ')}. ${code('unitId')} is a catalog id (see Units); use ${code('free')} when there is no natural unit.`,
    '',
    `Condition ${code('operator')}: ${list(ConditionOperatorSchema.options)}. Logic gate ${code('operator')}: ${list(LogicGateOperatorSchema.options)}.`,
    '',
    `Observe ${code('capacity')}: ${variantsOf(ObserveCapacitySchema).join(' or ')}. Observe ${code('extraction')}: ${variantsOf(ObserveExtractionSchema).join(' or ')}.`,
    '',
    `Generator ${code('params')} is one of: ${variantsOf(GeneratorParamsSchema).join(', ')}.`,
    '',
    `Stock ${code('capacity')} is ${code('{ min, max }')}, either side ${code('null')} for unbounded. ${code('unitOverride')} narrows the catalog defaults: ${code('{ min?, max?, step?, suffix?, labels? }')}.`,
    '',
    '## Nodes',
    '',
    'Every node carries `kind`, `id`, `label`, `position`, `isFocal`. Optional everywhere: `description`, `displayMode` (`"standard"` | `"compact"`).',
    '',
  );

  for (const kind of kinds.kinds()) {
    const descriptor = kinds.get(kind as never);
    const f = fields.get(kind);
    if (!descriptor || !f) continue;
    const common = new Set(['kind', 'id', 'label', 'position', 'isFocal', 'description', 'displayMode']);
    const own = f.required.filter((n) => !common.has(n));
    const ownOptional = f.optional.filter((n) => !common.has(n));
    push(
      `### ${kind}`,
      '',
      descriptor.docNote,
      '',
      own.length > 0 ? `Also required: ${list(own)}.` : 'No further required fields.',
      ownOptional.length > 0 ? `Optional: ${list(ownOptional)}.` : '',
      '',
    );
  }

  push(
    '## Edges',
    '',
    `Required: ${list(edge.required)}. Optional: ${list(edge.optional)}.`,
    '',
    `${code('from')} and ${code('to')} are node ids. ${code('lag')} is ${code('0')} for same-step flow or ${code('1')} for feedback into the next step. ${code('inverted')} flips the contribution. ${code('slotIndex')} picks the input slot on the target (default ${code('0')}); ${code('sourceSlotIndex')} picks the output slot on the source (default ${code('0')}).`,
    '',
    '## Shapes',
    '',
    'The function on an edge — how the source value is reshaped on its way to the target. `params` must be complete; the defaults below are safe starting points.',
    '',
    '| kind | meaning | default params |',
    '| --- | --- | --- |',
    ...shapes
      .list()
      .map(
        (s) =>
          `| \`${s.key}\` | ${s.labels.en} | \`${JSON.stringify(s.defaultParams)}\` |`,
      ),
    '',
    '## Combiners',
    '',
    'How several incoming contributions merge at one Value node. The combiner must match the value kind.',
    '',
    ...combiners
      .list()
      .map((c) => `- \`${c.key}\` — ${c.labels.en} (${c.valueKind})`),
    '',
    '## Constants',
    '',
    `A Constant node may name a catalog entry with ${code('constantKey')}: ${list(constants.list().map((c) => c.key))}. Omit it for a plain user-supplied number.`,
    '',
    '## Units',
    '',
    `${code('unitId')} inside a numeric value must be one of these: ${units
      .list()
      .map((u) => '`' + u.id + '`')
      .join(', ')}.`,
    '',
    '## Rules',
    '',
    ...CONSTRAINTS.map((r) => `- ${r}`),
    '',
    '## Examples',
    '',
  );

  for (const ex of SPEC_EXAMPLES) {
    push(`### ${ex.title}`, '', '```json', serializeTrama(ex.doc), '```', '');
  }

  // 조건부로 넣은 빈 줄이 겹칠 수 있다. 문단 구분은 남기고 중복만 접는다.
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/**
 * 프롬프트 예산을 가늠하는 크기. 토큰은 4바이트 = 1토큰의 거친 어림이다.
 *
 * 바이트 계산에 TextEncoder 를 쓴다 — core 는 브라우저에서도 로드되므로 Buffer 에
 * 기대지 않는다.
 */
export function specSize(options: SpecOptions = {}): {
  bytes: number;
  approxTokens: number;
} {
  const bytes = new TextEncoder().encode(buildTramaSpec(options)).length;
  return { bytes, approxTokens: Math.ceil(bytes / 4) };
}
