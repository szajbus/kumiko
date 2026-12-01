/** The models the dropdowns offer: Claude Code's aliases, each for the latest model of its family. */
export const MODELS = ["default", "fable", "opus", "sonnet", "haiku"];

/** The alias a model id Claude reports belongs to, such as `fable` for `claude-fable-5-2`. */
export function aliasOf(id: string | undefined): string | undefined {
  const lower = id?.toLowerCase() ?? "";
  return MODELS.find((m) => m !== "default" && lower.includes(m));
}
