import { createDefaultCombinerRegistry, type CombinerRegistry } from './combiners/index.js';
import { createDefaultConstantRegistry, type ConstantRegistry } from './constants/index.js';
import {
  acceptsPortSpec,
  canBeFeedbackTarget,
  getInitialValue,
  getInputAccepts,
  getInputSlotCount,
  getOutputSlots,
  getReferencedKeys,
  isSequencePortSpec,
  type NodeKindRegistry,
  type PortSpec,
} from './execution/index.js';
import { createDefaultShapeRegistry, type ShapeRegistry } from './functions/index.js';
import type { Model, Node } from './model/index.js';
import { documentToModel } from './schema/convert.js';
import { findInstantaneousCycle } from './schema/cycle.js';
import type { TramaDocument } from './schema/document.js';
import { defaultUnitCatalog, type UnitCatalog } from './units/index.js';

/**
 * '@trama-chain/core/validate' — 문서를 진단 목록으로 검사한다.
 *
 * `parseTrama` 는 첫 실패에서 throw 한다. 사람이 고칠 때는 그걸로 충분하지만, LLM 이
 * 생성한 문서를 고쳐 쓰게 하려면 "무엇이 몇 개 어떻게 틀렸는지" 를 한 번에 돌려줘야
 * 한다. 그래서 이 함수는 throw 하지 않고 진단을 모아 반환한다.
 *
 * 검사는 전부 레지스트리·디스크립터 쿼리를 통한다 — 노드 종류별 분기가 이 파일에
 * 없다. 새 종류가 추가되면 디스크립터의 필수 필드가 컴파일을 막고, 검사는 자동으로
 * 새 종류를 덮는다. 종류를 늘리면서 검증만 조용히 빠지는 일을 구조로 막는다.
 */

export interface TramaDiagnostic {
  severity: 'error' | 'warning';
  /** 안정적인 기계 판독용 코드. 재시도 프롬프트의 분류·집계에 쓴다. */
  code: string;
  /** 문서 안의 위치 (예: 'nodes[3].combiner', 'edges[1].to'). */
  path: string;
  /** 영문 한 문장. LLM 재시도 프롬프트에 그대로 붙일 수 있게 쓴다. */
  message: string;
}

export interface ValidateOptions {
  shapeRegistry?: ShapeRegistry;
  combinerRegistry?: CombinerRegistry;
  constantRegistry?: ConstantRegistry;
  unitCatalog?: UnitCatalog;
  nodeKindRegistry?: NodeKindRegistry;
  /**
   * projector 가 소유한 어휘 — core 는 이 키들을 모른다.
   * 주입된 경우에만 검사한다. 없으면 해당 검사를 건너뛴다.
   */
  allowedSkinKinds?: readonly string[];
  allowedVisualizations?: readonly string[];
  /** 이 값을 넘는 steps 는 경고. 기본 10000. */
  maxSteps?: number;
}

const DEFAULT_MAX_STEPS = 10_000;

