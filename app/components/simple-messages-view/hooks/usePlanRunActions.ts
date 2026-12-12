import { useToast } from "@/app/components/ui/use-toast"
import { cancelInstancePlan } from "./cancel-instance-plan"

export function usePlanRunActions(activeRobotInstance?: { id?: string }, onPlanCancelled?: () => Promise<boolean | void>) {
  const { toast } = useToast()
  const cancelPlan = async (planId: string) => {
    if (!planId || typeof planId !== 'string') {
      console.error('❌ Invalid planId:', planId)
      toast({
        title: "Error cancelling plan",
        description: "Invalid plan ID provided",
        variant: "destructive"
      })
      return
    }
    
    if (!activeRobotInstance?.id) {
      return
    }

    try {
      await cancelInstancePlan(planId, activeRobotInstance.id)

      toast({
        title: "Plan cancelled",
        description: "The plan and its unfinished steps have been cancelled"
      })
    } catch (error) {
      console.error('❌ Error cancelling plan:', error)
      toast({
        title: "Error cancelling plan",
        description: error instanceof Error ? error.message : "An unexpected error occurred",
        variant: "destructive"
      })
      return
    }
    // Refresh failure is not cancellation failure; never replay the mutation.
    try {
      if (await onPlanCancelled?.() === false) throw new Error("Plan refresh unavailable")
    } catch {
      toast({ title: "Plan cancelled", description: "Refresh the instance to load the updated plans." })
    }
  }

  return { cancelPlan }
}
