"use client"

import { useState, useEffect, useSyncExternalStore } from "react"
import { AuthForm } from "@/app/components/auth/auth-form"
import Image from "next/image"
import { MakinariIsotype } from "@/app/components/ui/makinari-isotype"
import { useSafariDetection } from "@/app/hooks/use-safari-detection"
import { ArrowUpRight } from "@/app/components/ui/icons"
import { GitHubIcon } from "@/app/components/ui/social-icons"
import { useLocalization } from "@/app/context/LocalizationContext"
import { createClient } from "@/lib/supabase/client"
import { exitDemoMode, isDemoModeActive } from "@/lib/demo-utils"
import { isShopAuthContext, resolveAuthenticatedSignInRedirect } from "@/lib/auth/post-auth-redirect"
import styles from "./AuthLanding.module.css"
import { GlassMachine } from "./glass-machine/GlassMachine"

const subscribe = () => () => {}

export function AuthLandingClient() {
  // Read the entry URL only after hydration, before the form initializes its fields.
  const ready = useSyncExternalStore(subscribe, () => true, () => false)
  if (!ready) return <div className="min-h-screen bg-background" />
  return <AuthLanding />
}

function readEntryParams() {
  const params = new URL(window.location.href).searchParams
  const signupData = {
    email: params.get("email") || undefined,
    name: params.get("name") || undefined,
    phone: params.get("phone") || undefined,
    referralCode: params.get("referralCode") || params.get("referral_code") || undefined,
  }
  const signup = params.get("mode") === "register" || params.get("signup") === "true" ||
    Object.values(signupData).some(Boolean)
  return {
    signupData,
    signup,
    returnTo: params.get("returnTo"),
    authError: params.get("error"),
  }
}

function AuthLanding() {
  useSafariDetection()
  const { t } = useLocalization()
  const [{ signupData, signup, returnTo, authError }] = useState(readEntryParams)
  const [authType, setAuthType] = useState(signup ? "signup" : "signin")
  const shopAuth = isShopAuthContext(returnTo)

  useEffect(() => {
    if (!authError) return
    const url = new URL(window.location.href)
    url.searchParams.delete("error")
    window.history.replaceState({}, "", url.toString())
  }, [authError])

  // Check in the background: an unavailable session must not hide the form.
  useEffect(() => {
    // Do not re-enter a previous demo when sign-in returns to the workspace.
    if (isDemoModeActive()) exitDemoMode()
    let cancelled = false

    const redirectIfAuthenticated = async () => {
      try {
        const supabase = createClient()
        const { data: { user }, error } = await supabase.auth.getUser()
        if (cancelled) return

        if (error || !user) {
          // Network/lock errors do not prove that the persisted session is invalid.
          return
        }

        const url = new URL(window.location.href)
        const destination = resolveAuthenticatedSignInRedirect(
          url.searchParams.get("returnTo")
        )
        window.location.replace(destination)
      } catch {
        if (!cancelled) console.warn("[AuthLanding] session check unavailable")
      }
    }

    redirectIfAuthenticated()
    return () => {
      cancelled = true
    }
  }, [])

  const getTitle = () => {
    if (authType === "reset") {
      return t('auth.resetTitle') || "Reset your password"
    }
    if (authType === "signin") {
      return t('auth.welcomeBack') || "Welcome back"
    }
    if (shopAuth) {
      return t('auth.welcomeAboard') || "Create your account"
    }
    return t('auth.workspace.signUpTitle') || "Get started"
  }

  const getDescription = () => {
    if (authType === "reset") {
      return t('auth.flows.reset.requestDescription') || "Enter the email address you used to create your account."
    }
    if (authType === "signin") {
      return shopAuth
        ? (t('auth.signInDesc') || "Sign in to view your orders and continue shopping.")
        : (t('auth.workspace.signInDesc') || "Sign in to your workspace.")
    }
    return shopAuth
      ? (t('auth.signUpDesc') || "Track orders, access purchases, and check out faster.")
      : (t('auth.workspace.signUpDesc') || "Create your workspace and start selling.")
  }

  return (
    <div className="auth-page grid min-h-svh grid-rows-[auto_1fr_auto] bg-background p-3 text-foreground lg:grid-cols-2 lg:grid-rows-1 lg:p-4">
      <aside className={`${styles.stage} relative lg:sticky lg:top-4 lg:flex lg:h-[calc(100svh-2rem)] lg:flex-col lg:px-9`}>
        <GlassMachine />
        <div className={styles.brand}>
          <Image
            src="/images/combination_mark.png"
            alt="Makinari Logo"
            width={2913}
            height={365}
            sizes="(min-width: 1024px) 37vw, 47vw"
            loading="eager"
            className="h-auto w-full brightness-0 invert"
          />
          {!shopAuth && <ProductLinks className="mt-5 hidden justify-center lg:flex" />}
        </div>
        <div className="mt-auto hidden w-full items-center justify-between gap-4 pb-8 text-white/90 lg:flex">
          <div className="flex items-center gap-2.5 font-inter text-sm">
            {t("auth.backedBy") || "Backed by"}
            <Image src="/images/500logo.svg" alt="500 Startups" width={56} height={19} className="brightness-0 invert" />
          </div>
          {!shopAuth && <OpenSourceLink />}
        </div>
      </aside>

      <div className="flex min-w-0 items-center justify-center px-3 py-6 sm:px-8 lg:px-12 lg:py-3">
        <div className="w-full max-w-[26rem]">
          <header className="mb-6">
            <div className="mb-5 hidden size-20 items-center justify-center rounded-full bg-gradient-to-br from-[#201c4a] to-indigo-600 dark:ring-1 dark:ring-white/20 lg:flex">
              <MakinariIsotype height={50} loading="eager" className="brightness-100" />
            </div>
            <h1 className="text-balance font-inter text-[2rem] font-semibold leading-[1.1] tracking-[-0.055em] sm:text-[2.625rem]">
              {getTitle()}
            </h1>
            <p className="mt-2.5 text-pretty text-[15px] text-muted-foreground">
              {getDescription()}
            </p>
          </header>
          <AuthForm
            defaultAuthType={authType}
            returnTo={returnTo}
            signupData={signupData}
            onAuthTypeChange={setAuthType}
            initialError={authError}
            isShopContext={shopAuth}
          />
        </div>
      </div>

      {!shopAuth && (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 pb-3 text-slate-600 dark:text-slate-400 lg:hidden">
          <ProductLinks className="flex" />
          <OpenSourceLink />
        </div>
      )}
    </div>
  )
}

const productLinks = [
  { label: "AI", href: "https://www.makinari.com/product/agents" },
  { label: "Sales", href: "https://www.makinari.com/product/commerce" },
  { label: "ERP", href: "https://www.makinari.com/product/revenue-operations" },
]

function ProductLinks({ className }: { className: string }) {
  return (
    <nav className={`${className} items-center gap-2 text-[12px] font-medium lg:text-[13px]`}>
      {productLinks.map(({ label, href }) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 transition-colors hover:bg-muted lg:border-white/30 lg:bg-white/10 lg:px-4 lg:hover:bg-white/20"
        >
          {label}
          <span className="hidden lg:flex"><ArrowUpRight size={14} /></span>
        </a>
      ))}
    </nav>
  )
}

function OpenSourceLink() {
  const { t } = useLocalization()
  return (
    <a
      href="https://makinari.org"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-2 text-xs font-medium underline-offset-4 hover:underline lg:text-sm"
    >
      <GitHubIcon size={16} color="currentColor" />
      {t("auth.chip.openSource") || "Open Source"}
      <ArrowUpRight size={16} />
    </a>
  )
}
