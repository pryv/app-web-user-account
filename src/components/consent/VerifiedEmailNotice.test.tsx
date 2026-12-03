// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

/**
 * [VENT] The verified-email notice of a consent block: a warning while a
 * required proof blocks Approve, the cooldown pointing at the welcome mail, and
 * a way back from "Use another address".
 */

import "../../i18n";
import { VerifiedEmailNotice, type VerifiedEmailNoticeProps } from "./VerifiedEmailNotice";
import type { VerifiedEmailState } from "../../lib/useVerifiedEmail";

function show(state: VerifiedEmailState, props: Partial<VerifiedEmailNoticeProps> = {}) {
  const handlers = { onAdd: vi.fn(), onSend: vi.fn(), onChange: vi.fn(), onCancel: vi.fn(), onRetry: vi.fn() };
  render(<VerifiedEmailNotice username={null} appName="Diary" state={state} required {...handlers} {...props} />);
  return handlers;
}

const tones = () => [...document.querySelectorAll("[role=alert]")].map((a) => a.getAttribute("data-tone"));

describe("[VENT] VerifiedEmailNotice", () => {
  afterEach(cleanup);

  it("[VEN1] a required proof not made yet is a warning; a proof made is a success", () => {
    for (const state of [
      { kind: "unproved", email: "a@example.com" },
      { kind: "missing", suggested: null },
      { kind: "waiting", email: "a@example.com", viaAdd: false, canSendAgain: false },
      { kind: "cooldown", email: "a@example.com", viaAdd: false, until: 2_000_000_000, sent: true },
      { kind: "unavailable" },
    ] as VerifiedEmailState[]) {
      show(state);
      expect(tones()).toEqual(["warning"]);
      cleanup();
    }
    show({ kind: "proved", email: "a@example.com", here: false });
    expect(tones()).toEqual(["success"]);
  });

  it("[VEN2] an address added for a consent that only reads it stays an information", () => {
    show({ kind: "waiting", email: "a@example.com", viaAdd: true, canSendAgain: false }, { required: false });
    expect(tones()).toEqual(["info"]);
  });

  it("[VEN3] the cooldown says the link is in the welcome mail", () => {
    show({ kind: "cooldown", email: "a@example.com", viaAdd: false, until: 2_000_000_000, sent: true });
    expect(screen.getByTestId("verified-email").textContent).toMatch(/welcome email/);
  });

  it("[VEN6] Cancel gives the focus back to Use another address once the account is shown again", () => {
    const handlers = { onAdd: vi.fn(), onSend: vi.fn(), onChange: vi.fn(), onCancel: vi.fn(), onRetry: vi.fn() };
    const props = { username: null, appName: "Diary", required: true, ...handlers };
    const { rerender } = render(<VerifiedEmailNotice {...props} state={{ kind: "missing", suggested: null, changing: true }} />);
    const cancelButton = screen.getByRole("button", { name: "Cancel" });
    cancelButton.focus();
    fireEvent.click(cancelButton);
    rerender(<VerifiedEmailNotice {...props} state={{ kind: "checking" }} />);
    rerender(<VerifiedEmailNotice {...props} state={{ kind: "unproved", email: "a@example.com" }} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Use another address" }));
  });

  it("[VEN5] Send again is off during a cooldown, on once it is over", () => {
    show({ kind: "cooldown", email: "a@example.com", viaAdd: false, until: 2_000_000_000, sent: true });
    expect((screen.getByRole("button", { name: "Send again" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    show({ kind: "waiting", email: "a@example.com", viaAdd: false, canSendAgain: true });
    expect((screen.getByRole("button", { name: "Send again" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("[VEN4] Cancel only on the form opened by Use another address", () => {
    show({ kind: "missing", suggested: null });
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    cleanup();
    const changing = show({ kind: "missing", suggested: null, changing: true });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(changing.onCancel).toHaveBeenCalledTimes(1);
    cleanup();
    // Still there after a refused address.
    show({ kind: "taken", viaAdd: true, changing: true });
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    cleanup();
    show({ kind: "error", at: "add", viaAdd: true, message: "no", changing: true }, { required: false });
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  it("[VEN7] the code field: shown while a mail's link is waited for, not once proved or without an address", () => {
    const onVerifyCode = vi.fn(async () => null);
    for (const state of [
      { kind: "unproved", email: "a@example.com" },
      { kind: "waiting", email: "a@example.com", viaAdd: false, canSendAgain: false },
      { kind: "cooldown", email: "a@example.com", viaAdd: false, until: 2_000_000_000, sent: true },
    ] as VerifiedEmailState[]) {
      show(state, { onVerifyCode });
      expect(screen.getByLabelText("Code from the email")).toBeTruthy();
      cleanup();
    }
    for (const state of [
      { kind: "proved", email: "a@example.com", here: false },
      { kind: "missing", suggested: null },
      { kind: "sending", email: "a@example.com", viaAdd: false },
      { kind: "unavailable" },
    ] as VerifiedEmailState[]) {
      show(state, { onVerifyCode });
      expect(screen.queryByLabelText("Code from the email")).toBeNull();
      cleanup();
    }
    // A page that does not take codes shows none.
    show({ kind: "waiting", email: "a@example.com", viaAdd: false, canSendAgain: false });
    expect(screen.queryByLabelText("Code from the email")).toBeNull();
  });

  it("[VEN8] a refused code: its message under the field, cleared on input; the value is passed as typed", async () => {
    const onVerifyCode = vi.fn(async () => "This code is not valid or has expired.");
    show({ kind: "waiting", email: "a@example.com", viaAdd: true, canSendAgain: false }, { onVerifyCode });
    const field = screen.getByLabelText("Code from the email") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "k7qm 2xrd" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await screen.findByText("This code is not valid or has expired.");
    expect(onVerifyCode).toHaveBeenCalledWith("k7qm 2xrd");
    expect(field.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(field, { target: { value: "K7QM-2XRE" } });
    expect(screen.queryByText("This code is not valid or has expired.")).toBeNull();
  });

  it("[VEN9] the field and its button are off while the code is checked", async () => {
    let settle: (v: string | null) => void = () => {};
    const onVerifyCode = vi.fn(() => new Promise<string | null>((resolve) => (settle = resolve)));
    show({ kind: "unproved", email: "a@example.com" }, { onVerifyCode });
    const field = screen.getByLabelText("Code from the email") as HTMLInputElement;
    fireEvent.change(field, { target: { value: "K7QM-2XRD" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify" }));
    await screen.findByRole("button", { name: "Verifying…" });
    expect(field.disabled).toBe(true);
    settle("no");
    await screen.findByText("no");
    expect(field.disabled).toBe(false);
  });
});
