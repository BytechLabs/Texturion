#!/usr/bin/env node
/**
 * What the three state machines of docs/deploy/amazon-restore.yaml do (D334):
 * bring a company back, clean up after one that died, and switch a stolen key off.
 *
 *   node scripts/amazon/restore-steps.mjs docs/deploy/amazon-restore.yaml   # the whole template
 *
 * The database decides what is done (`restore.what_next`), and the function does it. This
 * opens the copy, calls the function, and always deletes the copy.
 */
import { readFileSync } from "node:fs";

/** What only the template knows, such as `Job`. Amazon puts it in (DefinitionSubstitutions). */
const given = (name) => `\${${name}}`;

/** Worth another try: the function says so, or Amazon had no room for it. */
const AGAIN = [{
  ErrorEquals: [
    "TryAgainError", "Lambda.ServiceException", "Lambda.AWSLambdaException", "Lambda.SdkClientException",
    "Lambda.TooManyRequestsException", "Lambda.ENILimitReachedException", "Lambda.EC2ThrottledException",
  ],
  IntervalSeconds: 5, MaxAttempts: 6, BackoffRate: 2, MaxDelaySeconds: 120,
}];

/** The function's own words, which hold no record. Anything else gives its name only. */
const PROBLEM =
  "{% $states.errorOutput.Error in ['RestoreStoppedError', 'TryAgainError'] ? $parse($states.errorOutput.Cause).errorMessage : $states.errorOutput.Error %}";
const onError = (next) => [{ ErrorEquals: ["States.ALL"], Assign: { problem: PROBLEM }, Output: {}, Next: next }];
const ON_THE_COPY = onError("Delete after a problem");
/** A release came in between. */
const OTHER_MIGRATIONS = (next, output = {}) => ({ ErrorEquals: ["OtherMigrationsError"], Output: output, Next: next });
const ON_THE_RECORDS = onError("End with a problem");

const call = (step, payload = {}) => ({
  Type: "Task",
  Resource: "arn:aws:states:::lambda:invoke",
  Arguments: { FunctionName: given("Job"), Payload: { step, run: "{% $run %}", ...payload } },
  Output: {},
  Retry: AGAIN,
});
const amazon = (service, action, args) => ({
  Type: "Task", Resource: `arn:aws:states:::aws-sdk:${service}:${action}`, Arguments: args, Output: {},
});
const problem = (words, next) => ({ Type: "Pass", Assign: { problem: words }, Output: {}, Next: next });

/** Nobody but the function reaches it, nothing of it is kept, and it can be deleted. */
const COPY = {
  DbInstanceClass: "db.t4g.micro",
  DbParameterGroupName: given("Settings"),
  DbSubnetGroupName: given("SubnetGroup"),
  VpcSecurityGroupIds: [given("CopyDoor")],
  PubliclyAccessible: false,
  MultiAZ: false,
  EnableIAMDatabaseAuthentication: true,
  AutoMinorVersionUpgrade: false,
  BackupRetentionPeriod: 0,
  DeletionProtection: false,
  CopyTagsToSnapshot: false,
};
const deleteCopy = (id) =>
  amazon("rds", "deleteDBInstance", { DbInstanceIdentifier: id, SkipFinalSnapshot: true, DeleteAutomatedBackups: true });
/** Amazon deletes none that it is still busy with. */
const UNTIL_DELETED = [
  { ErrorEquals: ["Rds.DbInstanceNotFoundException"], MaxAttempts: 0 },
  { ErrorEquals: ["States.ALL"], IntervalSeconds: 60, MaxAttempts: 30, BackoffRate: 1 },
];

