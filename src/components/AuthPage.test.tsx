import { fireEvent, render } from "@solidjs/testing-library";
import { QueryClientProvider } from "@tanstack/solid-query";
import { flush } from "solid-js";
import { beforeEach, describe, expect, test, vi } from "vitest";

import { createQueryClient } from "../lib/queries";
import { expectNoAxeViolations } from "../test/a11y";
import { TestRouter, createTestRouter } from "../test/router";
import AuthPage from "./AuthPage";

const authMocks = vi.hoisted(() => ({
  signIn: {
    email: vi.fn(),
    passkey: vi.fn(),
  },
  signUp: {
    email: vi.fn(),
  },
  getLastUsedLoginMethod: vi.fn(),
  sendVerificationEmail: vi.fn(),
}));

const hibpMocks = vi.hoisted(() => ({
  checkPasswordBreached: vi.fn(),
}));

vi.mock("../lib/auth-client", () => ({ authClient: authMocks }));
vi.mock("../lib/hibp", () => hibpMocks);
vi.mock("./TurnstileWidget", () => ({
  default: (props: { onToken: (token: string | null) => void }) => (
    <button type="button" onClick={() => props.onToken("test-captcha")}>
      Set captcha token
    </button>
  ),
}));

function renderAuth(props: {
  mode: "login" | "signup";
  redirect?: string;
}) {
  const queryClient = createQueryClient();
  const router = createTestRouter("/login");
  return render(() => (
    <QueryClientProvider client={queryClient}>
      <TestRouter router={router}>
        <AuthPage {...props} />
      </TestRouter>
    </QueryClientProvider>
  ));
}

function fillSignup(
  utils: ReturnType<typeof renderAuth>,
  password: string,
) {
  fireEvent.input(utils.getByLabelText("Name"), {
    target: { value: "Ada Lovelace" },
  });
  fireEvent.input(utils.getByLabelText("Email"), {
    target: { value: "ada@example.com" },
  });
  fireEvent.input(utils.getByLabelText("Password"), {
    target: { value: password },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  authMocks.getLastUsedLoginMethod.mockReturnValue(null);
  hibpMocks.checkPasswordBreached.mockResolvedValue({ status: "safe" });
  authMocks.signUp.email.mockResolvedValue({ data: null, error: null });
  authMocks.signIn.email.mockResolvedValue({ data: null, error: null });
});

describe("<AuthPage />", () => {
  test("shows the last login method and device-code entry on the login screen", async () => {
    authMocks.getLastUsedLoginMethod.mockReturnValue("passkey");
    const { getByText, getByRole } = renderAuth({ mode: "login" });
    flush();

    await vi.waitFor(() => {
      expect(getByText(/Last sign-in:/)).toBeInTheDocument();
      expect(getByText("Passkey")).toBeInTheDocument();
    });
    expect(
      getByRole("button", { name: /Sign in with a passkey/ }),
    ).toHaveTextContent("Last used");
    const deviceLink = getByRole("link", { name: "Enter a device code" });
    expect(deviceLink).toHaveAttribute("href", "/device");
    expect(getByText(/Have I Been Pwned/)).toBeInTheDocument();
  });

  test("sign-up checks a password with HIBP k-anonymity and blocks breached passwords", async () => {
    hibpMocks.checkPasswordBreached.mockResolvedValue({
      status: "compromised",
      count: 12345,
    });
    const utils = renderAuth({ mode: "signup" });
    fillSignup(utils, "correct horse battery staple");
    fireEvent.blur(utils.getByLabelText("Password"));
    flush();

    await vi.waitFor(() => {
      expect(hibpMocks.checkPasswordBreached).toHaveBeenCalledWith(
        "correct horse battery staple",
      );
      expect(utils.getByRole("alert")).toHaveTextContent(
        "This password has appeared in 12,345 data breaches.",
      );
    });

    fireEvent.click(utils.getByRole("button", { name: "Set captcha token" }));
    flush();
    fireEvent.submit(utils.getByRole("button", { name: "Create account" }).closest("form")!);
    flush();

    await vi.waitFor(() => {
      expect(authMocks.signUp.email).not.toHaveBeenCalled();
    });
  });

  test("sign-up shows safe HIBP status and submits when the password is clean", async () => {
    const utils = renderAuth({ mode: "signup" });
    fillSignup(utils, "a very clean passphrase");
    fireEvent.blur(utils.getByLabelText("Password"));
    flush();

    await vi.waitFor(() => {
      expect(utils.getByText("Not found in known data breaches.")).toBeInTheDocument();
    });

    fireEvent.click(utils.getByRole("button", { name: "Set captcha token" }));
    flush();
    fireEvent.submit(utils.getByRole("button", { name: "Create account" }).closest("form")!);
    flush();

    await vi.waitFor(() => {
      expect(authMocks.signUp.email).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "ada@example.com",
          name: "Ada Lovelace",
          password: "a very clean passphrase",
          callbackURL: "/mfa?verified=1",
          fetchOptions: { headers: { "x-captcha-response": "test-captcha" } },
        }),
      );
    });
    expect(await utils.findByText("Verify your email")).toBeInTheDocument();
  });

  test("keeps the post-sign-in redirect through the MFA step", async () => {
    const utils = renderAuth({ mode: "login", redirect: "/cart?item=1" });
    fireEvent.input(utils.getByLabelText("Email"), {
      target: { value: "ada@example.com" },
    });
    fireEvent.input(utils.getByLabelText("Password"), {
      target: { value: "a very clean passphrase" },
    });
    fireEvent.click(utils.getByRole("button", { name: "Set captcha token" }));
    flush();
    fireEvent.submit(
      utils.getByRole("button", { name: "Sign in" }).closest("form")!,
    );
    flush();

    await vi.waitFor(() => {
      expect(authMocks.signIn.email).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "ada@example.com",
          callbackURL: "/mfa?redirect=%2Fcart%3Fitem%3D1",
        }),
      );
    });
  });

  test("passes component-level axe checks", async () => {
    const { container } = renderAuth({ mode: "signup" });
    await expectNoAxeViolations(container);
  });
});
