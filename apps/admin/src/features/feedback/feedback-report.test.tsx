import type { FeedbackReport } from "@smart-bet/contracts";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "../../../messages/ru.json" with { type: "json" };

const lookup =
  (namespace: string) =>
  (key: string, values: Record<string, string> = {}) => {
    const path = `${namespace}.${key}`.split(".");
    const found = path.reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );
    if (typeof found !== "string") throw new Error(`No message ${path.join(".")}`);
    return found.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? "");
  };
vi.mock("next-intl", async (original) => ({
  ...(await original<typeof import("next-intl")>()),
  useTranslations: lookup,
}));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const changeFeedbackStatus = vi.hoisted(() => vi.fn());
const transition = vi.hoisted(() => vi.fn((work: () => Promise<void>) => work()));
vi.mock("./actions.ts", () => ({ changeFeedbackStatus }));
// No DOM in unit tests: state is fixed and a transition runs its work at once, so the component
// can be called outside React and a click driven through the button's handler.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useTransition: () => [false, transition],
  useState: <T,>(initial: T) => [initial, () => {}],
}));

const { FeedbackReportView } = await import("./feedback-report.tsx");
const { Feedback } = messages;

const base: FeedbackReport = {
  id: "0b9a7f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  createdAt: "2026-12-07T12:00:01.000Z",
  status: "done",
  category: "idea",
  text: "Добавьте фильтр по тоталу\nи по форам",
  author: { id: "u1", email: "ann@example.com" },
  context: {
    url: "/matches?sport=football&league=epl",
    webUrl: "http://localhost:3000/matches?sport=football&league=epl",
    filters: { sport: "football", odds: { min: "1.50" } },
    theme: "dark",
    appVersion: "0.0.0+abc1234",
    clientTime: "2026-12-07T15:04:05.000Z",
    truncated: false,
  },
};

const render = (overrides: Partial<FeedbackReport> = {}) =>
  renderToStaticMarkup(<FeedbackReportView report={{ ...base, ...overrides }} />);

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("«", "«");

describe("a feedback report", () => {
  it("shows the text and every part of the context", () => {
    const html = render();
    expect(html).toContain("Добавьте фильтр по тоталу\nи по форам");
    expect(html).toContain("ann@example.com");
    expect(html).toContain(Feedback.categories.idea);
    expect(html).toContain(escaped("/matches?sport=football&league=epl"));
    expect(html).toContain(escaped(JSON.stringify(base.context.filters, null, 2)));
    expect(html).toContain(Feedback.report.themes.dark);
    expect(html).toContain("0.0.0+abc1234");
    expect(html).toContain("07.12.2026, 15:04:05 UTC");
    expect(html).not.toContain(Feedback.report.truncated);
  });

  it("links the reported page with its filters on the web origin, in a new tab", () => {
    const html = render();
    expect(html).toContain(
      `href="${escaped("http://localhost:3000/matches?sport=football&league=epl")}"`,
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(Feedback.report.openPage);
  });

  it.each([null, "javascript:alert(1)"])("links nothing when the link is %j", (webUrl) => {
    const html = render({ context: { ...base.context, webUrl } });
    expect(html).not.toContain(Feedback.report.openPage);
    expect(html).not.toContain("javascript:");
    expect(html).toContain(Feedback.report.noLink);
  });

  it("shows a theme the catalogue does not name as stored", () => {
    expect(render({ context: { ...base.context, theme: "sepia" } })).toContain(">sepia<");
  });

  it("marks a context that was cut", () => {
    expect(render({ context: { ...base.context, truncated: true } })).toContain(
      Feedback.report.truncated,
    );
  });

  it("shows the raw author ID once the account is gone", () => {
    expect(render({ author: { id: "u9", email: null } })).toContain(
      "u9 (учётной записи больше нет)",
    );
  });

  it("offers a move to every other status, reopening included", () => {
    const html = render();
    expect(html).toContain(Feedback.statuses.done);
    for (const status of ["new", "in_progress"] as const)
      expect(html).toContain(`Перевести в «${Feedback.statuses[status]}»`);
    expect(html).not.toContain(`Перевести в «${Feedback.statuses.done}»`);
  });
});

type Props = { children?: ReactNode; onClick?: () => void };

/** Every element of the tree, function components rendered by calling them. */
function elements(node: ReactNode): ReactElement<Props>[] {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (!isValidElement<Props>(node)) return [];
  const { type, props } = node;
  if (typeof type === "function" && !("prototype" in type && type.prototype?.render)) {
    const rendered = (type as (p: Props) => ReactNode)(props);
    return [node, ...elements(rendered)];
  }
  return [node, ...elements(props.children)];
}

function textOf(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<Props>(node)) return textOf(node.props.children);
  return typeof node === "string" ? node : "";
}

describe("the status control", () => {
  it.each([
    { outcome: "success", answer: { ok: true, status: "done" }, refreshCount: 1 },
    { outcome: "a stale status", answer: { ok: false, error: "statusConflict" }, refreshCount: 1 },
    { outcome: "an unavailable API", answer: { ok: false, error: "unavailable" }, refreshCount: 0 },
  ])(
    "sends the displayed status and refreshes $refreshCount time(s) after $outcome",
    async ({ answer, refreshCount }) => {
      refresh.mockClear();
      transition.mockClear();
      changeFeedbackStatus.mockReset().mockResolvedValue(answer);
      const tree = elements(FeedbackReportView({ report: { ...base, status: "new" } }));
      const move = tree.find(
        (element) =>
          element.props.onClick && textOf(element.props.children).includes(Feedback.statuses.done),
      );
      expect(move).toBeDefined();
      move?.props.onClick?.();
      expect(transition).toHaveBeenCalledOnce();
      await transition.mock.results[0]?.value;
      expect(changeFeedbackStatus).toHaveBeenCalledExactlyOnceWith(base.id, "new", "done");
      expect(refresh).toHaveBeenCalledTimes(refreshCount);
    },
  );
});
