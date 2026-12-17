import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const DENY = "아니요";
const ALLOW = "예";
const CHOICES_WITH_DENY_AS_DEFAULT = [DENY, ALLOW];

const BLOCKED_WITHOUT_UI_REASON =
	"커밋 안 된 변경을 버리거나 push하는 git 명령은 사용자 확인이 필요한데, 확인할 화면이 없어 차단되었다.";
const DENIED_BY_USER_REASON = "사용자가 이 명령을 거부했다. 우회하거나 재시도하지 말고 중단한 뒤 이유를 알린다.";

const GIT_WITH_OPTIONAL_GLOBAL_OPTIONS = String.raw`\bgit(?:\s+-\S+(?:\s+[^-\s]\S*)?)*\s+`;
const REST_OF_SAME_SIMPLE_COMMAND = String.raw`[^;&|\n]*`;
const QUOTED_STRING = String.raw`(?:'[^']*'|"(?:[^"\\]|\\.)*")`;
const START_OF_ARGUMENT = String.raw`\s["']?`;
const END_OF_ARGUMENT = String.raw`["']?(?=\s|$)`;

const MESSAGE_ARGUMENT_OF_A_GIT_COMMAND = new RegExp(
	`(?<=\\bgit\\b${REST_OF_SAME_SIMPLE_COMMAND})\\s(?:-[a-zA-Z]*m|--message)\\s*=?\\s*${QUOTED_STRING}`,
	"g",
);

const PATHSPEC_SEPARATOR = "--";
const CURRENT_DIRECTORY = String.raw`\.`;
const RELATIVE_PATH = String.raw`\.{1,2}/\S*`;
const DIRECTORY_WITH_TRAILING_SLASH = String.raw`\S+/`;
const FILE_WITH_EXTENSION = String.raw`\S*\.[A-Za-z]\w*`;
const GLOB = String.raw`\S*\*\S*`;

const ARGUMENT_THAT_SELECTS_PATHS = `(?:${[
	PATHSPEC_SEPARATOR,
	CURRENT_DIRECTORY,
	RELATIVE_PATH,
	DIRECTORY_WITH_TRAILING_SLASH,
	FILE_WITH_EXTENSION,
	GLOB,
].join("|")})`;

const OPTION_THAT_DISCARDS_CHANGES_WHEN_SWITCHING = String.raw`(?:-[a-zA-Z]*f[a-zA-Z]*|--force|--discard-changes)`;

const GIT_RESET_HARD = new RegExp(`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}reset\\b${REST_OF_SAME_SIMPLE_COMMAND}--hard\\b`);
const GIT_CHECKOUT_OF_PATHS = new RegExp(
	`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}checkout\\b${REST_OF_SAME_SIMPLE_COMMAND}${START_OF_ARGUMENT}${ARGUMENT_THAT_SELECTS_PATHS}${END_OF_ARGUMENT}`,
);
const GIT_FORCED_BRANCH_SWITCH = new RegExp(
	`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}(?:checkout|switch)\\b${REST_OF_SAME_SIMPLE_COMMAND}\\s${OPTION_THAT_DISCARDS_CHANGES_WHEN_SWITCHING}(?=\\s|$)`,
);
const GIT_RESTORE_NOT_LIMITED_TO_STAGED = new RegExp(
	`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}restore\\b(?!${REST_OF_SAME_SIMPLE_COMMAND}(?:--staged\\b|\\s-S\\b))`,
);
const GIT_RESTORE_INCLUDING_WORKTREE = new RegExp(
	`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}restore\\b${REST_OF_SAME_SIMPLE_COMMAND}(?:--worktree\\b|\\s-W\\b)`,
);
const GIT_CLEAN = new RegExp(`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}clean\\b`);
const GIT_STASH_DELETION = new RegExp(`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}stash\\s+(?:drop|clear)\\b`);
const GIT_PUSH = new RegExp(`${GIT_WITH_OPTIONAL_GLOBAL_OPTIONS}push\\b`);

const DISCARDS_UNCOMMITTED_CHANGES = [
	GIT_RESET_HARD,
	GIT_CHECKOUT_OF_PATHS,
	GIT_FORCED_BRANCH_SWITCH,
	GIT_RESTORE_NOT_LIMITED_TO_STAGED,
	GIT_RESTORE_INCLUDING_WORKTREE,
	GIT_CLEAN,
	GIT_STASH_DELETION,
];
const LEAVES_THE_LOCAL_REPOSITORY = [GIT_PUSH];

const HARD_TO_UNDO = [...DISCARDS_UNCOMMITTED_CHANGES, ...LEAVES_THE_LOCAL_REPOSITORY];

function withoutGitMessageArguments(command: string): string {
	return command.replace(MESSAGE_ARGUMENT_OF_A_GIT_COMMAND, " ");
}

export function isHardToUndo(command: string): boolean {
	const commandWithoutMessages = withoutGitMessageArguments(command);
	return HARD_TO_UNDO.some((pattern) => pattern.test(commandWithoutMessages));
}

function questionFor(command: string): string {
	return `되돌리기 어려운 git 명령입니다.\n\n  ${command}\n\n실행할까요?`;
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event, ctx) => {
		if (event.toolName !== "bash") return;

		const command = String(event.input.command);
		if (!isHardToUndo(command)) return;

		const canAskUser = ctx.hasUI;
		if (!canAskUser) return { block: true, reason: BLOCKED_WITHOUT_UI_REASON };

		const choice = await ctx.ui.select(questionFor(command), CHOICES_WITH_DENY_AS_DEFAULT);
		if (choice !== ALLOW) return { block: true, reason: DENIED_BY_USER_REASON };
	});
}