export const restore = {
  Comment: 'The job of docs/RESTORE.md. Its input is {"request_id": "…"}, and the database says what to do.',
  QueryLanguage: "JSONata",
  StartAt: "Ask what to do",
  // Less than the four hours after which the database takes a job for dead.
  TimeoutSeconds: 12_600,
  States: {
    // Nothing is open yet and a refusal changes nothing, so a problem here just fails.
    "Ask what to do": {
      ...call("next", { run: "{% $states.context.Execution.Input.request_id %}", by: "{% $states.context.Execution.Id %}" }),
      Assign: {
        run: "{% $states.context.Execution.Input.request_id %}",
        copy: "{% 'loonext-restore-' & $states.context.Execution.Input.request_id %}",
        do: "{% $states.result.Payload.do %}",
        backTo: "{% $exists($states.result.Payload.back_to) ? $states.result.Payload.back_to : '' %}",
        looks: 0,
      },
      Next: "Which",
    },
    Which: {
      Type: "Choice",
      Choices: [
        { Condition: "{% $do = 'open' %}", Next: "Find the oldest minute" },
        { Condition: "{% $do = 'compare' %}", Next: "Compare" },
        { Condition: "{% $do = 'write' %}", Next: "Write" },
        { Condition: "{% $do = 'take_back' %}", Next: "Take back" },
      ],
      Default: "Not understood",
    },
    "Not understood": problem("The database asked for a step this doesn't know", "End with a problem"),

    // A copy: of that minute, or of the last weekly one before it.
    "Find the oldest minute": {
      ...amazon("rds", "describeDBInstanceAutomatedBackups", { DbInstanceIdentifier: "loonext" }),
      Assign: {
        oldest:
          "{% ($found := $states.result.DbInstanceAutomatedBackups[Status = 'active'].RestoreWindow.EarliestTime; $exists($found) ? $string($found) : '') %}",
      },
      Catch: ON_THE_RECORDS,
      Next: "Is that minute kept",
    },
    "Is that minute kept": {
      Type: "Choice",
      Choices: [
        { Condition: "{% $oldest != '' and $toMillis($oldest) <= $toMillis($backTo) %}", Next: "Open that minute" },
      ],
      Default: "Find the weekly ones",
    },
    "Open that minute": {
      ...amazon("rds", "restoreDBInstanceToPointInTime", {
        SourceDBInstanceIdentifier: "loonext", TargetDBInstanceIdentifier: "{% $copy %}", RestoreTime: "{% $backTo %}", ...COPY,
      }),
      Assign: { at: "{% $backTo %}" },
      Catch: ON_THE_COPY,
      Next: "Say what it shows",
    },
    "Find the weekly ones": {
      ...amazon("rds", "describeDBSnapshots", { DbInstanceIdentifier: "loonext", SnapshotType: "awsbackup" }),
      Assign: {
        weekly:
          "{% ($before := $states.result.DbSnapshots[Status = 'available' and $toMillis(SnapshotCreateTime) <= $toMillis($backTo)]; $last := $max($before.$toMillis(SnapshotCreateTime)); $one := $before[$toMillis(SnapshotCreateTime) = $last][0]; $exists($one) ? { 'id': $one.DbSnapshotIdentifier, 'at': $one.SnapshotCreateTime } : { 'id': '', 'at': '' }) %}",
      },
      Catch: ON_THE_RECORDS,
      Next: "Is there one",
    },
    "Is there one": {
      Type: "Choice",
      Choices: [{ Condition: "{% $weekly.id != '' %}", Next: "Open the weekly one" }],
      Default: "None that old",
    },
    "None that old": problem("There is no backup from before that minute", "End with a problem"),
    "Open the weekly one": {
      ...amazon("rds", "restoreDBInstanceFromDBSnapshot", {
        DbInstanceIdentifier: "{% $copy %}", DbSnapshotIdentifier: "{% $weekly.id %}", ...COPY,
      }),
      Assign: { at: "{% $weekly.at %}" },
      Catch: ON_THE_COPY,
      Next: "Say what it shows",
    },
    "Say what it shows": { ...call("opened", { at: "{% $at %}" }), Catch: ON_THE_COPY, Next: "Wait" },
    Wait: { Type: "Wait", Seconds: 30, Next: "Look" },
    Look: {
      ...amazon("rds", "describeDBInstances", { DbInstanceIdentifier: "{% $copy %}" }),
      Assign: {
        looks: "{% $looks + 1 %}",
        status: "{% $states.result.DbInstances[0].DbInstanceStatus %}",
        host: "{% ($it := $states.result.DbInstances[0].Endpoint.Address; $exists($it) ? $it : '') %}",
      },
      Retry: [{ ErrorEquals: ["States.ALL"], IntervalSeconds: 10, MaxAttempts: 5, BackoffRate: 2 }],
      Catch: ON_THE_COPY,
      Next: "Is it open",
    },
    "Is it open": {
      Type: "Choice",
      Choices: [
        { Condition: "{% $status = 'available' and $host != '' %}", Next: "Catch up" },
        // An hour and a half. It takes ten to twenty minutes.
        { Condition: "{% $looks >= 180 or $status = 'failed' or $contains($status, 'incompatible') %}", Next: "It never opened" },
      ],
      Default: "Wait",
    },
    "It never opened": problem("The copy didn't open", "Delete after a problem"),

    // Its rows. Each call says how far it came, and the next goes on from there.
    "Catch up": {
      ...call("catch_up", { host: "{% $host %}" }), Output: "{% $states.result.Payload %}", Catch: ON_THE_COPY, Next: "Did it catch up",
    },
    "Did it catch up": {
      Type: "Choice",
      Choices: [{ Condition: "{% $states.input.done %}", Output: { table: null, after: null }, Next: "Read" }],
      Default: "Catch up",
    },
    Read: {
      ...call("read", { host: "{% $host %}", table: "{% $states.input.table %}", after: "{% $states.input.after %}" }),
      Output: "{% $states.result.Payload %}",
      Catch: [OTHER_MIGRATIONS("Catch up"), ...ON_THE_COPY],
      Next: "Is it read",
    },
    "Is it read": {
      Type: "Choice",
      Choices: [{ Condition: "{% $states.input.done %}", Output: {}, Next: "Compare with the copy" }],
      Default: "Read",
    },
    // While the copy is there, because after a release it has to be read again.
    "Compare with the copy": {
      ...call("compare"), Catch: [OTHER_MIGRATIONS("Catch up"), ...ON_THE_COPY], Next: "Delete the copy",
    },
    "Delete the copy": {
      ...deleteCopy("{% $copy %}"),
      Retry: UNTIL_DELETED,
      // The clean-up gets it then. The preview is there already.
      Catch: [{ ErrorEquals: ["States.ALL"], Output: {}, Next: "End" }],
      Next: "End",
    },

    // The records.
    Compare: { ...call("compare"), Catch: ON_THE_RECORDS, Next: "End" },
    // Nothing was written after a release. Asked again, the database wants another copy.
    Write: { ...call("write"), Catch: [OTHER_MIGRATIONS("Ask what to do"), ...ON_THE_RECORDS], Next: "End" },
    "Take back": { ...call("take_back"), Catch: ON_THE_RECORDS, Next: "End" },
    End: { ...call("ended"), End: true },

    "Delete after a problem": {
      ...deleteCopy("{% $copy %}"),
      Retry: UNTIL_DELETED,
      // It may never have been there. If it is, the clean-up gets it.
      Catch: [{ ErrorEquals: ["States.ALL"], Output: {}, Next: "End with a problem" }],
      Next: "End with a problem",
    },
    "End with a problem": {
      ...call("ended", { problem: "{% $problem %}" }),
      Catch: [{ ErrorEquals: ["States.ALL"], Output: {}, Next: "Stopped" }],
      Next: "Stopped",
    },
    Stopped: { Type: "Fail", Error: "RestoreStoppedError", Cause: "{% $problem %}" },
  },
};

