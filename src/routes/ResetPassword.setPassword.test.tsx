// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * [RSPS] The "Set a new password" step (reached with `?resetToken=`):
 * - the new password is typed twice; while the two differ the page says so
 *   and offers no submit;
 * - with `&username=` (reset links that name the account) the login is shown
 *   read-only and sent as is; without it the field stays editable.
 */

const service = vi.hoisted(() => ({
  requestPasswordReset: vi.fn(async () => undefined),
  resetPassword: vi.fn(async () => undefined),
  info: vi.fn(async () => ({ features: {} })),
}));
vi.mock("../lib/service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/service")>()),
  getService: () => service,
  resolveUserId: async (_s: unknown, username: string) => username,
}));

vi.mock("pryv", () => ({ default: { Service: class {} } }));

import ResetPassword from "./ResetPassword";

function renderAt(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/reset-password" element={<ResetPassword />} />
      </Routes>
    </MemoryRouter>,
  );
}

function field(container: HTMLElement, id: string): HTMLInputElement {
  return container.querySelector<HTMLInputElement>(`#${id}`)!;
}

function submitButton(): HTMLButtonElement {
  return screen.getByRole("button", { name: /Update password/ });
}

describe("[RSPS] reset password: set a new password", () => {
  beforeEach(() => service.resetPassword.mockClear());
  afterEach(() => cleanup());

  it("[RSPS1] with resetToken and username: the login is read-only and sent", async () => {
    const { container } = renderAt("/reset-password?resetToken=tok1&username=alice");
    const login = field(container, "username");
    expect(login.value).toBe("alice");
    expect(login.readOnly).toBe(true);
    fireEvent.change(field(container, "newPassword"), { target: { value: "n3w-passw0rd" } });
    fireEvent.change(field(container, "confirmPassword"), { target: { value: "n3w-passw0rd" } });
    fireEvent.click(submitButton());
    await waitFor(() => expect(service.resetPassword).toHaveBeenCalled());
    expect(service.resetPassword).toHaveBeenCalledWith("alice", "n3w-passw0rd", "tok1", expect.anything());
  });

  it("[RSPS2] with resetToken and no username: the login field is editable, empty, and its value is sent", async () => {
    const { container } = renderAt("/reset-password?resetToken=tok2");
    const login = field(container, "username");
    expect(login.readOnly).toBe(false);
    expect(login.value).toBe("");
    fireEvent.change(login, { target: { value: "bob@example.test" } });
    expect(login.value).toBe("bob@example.test");
    fireEvent.change(field(container, "newPassword"), { target: { value: "n3w-passw0rd" } });
    fireEvent.change(field(container, "confirmPassword"), { target: { value: "n3w-passw0rd" } });
    fireEvent.click(submitButton());
    await waitFor(() => expect(service.resetPassword).toHaveBeenCalled());
    expect(service.resetPassword).toHaveBeenCalledWith("bob@example.test", "n3w-passw0rd", "tok2", expect.anything());
  });

  it("[RSPS3] the two passwords differ: the page says so, offers no submit and sends nothing", async () => {
    const { container } = renderAt("/reset-password?resetToken=tok3&username=alice");
    fireEvent.change(field(container, "newPassword"), { target: { value: "n3w-passw0rd" } });
    expect(submitButton().disabled).toBe(true);
    expect(screen.queryByText("The two passwords do not match.")).toBeNull();
    fireEvent.change(field(container, "confirmPassword"), { target: { value: "n3w-passw0rX" } });
    expect(screen.getByText("The two passwords do not match.")).toBeTruthy();
    expect(field(container, "confirmPassword").getAttribute("aria-invalid")).toBe("true");
    expect(submitButton().disabled).toBe(true);
    fireEvent.submit(container.querySelector("form")!);
    await new Promise((r) => setTimeout(r, 0));
    expect(service.resetPassword).not.toHaveBeenCalled();

    fireEvent.change(field(container, "confirmPassword"), { target: { value: "n3w-passw0rd" } });
    expect(screen.queryByText("The two passwords do not match.")).toBeNull();
    expect(submitButton().disabled).toBe(false);
  });

  it("[RSPS4] no resetToken: a username hint stays editable and no password is asked", () => {
    const { container } = renderAt("/reset-password?username=alice");
    expect(field(container, "username").readOnly).toBe(false);
    expect(field(container, "newPassword")).toBeNull();
    expect(field(container, "confirmPassword")).toBeNull();
  });
});
