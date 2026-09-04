import { useEffect, useRef, useState } from 'react';
import { useTrama } from '../store/trama-instance.js';
import { PhosphorIcon } from '../icon/phosphor.js';

/**
 * 전역 미니 플레이어 — 우상단 부동 패널.
 *
 * 노출 정책 (2단 상태):
 * - **축약(idle)**: 재생/일시정지 버튼 하나만 남은 단일 캡슐. 문서 본문 안에 임베드됐을
 *   때 글 옆에서 시선을 뺏지 않도록 옅게 물러난다. 나머지 컨트롤은 DOM 에서 빠진다.
 * - **확장**: 아래 조건 중 하나라도 만족하면 전체 컨트롤이 나온다.
 *   - 캔버스 루트에 포인터가 올라와 있음 (`hovered` prop — TramaEditor 가 전달)
 *   - 패널 안에 포커스가 있음 (키보드 사용자. 축약 상태에서도 재생 버튼은 Tab 으로
 *     도달 가능하고, 포커스가 닿는 순간 확장되어 나머지 컨트롤로 이어 갈 수 있다)
 *   - 풀스크린 (전용 맥락이라 글과 경쟁하지 않음)
 *   - 축약 상태에서 캡슐을 탭 (hover 가 없는 터치 환경의 유일한 진입로)
 * - 포인터가 캔버스를 벗어나면 즉시 접지 않고 {@link COLLAPSE_DELAY_MS} 만큼 기다린다.
 *   캔버스 밖으로 나갔다가 패널로 다시 들어오는 경로에서 패널이 사라지지 않게 하는 유예.
 *
 * 현재 노출:
 * - ▶/⏸ 토글: paused. 생성기 emit과 playback step 진행을 멈춤. in-flight 펄스는 계속.
 * - 리셋: 시뮬레이션 시간 0, generator cursor 재초기화, observe 누적·in-flight 펄스
 *   비움. 모델(노드/엣지/initialValue)은 보존.
 * - 시뮬레이션 시간(mm:ss.s) — `executionState.simulationTimeMs` 직접 표시.
 *   ticker가 step마다 갱신.
 * - 속도 프리셋(0.2×/0.5×/1×/1.5×): 현재 배속 pill을 누르면 다음 프리셋으로 순환
 *   (wraparound). 우상단 부동이라 위쪽 공간이 부족해서 메뉴/popover 형태가 잘리는
 *   문제를 구조적으로 회피. 값은 [[time-settings]]의 `stepSpeedMultiplier`로 들어가고
 *   model-store가 ticker·playback에 반영한다. 펄스 travel은 별개의 시각 효과라
 *   영향받지 않는다.
 *
 * 음악 미니 플레이어 결로 디자인 — 앞으로 다른 전역 컨트롤(시드 재설정·loop 모드 등)이
 * 들어올 수 있도록 패널 자체가 한 가족.
 */
const SPEED_PRESETS = [0.2, 0.5, 1, 1.5] as const;

/** 포인터가 캔버스를 벗어난 뒤 축약까지의 유예. 패널로 커서를 옮기는 동선을 위한 여유. */
const COLLAPSE_DELAY_MS = 400;

interface MiniPlayerProps {
  /** 캔버스 루트(`[data-trama-root]`)에 포인터가 올라와 있는지. */
  hovered: boolean;
}

function formatSimulationTime(ms: number): string {
  const total = Math.max(0, ms);
  const minutes = Math.floor(total / 60_000);
  const seconds = (total % 60_000) / 1000;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
}

function nextPreset(current: number): number {
  const idx = SPEED_PRESETS.findIndex((p) => Math.abs(p - current) < 1e-9);
  const nextIdx = idx >= 0 ? (idx + 1) % SPEED_PRESETS.length : 0;
  return SPEED_PRESETS[nextIdx] as number;
}

