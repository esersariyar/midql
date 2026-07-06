import { getProfile, saveProfile } from "../connections/profiles.js";
import type { ConnectionProfile, DialectName, EnvironmentTag } from "../core/types.js";
import { type HandleResult, type OutputBlock, type ReplController, block } from "./controller.js";

interface WizardState {
  name: string;
  dialect: DialectName;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string | null;
  passwordEnv: string | null;
  env: EnvironmentTag;
  readonly: boolean;
}

interface WizardStep {
  key: keyof WizardState | "password";
  prompt: string;
  question(state: Partial<WizardState>): string;
  mask?: boolean;
  apply(value: string, state: Partial<WizardState>): string | null;
}

const steps: WizardStep[] = [
  {
    key: "name",
    prompt: "profile name",
    question: () => "Profile name (e.g. main, staging-db):",
    apply(value, state) {
      const name = value.trim();
      if (!/^[\w-]+$/.test(name)) {
        return "Use letters, numbers, - or _ only.";
      }
      if (getProfile(name)) {
        return `Profile "${name}" already exists — pick another name, or remove it first with \\profile remove ${name}.`;
      }
      state.name = name;
      return null;
    },
  },
  {
    key: "dialect",
    prompt: "dialect",
    question: () => "Database type — postgres or mysql [postgres]:",
    apply(value, state) {
      const dialect = value.trim().toLowerCase() || "postgres";
      if (dialect !== "postgres" && dialect !== "mysql") {
        return `"${value.trim()}" is not supported — type postgres or mysql.`;
      }
      state.dialect = dialect;
      return null;
    },
  },
  {
    key: "host",
    prompt: "host",
    question: () => "Host [localhost]:",
    apply(value, state) {
      state.host = value.trim() || "localhost";
      return null;
    },
  },
  {
    key: "port",
    prompt: "port",
    question: (state) => `Port [${state.dialect === "mysql" ? 3306 : 5432}]:`,
    apply(value, state) {
      const fallback = state.dialect === "mysql" ? 3306 : 5432;
      const trimmed = value.trim();
      if (!trimmed) {
        state.port = fallback;
        return null;
      }
      const port = Number(trimmed);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return `"${trimmed}" is not a valid port.`;
      }
      state.port = port;
      return null;
    },
  },
  {
    key: "database",
    prompt: "database",
    question: () => "Database name:",
    apply(value, state) {
      const database = value.trim();
      if (!database) {
        return "Database name is required.";
      }
      state.database = database;
      return null;
    },
  },
  {
    key: "user",
    prompt: "user",
    question: () => "User:",
    apply(value, state) {
      const user = value.trim();
      if (!user) {
        return "User is required.";
      }
      state.user = user;
      return null;
    },
  },
  {
    key: "password",
    prompt: "password",
    question: () =>
      "Password — stored encrypted. Empty = none, or env:VAR_NAME to read from an environment variable:",
    mask: true,
    apply(value, state) {
      const trimmed = value.trim();
      if (!trimmed) {
        state.password = null;
        state.passwordEnv = null;
      } else if (trimmed.toLowerCase().startsWith("env:")) {
        state.password = null;
        state.passwordEnv = trimmed.slice(4);
      } else {
        state.password = value;
        state.passwordEnv = null;
      }
      return null;
    },
  },
  {
    key: "env",
    prompt: "environment",
    question: () => "Environment — dev, staging or prod [dev]:",
    apply(value, state) {
      const env = value.trim().toLowerCase() || "dev";
      if (env !== "dev" && env !== "staging" && env !== "prod") {
        return `"${value.trim()}" is not valid — type dev, staging or prod.`;
      }
      state.env = env;
      return null;
    },
  },
  {
    key: "readonly",
    prompt: "read-only",
    question: () => "Open read-only by default? y/N:",
    apply(value, state) {
      state.readonly = /^y(es)?$/i.test(value.trim());
      return null;
    },
  },
];

function finishWizard(state: Partial<WizardState>): OutputBlock[] {
  const profile: ConnectionProfile = {
    name: state.name!,
    dialect: state.dialect!,
    host: state.host!,
    port: state.port!,
    database: state.database!,
    user: state.user!,
    encryptedPassword: null,
    passwordEnv: state.passwordEnv ?? null,
    env: state.env!,
    readonly: state.readonly ?? false,
    ssl: false,
  };
  saveProfile(profile, state.password ?? undefined);
  const blocks = [
    block(
      "success",
      `Profile "${profile.name}" saved — ${profile.dialect}://${profile.user}@${profile.host}:${profile.port}/${profile.database} (${profile.env}${profile.readonly ? ", read-only" : ""})`,
    ),
    block("info", `Connect with: \\c ${profile.name}`),
  ];
  if (state.password) {
    blocks.push(block("plain", "Password stored encrypted in ~/.midql (key file: ~/.midql/.key)."));
  }
  return blocks;
}

function askStep(
  controller: ReplController,
  index: number,
  state: Partial<WizardState>,
  prefix: OutputBlock[],
): HandleResult {
  const step = steps[index];
  if (!step) {
    return { blocks: [...prefix, ...finishWizard(state)] };
  }
  controller.setPending({
    prompt: step.prompt,
    mask: step.mask,
    async handle(input: string): Promise<HandleResult> {
      if (input.trim().toLowerCase() === "cancel") {
        return { blocks: [block("info", "Profile setup cancelled.")] };
      }
      const error = step.apply(input, state);
      if (error) {
        return askStep(controller, index, state, [block("warn", error)]);
      }
      return askStep(controller, index + 1, state, []);
    },
  });
  return { blocks: [...prefix, block("info", step.question(state))] };
}

export function startProfileWizard(controller: ReplController, name?: string): HandleResult {
  const state: Partial<WizardState> = {};
  const intro = [
    block("plain", "New connection profile — answer each question, type 'cancel' to abort."),
  ];
  if (name) {
    const error = steps[0]!.apply(name, state);
    if (error) {
      return askStep(controller, 0, state, [...intro, block("warn", error)]);
    }
    return askStep(controller, 1, state, intro);
  }
  return askStep(controller, 0, state, intro);
}
