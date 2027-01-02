"use client";

import { useState } from "react";

type Problems = Readonly<Record<string, string>>;

const problemId = (field: string) => `${field}-problem`;

/**
 * What is wrong with a step that isn't a react-hook-form: a sentence under each wrong
 * field, and the cursor in the first one.
 */
export function useStepProblems() {
  const [problems, setProblems] = useState<Problems>({});

  /** Each check is a field's id, whether it is right, and what to say if it isn't. */
  function findWrong(checks: readonly (readonly [field: string, isRight: boolean, message: string])[]): boolean {
    const failed = checks.filter(([, isRight]) => !isRight);
    // The first thing wrong with a field is the one to say.
    setProblems(Object.fromEntries(failed.toReversed().map(([field, , message]) => [field, message])));
    if (failed[0]) document.querySelector<HTMLElement>(`#${failed[0][0]}`)?.focus();
    return failed.length > 0;
  }

  function wrong(field: string) {
    return problems[field] ? { "aria-invalid": true, "aria-describedby": problemId(field) } : {};
  }

  return { problems, wrong, findWrong };
}

/** Goes right under its field. */
export function StepProblem({ of, problems }: { of: string; problems: Problems }) {
  if (!problems[of]) return null;
  return (
    <p id={problemId(of)} className="text-sm text-destructive">
      {problems[of]}
    </p>
  );
}
