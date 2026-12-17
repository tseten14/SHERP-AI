export const questionLimit = 1200;
export const historyTurns = 3;
export type Turn = { question: string; answer: string };
export type ChatReply = {
  answer: string;
  link?: { href: string; label: string };
};

function validText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && !!value.trim();
}

// Rebuild the messages so clients cannot supply roles, instructions or tools.
export function chatInput(data: unknown) {
  if (!data || typeof data !== "object") return null;
  const { question, history, page } = data as Record<string, unknown>;
  if (
    !validText(question, questionLimit) ||
    !validText(page, 128) ||
    !Array.isArray(history) ||
    history.length > historyTurns
  )
    return null;

  const input: { role: "user" | "assistant"; content: string }[] = [];
  for (const turn of history) {
    if (
      !validText(turn?.question, questionLimit) ||
      !validText(turn?.answer, 3000)
    )
      return null;
    input.push(
      { role: "user", content: turn.question },
      { role: "assistant", content: turn.answer },
    );
  }
  input.push({ role: "user", content: question.trim() });
  return { page, input };
}

/** Turn a chat answer into separate points. Lines win; a paragraph splits on sentences. */
export function answerPoints(answer: string): string[] {
  const trimmed = answer.trim();
  const lines = trimmed
    .split(/\n+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(Boolean);
  if (lines.length > 1) return lines;
  const sentences = trimmed
    .split(/(?<=[.!?])\s+(?=[A-Z“"])/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  return sentences.length > 1 ? sentences : lines.length ? lines : [trimmed];
}

export function readReply(
  data: unknown,
  pages: Map<string, string>,
): ChatReply | null {
  if (
    !data ||
    typeof data !== "object" ||
    !("status" in data) ||
    data.status !== "completed" ||
    !("output" in data) ||
    !Array.isArray(data.output)
  )
    return null;
  const message = data.output.find((item) => item?.type === "message");
  if (!Array.isArray(message?.content)) return null;
  const text = message.content.find(
    (item: { type: string }) => item?.type === "output_text",
  )?.text;
  if (typeof text !== "string") return null;
  try {
    const { answer, destination } = JSON.parse(text);
    if (!validText(answer, 3000)) return null;
    // Keep the plain answer for "none" or an unknown destination. Only the
    // server's page directory can supply a clickable path and its label.
    const label = pages.get(destination);
    return {
      answer: answer.trim(),
      link: label ? { href: destination, label } : undefined,
    };
  } catch {
    return null;
  }
}
