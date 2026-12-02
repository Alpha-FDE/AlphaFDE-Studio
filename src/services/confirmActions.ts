/**
 * AlphaFDE Studio — Confirmation / review actions
 *
 * `POST /api/confirm` and `POST /api/review` share one action vocabulary. The
 * resulting match states match what the workspace renders:
 *   符合 (confirmed) · 排除 (rejected) · 待审核 (escalated or submitted) · 待检验 (returned)
 *
 * The in-browser client (`src/client/alpha_db.ts`) mirrors this table for
 * static mode. It cannot import it: `alpha_db.js` is served as a plain browser
 * script and must stay free of runtime `require` calls, so the test suite
 * asserts that both copies agree.
 */
import { MatchState } from "../types/schema";
import { ValidationError } from "./errors";

export const CONFIRM_ACTIONS = ["confirm", "reject", "escalate", "submit", "return"] as const;

export type ConfirmAction = (typeof CONFIRM_ACTIONS)[number];

export const CONFIRM_STATE_BY_ACTION: Readonly<Record<ConfirmAction, MatchState>> = {
  confirm: "符合",
  reject: "排除",
  escalate: "待审核",
  submit: "待审核",
  return: "待检验"
};

export function isConfirmAction(value: unknown): value is ConfirmAction {
  return typeof value === "string" && (CONFIRM_ACTIONS as readonly string[]).includes(value);
}

/**
 * Resolve the state for an action.
 * @throws ValidationError when the action is not part of the contract, so an
 *         unknown action can never be reported back to the operator as success.
 */
export function resolveConfirmState(action: string): MatchState {
  if (!isConfirmAction(action)) {
    throw new ValidationError(
      `Unsupported confirm action: ${JSON.stringify(action)}. Expected one of: ${CONFIRM_ACTIONS.join(", ")}.`
    );
  }
  return CONFIRM_STATE_BY_ACTION[action];
}
