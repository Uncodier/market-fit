"use client"

import type { Dispatch, SetStateAction } from "react"
import type { UseFormReturn } from "react-hook-form"
import { Alert, AlertDescription } from "@/app/components/ui/alert"
import { Button } from "@/app/components/ui/button"
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/app/components/ui/form"
import { InputWithIcon } from "@/app/components/ui/input-with-icon"
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  Check,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  Shield,
  Tag,
  User,
} from "@/app/components/ui/icons"
import { LoadingSkeleton } from "@/app/components/ui/loading-skeleton"
import { AuthFormFooter } from "./AuthFormFooter"
import type {
  AuthFormValues,
  AuthMode,
  ReferralCodeStatus,
  ResetFeedback,
  ResetPasswordValues,
} from "./auth-form-schema"

// Keep touch inputs at 16px so iOS Safari scrolls to focus without zooming.
const authInputClassName = "h-12 rounded-xl border-slate-300 bg-transparent text-[16px] md:text-[16px] shadow-sm transition-colors hover:border-slate-400 focus-visible:border-primary focus-visible:ring-ring/20 aria-invalid:border-red-500 dark:border-slate-700 dark:bg-white/[0.03] dark:hover:border-slate-500 dark:focus-visible:border-primary dark:aria-invalid:border-red-400"
const authTextInputClassName = `${authInputClassName} md:[@media(pointer:fine)]:text-[14px]`

const primaryButtonClassName = "group min-h-12 w-full gap-2 whitespace-normal rounded-xl text-[14px] font-semibold"

// Browser autofill can update the visible input without firing a change event.
function visibleEmail(form: HTMLFormElement | null) {
  const input = form?.elements.namedItem("email")
  return input instanceof HTMLInputElement ? input.value.trim() : ""
}

type AuthFormContentProps = {
  authMode: AuthMode
  form: UseFormReturn<AuthFormValues>
  resetForm: UseFormReturn<ResetPasswordValues>
  referralCodeStatus: ReferralCodeStatus
  isShopContext: boolean
  waitlistSuccess: boolean
  resetFeedback: ResetFeedback | null
  onResetEmailChange: () => void
  loading: boolean
  errorMessage: string | null
  showPassword: boolean
  mfaRequired: boolean
  mfaCode: string
  mfaVerifying: boolean
  t: (key: string) => string
  setMfaCode: Dispatch<SetStateAction<string>>
  onSubmit: (values: AuthFormValues) => Promise<void>
  onResetPasswordSubmit: (values: ResetPasswordValues) => Promise<void>
  onTogglePassword: () => void
  onMfaVerify: () => Promise<void>
  onMfaCancel: () => void
  onModeChange: (mode: AuthMode) => void
  onToggleMode: () => void
  onGoogleSignIn: () => Promise<void>
}

