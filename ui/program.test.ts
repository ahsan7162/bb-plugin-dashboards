// Changes by hand on the program's text: only what was touched changes, everything else stays as written, the result
// passes the save check, and what cannot be done safely is refused.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createParser, split, tokenize } from "@openuidev/lang-core";
import { EXAMPLES, ROOT, SCHEMA } from "../server/generated";
import { validateProgram } from "../server/validate";
import { move, nameAll, print, read, remove, rename, setWidth, textOf, widthsOf, type Target } from "./program";

const own = (statement: string, type = "Card"): Target => ({ type, statement, nth: null });
const nth = (statement: string, type: string, n: number, of: number): Target => ({ type, statement, nth: { n, of } });
const ok = (program: string | null, sources: string[] = []) => {
  expect(program).not.toBeNull();
  expect(validateProgram(program!, sources)).toEqual([]);
  return program!;
};
const SHOP = `// The shop's week.
root = Dashboard([main, more])
$day = "Mon"
orders = Query("orders", {}, {rows: []}, 60)
late = Query("late", {}, {rows: []})
main = Section("Orders", [
  Kpis([Kpi("Open", 4), Kpi("Late", @Count(late.rows))]),
  Row([Card("One (1, 2)", [Markdown("a, [b] \\"c\\"")], "two-thirds"), two]),
  Row([Card("Three", [Markdown('it\\'s, fine')], "full")])
])
two = Card("Two", [Markdown("x")], "third") # beside it
more = Section("More", [Row([Card("Four", [Markdown(orders.rows.length)], null, "with a subtitle")])])`;

// The guide's examples and starters; the previews are kept out of the repository, so they are there on one machine only.
const PREVIEWS = "spikes/preview/programs";
const SAMPLES = Object.values(EXAMPLES).map((e) => (typeof e === "string" ? e : (e as { program: string }).program));
const ALL = [
  SHOP,
  ...SAMPLES,
  ...(existsSync(PREVIEWS) ? readdirSync(PREVIEWS).flatMap((f) => (f.endsWith(".txt") ? [readFileSync(`${PREVIEWS}/${f}`, "utf8")] : [])) : []),
];

describe("reading and printing", () => {
  test("a program comes back as it was written", () => {
    for (const program of ALL) expect(print(read(program))).toBe(program);
    for (const odd of ["", "root = ", 'x = [1, 2, ]\ny = {a: "b", c: [ ] , d: (1 + 2)}\n\n# end', "root = Dashboard([a", 'x = "not closed'] ) expect(print(read(odd))).toContain(odd.slice(0, 5));
  });
});

