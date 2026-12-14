/** @jest-environment node */

import { getShipment, listShipments } from "@/app/shipments/actions";
import { createClient } from "@/lib/supabase/server";

jest.mock("@/lib/supabase/server", () => ({ createClient: jest.fn() }));

describe("shipment reads", () => {
  const shipment = { id: "shipment-1", locations: { name: "Warehouse" } };
  const query = {
    select: jest.fn().mockReturnThis(),
    eq: jest.fn().mockReturnThis(),
    order: jest.fn().mockReturnThis(),
    range: jest.fn().mockResolvedValue({ data: [shipment], count: 1 }),
    single: jest.fn().mockResolvedValue({ data: shipment }),
  };
  const from = jest.fn().mockReturnValue(query);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(createClient).mockResolvedValue({ from } as unknown as Awaited<ReturnType<typeof createClient>>);
  });

  it.each([
    ["list", () => listShipments({ siteId: "site-1" }), [shipment]],
    ["detail", () => getShipment(shipment.id), shipment],
  ] as const)("uses the composite origin location constraint for the %s", async (_, read, data) => {
    expect(await read()).toMatchObject({ data });
    expect(from).toHaveBeenCalledWith("shipments");
    expect(query.select.mock.calls[0][0]).toMatch(/locations!shipments_origin_location_id_fkey\s*\(name\)/);
  });
});