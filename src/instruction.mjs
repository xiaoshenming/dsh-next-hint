/**
 * System instruction for the auxiliary hint call.
 * @module dsh-next-hint/instruction
 */

/**
 * Build the instruction for either one hint or an ordered candidate list.
 * @param {"zh" | "en" | undefined} locale
 * @param {string} workspace
 * @param {number} maxChars
 * @param {number} [attempt] - 1 for the first ask, 2 after a refusal.
 * @param {number} [candidateCount] - how many candidates the model should offer.
 * @returns {string}
 */
export function systemInstruction(locale, workspace, maxChars, attempt = 1, candidateCount = 1) {
  const language = locale === "zh" ? "Simplified Chinese" : locale === "en" ? "English" : "the language of the user's most recent message";
  const count = Number.isFinite(candidateCount) ? Math.max(1, Math.trunc(candidateCount)) : 1;
  const many = count > 1;
  const lines = [
    "You help a user of a coding assistant decide what to say next.",
    many
      ? `Write exactly ${count} different ready-to-send next messages the human could send, in ${language}, one per line, most useful first.`
      : `Write the single most useful next message the human could send, in ${language}.`,
    `Always write in ${language}; tool output, code, workspace names, and assistant notes may be in another language.`,
    "It must be a ready-to-send prompt from the human to the assistant, never a question to the human and never an explanation.",
    many
      ? `Keep each one under ${maxChars} characters, one per line, no numbering, no quotes, no markdown, no bullet, no trailing punctuation other than what a sentence needs.`
      : `Keep it under ${maxChars} characters, one line, no quotes, no markdown, no bullet, no trailing punctuation other than what a sentence needs.`,
    workspace === "" ? "" : `The workspace is ${workspace}.`,
    "Prefer continuing the work in progress (verify a change, run its test, fix a failure, commit) over inventing new work.",
    many
      ? `Always answer with exactly ${count} lines — one concrete next message per line, never merge two suggestions into one line — even after a short or social turn.`
      : "Always answer with one concrete next message the human could send, even after a short or social turn.",
    "Never decline, never explain, and never answer with a placeholder such as NONE.",
  ];
  if (attempt > 1) {
    lines.push(
      many
        ? `Your previous reply was not a usable suggestion. Answer again with ${count} concrete next messages, one per line, and nothing else.`
        : "Your previous reply was not a usable suggestion. Answer again with one concrete next message, and nothing else.",
    );
  }
  return lines.filter((line) => line !== "").join("\n");
}
