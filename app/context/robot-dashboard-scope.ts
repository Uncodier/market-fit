"use client"

import { createContext, useContext } from 'react'

type DashboardScope = { siteId: string; actorId: string; revision: string | number }

// Consume the single capability/membership check already owned by RobotsProvider.
// No independent permission polling per header, page, or batch.
export const RobotDashboardScopeContext = createContext<DashboardScope | null>(null)
export const useRobotDashboardScope = () => useContext(RobotDashboardScopeContext)