import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { checkbox, confirm } from "@inquirer/prompts";
import chalk from "chalk";
import skill from "../../../skills/notcms/SKILL.md";
import { isInteractiveTerminal } from "./terminal.js";

type SkillTarget = {
  name: string;
  agents: string;
  file: string;
  /** Files and directories that show the project is used with these agents. */
  markers: string[];
};

const SKILL_TARGETS: readonly SkillTarget[] = [
  {
    name: "claude",
    agents: "Claude Code",
    file: ".claude/skills/notcms/SKILL.md",
    markers: [".claude", "CLAUDE.md"],
  },
  {
    // The directory that agents share. Each of these reads it.
    name: "agents",
    agents: "Codex, Cursor, GitHub Copilot and others",
    file: ".agents/skills/notcms/SKILL.md",
    markers: [
      ".agents",
      "AGENTS.md",
      ".codex",
      ".cursor",
      ".github/copilot-instructions.md",
    ],
  },
];

export const SKILL_TARGET_NAMES = SKILL_TARGETS.map(({ name }) => name);

/**
 * During `init`, offer the skill when the project already uses a coding agent.
 * Otherwise only mention the command, so that most projects get no extra
 * question and a session without a terminal never waits for an answer.
 */
export async function offerSkills(): Promise<void> {
  if (SKILL_TARGETS.some(({ file }) => existsSync(path.resolve(file)))) return;
  if (!SKILL_TARGETS.some(isUsed) || !isInteractiveTerminal()) {
    console.log(
      `Using an AI coding agent? Add the NotCMS skill to this project: ${chalk.blue("npx notcms skills")}`
    );
    return;
  }
  await addSkills(await promptTargets());
}

/**
 * Add the skill to the named targets, or ask for them when none is named.
 */
export async function skills(names: string[] = []): Promise<void> {
  if (names.length > 0) {
    await addSkills(SKILL_TARGETS.filter(({ name }) => names.includes(name)));
  } else if (isInteractiveTerminal()) {
    await addSkills(await promptTargets());
  } else {
    console.log(
      [
        "Name where to add the NotCMS skill:",
        ...SKILL_TARGETS.map(
          ({ name, agents, file }) =>
            `  ${chalk.blue(`npx notcms skills ${name}`)}  ${file} (${agents})`
        ),
      ].join("\n")
    );
  }
}

function isUsed({ markers }: SkillTarget): boolean {
  return markers.some((marker) => existsSync(path.resolve(marker)));
}

function promptTargets(): Promise<SkillTarget[]> {
  return checkbox({
    message: "Add the NotCMS skill for your AI coding agents (none = skip)",
    choices: SKILL_TARGETS.map((target) => ({
      name: `${target.agents}: ${target.file}`,
      short: target.file,
      value: target,
      checked: isUsed(target),
    })),
  });
}

async function addSkills(targets: readonly SkillTarget[]): Promise<void> {
  for (const { file } of targets) {
    await addSkill(file);
  }
}

async function addSkill(file: string): Promise<void> {
  const absolutePath = path.resolve(file);
  const existing = existsSync(absolutePath)
    ? await fs.readFile(absolutePath, "utf-8")
    : null;
  if (existing === skill) {
    console.log(`${chalk.blue(file)} is up to date.`);
    return;
  }
  if (existing !== null && !(await confirmReplace(file))) {
    console.log(
      `Kept the existing ${chalk.blue(file)}. To replace it, delete it and run the command again.`
    );
    return;
  }
  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  await fs.writeFile(absolutePath, skill);
  console.log(`Saved the NotCMS skill to ${chalk.blue(file)}.`);
}

/** The file may hold the project's own changes, so never replace it unasked. */
async function confirmReplace(file: string): Promise<boolean> {
  if (!isInteractiveTerminal()) {
    process.exitCode = 1;
    return false;
  }
  return confirm({
    message: `${file} differs from the skill in this version of notcms. Replace it?`,
    default: false,
  });
}
