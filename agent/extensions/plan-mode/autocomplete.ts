import type { AutocompleteProvider, AutocompleteSuggestions } from "@earendil-works/pi-tui";

const COMMANDS_USABLE_ONLY_WHILE_PLANNING = new Set(["go", "plan-cancel"]);

function withoutPlanningOnlyCommands(suggestions: AutocompleteSuggestions): AutocompleteSuggestions | null {
	const remainingItems = suggestions.items.filter((item) => !COMMANDS_USABLE_ONLY_WHILE_PLANNING.has(item.value));
	const nothingWasHidden = remainingItems.length === suggestions.items.length;

	if (nothingWasHidden) return suggestions;
	if (remainingItems.length === 0) return null;
	return { ...suggestions, items: remainingItems };
}

export function hidePlanningOnlyCommandsUnless(isPlanning: () => boolean) {
	return (current: AutocompleteProvider): AutocompleteProvider => ({
		async getSuggestions(lines, cursorLine, cursorCol, options) {
			const suggestions = await current.getSuggestions(lines, cursorLine, cursorCol, options);
			const isSlashCommandList = suggestions?.prefix.startsWith("/") ?? false;

			if (!suggestions || !isSlashCommandList || isPlanning()) return suggestions;
			return withoutPlanningOnlyCommands(suggestions);
		},

		applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
			return current.applyCompletion(lines, cursorLine, cursorCol, item, prefix);
		},

		shouldTriggerFileCompletion(lines, cursorLine, cursorCol) {
			return current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true;
		},
	});
}
