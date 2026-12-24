"use client"

import { Button } from "@/app/components/ui/button"
import { Google, WhatsApp } from "@/app/components/ui/icons"
import type {
  AuthMode,
  ReferralCodeStatus,
} from "./auth-form-schema"

type AuthFormFooterProps = {
  authMode: AuthMode
  referralCodeStatus: ReferralCodeStatus
  isShopContext: boolean
  waitlistSuccess: boolean
  loading: boolean
  t: (key: string) => string
  onModeChange: (mode: AuthMode) => void
  onToggleMode: () => void
  onGoogleSignIn: () => Promise<void>
}

export function AuthFormFooter({
  authMode,
  referralCodeStatus,
  isShopContext,
  waitlistSuccess,
  loading,
  t,
  onModeChange,
  onToggleMode,
  onGoogleSignIn,
}: AuthFormFooterProps) {
  const showAlternativeActions =
    !isShopContext && !waitlistSuccess && authMode !== "reset_password"

  return (
    <>
      {showAlternativeActions && (
        <div className="flex items-center gap-4 font-inter text-[11px] font-medium uppercase tracking-widest text-slate-600 before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border dark:text-slate-400">
          {t("auth.orContinue") || "Or continue with"}
        </div>
      )}

      {showAlternativeActions && (
        <Button
          type="button"
          variant="outline"
          className="min-h-12 w-full gap-2.5 whitespace-normal rounded-xl border border-slate-300 bg-transparent text-[14px] font-semibold ring-0 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-white/5"
          onClick={() => window.open("https://wa.me/15512886610", "_blank", "noopener,noreferrer")}
        >
          <WhatsApp size={20} className="text-emerald-600 dark:text-emerald-400" />
          {t("auth.whatsappBtn") || "Use Makinari on WhatsApp"}
        </Button>
      )}

      {false && !waitlistSuccess && authMode !== "reset_password" && (
        <Button
          type="button"
          variant="outline"
          className="w-full font-medium font-inter"
          onClick={onGoogleSignIn}
          disabled={loading}
        >
          <Google className="mr-2 h-4 w-4" />
          Google
          {authMode === "sign_up" && referralCodeStatus !== "valid" && (
            <span className="ml-2 text-xs opacity-60">
              (Referral code required)
            </span>
          )}
        </Button>
      )}

      {!waitlistSuccess && (
        <div className="pt-1 text-center">
          {authMode === "reset_password" ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => onModeChange("sign_in")}
              className="text-sm text-muted-foreground transition-colors font-inter hover:text-foreground"
            >
              {t("auth.rememberPassword") || "Remember your password?"}{" "}
              <span className="font-semibold text-primary underline-offset-4 hover:underline">
                {t("auth.signInLink") || "Sign in"}
              </span>
            </button>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-[14px]">
              <span className="text-slate-600 dark:text-slate-400">
                {authMode === "sign_in"
                  ? t("auth.noAccount") || "Don't have an account?"
                  : t("auth.hasAccount") || "Already have an account?"}
              </span>
              <button
                type="button"
                onClick={onToggleMode}
                className="py-1 font-semibold text-primary underline-offset-4 hover:underline"
              >
                {authMode === "sign_in"
                  ? t("auth.signUpLink") || "Sign up"
                  : t("auth.signInLink") || "Sign in"}
              </button>
            </div>
          )}
          {false && authMode === "sign_in" && (
            <p className="text-xs text-muted-foreground">
              💡 If you signed up with Google, please use the Google button above
            </p>
          )}
        </div>
      )}
    </>
  )
}
