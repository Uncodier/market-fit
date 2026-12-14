"use client"

import { useId } from "react"
import { Button } from "../../ui/button"
import { AppWindow, Check, Globe, Megaphone, Users } from "../../ui/icons"
import { ONBOARDING_DESTINATION, type OnboardingDestination } from "../constants/onboarding-destinations"

const nextSteps = [
  {
    destination: ONBOARDING_DESTINATION.DASHBOARD,
    icon: AppWindow,
    title: "Go to Dashboard",
    description: "Explore your project analytics, insights, and AI agent activity.",
  },
  {
    destination: ONBOARDING_DESTINATION.CHANNELS,
    icon: Globe,
    title: "Configure Channels",
    description: "Link WhatsApp, email, or your website to capture customer conversations.",
  },
  {
    destination: ONBOARDING_DESTINATION.SOCIAL,
    icon: Users,
    title: "Connect Social Accounts",
    description: "Link Instagram, Facebook, LinkedIn, and other social accounts to your project.",
  },
  {
    destination: ONBOARDING_DESTINATION.ADS,
    icon: Megaphone,
    title: "Connect Ad Accounts",
    description: "Set up ad accounts from platforms like Meta Ads, Google Ads, and TikTok Ads.",
  },
]

interface SuccessStepProps {
  projectName: string
  onNavigate: (destination: OnboardingDestination) => void
}

export function SuccessStep({ projectName, onNavigate }: SuccessStepProps) {
  const descriptionId = useId()

  return (
    <div className="space-y-8">
      {/* Success Header */}
      <div className="text-center space-y-4">
        <div className="flex justify-center">
          <div className="w-16 h-16 bg-green-500 rounded-full font-inter flex items-center justify-center">
            <Check className="h-8 w-8 text-white" />
          </div>
        </div>
        <div className="space-y-3">
          <h2 className="text-2xl font-bold text-foreground">
            🎉 Welcome to Market Fit Intelligence!
          </h2>
          <p className="text-lg text-muted-foreground">
            <strong>{projectName}</strong> You can now collaborate with your AI team!
          </p>
          <div className="bg-muted/30 rounded-lg p-4 mx-auto max-w-md">
            <p className="text-sm text-muted-foreground leading-relaxed">
              Your AI agents will begin analyzing and monitoring <strong>tomorrow during business hours</strong>.
              They&apos;ll continuously track market signals, user feedback, and growth opportunities to help you make data-driven decisions.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {nextSteps.map(({ destination, title, description, icon: Icon }, index) => (
          <Button
            key={destination}
            type="button"
            variant="outline"
            className="h-full w-full flex-col items-start justify-start gap-3 whitespace-normal rounded-lg border-2 bg-card p-4 text-left hover:border-primary/50 md:p-5"
            aria-label={title}
            aria-describedby={`${descriptionId}-${index}`}
            onClick={() => onNavigate(destination)}
          >
            <span className="flex items-center gap-3 font-semibold text-foreground">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                <Icon className="h-5 w-5 text-primary" aria-hidden />
              </span>
              {title}
            </span>
            <span id={`${descriptionId}-${index}`} className="font-normal leading-relaxed text-muted-foreground">
              {description}
            </span>
          </Button>
        ))}
      </div>
    </div>
  )
}