export function MiniPlayer({ hovered }: MiniPlayerProps): JSX.Element {
  const {
    timeSettingsStore,
    modelStore,
    uiStore,
    viewport: viewportContainer,
  } = useTrama();
  const multiplier = timeSettingsStore((s) => s.stepSpeedMultiplier);
  const paused = timeSettingsStore((s) => s.paused);
  const setMultiplier = timeSettingsStore((s) => s.setStepSpeedMultiplier);
  const togglePaused = timeSettingsStore((s) => s.togglePaused);
  const simulationTimeMs = modelStore((s) => s.executionState.simulationTimeMs);
  const resetSimulation = modelStore((s) => s.resetSimulation);
  const readOnly = uiStore((s) => s.readOnly);
  const openNodePickerGlobal = uiStore((s) => s.openNodePickerGlobal);
  const fullscreen = uiStore((s) => s.fullscreen);
  const toggleFullscreen = uiStore((s) => s.toggleFullscreen);

  const rootRef = useRef<HTMLDivElement>(null);
  // hover 를 지연 축약과 함께 보관. hovered prop 을 그대로 쓰면 캔버스를 벗어나는 즉시 접힌다.
  const [hoverHeld, setHoverHeld] = useState(false);
  // 터치 진입로 — 축약 캡슐을 탭해서 연 상태. 패널 밖 pointerdown 으로 닫는다.
  const [tapExpanded, setTapExpanded] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);

  useEffect(() => {
    if (hovered) {
      setHoverHeld(true);
      return;
    }
    const timer = setTimeout(() => setHoverHeld(false), COLLAPSE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [hovered]);

  // 탭으로 연 상태는 패널 바깥을 누르면 닫는다. 패널 내부 pointerdown 은 아래 컨테이너에서
  // stopPropagation 되지만 window 리스너는 캡처 단계가 아니라도 도달하므로 contains 로 판별.
  useEffect(() => {
    if (!tapExpanded) return;
    const onPointerDown = (e: PointerEvent): void => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setTapExpanded(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [tapExpanded]);

  const expanded = hoverHeld || tapExpanded || focusWithin || fullscreen;

  // 캔버스가 부착돼 있지 않거나 0×0 이면 fallback (0,0). NodePicker 측 free-row 배치도
  // canvasPos 만 기준으로 동작하므로 안전한 기본값.
  function handleAdd(): void {
    const center = viewportContainer.getCanvasViewportCenter() ?? { x: 0, y: 0 };
    openNodePickerGlobal(center);
  }

  // 축약 상태에서의 탭은 재생 토글 + 확장을 겸한다 — 터치에서 나머지 컨트롤에 닿는 유일한 길.
  function handleTogglePaused(): void {
    togglePaused();
    if (!expanded) setTapExpanded(true);
  }

  return (
    <div
      ref={rootRef}
      className={`trama-mini-player${expanded ? '' : ' is-collapsed'}`}
      onPointerDown={(e) => e.stopPropagation()}
      onFocus={() => setFocusWithin(true)}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        setFocusWithin(false);
      }}
    >
      <button
        type="button"
        className="trama-mini-player-button"
        onClick={handleTogglePaused}
        title={paused ? '재생' : '일시정지'}
        aria-label={paused ? '재생' : '일시정지'}
      >
        <PhosphorIcon name={paused ? 'play' : 'pause'} size={15} />
      </button>
      {expanded && (
        <>
          <button
            type="button"
            className="trama-mini-player-button"
            onClick={resetSimulation}
            title="리셋"
            aria-label="시뮬레이션 리셋"
          >
            <PhosphorIcon name="reset" size={15} />
          </button>
          <span className="trama-mini-player-time" aria-label="시뮬레이션 시간">
            {formatSimulationTime(simulationTimeMs)}
          </span>
          <button
            type="button"
            className="trama-mini-player-speed-trigger"
            onClick={() => setMultiplier(nextPreset(multiplier))}
            title="재생 속도 (클릭으로 다음 프리셋)"
            aria-label={`재생 속도 ${multiplier}배. 클릭하면 다음 프리셋으로 변경.`}
          >
            {multiplier}×
          </button>
          {!readOnly && (
            <button
              type="button"
              className="trama-mini-player-button"
              onClick={handleAdd}
              title="노드 추가"
              aria-label="노드 추가"
            >
              <PhosphorIcon name="plus" size={15} />
            </button>
          )}
          <button
            type="button"
            className="trama-mini-player-button"
            onClick={() => viewportContainer.requestFit()}
            title="전체 보기 (모든 노드 화면 안으로)"
            aria-label="전체 보기"
          >
            <PhosphorIcon name="frame-corners" size={15} />
          </button>
          <button
            type="button"
            className="trama-mini-player-button"
            onClick={toggleFullscreen}
            title={fullscreen ? '풀스크린 종료 (Esc)' : '풀스크린'}
            aria-label={fullscreen ? '풀스크린 종료' : '풀스크린 진입'}
          >
            <PhosphorIcon name={fullscreen ? 'collapse' : 'expand'} size={15} />
          </button>
        </>
      )}
    </div>
  );
}
