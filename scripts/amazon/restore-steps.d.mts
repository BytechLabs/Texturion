interface State {
  Type: string;
  Next?: string;
  Default?: string;
  End?: true;
  Arguments?: { Payload?: { step: string; by?: string } };
  Choices?: { Next: string }[];
  Catch?: { ErrorEquals: string[]; Next: string }[];
}
export interface Steps {
  StartAt: string;
  States: Record<string, State>;
}
export const restore: Steps;
export const cleanUp: Steps;
export const keyOff: Steps;
export function withSteps(template: string): string;