/** A copy this old belongs to a restore that died: one may take three and a half hours. */
const TOO_OLD_MS = 5 * 60 * 60 * 1000;

export const cleanUp = {
  Comment: "Deletes copies whose restore died, and what finished restores had read.",
  QueryLanguage: "JSONata",
  StartAt: "Forget what was read",
  TimeoutSeconds: 7200,
  States: {
    // First, so that a copy that can't be deleted doesn't keep it from happening.
    "Forget what was read": {
      ...call("tidy"), Arguments: { FunctionName: given("Job"), Payload: { step: "tidy" } },
      Assign: { problem: "none" },
      // A whole database that stays open is worse, so its copies are looked for all the same.
      Catch: onError("Find the copies"),
      Next: "Find the copies",
    },
    "Find the copies": {
      ...amazon("rds", "describeDBInstances", {}),
      Output: {
        ids: `{% [$states.result.DbInstances[$contains(DbInstanceIdentifier, /^loonext-restore-/) and DbInstanceStatus != 'deleting' and $exists(InstanceCreateTime) and $toMillis(InstanceCreateTime) < $millis() - ${TOO_OLD_MS}].DbInstanceIdentifier] %}`,
      },
      Next: "Delete them",
    },
    "Delete them": {
      Type: "Map",
      Items: "{% $states.input.ids %}",
      ItemProcessor: {
        StartAt: "Delete it",
        States: {
          "Delete it": {
            ...deleteCopy("{% $states.input %}"),
            Retry: UNTIL_DELETED,
            Catch: [{ ErrorEquals: ["Rds.DbInstanceNotFoundException"], Output: {}, Next: "It is gone" }],
            End: true,
          },
          "It is gone": { Type: "Pass", End: true },
        },
      },
      Output: {},
      Next: "Was all of it done",
    },
    "Was all of it done": {
      Type: "Choice", Choices: [{ Condition: "{% $problem != 'none' %}", Next: "Not forgotten" }], Default: "Done",
    },
    "Not forgotten": { Type: "Fail", Error: "RestoreStoppedError", Cause: "{% $problem %}" },
    Done: { Type: "Succeed" },
  },
};