export function AuthFormContent(props: AuthFormContentProps) {
  const {
    authMode,
    form,
    resetForm,
    referralCodeStatus,
    isShopContext,
    waitlistSuccess,
    resetFeedback,
    loading,
    errorMessage,
    showPassword,
    mfaRequired,
    mfaCode,
    mfaVerifying,
    t,
  } = props

  return (
    <div className="space-y-4">
      {errorMessage && (
        <Alert
          variant={
            errorMessage.includes("Check your email")
              ? "default"
              : "destructive"
          }
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <AlertDescription className="m-0">{errorMessage}</AlertDescription>
          </div>
        </Alert>
      )}

      {authMode === "sign_up" && referralCodeStatus === "invalid" && (
        <Alert>
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <AlertDescription className="m-0">
              {t("auth.invalidReferralCode") ||
                "Invalid referral code. You can still create your account without it."}
            </AlertDescription>
          </div>
        </Alert>
      )}

      {authMode === "sign_up" && referralCodeStatus === "valid" && (
        <Alert
          variant="default"
          className="border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-900/20"
        >
          <div className="flex items-center gap-2">
            <Check className="h-4 w-4 flex-shrink-0 text-green-600" />
            <AlertDescription className="m-0 text-green-800 dark:text-green-200">
              {t("auth.validReferralCode") ||
                "Valid referral code! You can now create your account."}
            </AlertDescription>
          </div>
        </Alert>
      )}

      {authMode === "reset_password" ? (
        <Form {...resetForm}>
          <form
            noValidate
            onChange={props.onResetEmailChange}
            onSubmit={(event) => {
              resetForm.setValue("email", visibleEmail(event.currentTarget))
              props.onResetEmailChange()
              return resetForm.handleSubmit(props.onResetPasswordSubmit)(event)
            }}
            className="space-y-4"
          >
            <FormField
              control={resetForm.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="block text-[14px] font-medium leading-5 text-foreground">
                    {t("auth.email") || "Email address"}
                  </FormLabel>
                  <FormControl>
                    <InputWithIcon
                      leftIcon={<Mail className="h-4 w-4 text-muted-foreground" />}
                      className={authTextInputClassName}
                      placeholder={t("auth.emailPlaceholder") || "name@example.com"}
                      type="email"
                      autoComplete="email"
                      readOnly={loading}
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="mt-1 text-xs" />
                </FormItem>
              )}
            />
            {resetFeedback?.kind === "requested" ? (
              <Alert role="status">
                <AlertDescription>
                  {t("auth.flows.reset.requested") ||
                    "If this address is registered, check your inbox and spam folder for a reset link:"}{" "}
                  <bdi className="break-all font-medium">{resetFeedback.email}</bdi>
                </AlertDescription>
              </Alert>
            ) : resetFeedback ? (
              <Alert variant="destructive">
                <AlertDescription>
                  {resetFeedback.kind === "rateLimited"
                    ? t("auth.flows.reset.rateLimited") || "Please wait before requesting another link."
                    : t("auth.flows.reset.requestFailed") || "Could not request a reset link. Please try again."}
                </AlertDescription>
              </Alert>
            ) : null}
            <Button
              type="submit"
              className={primaryButtonClassName}
              disabled={loading}
            >
              {loading
                ? t("auth.sending") || "Sending..."
                : resetFeedback?.kind === "requested"
                  ? t("auth.flows.reset.resend") || "Resend Reset Link"
                  : t("auth.sendResetLink") || "Send Reset Link"}
            </Button>
          </form>
        </Form>
      ) : (
        <Form {...form}>
          <form onSubmit={form.handleSubmit(props.onSubmit)} className="space-y-4">
            {authMode === "sign_up" && (
              <div className="grid gap-4 min-[480px]:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="block text-[14px] font-medium leading-5 text-foreground">
                        {t("auth.name") || "Name"}
                      </FormLabel>
                      <FormControl>
                        <InputWithIcon
                          leftIcon={<User className="h-4 w-4 text-muted-foreground" />}
                          className={authTextInputClassName}
                          placeholder={t("auth.namePlaceholder") || "Your name"}
                          type="text"
                          autoComplete="name"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage className="mt-1 text-xs" />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="block text-[14px] font-medium leading-5 text-foreground">
                        {t("auth.phone") || "Phone number"}{" "}
                        <span className="text-[11px] font-normal text-muted-foreground">
                          {t("auth.optional") || "(optional)"}
                        </span>
                      </FormLabel>
                      <FormControl>
                        <InputWithIcon
                          leftIcon={<Phone className="h-4 w-4 text-muted-foreground" />}
                          className={authTextInputClassName}
                          placeholder={
                            t("auth.phonePlaceholder") || "+1 (555) 000-0000"
                          }
                          type="tel"
                          autoComplete="tel"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage className="mt-1 text-xs" />
                    </FormItem>
                  )}
                />
              </div>
            )}

            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="block text-[14px] font-medium leading-5 text-foreground">
                    {t("auth.email") || "Email address"}
                  </FormLabel>
                  <FormControl>
                    <InputWithIcon
                      leftIcon={<Mail className="h-4 w-4 text-muted-foreground" />}
                      className={authTextInputClassName}
                      placeholder={t("auth.emailPlaceholder") || "name@example.com"}
                      type="email"
                      autoComplete="email"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="mt-1 text-xs" />
                </FormItem>
              )}
            />

            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <FormLabel className="block text-[14px] font-medium leading-5 text-foreground">
                      {t("auth.password") || "Password"}
                    </FormLabel>
                    {authMode === "sign_in" && !mfaRequired && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={(event) => {
                          resetForm.reset({ email: visibleEmail(event.currentTarget.form) })
                          props.onModeChange("reset_password")
                        }}
                        className="text-[13px] font-medium text-primary underline-offset-4 hover:underline"
                      >
                        {t("auth.forgotPassword") || "Forgot password?"}
                      </button>
                    )}
                  </div>
                  <FormControl>
                    <InputWithIcon
                      leftIcon={<Lock className="h-4 w-4 text-muted-foreground" />}
                      rightIconButton={
                        <button
                          type="button"
                          className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          aria-pressed={showPassword}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      }
                      onRightIconClick={props.onTogglePassword}
                      className={authTextInputClassName}
                      type={showPassword ? "text" : "password"}
                      autoComplete={authMode === "sign_up" ? "new-password" : "current-password"}
                      placeholder={
                        authMode === "sign_up"
                          ? t("auth.createPassword") || "Create a password"
                          : t("auth.passwordPlaceholder") || "Enter your password"
                      }
                      {...field}
                    />
                  </FormControl>
                  <FormMessage className="mt-1 text-xs" />
                </FormItem>
              )}
            />

            {authMode === "sign_up" && !isShopContext && (
              <details className="group" open={!!form.formState.defaultValues?.referralCode}>
                <summary className="flex w-fit cursor-pointer list-none items-center gap-2 text-sm font-medium text-slate-600 hover:text-foreground dark:text-slate-300 [&::-webkit-details-marker]:hidden">
                  <ChevronDown size={16} className="transition-transform group-open:rotate-180" />
                  {t("auth.referralCode") || "Referral Code"}
                  <span className="text-xs font-normal">{t("auth.optional") || "(optional)"}</span>
                </summary>
                <FormField
                  control={form.control}
                  name="referralCode"
                  render={({ field }) => (
                    <FormItem className="mt-2">
                      <FormLabel className="sr-only">
                        {t("auth.referralCode") || "Referral Code"}
                      </FormLabel>
                      <FormControl>
                        <InputWithIcon
                          leftIcon={<Tag className="h-4 w-4 text-muted-foreground" />}
                          rightIcon={
                            referralCodeStatus === "valid" ? (
                              <Check className="h-4 w-4 text-green-500" />
                            ) : referralCodeStatus === "checking" ? (
                              <LoadingSkeleton size="sm" />
                            ) : null
                          }
                          className={authTextInputClassName}
                          placeholder={t("auth.enterCode") || "Enter code"}
                          type="text"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage className="mt-1 text-xs" />
                    </FormItem>
                  )}
                />
              </details>
            )}

            {mfaRequired && authMode === "sign_in" && (
              <div className="space-y-4 rounded-lg border border-black/5 bg-muted/30 p-4 dark:border-white/5">
                <div className="space-y-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Shield className="h-4 w-4" />
                    {t("auth.mfa.title") || "Enter verification code"}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {t("auth.mfa.desc") ||
                      "Enter the 6-digit code from your authenticator app"}
                  </p>
                </div>
                <div className="space-y-3">
                  <InputWithIcon
                    leftIcon={<Shield className="h-4 w-4 text-muted-foreground" />}
                    className={`${authInputClassName} tracking-widest`}
                    aria-label="Verification code"
                    placeholder="000000"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={mfaCode}
                    onChange={(event) =>
                      props.setMfaCode(event.target.value.replace(/\D/g, ""))
                    }
                    disabled={mfaVerifying}
                  />
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      onClick={props.onMfaVerify}
                      disabled={mfaVerifying || mfaCode.length !== 6}
                      className={`${primaryButtonClassName} !min-w-0 flex-1`}
                    >
                      {mfaVerifying
                        ? t("auth.mfa.verifying") || "Verifying..."
                        : t("auth.mfa.verify") || "Verify"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={props.onMfaCancel}
                      disabled={mfaVerifying}
                      className="min-h-12 rounded-xl font-medium"
                    >
                      {t("auth.mfa.cancel") || "Cancel"}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {!mfaRequired && (
              <Button
                type="submit"
                className={primaryButtonClassName}
                disabled={loading}
              >
                {loading
                  ? authMode === "sign_in"
                    ? t("auth.signingIn") || "Signing in..."
                    : t("auth.creating") || "Creating account..."
                  : authMode === "sign_in"
                    ? t("auth.signInBtn") || "Sign In"
                    : !isShopContext &&
                        referralCodeStatus === "unchecked"
                      ? t("auth.getStarted") || "Get Started"
                      : t("auth.signUpBtn") || "Create Account"}
                {!loading && <ArrowRight size={19} className="motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />}
              </Button>
            )}
          </form>
        </Form>
      )}

      <AuthFormFooter
        authMode={authMode}
        referralCodeStatus={referralCodeStatus}
        isShopContext={isShopContext}
        waitlistSuccess={waitlistSuccess}
        loading={loading}
        t={t}
        onModeChange={props.onModeChange}
        onToggleMode={props.onToggleMode}
        onGoogleSignIn={props.onGoogleSignIn}
      />
    </div>
  )
}
