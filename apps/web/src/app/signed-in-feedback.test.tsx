import { beforeEach, describe, expect, it, vi } from "vitest";
import { getSession } from "../features/access/session.ts";
import { FeedbackButton } from "../features/feedback/feedback-button.tsx";
import { isWebFlagOn } from "../flags.ts";
import { SignedInFeedback } from "./signed-in-feedback.tsx";

vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("../flags.ts", () => ({ isWebFlagOn: vi.fn() }));
vi.mock("../features/access/session.ts", () => ({ getSession: vi.fn() }));
vi.mock("../features/feedback/feedback-button.tsx", () => ({ FeedbackButton: () => null }));

const flag = vi.mocked(isWebFlagOn);
const session = vi.mocked(getSession);

beforeEach(() => {
  vi.resetAllMocks();
  flag.mockResolvedValue(true);
});

describe("SignedInFeedback", () => {
  it("shows the button to a signed-in user", async () => {
    session.mockResolvedValue({ user: { email: "tester@example.com" } });
    const element = await SignedInFeedback();
    expect(element?.type).toBe(FeedbackButton);
  });

  it("shows nothing when nobody is signed in", async () => {
    session.mockResolvedValue(null);
    expect(await SignedInFeedback()).toBeNull();
  });

  it("shows nothing, rather than failing the page, when the session call fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    session.mockRejectedValue(new DOMException("The operation timed out.", "TimeoutError"));
    expect(await SignedInFeedback()).toBeNull();
  });

  it("does not ask for the session while the accounts flag is off", async () => {
    flag.mockResolvedValue(false);
    expect(await SignedInFeedback()).toBeNull();
    expect(session).not.toHaveBeenCalled();
  });
});