test("every change offered on every part of every sample program passes the save check", () => {
  let tried = 0;
  for (const program of [SHOP, ...SAMPLES]) {
    const statements = split(tokenize(program));
    const sources = [...program.matchAll(/Query\("([\w-]+)"/g)].map((m) => m[1]!);
    if (validateProgram(program, sources).length > 0) continue; // a preview's own sources are described elsewhere
    for (const s of statements) {
      const calls = s.tokens.flatMap((t, i) => (t.t === 17 && s.tokens[i + 1]?.t === 1 ? [String(t.v)] : []));
      const targets = [...(calls[0] ? [own(s.id, calls[0])] : []), ...calls.map((type, i) => nth(s.id, type, calls.slice(0, i + 1).filter((c) => c === type).length, calls.filter((c) => c === type).length))];
      for (const t of targets.filter((t) => t.type in (SCHEMA as { $defs: object }).$defs)) {
        for (const next of [move(program, t, -1), move(program, t, 1), remove(program, t), ...(widthsOf(program, t)?.options ?? []).map((w) => setWidth(program, t, w))]) {
          if (next === null) continue;
          tried++;
          const left = [...next.matchAll(/Query\("([\w-]+)"/g)].map((m) => m[1]!);
          expect(validateProgram(next, left), `${JSON.stringify(t)}\n${next}`).toEqual([]);
        }
      }
    }
  }
  expect(tried).toBeGreaterThan(100);
}, 30_000); // each one runs the save check

describe("a title", () => {
  test("changes in its place, quotes and commas in it included; an expression is left to the agent", () => {
    expect(textOf(SHOP, nth("main", "Card", 1, 2), 0)).toBe("One (1, 2)");
    expect(ok(rename(SHOP, nth("main", "Card", 1, 2), 0, 'Say "hi", all'), ["orders", "late"])).toBe(SHOP.replace('"One (1, 2)"', '"Say \\"hi\\", all"'));
    expect(ok(rename(SHOP, own("two"), 0, "Second"), ["orders", "late"])).toBe(SHOP.replace('Card("Two"', 'Card("Second"'));
    expect(textOf(`root = Dashboard([main])\nmain = Section("a" + "b", [])`, own("main", "Section"), 0)).toBeNull();
    expect(rename(SHOP, nth("main", "Card", 1, 3), 0, "x")).toBeNull(); // not as many as on screen: made in a loop
  });
});

describe("moving", () => {
  const sources = ["orders", "late"];
  /** Section by section, its rows as the cards' titles, as the dashboard draws them. */
  const rows = (program: string) => {
    type El = { typeName: string; props: Record<string, unknown> };
    const sections = createParser(SCHEMA, ROOT).parse(program).root!.props.children as El[];
    return sections.map((s) => (s.props.rows as El[]).filter((r) => r.typeName === "Row").map((r) => (r.props.items as El[]).map((c) => String(c.props.title).split(" ")[0]).join("+")).join(" / "));
  };
  test("a card goes along its row, out of it, into the next one and on to the next section, each row filled", () => {
    expect(rows(SHOP)).toEqual(["One+Two / Three", "Four"]);
    const one = (n: number, of: number, statement = "main") => nth(statement, "Card", n, of);
    const a = ok(move(SHOP, one(1, 2), 1), sources);
    expect(rows(a)).toEqual(["Two+One / Three", "Four"]);
    const b = ok(move(a, one(1, 2), 1), sources);
    expect(rows(b)).toEqual(["Two / One / Three", "Four"]);
    expect(b).toContain('Card("One (1, 2)", [Markdown("a, [b] \\"c\\"")], "full")');
    expect(b).toContain('two = Card("Two", [Markdown("x")], "full") # beside it');
    const c = ok(move(b, one(1, 2), 1), sources);
    expect(rows(c)).toEqual(["Two / One+Three", "Four"]);
    expect(c).toContain(`Card("Three", [Markdown('it\\'s, fine')], "half")`);
    const d = ok(move(ok(move(c, one(1, 2), 1), sources), one(2, 2), 1), sources);
    expect(rows(d)).toEqual(["Two / Three / One", "Four"]);
    const e = ok(move(d, one(2, 2), 1), sources);
    expect(rows(e)).toEqual(["Two / Three", "One / Four"]);
    expect(rows(ok(move(e, one(1, 2, "more"), -1), sources))).toEqual(["Two / Three / One", "Four"]);
    expect(e).toContain("// The shop's week.");
  });
  test("a number moves in its strip, a section on the page; the first has nowhere earlier to go", () => {
    expect(ok(move(SHOP, nth("main", "Kpi", 1, 2), 1), sources)).toBe(SHOP.replace('Kpi("Open", 4), Kpi("Late", @Count(late.rows))', 'Kpi("Late", @Count(late.rows)), Kpi("Open", 4)'));
    expect(ok(move(SHOP, own("main", "Section"), 1), sources)).toContain("Dashboard([more, main])");
    expect(move(SHOP, own("main", "Section"), -1)).toBeNull();
    expect(move(SHOP, nth("main", "Kpi", 1, 2), -1)).toBeNull();
  });
  test("a Bento's spans go with its cards", () => {
    const bento = `root = Dashboard([main])\nmain = Section("S", [Bento([Card("A", []), Card("B", []), Card("C", [])], ["2x2", "2x1"])])`;
    expect(ok(move(bento, nth("main", "Card", 2, 3), 1))).toContain('Bento([Card("A", []), Card("C", []), Card("B", [])], ["2x2", "1x1", "2x1"])');
    expect(ok(remove(bento, nth("main", "Card", 1, 3)))).toContain('Bento([Card("B", []), Card("C", [])], ["2x1", "1x1"])');
  });
  test("what is made from data, chosen by a condition or used twice is refused", () => {
    const each = `root = Dashboard([main])\nmain = Section("S", [Row(@Each([1, 2], n, Card("N", [])))])`;
    expect(move(each, nth("main", "Card", 1, 2), 1)).toBeNull();
    expect(move(each, nth("main", "Card", 1, 1), 1)).toBeNull();
    const either = `root = Dashboard([main])\n$x = true\nmain = Section("S", [Row([$x ? Card("A", []) : Card("B", []), Card("C", [])])])`;
    expect(remove(either, nth("main", "Card", 1, 3))).toBeNull();
    const twice = `root = Dashboard([main])\ncard = Card("A", [])\nmain = Section("S", [Row([card, card])])`;
    expect(remove(twice, own("card"))).toBeNull();
  });
  test("cards kept in a list of their own", () => {
    const list = `root = Dashboard([main])\ncards = [Card("A", []), b]\nb = Card("B", [])\nmain = Section("S", [Row(cards)])`;
    expect(ok(move(list, nth("cards", "Card", 1, 1), 1))).toContain('cards = [b, Card("A", [])]');
    expect(ok(move(list, own("b"), 1))).toContain('main = Section("S", [Row(cards), Row([b])])');
  });
});

describe("a card's width", () => {
  test("the others take the rest of the row", () => {
    expect(widthsOf(SHOP, own("two"))).toEqual({ now: "third", options: ["quarter", "third", "half", "two-thirds", "three-quarters"] });
    const wide = ok(setWidth(SHOP, own("two"), "three-quarters"), ["orders", "late"]);
    expect(wide).toBe(SHOP.replace('"two-thirds"), two', '"quarter"), two').replace('[Markdown("x")], "third"', '[Markdown("x")], "three-quarters"'));
    expect(ok(setWidth(SHOP, nth("more", "Card", 1, 1), "full"), ["orders", "late"])).toContain('"full", "with a subtitle"');
    expect(widthsOf(SHOP, nth("more", "Card", 1, 1))?.now).toBe("half"); // left out: the default
    expect(widthsOf(SHOP, own("main", "Section"))).toBeNull();
    expect(setWidth(SHOP, own("two"), "full")).toBeNull();
  });
});

describe("taking out", () => {
  test("a card goes with its row when alone, and with the data only it read; the rest of a row fills it", () => {
    const four = ok(remove(SHOP, nth("more", "Card", 1, 1)), ["late"]);
    expect(four).toContain('more = Section("More", [])');
    expect(four).not.toContain("Query(\"orders\"");
    expect(four).toContain("$day"); // it was not used before either
    expect(four).toContain("// The shop's week.");
    const two = ok(remove(SHOP, own("two")), ["orders", "late"]);
    expect(two).not.toContain("two = ");
    expect(two).not.toContain("beside it");
    expect(two).toContain('Card("One (1, 2)", [Markdown("a, [b] \\"c\\"")], "full")');
    const kpi = ok(remove(SHOP, nth("main", "Kpi", 2, 2)), ["orders"]);
    expect(kpi).toContain('Kpis([Kpi("Open", 4)])');
    expect(ok(remove(kpi, nth("main", "Kpi", 1, 1)), ["orders"])).not.toContain("Kpis");
    const one = ok(remove(SHOP, own("more", "Section")), ["late"]);
    expect(remove(one, own("main", "Section"))).toBeNull(); // the last one
  });
});

describe("a name of its own", () => {
  const sources = ["orders", "late"];
  test("a part written inside another gets a statement, in its place; one that has a name keeps it", () => {
    const named = nameAll(SHOP, [nth("main", "Card", 1, 2), own("two")])!;
    expect(named.names).toEqual(["card1", "two"]);
    expect(ok(named.program, sources)).toBe(`${SHOP.replace(/Card\("One.*?"two-thirds"\)/, "card1")}\ncard1 = Card("One (1, 2)", [Markdown("a, [b] \\"c\\"")], "two-thirds")`);
    expect(nameAll(named.program, [nth("main", "Card", 1, 1)])!.names).toEqual(["card2"]); // a name in use is not taken
    expect(nameAll(SHOP, [own("two")])).toEqual({ program: SHOP, names: ["two"] });
  });
  const LOOP = `root = Dashboard([main])
rows = [{name: "a", v: 1}]
main = Section("Rows", [Row([Card("Loop", @Each(rows, "r", Stat(r.v, "number")))]), Row([Card("Inner", [Box("list", @Each(rows, "r", Text("n", r.name)))])])])`;
  test("not one that a loop around it gives its values; one with a loop inside it can", () => {
    expect(nameAll(LOOP, [nth("main", "Stat", 1, 1)])).toBeNull();
    const named = nameAll(LOOP, [nth("main", "Card", 2, 2)])!;
    expect(ok(named.program)).toContain('card1 = Card("Inner", [Box("list", @Each(rows, "r", Text("n", r.name)))])');
  });
  test("one beside a loop is found by its place, though there are more on screen than are written", () => {
    const program = `root = Dashboard([main])
rows = [{name: "a"}, {name: "b"}]
main = Section("", [Box("sheet", [Text("head", "The queue"), Box("list", @Each(rows, "r", Text("n", r.name)))])])`;
    const head: Target = { ...nth("main", "Text", 1, 3), route: { from: "main", steps: [{ argument: 1 }, { at: 0, of: 1 }, { argument: 1 }, { at: 0, of: 2 }] } };
    expect(nameAll(program, [{ ...head, route: undefined }])).toBeNull();
    expect(ok(nameAll(program, [head])!.program)).toContain('text1 = Text("head", "The queue")');
    expect(nameAll(program, [{ ...head, route: { from: "main", steps: [{ argument: 1 }, { at: 0, of: 1 }, { argument: 1 }, { at: 1, of: 2 }, { argument: 1 }, { at: 0, of: 2 }] } }])).toBeNull(); // in the loop
  });
});
