"use client";

import { useState, useEffect } from "react";
import { format, subDays } from "date-fns";
import { BaseKpiWidget } from "./base-kpi-widget";
import { useSite } from "@/app/context/SiteContext";
import { useAuth } from "@/app/hooks/use-auth";
import { useWidgetContext } from "@/app/context/WidgetContext";
import { fetchWithRetry } from "@/app/utils/fetch-with-retry";

interface CPLWidgetProps {
  segmentId?: string;
  startDate?: Date;
  endDate?: Date;
}

interface CPLData {
  actual: number;
  percentChange: number;
  periodType: string;
}

// Format period type for display
const formatPeriodType = (periodType: string): string => {
  switch (periodType) {
    case "daily": return "yesterday";
    case "weekly": return "last week";
    case "monthly": return "last month";
    case "quarterly": return "last quarter";
    case "yearly": return "last year";
    default: return "previous period";
  }
};

// Format currency for display
const formatCurrency = (value: number): string => {
  // Handle invalid numbers (NaN, null, undefined, etc.)
  if (value == null || isNaN(value) || !isFinite(value)) {
    return "$0";
  }
  
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
};

export function CPLWidget({ 
  segmentId = "all",
  startDate: propStartDate,
  endDate: propEndDate
}: CPLWidgetProps) {
  const { currentSite } = useSite();
  const { user } = useAuth();
  const { shouldExecuteWidgets } = useWidgetContext();
  const [cpl, setCpl] = useState<CPLData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [startDate, setStartDate] = useState<Date>(propStartDate || subDays(new Date(), 30));
  const [endDate, setEndDate] = useState<Date>(propEndDate || new Date());

  // Update local state when props change
  useEffect(() => {
    if (propStartDate) {
      setStartDate(propStartDate);
    }
    if (propEndDate) {
      setEndDate(propEndDate);
    }
  }, [propStartDate, propEndDate]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const fetchCpl = async () => {
      // Global widget protection
      if (!shouldExecuteWidgets) {
        console.log("[CPLWidget] Widget execution disabled by context");
        return;
      }

      if (!currentSite || currentSite.id === "default") return;
      
      setIsLoading(true);
      try {
        const start = startDate ? format(startDate, "yyyy-MM-dd") : null;
        const end = endDate ? format(endDate, "yyyy-MM-dd") : null;
        
        const params = new URLSearchParams();
        params.append("segmentId", segmentId);
        params.append("siteId", currentSite.id);
        if (user?.id) {
          params.append("userId", user.id);
        }
        if (start) params.append("startDate", start);
        if (end) params.append("endDate", end);
        
        const response = await fetchWithRetry(
          fetch,
          `/api/cpl?${params.toString()}`,
          { maxRetries: 1, signal }
        );
        
        // Handle null response (all retries failed or request was cancelled)
        if (!response || signal.aborted) {
          return;
        }
        const data = await response.json();
        if (signal.aborted) return;
        setCpl(data);
      } catch (error) {
        if (signal.aborted) return;
        // Only log non-abort errors
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          console.error("Error fetching CPL:", error);
        }
      } finally {
        if (!signal.aborted) setIsLoading(false);
      }
    };

    fetchCpl();
    return () => controller.abort();
  }, [shouldExecuteWidgets, segmentId, startDate, endDate, currentSite, user, ]);

  // Handle date range selection
  const handleDateChange = (start: Date, end: Date) => {
    setStartDate(start);
    setEndDate(end);
  };

  const formattedValue = cpl?.actual != null ? formatCurrency(cpl.actual) : "$0";
  const changeText = `${cpl?.percentChange || 0}% from ${formatPeriodType(cpl?.periodType || "monthly")}`;
  const isPositiveChange = (cpl?.percentChange || 0) < 0; // Note: For CPL, a decrease is positive
  
  return (
    <BaseKpiWidget
      title="CPL"
      tooltipText="Cost Per Lead"
      value={formattedValue}
      changeText={changeText}
      isPositiveChange={isPositiveChange}
      isLoading={isLoading}
      showDatePicker={!propStartDate && !propEndDate}
      startDate={startDate}
      endDate={endDate}
      onDateChange={handleDateChange}
      segmentBadge={segmentId !== "all"}
    />
  );
} 