// Calls action() once; on REAUTH_REQUIRED, prompts once and retries. Returns null on cancel.
export async function withReauthRetry<R extends { ok: boolean; code?: string }>(
  action: () => Promise<R>,
  prompt: () => Promise<boolean>,
): Promise<R | null> {
  const result = await action();
  if (!result.ok && result.code === "REAUTH_REQUIRED") {
    if (!(await prompt())) return null;
    return action();
  }
  return result;
}
