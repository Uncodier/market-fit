/**
 * @jest-environment jsdom
 */

import React from "react"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { AuthForm } from "@/app/components/auth/auth-form"

const signUp = jest.fn()
const signInWithPassword = jest.fn()
const resetPasswordForEmail = jest.fn()
const listFactors = jest.fn()
const challenge = jest.fn()
const verify = jest.fn()
const auth = {
  signUp,
  signInWithPassword,
  resetPasswordForEmail,
  signInWithOAuth: jest.fn(),
  signOut: jest.fn().mockResolvedValue({ error: null }),
  getSession: jest.fn(),
  mfa: { listFactors, challenge, verify },
}
const supabase = {
  auth,
  rpc: jest.fn().mockResolvedValue({ data: false, error: null }),
}

jest.mock("@/lib/supabase/client", () => ({
  createClient: () => supabase,
}))

jest.mock("@/app/context/LocalizationContext", () => ({
  useLocalization: () => ({ t: () => "" }),
}))

describe("AuthForm behavior", () => {
  let consoleLog: jest.SpiedFunction<typeof console.log>

  beforeEach(() => {
    jest.clearAllMocks()
    consoleLog = jest.spyOn(console, "log").mockImplementation(() => undefined)
    signUp.mockResolvedValue({
      data: { user: { email_confirmed_at: null } },
      error: null,
    })
    resetPasswordForEmail.mockResolvedValue({ error: null })
  })

  afterEach(() => {
    consoleLog.mockRestore()
  })

  it("signs up directly without an account-existence preflight", async () => {
    const fetchSpy = jest.spyOn(global, "fetch")
    render(<AuthForm defaultAuthType="signup" isShopContext />)

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "new@example.com" },
    })
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret1" },
    })
    fireEvent.change(screen.getByLabelText(/Phone number/), {
      target: { value: "+1 555 000 0000" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Create Account" }))

    await waitFor(() => {
      expect(signUp).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "new@example.com",
          options: expect.objectContaining({
            data: expect.objectContaining({ phone: "+1 555 000 0000" }),
          }),
        })
      )
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it("keeps a prefilled referral visible and uses the right password autofill mode", async () => {
    render(<AuthForm defaultAuthType="signup" signupData={{ referralCode: "TEST" }} />)

    expect(await screen.findByText(/Invalid referral code/)).toBeInTheDocument()
    const referral = screen.getByLabelText("Referral Code")
    expect(referral).toHaveValue("TEST")
    expect(referral.closest("details")).toHaveAttribute("open")
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "new-password")

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
    expect(screen.queryByLabelText("Referral Code")).not.toBeInTheDocument()
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password")
  })

  it("starts an MFA challenge when password auth has no session", async () => {
    signInWithPassword.mockResolvedValue({
      data: { user: { id: "user-1" }, session: null },
      error: null,
    })
    listFactors.mockResolvedValue({
      data: { totp: [{ id: "factor-1", verified: true }] },
      error: null,
    })
    challenge.mockResolvedValue({
      data: { id: "challenge-1" },
      error: null,
    })
    render(<AuthForm isShopContext />)

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "user@example.com" },
    })
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret1" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }))

    await waitFor(() => {
      expect(challenge).toHaveBeenCalledWith({ factorId: "factor-1" })
    })
    expect(
      screen.getByText("Enter verification code")
    ).toBeInTheDocument()
    expect(
      screen.getByRole("textbox", { name: "Verification code" })
    ).toHaveAttribute("autocomplete", "one-time-code")
  })

  it("keeps the password visibility control keyboard-accessible", () => {
    render(<AuthForm isShopContext />)

    const password = screen.getByLabelText("Password")
    const toggle = screen.getByRole("button", { name: "Show password" })

    expect(toggle).not.toHaveAttribute("tabindex", "-1")
    fireEvent.click(toggle)
    expect(password).toHaveAttribute("type", "text")
    expect(
      screen.getByRole("button", { name: "Hide password" })
    ).toHaveAttribute("aria-pressed", "true")
  })

  it("switches to reset mode and requests a reset email", async () => {
    render(<AuthForm isShopContext />)
    fireEvent.click(
      screen.getByRole("button", { name: "Forgot password?" })
    )
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "user@example.com" },
    })
    fireEvent.click(screen.getByRole("button", { name: "Send Reset Link" }))

    await waitFor(() => {
      expect(resetPasswordForEmail).toHaveBeenCalledWith(
        "user@example.com",
        expect.objectContaining({
          redirectTo: expect.stringContaining("/auth/reset-password"),
        })
      )
    })
  })

  it("starts each reset with the current sign-in address, not an old reset draft", () => {
    render(<AuthForm isShopContext />)
    const email = () => screen.getByLabelText("Email address")
    const forgot = () => screen.getByRole("button", { name: "Forgot password?" })
    fireEvent.change(email(), { target: { value: "first@example.test" } })
    fireEvent.click(forgot())
    expect(email()).toHaveValue("first@example.test")
    fireEvent.change(email(), { target: { value: "draft@example.test" } })
    fireEvent.click(screen.getByRole("button", { name: /Remember your password/ }))
    fireEvent.change(email(), { target: { value: "next@example.test" } })
    fireEvent.click(forgot())
    expect(email()).toHaveValue("next@example.test")
  })

  it("uses the visible address even when autofill changes the field without an input event", async () => {
    render(<AuthForm />)
    const email = () => screen.getByLabelText<HTMLInputElement>("Email address")
    email().value = "autofilled@example.test"
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }))
    expect(email()).toHaveValue("autofilled@example.test")
    email().value = "corrected@example.test"
    fireEvent.click(screen.getByRole("button", { name: "Send Reset Link" }))
    expect(await screen.findByRole("status")).toHaveTextContent("corrected@example.test")
    expect(resetPasswordForEmail).toHaveBeenCalledWith("corrected@example.test", expect.any(Object))
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(1)
  })

  it("rejects an invalid address and does not revert to the sign-in address", async () => {
    render(<AuthForm signupData={{ email: "first@example.test" }} />)
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }))
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "invalid" } })
    fireEvent.click(screen.getByRole("button", { name: "Send Reset Link" }))
    expect(await screen.findByText(/valid email address/i)).toBeInTheDocument()
    expect(resetPasswordForEmail).not.toHaveBeenCalled()
  })

  it("allows a correction and a retry without claiming delivery or losing the buyer redirect", async () => {
    render(<AuthForm isShopContext returnTo="/buyer/orders" />)
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }))
    const email = screen.getByLabelText("Email address")
    const submit = screen.getByRole("button", { name: "Send Reset Link" })
    fireEvent.change(email, { target: { value: "typo@example.test" } })
    fireEvent.click(submit)
    expect(await screen.findByRole("status")).toHaveTextContent("typo@example.test")
    expect(screen.getByRole("status")).toHaveTextContent(/if this address is registered/i)
    fireEvent.change(email, { target: { value: "\u00a0correct+buyer@example.test\u00a0" } })
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    expect(await screen.findByRole("status")).toHaveTextContent("correct+buyer@example.test")
    expect(resetPasswordForEmail).toHaveBeenLastCalledWith("correct+buyer@example.test", {
      redirectTo: `${window.location.origin}/auth/reset-password?returnTo=%2Fbuyer%2Forders`,
    })
    fireEvent.click(screen.getByRole("button", { name: "Resend Reset Link" }))
    await waitFor(() => expect(resetPasswordForEmail).toHaveBeenCalledTimes(3))
  })

  it("locks pending requests and makes rate limits and failures retryable without leaking details", async () => {
    let finish!: (response: { error: { status: number } }) => void
    resetPasswordForEmail
      .mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
      .mockResolvedValueOnce({ error: { code: "access_denied", message: "Private provider detail" } })
    render(<AuthForm />)
    fireEvent.click(screen.getByRole("button", { name: "Forgot password?" }))
    const email = screen.getByLabelText("Email address")
    const submit = screen.getByRole("button", { name: "Send Reset Link" })
    fireEvent.change(email, { target: { value: "owner@example.test" } })
    fireEvent.click(submit)
    await waitFor(() => expect(resetPasswordForEmail).toHaveBeenCalledTimes(1))
    expect(submit).toBeDisabled()
    expect(email).toHaveAttribute("readonly")
    fireEvent.click(submit)
    finish({ error: { status: 429 } })
    expect(await screen.findByRole("alert")).toHaveTextContent(/wait/i)
    expect(resetPasswordForEmail).toHaveBeenCalledTimes(1)
    fireEvent.click(submit)
    await screen.findByText(/could not request/i)
    expect(screen.queryByText(/private provider detail|social provider/i)).not.toBeInTheDocument()
    fireEvent.change(email, { target: { value: "other@example.test" } })
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    fireEvent.click(submit)
    expect(await screen.findByRole("status")).toHaveTextContent("other@example.test")
  })
})
