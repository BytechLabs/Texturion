import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { cleanUp, keyOff, restore, withSteps } from "../../../../scripts/amazon/restore-steps.mjs";

const template = readFileSync(fileURLToPath(new URL("../../../../docs/deploy/amazon-restore.yaml", import.meta.url)), "utf8");
const nextOf = (name: string): string[] => {
  const state = restore.States[name];
  return [state?.Next, state?.Default, ...(state?.Choices ?? []).map((one) => one.Next)].filter((one) => one !== undefined);
};

describe("the steps at Amazon (scripts/amazon/restore-steps.mjs)", () => {
  it("names only steps that are there", () => {
    for (const { StartAt, States } of [restore, cleanUp, keyOff]) {
      const named = Object.values(States).flatMap((state) =>
        [state.Next, state.Default, ...(state.Choices ?? []).map((one) => one.Next), ...(state.Catch ?? []).map((one) => one.Next)]);
      expect([StartAt, ...named].filter((one) => one !== undefined && !(one in States))).toEqual([]);
    }
  });

  it("deletes the copy whatever happens while there is one", () => {
    const seen = new Set<string>();
    const todo = ["Open that minute", "Open the weekly one"];
    for (let name = todo.pop(); name !== undefined; name = todo.pop()) {
      if (seen.has(name) || name.startsWith("Delete")) continue;
      seen.add(name);
      const state = restore.States[name];
      const onProblem = state?.Type === "Task" ? state.Catch?.at(-1)?.Next : "Delete after a problem";
      expect([name, onProblem, state?.End]).toEqual([name, "Delete after a problem", undefined]);
      todo.push(...nextOf(name));
    }
    expect([...seen]).toContain("Read");
  });

  it("asks the function only for steps it has", () => {
    const source = readFileSync(fileURLToPath(new URL("steps.ts", import.meta.url)), "utf8");
    const asked = [restore, cleanUp].flatMap(({ States }) => Object.values(States).flatMap((state) => state.Arguments?.Payload?.step ?? []));
    expect(new Set(asked)).toEqual(new Set([...source.matchAll(/case "([a-z_]+)"/g)].map((one) => one[1])));
  });

  it("goes back for the migrations of a release, asks as the same one, and always looks for copies", () => {
    const first = (name: string) => restore.States[name]?.Catch?.map((one) => [one.ErrorEquals, one.Next])[0];
    expect(["Read", "Compare with the copy", "Write"].map((name) => first(name))).toEqual([
      [["OtherMigrationsError"], "Catch up"], [["OtherMigrationsError"], "Catch up"], [["OtherMigrationsError"], "Ask what to do"],
    ]);
    expect(restore.States["Ask what to do"]?.Arguments?.Payload).toMatchObject({ by: "{% $states.context.Execution.Id %}" });
    expect(cleanUp.States[cleanUp.StartAt]?.Catch?.map((one) => one.Next)).toEqual(["Find the copies"]);
  });

  it("goes into the template whole", () => {
    const whole = withSteps(template);
    expect(whole).not.toMatch(/__[A-Z_]+__/);
    // What Amazon takes without a place to keep it in.
    expect(whole.length).toBeLessThan(51_200);
  });
});
