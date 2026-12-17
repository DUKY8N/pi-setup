import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const DENY = "아니요";
const ALLOW = "예";
const CHOICES_WITH_DENY_AS_DEFAULT = [DENY, ALLOW];

const BLOCKED_WITHOUT_UI_REASON =
	"GitHub에 반영되거나 작업 트리를 바꾸는 gh 명령은 사용자 확인이 필요한데, 확인할 화면이 없어 차단되었다.";
const DENIED_BY_USER_REASON = "사용자가 이 명령을 거부했다. 우회하거나 재시도하지 말고 중단한 뒤 이유를 알린다.";

// gh 호출부터 같은 단순 명령의 끝(; & | 줄바꿈)까지
const GH_INVOCATION = /(?:^|[\s;&|(`"'])gh(?=\s|$|["'`])([^;&|\n]*)/g;

const READ_ONLY_TOP_LEVEL = new Set(["status", "search", "browse", "help", "version", "completion"]);
const READ_ONLY_SUBCOMMANDS = new Set(["view", "list", "ls", "status", "diff", "checks", "watch", "download", "get"]);
const READ_ONLY_PAIRS = new Set(["auth status", "repo clone"]);
const OPTIONS_WITH_VALUE = new Set(["-R", "--repo", "--hostname"]);

// gh api는 필드/입력이 있으면 메서드 기본값이 POST가 된다
const API_BODY_OPTION = /^(?:-[fF]|--field|--raw-field|--input)(?:=|$)|^-[fF]./;
const API_METHOD_OPTION = /^(?:-X|--method)(?:=(.*))?$|^-X(.+)$/;

function tokensOf(rest: string): string[] {
	return rest
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((token) => token.replace(/^["'`]+|["'`)]+$/g, ""));
}

function positionalWords(tokens: string[]): string[] {
	const words: string[] = [];
	for (let i = 0; i < tokens.length; i++) {
		const token = tokens[i];
		if (token.startsWith("-")) {
			if (OPTIONS_WITH_VALUE.has(token)) i++;
			continue;
		}
		words.push(token);
	}
	return words;
}

function isReadOnlyApiCall(args: string[]): boolean {
	for (let i = 0; i < args.length; i++) {
		const token = args[i];
		if (API_BODY_OPTION.test(token)) return false;
		const method = token.match(API_METHOD_OPTION);
		if (method) {
			const value = method[1] ?? method[2] ?? args[++i] ?? "";
			if (value.toUpperCase() !== "GET") return false;
		}
	}
	return true;
}

function isReadOnlyGhCall(rest: string): boolean {
	const tokens = tokensOf(rest);
	const [group, sub] = positionalWords(tokens);

	if (group === undefined) return true; // gh, gh --version, gh --help
	if (group === "api") return isReadOnlyApiCall(tokens.slice(tokens.indexOf("api") + 1));
	if (READ_ONLY_TOP_LEVEL.has(group)) return true;
	if (sub === undefined) return true; // gh pr → 도움말
	if (READ_ONLY_PAIRS.has(`${group} ${sub}`)) return true;
	return READ_ONLY_SUBCOMMANDS.has(sub);
}

export function needsConfirmation(command: string): boolean {
	for (const match of command.matchAll(GH_INVOCATION)) {
		if (!isReadOnlyGhCall(match[1])) return true;
	}
	return false;
}

function questionFor(command: string): string {
	return `GitHub에 반영되거나 되돌리기 어려운 gh 명령입니다.\n\n  ${command}\n\n실행할까요?`;
}

export default function (pi: ExtensionAPI) {
	pi.on("tool_call", async (event, ctx) => {
		if (event.toolName !== "bash") return;

		const command = String(event.input.command);
		if (!needsConfirmation(command)) return;

		const canAskUser = ctx.hasUI;
		if (!canAskUser) return { block: true, reason: BLOCKED_WITHOUT_UI_REASON };

		const choice = await ctx.ui.select(questionFor(command), CHOICES_WITH_DENY_AS_DEFAULT);
		if (choice !== ALLOW) return { block: true, reason: DENIED_BY_USER_REASON };
	});
}
