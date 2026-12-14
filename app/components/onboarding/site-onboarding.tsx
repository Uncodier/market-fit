"use client"

import { useState, useEffect, useRef } from "react"
import { type FieldPath, useForm } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { LoadingSkeleton } from "@/app/components/ui/loading-skeleton"
import { SiteOnboardingSkeleton } from "./site-onboarding-skeleton"
import { siteOnboardingSchema, SiteOnboardingValues } from "./schemas/onboarding-schema"
import { ONBOARDING_STEP, steps } from "./constants/onboarding-constants"
import type { OnboardingDestination } from "./constants/onboarding-destinations"
import {
  getFirstErrorStep,
  canProceedFromStep,
  sanitizeOnboardingValues,
  readAutofilledBasicFields,
} from "./utils/onboarding-submit"
import { hasScheduleInput, hasLocationInput, hasOfferInput, pruneEmptyRows } from "./utils/onboarding-rows"
import { useOnboardingCollections } from "./hooks/use-onboarding-collections"
import { OnboardingFormLayout } from "./onboarding-form-layout"

interface SiteOnboardingProps {
  onComplete: (data: SiteOnboardingValues) => void
  isLoading?: boolean
  isSuccess?: boolean
  onNavigate: (destination: OnboardingDestination) => void
  hasExistingSites?: boolean
}

export function SiteOnboarding({ 
  onComplete, 
  isLoading, 
  isSuccess, 
  onNavigate,
  hasExistingSites = false,
}: SiteOnboardingProps) {
  const [editingStep, setCurrentStep] = useState<number>(ONBOARDING_STEP.BASIC_INFO)
  const currentStep = isSuccess ? ONBOARDING_STEP.NEXT_STEPS : editingStep
  const [hasValidated, setHasValidated] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const router = useRouter()

  const form = useForm<SiteOnboardingValues>({
    resolver: zodResolver(siteOnboardingSchema),
    defaultValues: {
      name: "",
      url: "",
      description: "",
      logo_url: "",
      business_hours: [],
      locations: [],
      about: "",
      company_size: "",
      industry: "",
      products: [],
      services: [],
    }
  })
  const collections = useOnboardingCollections(form)

  const currentValues = form.watch()
  const stepErrors = new Set(steps.filter(step =>
    step.fields.some(field => form.formState.errors[field])
  ).map(step => step.id))
  const canGoNext = canProceedFromStep(currentStep, currentValues)

  const isStepEmpty = (stepId: number, values: SiteOnboardingValues) => {
    switch (stepId) {
      case ONBOARDING_STEP.BUSINESS_HOURS:
        return !values.business_hours?.some(hasScheduleInput)
      case ONBOARDING_STEP.LOCATIONS:
        return !values.locations?.some(hasLocationInput)
      case ONBOARDING_STEP.COMPANY_INFO:
        return !values.about && !values.company_size && !values.industry
      case ONBOARDING_STEP.PRODUCTS_SERVICES:
        return !values.products?.some(hasOfferInput) &&
          !values.services?.some(hasOfferInput)
      default:
        return false
    }
  }

  const emptyCurrentStep = isStepEmpty(currentStep, currentValues)

  const pruneDraft = () => {
    const draft = pruneEmptyRows(form.getValues())
    for (const key of ["business_hours", "locations", "products", "services"] as const) {
      form.setValue(key, draft[key])
    }
    return draft
  }

  const syncAutofilledBasicFields = () => {
    const autofilled = readAutofilledBasicFields(formRef.current, form.getValues())
    if (autofilled.name) form.setValue("name", autofilled.name)
    if (autofilled.url) form.setValue("url", autofilled.url)
  }

  useEffect(() => {
    if (currentStep !== ONBOARDING_STEP.BASIC_INFO) return
    const formEl = formRef.current
    if (!formEl) return

    const sync = () => syncAutofilledBasicFields()
    sync()
    formEl.addEventListener("animationstart", sync)
    formEl.addEventListener("input", sync)
    formEl.addEventListener("change", sync)
    return () => {
      formEl.removeEventListener("animationstart", sync)
      formEl.removeEventListener("input", sync)
      formEl.removeEventListener("change", sync)
    }
  }, [currentStep])

  const validateDraft = (stepId?: number) => {
    const draft = pruneDraft()
    const result = siteOnboardingSchema.safeParse(draft)
    const fields = stepId ? steps[stepId - 1].fields : undefined
    form.clearErrors(fields)
    if (result.success) return result.data

    const issues = result.error.issues.filter(issue => !fields || fields.some(field => field === issue.path[0]))
    if (!issues.length) return draft // Errors on other steps do not block Next.
    for (const issue of issues) {
      form.setError(issue.path.join(".") as FieldPath<SiteOnboardingValues>, { type: "manual", message: issue.message })
    }
    if (!stepId) setCurrentStep(getFirstErrorStep(result.error))
    toast.error(issues[0].message)
    return null
  }

  const nextStep = () => {
    setHasValidated(true)
    syncAutofilledBasicFields()
    if (validateDraft(currentStep)) setCurrentStep(currentStep + 1)
  }

  const prevStep = () => {
    if (currentStep > ONBOARDING_STEP.BASIC_INFO) setCurrentStep(currentStep - 1)
  }

  const handleComplete = () => {
    if (isLoading || isSuccess) return
    setHasValidated(true)
    const draft = validateDraft()
    if (!draft) return
    onComplete(sanitizeOnboardingValues(draft))
  }

  const isStepDisabled = (stepId: number) => {
    if (isSuccess) return stepId !== ONBOARDING_STEP.NEXT_STEPS
    if (stepId === ONBOARDING_STEP.NEXT_STEPS) return true
    return stepId > currentStep && !canProceedFromStep(ONBOARDING_STEP.BASIC_INFO, currentValues)
  }

  const selectStep = (stepId: number) => {
    if (isStepDisabled(stepId)) return
    setHasValidated(true)
    setCurrentStep(stepId)
  }

  // Show loading skeleton while creating site, but never cover the success step
  if (isLoading && !isSuccess) {
    return (
      <div className="relative">
        <SiteOnboardingSkeleton />
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-card border dark:border-white/5 border-black/5 rounded-lg shadow-lg p-6 text-center">
            <LoadingSkeleton variant="fullscreen" size="lg" />
            <h3 className="text-lg font-semibold mb-2">Creating Your Project</h3>
            <p className="text-sm text-muted-foreground">
              Setting up your workspace and configuring everything...
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <OnboardingFormLayout
      form={form}
      formRef={formRef}
      currentStep={currentStep}
      hasExistingSites={hasExistingSites}
      hasValidated={hasValidated}
      stepErrors={stepErrors}
      canGoNext={canGoNext}
      emptyCurrentStep={emptyCurrentStep}
      isLoading={isLoading}
      collections={collections}
      onSubmit={(event) => {
        event.preventDefault()
        if (currentStep < ONBOARDING_STEP.SUMMARY) {
          if (canGoNext) nextStep()
        } else if (currentStep === ONBOARDING_STEP.SUMMARY) {
          handleComplete()
        }
      }}
      onPrevious={prevStep}
      onStepSelect={selectStep}
      isStepDisabled={isStepDisabled}
      onBack={() => router.push("/dashboard")}
      onNavigate={onNavigate}
    />
  )
} 