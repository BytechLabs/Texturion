import { AwsClient } from "aws4fetch";

import type { OpsEnv } from "./env";

/**
 * Starts the restore at Amazon. It gets the run's id and nothing else, and asks the database
 * itself what it may do. False when Amazon didn't take it. Starting twice does no harm.
 */
export async function startRestore(env: OpsEnv, run: string): Promise<boolean> {
  const region = env.RESTORE_MACHINE.split(":").at(3);
  const amazon = new AwsClient({
    accessKeyId: env.RESTORE_KEY_ID, secretAccessKey: env.RESTORE_KEY_SECRET, service: "states", region, retries: 2,
  });
  try {
    const response = await amazon.fetch(`https://states.${region}.amazonaws.com/`, {
      method: "POST",
      headers: { "content-type": "application/x-amz-json-1.0", "x-amz-target": "AWSStepFunctions.StartExecution" },
      body: JSON.stringify({ stateMachineArn: env.RESTORE_MACHINE, input: JSON.stringify({ request_id: run }) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error(`the restore didn't start: HTTP ${response.status}`);
    await response.body?.cancel();
    return response.ok;
  } catch (error) {
    console.error("the restore didn't start", error instanceof Error ? error.name : "");
    return false;
  }
}
