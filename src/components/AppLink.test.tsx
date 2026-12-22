import { fireEvent, render } from "@solidjs/testing-library";
import { describe, expect, test, vi } from "vitest";

import AppLink from "./AppLink";
import { TestRouter, createTestRouter } from "../test/router";

describe("<AppLink />", () => {
  test("renders a real href and navigates on ordinary clicks", () => {
    const router = createTestRouter("/");
    const navigate = vi.spyOn(router, "navigate").mockResolvedValue(undefined as never);
    const { getByRole } = render(() => (
      <TestRouter router={router}>
        <AppLink to="/things">Things</AppLink>
      </TestRouter>
    ));

    const link = getByRole("link", { name: "Things" });
    expect(link).toHaveAttribute("href", "/things");
    expect(link).not.toHaveAttribute("aria-current");

    fireEvent.click(link);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate.mock.calls[0]?.[0]).toMatchObject({ to: "/things" });
  });

  test("marks the current route active and sets aria-current", () => {
    const router = createTestRouter("/things");
    const { getByRole } = render(() => (
      <TestRouter router={router}>
        <AppLink to="/things" activeOptions={{ exact: true }} class="nav-link">
          Things
        </AppLink>
      </TestRouter>
    ));

    const link = getByRole("link", { name: "Things" });
    expect(link).toHaveClass("nav-link", "active");
    expect(link).toHaveAttribute("aria-current", "page");
  });

  test("does not preload on hover unless intent preloading is enabled", () => {
    const router = createTestRouter("/");
    const preload = vi.spyOn(router, "preloadRoute").mockResolvedValue(undefined as never);
    const { getByRole } = render(() => (
      <TestRouter router={router}>
        <AppLink to="/things">Things</AppLink>
      </TestRouter>
    ));

    fireEvent.pointerEnter(getByRole("link", { name: "Things" }));
    fireEvent.focus(getByRole("link", { name: "Things" }));
    expect(preload).not.toHaveBeenCalled();
  });

  test("renders disabled links without an href or navigation", () => {
    const router = createTestRouter("/");
    const navigate = vi.spyOn(router, "navigate").mockResolvedValue(undefined as never);
    const { getByRole } = render(() => (
      <TestRouter router={router}>
        <AppLink to="/things" disabled>
          Things
        </AppLink>
      </TestRouter>
    ));

    const link = getByRole("link", { name: "Things" });
    expect(link).not.toHaveAttribute("href");
    expect(link).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(link);
    expect(navigate).not.toHaveBeenCalled();
  });

  test("keeps external links as plain anchors and supports handlers", () => {
    const router = createTestRouter("/");
    const navigate = vi.spyOn(router, "navigate").mockResolvedValue(undefined as never);
    const onClick = vi.fn((event: MouseEvent) => event.preventDefault());
    const { getByRole } = render(() => (
      <TestRouter router={router}>
        <AppLink to={"https://example.com/docs" as never} onClick={onClick}>
          Docs
        </AppLink>
      </TestRouter>
    ));

    const link = getByRole("link", { name: "Docs" });
    expect(link).toHaveAttribute("href", "https://example.com/docs");
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });
});
