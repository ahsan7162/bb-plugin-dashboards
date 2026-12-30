// The samples of looks/: each passes the checks a save makes, can be read by an agent and becomes the user's own.
import { expect, test } from "vitest";
import { LOOKS } from "../looks";
import { startHost } from "../test/host";
import { TOPICS } from "./generated";
import { themeSchema } from "./theme";
import { saveProblems } from "./tools";

const load = async () => (await import("../server")).default;

test.each(LOOKS.map((l) => [l.name, l] as const))("%s passes the save check, theme and CSS included", (_, { program, theme }) => {
  expect(saveProblems(program, [], {}, null)).toEqual([]);
  expect(themeSchema.parse(theme)).toEqual(theme);
});

test("an agent finds them in the themes topic and reads one by its topic", async () => {
  const { call } = await startHost(load);
  const themes = (await call("dashboard_get", { topic: "themes" })).text;
  expect(themes.startsWith(TOPICS.themes!)).toBe(true);
  for (const { name } of LOOKS) expect(themes).toContain(`topic look-${name} (`);
  const one = (await call("dashboard_get", { topic: "look-roast" })).text;
  expect(one).toContain("Its program:");
  expect(one).toContain(".bbu-");
});

test("look_add makes one the user's own, tied to no thread; an unknown name is refused", async () => {
  const { harness } = await startHost(load);
  const added = (await harness.behavior.callRpc("look_add", { name: "news" })) as { ok: true; id: string };
  const { dashboards } = (await harness.behavior.callRpc("list", null)) as { dashboards: { id: string; title: string; threadId: string | null }[] };
  expect(dashboards).toEqual([expect.objectContaining({ id: added.id, title: "The Weekly Build", threadId: null })]);
  expect(await harness.behavior.callRpc("look_add", { name: "nope" })).toEqual({ ok: false, error: 'There is no look "nope".' });
});