export function validateTrama(
  doc: TramaDocument,
  options: ValidateOptions = {},
): TramaDiagnostic[] {
  const shapes = options.shapeRegistry ?? createDefaultShapeRegistry();
  const combiners = options.combinerRegistry ?? createDefaultCombinerRegistry();
  const constants = options.constantRegistry ?? createDefaultConstantRegistry();
  const units = options.unitCatalog ?? defaultUnitCatalog;
  const kinds = options.nodeKindRegistry;
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;

  const out: TramaDiagnostic[] = [];
  const err = (code: string, path: string, message: string): void => {
    out.push({ severity: 'error', code, path, message });
  };
  const warn = (code: string, path: string, message: string): void => {
    out.push({ severity: 'warning', code, path, message });
  };

  // ── 1. 구조 — id 중복과 참조 무결성 ──────────────────────────────────────
  // Model 변환보다 먼저 본다. 중복 id 문서를 변환하면 nodes 는 덮어써지는데
  // nodeOrder 에는 두 번 들어가 무결성이 깨진 Model 이 나온다.
  const nodeIds = new Set<string>();
  let duplicateIds = false;
  doc.nodes.forEach((n, i) => {
    if (nodeIds.has(n.id)) {
      duplicateIds = true;
      err('duplicate-node-id', `nodes[${i}].id`, `Duplicate node id "${n.id}".`);
    } else nodeIds.add(n.id);
  });
  const edgeIds = new Set<string>();
  doc.edges.forEach((e, i) => {
    if (edgeIds.has(e.id)) {
      duplicateIds = true;
      err('duplicate-edge-id', `edges[${i}].id`, `Duplicate edge id "${e.id}".`);
    } else edgeIds.add(e.id);
  });

  const danglingEdges = new Set<number>();
  doc.edges.forEach((e, i) => {
    if (!nodeIds.has(e.from)) {
      danglingEdges.add(i);
      err(
        'edge-dangling',
        `edges[${i}].from`,
        `Edge "${e.id}" starts at "${e.from}", which is not a node in this document.`,
      );
    }
    if (!nodeIds.has(e.to)) {
      danglingEdges.add(i);
      err(
        'edge-dangling',
        `edges[${i}].to`,
        `Edge "${e.id}" ends at "${e.to}", which is not a node in this document.`,
      );
    }
  });

  // ── 2. 즉시 사이클 ──────────────────────────────────────────────────────
  // 포트 스펙 검사보다 먼저다. passthrough 노드의 스펙 해석은 source 를 따라
  // 재귀하므로, observe → observe 처럼 사이클이 있으면 스택이 무너진다.
  const cycle = findInstantaneousCycle(doc);
  if (cycle) {
    err(
      'instantaneous-cycle',
      'edges',
      `Instantaneous (lag=0) cycle: ${cycle.join(' -> ')}. Feedback must use lag=1.`,
    );
  }

  // ── 3. 노드 — 참조 키와 단위 ────────────────────────────────────────────
  doc.nodes.forEach((n, i) => {
    const node = n as Node;
    for (const ref of getReferencedKeys(node, kinds)) {
      const path = `nodes[${i}].${ref.field}`;
      switch (ref.kind) {
        case 'combiner': {
          if (!combiners.has(ref.key)) {
            err('unknown-combiner', path, `Unknown combiner "${ref.key}".`);
          } else if (!combiners.getOfKind(ref.key, ref.valueKind)) {
            err(
              'combiner-kind-mismatch',
              path,
              `Combiner "${ref.key}" does not apply to ${ref.valueKind} values.`,
            );
          }
          break;
        }
        case 'constant': {
          if (!constants.has(ref.key)) {
            err('unknown-constant-key', path, `Unknown constant key "${ref.key}".`);
          }
          break;
        }
        case 'skin': {
          if (options.allowedSkinKinds && !options.allowedSkinKinds.includes(ref.key)) {
            err('unknown-skin', path, `Unknown skin "${ref.key}".`);
          }
          break;
        }
        case 'visualization': {
          if (
            options.allowedVisualizations &&
            !options.allowedVisualizations.includes(ref.key)
          ) {
            err('unknown-visualization', path, `Unknown visualization "${ref.key}".`);
          }
          break;
        }
        default: {
          const never: never = ref;
          void never;
        }
      }
    }

    const initial = getInitialValue(node, kinds);
    if (initial?.kind === 'numeric' && !units.has(initial.unitId)) {
      err('unknown-unit', `nodes[${i}]`, `Unknown unit "${initial.unitId}".`);
    }

    if (n.position === null) {
      warn(
        'missing-position',
        `nodes[${i}].position`,
        `Node "${n.id}" has no position and will not be drawn.`,
      );
    }
  });

  // ── 4. 엣지 ─────────────────────────────────────────────────────────────
  // 그래프 쿼리는 Model 을 요구한다. 구조가 깨진 문서는 변환하지 않는다.
  const model: Model | null =
    duplicateIds || danglingEdges.size > 0 ? null : documentToModel(doc);
  /**
   * passthrough 노드(Observe) 의 포트 스펙은 source 를 따라 재귀 해석된다. 사이클이
   * 있는 문서에 model 을 넘기면 그 재귀가 끝나지 않는다 — parse 는 사이클에서 먼저
   * throw 해 닿지 않지만 진단을 모으는 이쪽은 닿는다. model 을 요구하는 쿼리는
   * 사이클이 없을 때만 쓴다.
   */
  const graphSafe = model !== null && cycle === null;

  doc.edges.forEach((e, i) => {
    const shape = shapes.get(e.shape.kind);
    if (!shape) {
      err('unknown-shape', `edges[${i}].shape.kind`, `Unknown shape "${e.shape.kind}".`);
    } else {
      const parsed = shape.paramsSchema.safeParse(e.shape.params);
      if (!parsed.success) {
        const issues = parsed.error.issues
          .slice(0, 3)
          .map((issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`)
          .join('; ');
        err(
          'invalid-shape-params',
          `edges[${i}].shape.params`,
          `Invalid params for shape "${e.shape.kind}": ${issues}.`,
        );
      }
    }

    if (!model || danglingEdges.has(i)) return;
    const source = model.nodes[e.from];
    const target = model.nodes[e.to];
    if (!source || !target) return;

    // 아래 두 쿼리는 model 을 넘기지 않는다 — arity 와 피드백 적격성은 그래프를
    // 따라가지 않고 노드 자신만으로 결정되므로 사이클 문서에서도 안전하다.
    const slot = e.slotIndex ?? 0;
    const slotCount = getInputSlotCount(target, kinds);
    if (slotCount === 0) {
      err(
        'input-not-accepted',
        `edges[${i}].to`,
        `Node "${target.id}" (${target.kind}) accepts no input, but an edge targets it.`,
      );
    } else if (slotCount !== null && slot >= slotCount) {
      err(
        'slot-out-of-range',
        `edges[${i}].slotIndex`,
        `Node "${target.id}" (${target.kind}) has ${slotCount} input slot(s); slotIndex ${slot} is out of range.`,
      );
    }

    if (e.lag === 1 && !canBeFeedbackTarget(target, kinds)) {
      err(
        'feedback-target-invalid',
        `edges[${i}].lag`,
        `Node "${target.id}" (${target.kind}) cannot be the target of a lag=1 feedback edge.`,
      );
    }

    if (!graphSafe) return;
    const sourceSlot = e.sourceSlotIndex ?? 0;
    const outputs = getOutputSlots(source, kinds, model);
    if (sourceSlot >= outputs.length) {
      err(
        'source-slot-out-of-range',
        `edges[${i}].sourceSlotIndex`,
        `Node "${source.id}" (${source.kind}) has ${outputs.length} output slot(s); sourceSlotIndex ${sourceSlot} is out of range.`,
      );
    }

    const outSpec = outputs[sourceSlot];
    const accepts = getInputAccepts(target, kinds, model);
    if (!outSpec || accepts === null || accepts.length === 0) return;
    if (!acceptsPortSpec(outSpec, accepts)) {
      err(
        'port-type-mismatch',
        `edges[${i}]`,
        `Node "${source.id}" outputs ${describe(outSpec)}, which node "${target.id}" does not accept (${accepts.map(describe).join(' or ')}).`,
      );
    }
  });

  // ── 5. 문서 수준 경고 ───────────────────────────────────────────────────
  if (doc.nodes.length > 0 && !doc.nodes.some((n) => n.isFocal)) {
    warn(
      'no-focal-node',
      'nodes',
      'No node is marked isFocal; the reader has no entry point into the model.',
    );
  }
  if (doc.execution.steps > maxSteps) {
    warn(
      'steps-out-of-range',
      'execution.steps',
      `execution.steps is ${doc.execution.steps}, above the practical limit of ${maxSteps}.`,
    );
  }
  if (doc.nodes.length > 1) {
    const connected = new Set<string>();
    for (const e of doc.edges) {
      connected.add(e.from);
      connected.add(e.to);
    }
    doc.nodes.forEach((n, i) => {
      if (!connected.has(n.id)) {
        warn(
          'isolated-node',
          `nodes[${i}]`,
          `Node "${n.id}" has no edges; it takes no part in the model.`,
        );
      }
    });
  }

  return out;
}

/** 진단 메시지에 쓰는 PortSpec 의 짧은 표기. */
function describe(spec: PortSpec): string {
  if (isSequencePortSpec(spec)) return `sequence<${spec.element}>`;
  return spec.meta ? `${spec.value} (meta: ${spec.meta})` : spec.value;
}

/** 진단에 error 가 하나라도 있는지. warning 만 있으면 false. */
export function hasErrors(diagnostics: readonly TramaDiagnostic[]): boolean {
  return diagnostics.some((d) => d.severity === 'error');
}

/** 진단 목록을 재시도 프롬프트에 붙일 수 있는 한 덩어리 텍스트로. */
export function formatDiagnostics(diagnostics: readonly TramaDiagnostic[]): string {
  return diagnostics
    .map((d) => `[${d.severity}] ${d.path}: ${d.message} (${d.code})`)
    .join('\n');
}
