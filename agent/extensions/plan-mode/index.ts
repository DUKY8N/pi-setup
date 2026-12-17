import { readFileSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { hidePlanningOnlyCommandsUnless } from "./autocomplete.ts";
import { createPlanMode } from "./mode.ts";
import { isReadOnlyBash } from "./read-only-bash.ts";

const PROMPT_TEMPLATE = readFileSync(new URL("./prompt.md", import.meta.url), "utf-8");
const TASK_PLACEHOLDER_WITH_FALLBACK = /\$\{@:-([^}]*)\}/;

const DEFAULT_GO_MESSAGE = "계획대로 진행해.";
const CANCEL_NOTE_TYPE = "plan-mode-cancelled";
const CANCEL_NOTE_WHEN_PLAN_MODE_IS_OFF =
	"사용자가 plan 모드를 취소했다. 위에서 세운 계획은 폐기되었으니 실행하지 않는다. " +
	"plan 모드는 끝났고 변경 도구를 다시 쓸 수 있으므로 /go 를 안내하지 않는다.";
const CANCEL_NOTE_WHEN_PLANNING_AGAIN =
	"사용자가 직전 plan 모드를 취소했다. 그때 세운 계획은 폐기되었으니 실행하지 않는다. " +
	"지금은 새로 시작한 계획 단계다.";
const CANCELLED_NOTICE = "plan 모드를 취소했습니다. 계획은 실행하지 않습니다.";
const NOT_PLANNING_NOTICE = "지금은 plan 모드가 아닙니다.";
const BLOCKED_BASH_REASON =
	"plan 모드에서는 읽기 전용 명령만 실행된다 (ls, cat, grep, rg, find, git status/log/diff 등). " +
	"파일로 쓰는 리다이렉트와 $(...)는 쓸 수 없다. 읽기와 조사만 하고 계획을 제시한다. " +
	"사용자가 실행을 원하면 /go 를 입력해야 한다고 알린다.";

function planningPromptFor(task: string): string {
	return PROMPT_TEMPLATE.replace(TASK_PLACEHOLDER_WITH_FALLBACK, (_placeholder, fallback: string) => task || fallback);
}

export default function (pi: ExtensionAPI) {
	const planMode = createPlanMode(pi);
	let modelHasNotHeardAboutCancellation = false;

	function sendNowOrQueueBehindRunningAgent(text: string, ctx: ExtensionContext) {
		pi.sendUserMessage(text, ctx.isIdle() ? undefined : { deliverAs: "followUp" });
	}

	function cancelNoteMatchingCurrentMode(): string {
		return planMode.isEnabled() ? CANCEL_NOTE_WHEN_PLANNING_AGAIN : CANCEL_NOTE_WHEN_PLAN_MODE_IS_OFF;
	}

	pi.on("session_start", async (_event, ctx) => {
		modelHasNotHeardAboutCancellation = false;
		planMode.adoptStateRecordedOnCurrentBranch(ctx);
		ctx.ui.addAutocompleteProvider(hidePlanningOnlyCommandsUnless(planMode.isEnabled));
	});
	pi.on("session_tree", async (_event, ctx) => planMode.adoptStateRecordedOnCurrentBranch(ctx));

	pi.on("before_agent_start", async () => {
		if (!modelHasNotHeardAboutCancellation) return;

		modelHasNotHeardAboutCancellation = false;
		return {
			message: { customType: CANCEL_NOTE_TYPE, content: cancelNoteMatchingCurrentMode(), display: false },
		};
	});

	pi.on("tool_call", async (event) => {
		const isBashCallDuringPlanMode = planMode.isEnabled() && event.toolName === "bash";
		if (!isBashCallDuringPlanMode) return;
		if (isReadOnlyBash(String(event.input.command))) return;

		return { block: true, reason: BLOCKED_BASH_REASON };
	});

	pi.registerCommand("plan", {
		description: "아무것도 바꾸지 않고 계획만 세움 [작업 내용]",
		handler: async (args, ctx) => {
			const task = args?.trim() ?? "";
			planMode.enable(ctx);
			sendNowOrQueueBehindRunningAgent(planningPromptFor(task), ctx);
		},
	});

	pi.registerCommand("go", {
		description: "plan 모드를 끝내고 계획을 실행 [추가 지시]",
		handler: async (args, ctx) => {
			const extraInstruction = args?.trim() ?? "";
			planMode.disable(ctx);
			sendNowOrQueueBehindRunningAgent(extraInstruction || DEFAULT_GO_MESSAGE, ctx);
		},
	});

	pi.registerCommand("plan-cancel", {
		description: "plan 모드를 끝내고 계획은 실행하지 않음",
		handler: async (_args, ctx) => {
			if (!planMode.isEnabled()) {
				ctx.ui.notify(NOT_PLANNING_NOTICE, "info");
				return;
			}

			planMode.disable(ctx);
			modelHasNotHeardAboutCancellation = true;
			ctx.ui.notify(CANCELLED_NOTICE, "info");
		},
	});
}
