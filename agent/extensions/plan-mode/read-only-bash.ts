const COMMAND_SUBSTITUTION = /\$\(|`|<\(/;
const QUOTED_STRING = /'[^']*'|"(?:[^"\\]|\\.)*"/g;
const REDIRECT_THAT_CREATES_NO_FILE = /[\d&]*>\s*(?:\/dev\/null|&\d)/g;
const COMMAND_SEPARATOR = /&&|\|\||[;|&\n]/;

const ALWAYS_READ_ONLY_COMMANDS = new Set([
	"cd", "ls", "pwd", "cat", "head", "tail", "wc", "sort", "uniq", "cut", "tr", "diff",
	"grep", "rg", "tree", "file", "stat", "du", "df", "bat", "eza", "jq",
	"which", "type", "echo", "printf", "printenv", "date", "uname", "whoami", "ps",
	"basename", "dirname", "realpath", "readlink", "test", "[", "true", "false",
]);

const GIT_GLOBAL_FLAGS = new Set(["--no-pager"]);
const GIT_GLOBAL_OPTIONS_TAKING_VALUE = new Set(["-C"]);
const GIT_READ_ONLY_SUBCOMMANDS = new Set([
	"status", "log", "diff", "show", "blame", "ls-files", "ls-tree", "rev-parse",
	"describe", "shortlog", "grep",
]);
const GIT_BRANCH_LISTING_FLAGS = new Set(["-a", "-r", "-v", "-vv", "--show-current", "--list"]);
const GIT_REMOTE_LISTING_FLAGS = new Set(["-v"]);
const GIT_STASH_READ_ONLY_ACTIONS = new Set(["list", "show"]);

const CHEZMOI_READ_ONLY_SUBCOMMANDS = new Set([
	"diff", "status", "source-path", "target-path", "managed", "unmanaged", "cat", "data", "doctor", "verify",
]);

const FIND_OPTION_THAT_EXECUTES_OR_WRITES = /^-(?:delete|exec|execdir|ok|okdir|fprint\w*|fls|x|X)$|^--exec/;

type ArgumentCheck = (args: string[]) => boolean;

const READ_ONLY_DEPENDING_ON_ARGUMENTS = new Map<string, ArgumentCheck>([
	["git", isReadOnlyGitInvocation],
	["chezmoi", (args) => CHEZMOI_READ_ONLY_SUBCOMMANDS.has(args[0] ?? "")],
	["sed", (args) => args[0] === "-n"],
	["find", hasNoOptionThatExecutesOrWrites],
	["fd", hasNoOptionThatExecutesOrWrites],
]);

function hasNoOptionThatExecutesOrWrites(args: string[]): boolean {
	return !args.some((arg) => FIND_OPTION_THAT_EXECUTES_OR_WRITES.test(arg));
}

function skipGitGlobalOptions(args: string[]): string[] {
	const [first = ""] = args;
	if (GIT_GLOBAL_FLAGS.has(first)) return skipGitGlobalOptions(args.slice(1));
	if (GIT_GLOBAL_OPTIONS_TAKING_VALUE.has(first)) return skipGitGlobalOptions(args.slice(2));
	return args;
}

function isReadOnlyGitInvocation(args: string[]): boolean {
	const [subcommand = "", ...subcommandArgs] = skipGitGlobalOptions(args);
	const writesOutputToFile = subcommandArgs.some((arg) => arg.startsWith("--output"));

	if (GIT_READ_ONLY_SUBCOMMANDS.has(subcommand)) return !writesOutputToFile;
	if (subcommand === "branch") return subcommandArgs.every((arg) => GIT_BRANCH_LISTING_FLAGS.has(arg));
	if (subcommand === "remote") return subcommandArgs.every((arg) => GIT_REMOTE_LISTING_FLAGS.has(arg));
	if (subcommand === "stash") return GIT_STASH_READ_ONLY_ACTIONS.has(subcommandArgs[0] ?? "");
	if (subcommand === "config") return subcommandArgs[0] === "--get";
	return false;
}

function isReadOnlySimpleCommand(simpleCommand: string): boolean {
	const [name = "", ...args] = simpleCommand.split(/\s+/);
	const argumentsKeepItReadOnly = READ_ONLY_DEPENDING_ON_ARGUMENTS.get(name);

	if (argumentsKeepItReadOnly) return argumentsKeepItReadOnly(args);
	return ALWAYS_READ_ONLY_COMMANDS.has(name);
}

function splitIntoSimpleCommands(command: string): string[] {
	return command
		.split(COMMAND_SEPARATOR)
		.map((simpleCommand) => simpleCommand.trim())
		.filter((simpleCommand) => simpleCommand !== "");
}

export function isReadOnlyBash(command: string): boolean {
	if (COMMAND_SUBSTITUTION.test(command)) return false;

	const withQuotedTextMasked = command.replace(QUOTED_STRING, "QUOTED");
	const withHarmlessRedirectsRemoved = withQuotedTextMasked.replace(REDIRECT_THAT_CREATES_NO_FILE, " ");
	const redirectsToFile = withHarmlessRedirectsRemoved.includes(">");

	if (redirectsToFile) return false;
	return splitIntoSimpleCommands(withHarmlessRedirectsRemoved).every(isReadOnlySimpleCommand);
}
