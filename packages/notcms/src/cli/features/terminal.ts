/** Whether a prompt can be answered: a terminal on both ends, outside CI. */
export function isInteractiveTerminal(): boolean {
  const ci = process.env.CI?.trim().toLowerCase();
  const isCi = ci !== undefined && ci !== "" && ci !== "false" && ci !== "0";
  return !isCi && process.stdin.isTTY === true && process.stdout.isTTY === true;
}
