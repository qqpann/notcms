import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { MockInstance } from "vitest";

const promptMocks = vi.hoisted(() => ({
  checkbox: vi.fn(),
  confirm: vi.fn(),
}));
const terminalMocks = vi.hoisted(() => ({
  isInteractiveTerminal: vi.fn(),
}));

vi.mock("@inquirer/prompts", () => promptMocks);
vi.mock("../src/cli/features/terminal.js", () => terminalMocks);

import skill from "../skills/notcms/SKILL.md";
import { offerSkills, skills } from "../src/cli/features/skills";

const CLAUDE_FILE = ".claude/skills/notcms/SKILL.md";
const AGENTS_FILE = ".agents/skills/notcms/SKILL.md";

type Choice = { name: string; value: { file: string }; checked: boolean };

describe("NotCMS skill", () => {
  let dir: string;
  let cwdSpy: ReturnType<typeof vi.spyOn>;
  let logSpy: MockInstance<typeof console.log>;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(tmpdir(), "notcms-skills-"));
    cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(dir);
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    terminalMocks.isInteractiveTerminal.mockReturnValue(true);
    // Pressing Enter accepts the checked choices.
    promptMocks.checkbox.mockImplementation(async () => checkedTargets());
  });

  afterEach(async () => {
    cwdSpy.mockRestore();
    logSpy.mockRestore();
    vi.clearAllMocks();
    process.exitCode = undefined;
    await fs.rm(dir, { recursive: true, force: true });
  });

  it.each([
    { marker: "CLAUDE.md", file: CLAUDE_FILE, other: AGENTS_FILE },
    { marker: "AGENTS.md", file: AGENTS_FILE, other: CLAUDE_FILE },
  ])(
    "shows every path in init and checks the one for $marker",
    async ({ marker, file, other }) => {
      await write(marker, "");

      await offerSkills();

      const names = choices().map(({ name }) => name);
      expect(names).toEqual([
        expect.stringContaining(CLAUDE_FILE),
        expect.stringContaining(AGENTS_FILE),
      ]);
      await expect(read(file)).resolves.toBe(skill);
      await expect(read(other)).rejects.toThrow("ENOENT");
    }
  );

  it("adds nothing in init when no path is chosen", async () => {
    await write("CLAUDE.md", "");
    promptMocks.checkbox.mockResolvedValue([]);

    await offerSkills();

    await expect(fs.readdir(dir)).resolves.toEqual(["CLAUDE.md"]);
  });

  it.each([
    { reason: "no agent is detected", interactive: true, marker: "README.md" },
    { reason: "nobody can answer", interactive: false, marker: "CLAUDE.md" },
  ])(
    "only mentions the command in init when $reason",
    async ({ interactive, marker }) => {
      terminalMocks.isInteractiveTerminal.mockReturnValue(interactive);
      await write(marker, "");

      await offerSkills();

      expect(promptMocks.checkbox).not.toHaveBeenCalled();
      expect(output()).toContain("npx notcms skills");
      await expect(fs.readdir(dir)).resolves.toEqual([marker]);
    }
  );

  it("says nothing in init when the project already has the skill", async () => {
    await write(CLAUDE_FILE, "edited");

    await offerSkills();

    expect(promptMocks.checkbox).not.toHaveBeenCalled();
    expect(output()).toBe("");
    await expect(read(CLAUDE_FILE)).resolves.toBe("edited");
  });

  it.each([
    { accepted: true, content: skill },
    { accepted: false, content: "edited" },
  ])(
    "asks before replacing a changed skill (accepted: $accepted)",
    async ({ accepted, content }) => {
      await write(CLAUDE_FILE, "edited");
      promptMocks.confirm.mockResolvedValue(accepted);

      await skills(["claude"]);

      expect(promptMocks.confirm).toHaveBeenCalledWith(
        expect.objectContaining({ default: false })
      );
      await expect(read(CLAUDE_FILE)).resolves.toBe(content);
      expect(process.exitCode).toBeUndefined();
    }
  );

  function choices(): Choice[] {
    return promptMocks.checkbox.mock.calls[0][0].choices;
  }

  function checkedTargets() {
    return choices()
      .filter(({ checked }) => checked)
      .map(({ value }) => value);
  }

  async function write(file: string, content: string) {
    await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await fs.writeFile(path.join(dir, file), content);
  }

  function read(file: string) {
    return fs.readFile(path.join(dir, file), "utf-8");
  }

  function output(): string {
    return logSpy.mock.calls.map(([value]) => String(value)).join("\n");
  }
});
