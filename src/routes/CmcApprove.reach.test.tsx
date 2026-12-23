// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

/**
 * [RCHA] /cmc-accept: an offer that asks for relationship reach shows its own
 * line, ticked by default; the accept carries `features.reach: true` only when
 * the person left it ticked (and never for an offer that does not ask).
 */

vi.mock("pryv", () => ({
  default: {
    Service: class {},
    Connection: class {
      apiEndpoint: string;
      endpoint: string;
      constructor(apiEndpoint: string) {
        this.apiEndpoint = apiEndpoint;
        this.endpoint = apiEndpoint;
      }
      async username() {
        return new URL(this.apiEndpoint).hostname.split(".")[0];
      }
      async api() {
        return [{}];
      }
      async apiOne() {
        return {};
      }
    },
  },
}));

const cmcMock = vi.hoisted(() => ({ readOffer: vi.fn(), acceptInvite: vi.fn() }));
vi.mock("../lib/pryvClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/pryvClient")>();
  return { ...actual, cmc: { ...actual.cmc, ...cmcMock } };
});

import CmcApprove from "./CmcApprove";
import { SessionProvider } from "../lib/session";

function renderPage() {
  localStorage.setItem("pryv.session.apiEndpoint", "https://tok@alice.core.test/");
  localStorage.setItem("pryv.session.serviceInfoUrl", "https://core.test/reg/service/info");
  const q = new URLSearchParams({ capabilityUrl: "https://cap@requester.test/", scopeStreamId: "s1" });
  render(
    <MemoryRouter initialEntries={[`/cmc-accept?${q.toString()}`]}>
      <SessionProvider>
        <Routes>
          <Route path="/cmc-accept" element={<CmcApprove />} />
        </Routes>
      </SessionProvider>
    </MemoryRouter>,
  );
}

function offer(features: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  cmcMock.readOffer.mockResolvedValue({
    requester: { username: "drclinic", host: "requester.test" },
    requestedPermissions: [{ streamId: "diary", level: "read" }],
    mode: "single-use",
    accessType: "app",
    features,
    ...extra,
  });
}

/**
 * What the accept trigger carries once `@pryv/cmc` writes it through the
 * connection it was handed: the connection's `apiOne` is called the way the
 * library 3.27 calls it (features without reach), and what reaches the
 * session's connection is read back.
 */
async function acceptTriggerFeatures(): Promise<Record<string, unknown>> {
  await waitFor(() => expect(cmcMock.acceptInvite).toHaveBeenCalledTimes(1));
  const [conn] = cmcMock.acceptInvite.mock.calls[0] as [{ apiOne: (m: string, p: unknown, k: string) => Promise<unknown> }];
  let written: { content?: { features?: Record<string, unknown> } } | null = null;
  const proto = Object.getPrototypeOf(conn) as { apiOne: (m: string, p: unknown) => Promise<unknown> };
  const spy = vi.spyOn(proto, "apiOne").mockImplementation(async (_m: string, p: unknown) => {
    written = p as typeof written;
    return {};
  });
  await conn.apiOne("events.create", { type: "consent/accept-cmc", content: { features: { chat: true, systemMessaging: true } } }, "event");
  spy.mockRestore();
  return written!.content!.features!;
}

describe("[RCHA] /cmc-accept: relationship reach", () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    cmcMock.readOffer.mockReset();
    cmcMock.acceptInvite.mockReset();
  });

  it("[RCA1] left ticked: the accept carries features.reach true (library option and trigger)", async () => {
    offer({ chat: true, reach: true });
    cmcMock.acceptInvite.mockResolvedValue({ acceptEventId: "acc-1" });
    renderPage();
    const box = (await screen.findByRole("checkbox", {
      name: "Connected systems and apps of this practice may read the data you share",
    })) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    const features = await acceptTriggerFeatures();
    expect(features).toEqual({ chat: true, systemMessaging: true, reach: true });
    const opts = cmcMock.acceptInvite.mock.calls[0][2] as Record<string, unknown>;
    expect(opts).toMatchObject({ scopeStreamId: "s1", features: { reach: true } });
  });

  it("[RCA2] unticked: the accept says nothing of reach", async () => {
    offer({ chat: true, reach: true });
    cmcMock.acceptInvite.mockResolvedValue({ acceptEventId: "acc-1" });
    renderPage();
    const box = (await screen.findByRole("checkbox")) as HTMLInputElement;
    fireEvent.click(box);
    expect(box.checked).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    const features = await acceptTriggerFeatures();
    expect(features).toEqual({ chat: true, systemMessaging: true });
    const opts = cmcMock.acceptInvite.mock.calls[0][2] as Record<string, unknown>;
    expect(opts.features).toBeUndefined();
  });

  it("[RCA3] an offer that does not ask for reach: no line, nothing sent", async () => {
    offer({ chat: true });
    cmcMock.acceptInvite.mockResolvedValue({ acceptEventId: "acc-1" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(screen.queryByTestId("cmc-reach")).toBeNull();
    const features = await acceptTriggerFeatures();
    expect(features).toEqual({ chat: true, systemMessaging: true });
  });

  it("[RCA4] a membership never has reach, even when the offer says so", async () => {
    offer({ reach: true }, { membership: true });
    cmcMock.acceptInvite.mockResolvedValue({ acceptEventId: "acc-1" });
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Approve" }));
    expect(screen.queryByTestId("cmc-reach")).toBeNull();
    const features = await acceptTriggerFeatures();
    expect(features.reach).toBeUndefined();
  });
});
