type Source={p_site_id:string;p_asset_id:string}
type Admission=Source&{p_name:string;p_digest:string;p_ext:string;p_mime:string;p_size:number}
type Revision={p_site_id:string;p_canvas_id:string;p_version:number}
type Layer=Revision&{p_layer_id:string}

/** Public-schema, user-scoped endpoints. Do not offer the private worker or
 * attestation RPCs to the browser as part of its supported adapter. */
export type CanvasMediaRpcArgs={
  canvas_source_library:{p_site_id:string;p_query?:string;p_after?:string|null;p_limit?:number}
  canvas_asset_catalog:{p_site_id:string;p_query?:string;p_after?:string|null;p_limit?:number}
  canvas_workspace_videos:{p_site_id:string;p_asset_ids:string[]}
  canvas_workspace_images:{p_site_id:string;p_asset_ids:string[]}
  canvas_library_thumbnail_source:Source
  canvas_admit_source:Admission
  canvas_admit_library_import:Admission&{p_source_id:string}
  canvas_source_generation:Source
  canvas_verify_source:Source&{p_object:string;p_generation:string}
  canvas_asset_pin:Revision&{p_asset_id:string}
  canvas_media_references:Layer&{p_from_ms?:number|null;p_to_ms?:number|null;p_cursor?:string|null}
  canvas_media_frame:Layer&{p_reference_id:string}
}