export const keyOff = {
  Comment: "The support portal's key was used in a way nobody uses it, so it stops working.",
  QueryLanguage: "JSONata",
  StartAt: "Find its keys",
  States: {
    "Find its keys": {
      ...amazon("iam", "listAccessKeys", { UserName: given("Portal") }),
      Output: { keys: "{% [$states.result.AccessKeyMetadata.AccessKeyId] %}" },
      Retry: [{ ErrorEquals: ["States.ALL"], IntervalSeconds: 2, MaxAttempts: 8, BackoffRate: 2 }],
      Next: "Switch them off",
    },
    "Switch them off": {
      Type: "Map",
      Items: "{% $states.input.keys %}",
      ItemProcessor: {
        StartAt: "Switch it off",
        States: {
          "Switch it off": {
            ...amazon("iam", "updateAccessKey", { UserName: given("Portal"), AccessKeyId: "{% $states.input %}", Status: "Inactive" }),
            Retry: [{ ErrorEquals: ["States.ALL"], IntervalSeconds: 2, MaxAttempts: 8, BackoffRate: 2 }],
            End: true,
          },
        },
      },
      Output: {},
      End: true,
    },
  },
};

const PLACES = { __RESTORE__: restore, __CLEAN_UP__: cleanUp, __KEY_OFF__: keyOff };

/** The template with its three definitions in place. */
export function withSteps(template) {
  return Object.entries(PLACES).reduce((text, [place, steps]) => {
    if (text.split(place).length !== 2) throw new Error(`${place} has to be in the template once`);
    // Twice: a definition is a text, and a quoted JSON text is the same in YAML.
    return text.replace(place, () => JSON.stringify(JSON.stringify(steps)));
  }, template);
}

if (process.argv[1] === import.meta.filename) {
  process.stdout.write(withSteps(readFileSync(process.argv[2], "utf8")));
}
