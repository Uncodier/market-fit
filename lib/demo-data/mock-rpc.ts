import { demoInstanceAssetSummaries } from "./instance-asset-summaries";
import { getDemoSiteRole } from "./site-role";
import { demoHasLocationRestrictions, demoHasSiteLocationRestrictions } from "./location-restrictions";
import { demoRobotDashboard } from './robot-dashboard'
import { mutateDemoOrderLineUnits } from './mock-order-line-units'

type DemoData = Parameters<typeof mutateDemoOrderLineUnits>[0]
type RpcArgs = Record<string, unknown> & { p_site_id?: string; p_instance_ids?: string[] }

export function createDemoRpc(memoryData: DemoData, demoSiteId: string, actorId: string | undefined) {
  return (fn: string, params: RpcArgs = {}) => {
    if (fn === 'get_robot_dashboard_summaries') return Promise.resolve(demoRobotDashboard(memoryData, demoSiteId, actorId, params));
    if (fn === "get_instance_asset_summaries") {
      const result = demoInstanceAssetSummaries(memoryData, demoSiteId, params || {});
      return Object.assign(Promise.resolve(result), { abortSignal: () => Promise.resolve(result) });
    }
    if (fn === "current_user_site_role") {
      const role = getDemoSiteRole(memoryData, demoSiteId, actorId, params?.p_site_id);
      return Promise.resolve({ data: role, error: null });
    }
    if (fn === "current_user_has_site_location_restrictions") {
      return Promise.resolve({ data: demoHasSiteLocationRestrictions(memoryData, demoSiteId, actorId, params?.p_site_id), error: null });
    }
    if (fn === "current_user_has_location_restrictions") {
      return Promise.resolve({ data: demoHasLocationRestrictions(memoryData, demoSiteId, actorId), error: null });
    }
    if (fn === "get_my_accessible_sites") {
      return Promise.resolve({ data: memoryData.sites || [], error: null });
    }
    if (fn === "get_my_site_capabilities") {
      return Promise.resolve({
        data: {
          role: "owner",
          is_owner: true,
          select: true,
          insert: true,
          update: true,
          delete: true,
        },
        error: null,
      });
    }
    if (fn === "mutate_sale_order_item_units") {
      return Promise.resolve(
        mutateDemoOrderLineUnits(memoryData, params || {}),
      );
    }
    return Promise.resolve({ data: null, error: null });
  };
}
