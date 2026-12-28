import type { CheckoutSupabaseClient, ProcessedCheckoutLine } from './checkout-types'

export async function requireSignedCart(params:{supabase:CheckoutSupabaseClient;siteId:string;finalLeadId?:string;
  finalOriginLocationId?:string;quoteForAccept?:{location_id?:string|null}|null;orderCurrency:string;processedLines:ProcessedCheckoutLine[]},total:number) {
  const blocked='This order requires a signed agreement for this customer and these exact items. Contact the seller before checkout.'
  if(!params.finalLeadId || !params.processedLines.length) throw Error(blocked)
  const {data,error}=await params.supabase.rpc('contract_cart_allowed',{
    p_site:params.siteId,p_lead:params.finalLeadId,p_location:params.quoteForAccept ? params.quoteForAccept.location_id ?? null : params.finalOriginLocationId ?? null,
    p_amount:total,p_currency:params.orderCurrency,
    p_lines:params.processedLines.map(line=>({item:line.catalog_item_id,quantity:line.quantity,price:line.unit_price})),
  })
  if (error || data!==true) throw Error(blocked)
}