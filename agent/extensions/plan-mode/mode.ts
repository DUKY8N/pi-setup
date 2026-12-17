import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

const SESSION_ENTRY_TYPE = "plan-mode";
const WIDGET_KEY = "plan-mode";
const WRITE_TOOLS = ["edit", "write"];
const INDICATOR_TEXT = "⏸ PLAN 모드 · 읽기 전용 · /go 실행 · /plan-cancel 취소";

interface PlanModeState {
	enabled: boolean;
	activeToolsBeforeEnabling?: string[];
}

const PLAN_MODE_OFF: PlanModeState = { enabled: false };

export interface PlanMode {
	isEnabled(): boolean;
	enable(ctx: ExtensionContext): void;
	disable(ctx: ExtensionContext): void;
	adoptStateRecordedOnCurrentBranch(ctx: ExtensionContext): void;
}

function lastStateRecordedOnCurrentBranch(ctx: ExtensionContext): PlanModeState | undefined {
	let lastRecorded: PlanModeState | undefined;
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type === "custom" && entry.customType === SESSION_ENTRY_TYPE) {
			lastRecorded = entry.data as PlanModeState;
		}
	}
	return lastRecorded;
}

export function createPlanMode(pi: ExtensionAPI): PlanMode {
	let state = PLAN_MODE_OFF;

	function deactivateWriteTools() {
		pi.setActiveTools(pi.getActiveTools().filter((tool) => !WRITE_TOOLS.includes(tool)));
	}

	function reactivateTools(activeToolsBeforeEnabling: string[] | undefined) {
		const currentToolsPlusWriteTools = [...new Set([...pi.getActiveTools(), ...WRITE_TOOLS])];
		pi.setActiveTools(activeToolsBeforeEnabling ?? currentToolsPlusWriteTools);
	}

	function recordStateInSession() {
		pi.appendEntry(SESSION_ENTRY_TYPE, state);
	}

	function renderIndicator(ctx: ExtensionContext) {
		const indicatorLines = state.enabled ? [ctx.ui.theme.fg("warning", INDICATOR_TEXT)] : undefined;
		ctx.ui.setWidget(WIDGET_KEY, indicatorLines);
	}

	function enable(ctx: ExtensionContext) {
		if (state.enabled) return;

		state = { enabled: true, activeToolsBeforeEnabling: pi.getActiveTools() };
		deactivateWriteTools();
		recordStateInSession();
		renderIndicator(ctx);
	}

	function disable(ctx: ExtensionContext) {
		if (!state.enabled) return;

		reactivateTools(state.activeToolsBeforeEnabling);
		state = PLAN_MODE_OFF;
		recordStateInSession();
		renderIndicator(ctx);
	}

	function adoptStateRecordedOnCurrentBranch(ctx: ExtensionContext) {
		const stateBeforeSwitch = state;
		const recorded = lastStateRecordedOnCurrentBranch(ctx);
		state = recorded?.enabled ? recorded : PLAN_MODE_OFF;

		if (state.enabled) deactivateWriteTools();
		else if (stateBeforeSwitch.enabled) reactivateTools(stateBeforeSwitch.activeToolsBeforeEnabling);
		renderIndicator(ctx);
	}

	return {
		isEnabled: () => state.enabled,
		enable,
		disable,
		adoptStateRecordedOnCurrentBranch,
	};
}
