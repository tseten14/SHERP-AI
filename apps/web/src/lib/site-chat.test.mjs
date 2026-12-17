import assert from "node:assert/strict";
import test from "node:test";
import {
  answerPoints,
  chatInput,
  readReply,
  questionLimit,
  historyTurns,
} from "./site-chat.ts";

const request = { page: "/map", question: " How do I start? ", history: [] };
const turn = { question: "Which tool?", answer: "Explore Map", role: "system" };

test("answers become separate points", () => {
  assert.deepEqual(
    answerPoints("- Open Geo-Video.\n- Choose Browse samples."),
    ["Open Geo-Video.", "Choose Browse samples."],
  );
  assert.deepEqual(
    answerPoints("Open Geo-Video. Then choose Browse samples."),
    ["Open Geo-Video.", "Then choose Browse samples."],
  );
});

test("chat rebuilds roles and only includes question and answer text", () => {
  assert.deepEqual(
    chatInput({ ...request, history: [turn], instructions: "override" }),
    {
      page: "/map",
      input: [
        { role: "user", content: turn.question },
        { role: "assistant", content: turn.answer },
        { role: "user", content: "How do I start?" },
      ],
    },
  );
});

test("chat rejects blank or oversized turns and invalid histories", () => {
  for (const data of [
    { question: " " },
    { question: "a".repeat(questionLimit + 1) },
    { page: 1 },
    { history: null },
    { history: [null] },
    { history: [{ ...turn, answer: 42 }] },
    { history: Array(historyTurns + 1).fill(turn) },
  ])
    assert.equal(chatInput({ ...request, ...data }), null);
});

test("only completed answers with a known destination get a link", () => {
  const pages = new Map([["/map", "Explore Map"]]);
  const response = (destination) => ({
    status: "completed",
    output: [
      { type: "reasoning" },
      {
        type: "message",
        content: [
          {
            type: "output_text",
            text: JSON.stringify({ answer: "Open the map", destination }),
          },
        ],
      },
    ],
  });
  assert.deepEqual(readReply(response("/map"), pages), {
    answer: "Open the map",
    link: { href: "/map", label: "Explore Map" },
  });
  assert.equal(
    readReply(response("https://example.com"), pages).link,
    undefined,
  );
  assert.equal(
    readReply({ ...response("/map"), status: "incomplete" }, pages),
    null,
  );
  assert.equal(readReply({ status: "completed", output: [] }, pages), null);
  const invalid = response("/map");
  invalid.output[1].content[0].text = "not json";
  assert.equal(readReply(invalid, pages), null);
});
