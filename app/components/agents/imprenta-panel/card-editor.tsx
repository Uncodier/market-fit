import { Button } from "@/app/components/ui/button"
import { toast } from "sonner"
import { InstanceNode } from "@/app/types/instance-nodes"
import { ImprentaAutoResizeTextarea } from "../imprenta-auto-resize-textarea"
import { ImprentaAudienceChannelSelector } from "@/app/components/agents/imprenta-audience-channel-selector"
import { ImprentaPublishDestinationSelector } from "@/app/components/agents/imprenta-publish-destination-selector"
import { MediaParametersToolbar } from "../../simple-messages-view/components/MediaParametersToolbar"
import { applyVideoParameterChange } from "../../simple-messages-view/media-parameter-normalization"
import { imprentaModeOptions } from '@/app/lib/imprenta-mode-layout'
import { isImprentaUploadedNode } from './node-helpers'
import type { ImprentaNodeCardProps } from './card-types'
import { CANVAS_NODE } from '@/lib/canvas/node-binding'
import { useCanvasFeatures } from '@/app/canvas/use-canvas-features'
import { imprentaSettingsForClonedType } from './node-helpers'

export function ImprentaCardEditor({
  actions,
  node,
  hasResult,
  hasRealChildren,
  isGenerating,
  supabase,
  currentSite,
  textParams,
  imageParams,
  videoParams,
  audioParams,
  promptDrafts,
  canvasCards,
}: Pick<ImprentaNodeCardProps, "actions" | "node" | "hasResult" | "hasRealChildren" | "isGenerating" | "supabase" | "currentSite" | "textParams" | "imageParams" | "videoParams" | "audioParams" | "promptDrafts" | "canvasCards">) {
  const flags = useCanvasFeatures()
  return <>{actions.isImprentaWorkflowActionNode(node) &&
    !hasResult &&
    !isImprentaUploadedNode(node) &&
    (() => {
      const outputTypeLocked =
        hasRealChildren || node.status !== "pending" || isGenerating
      const lockedTitle = outputTypeLocked
        ? "Output type is locked. Duplicate this node to change it."
        : "Card mode"

      return (
        <div
          className="grid grid-flow-col auto-cols-fr items-center bg-muted/50 p-1 rounded-2xl gap-1"
          role="group" aria-label="Card mode"
          title={lockedTitle}
        >
          {imprentaModeOptions(flags.editor).map(({ type: modeType, label }) => (
            <Button
              key={modeType}
              type="button"
              disabled={outputTypeLocked}
              variant={node.type === modeType ? "outline" : "ghost"}
              size="sm"
              className={`min-w-0 h-7 px-1 py-0 whitespace-nowrap text-[11px] rounded-full font-medium ${node.type === modeType
                  ? "bg-background shadow-sm border-white/10"
                  : "text-muted-foreground hover:text-foreground"
                }`}
              onClick={async (e) => {
                e.stopPropagation()
                if (outputTypeLocked) {
                  toast.error("Output type is locked. Duplicate this node to change it.")
                  return
                }
                if (modeType === node.type) return
                if (modeType === CANVAS_NODE || node.type === CANVAS_NODE || node.settings?.canvas_target) {
                  const change = async () => {
                    try {
                      // Save-and-continue may just have advanced the old Canvas base. Do not
                      // compare against or overwrite the settings from before that barrier.
                      const base = node.type === CANVAS_NODE ? await actions.waitForCanvasNode(node) : node
                      if (base.settings?.canvas_target?.canvas_id !== node.settings?.canvas_target?.canvas_id) throw new Error()
                      const settings = imprentaSettingsForClonedType(modeType, base.settings ?? {})
                      const { data, error } = await actions.trackNodeSave<{data: {id:string}|null;error:unknown}>(node.id, supabase.from('instance_nodes')
                        .update({ type: modeType, settings }).eq('id', node.id).eq('type', node.type).eq('site_id', node.site_id)
                        .eq('instance_id', node.instance_id).eq('settings', JSON.stringify(base.settings)).eq('status', 'pending')
                        .eq('result', '{}').select('id').maybeSingle(), 'type')
                      if (error || !data) throw new Error()
                      canvasCards?.chips.delete(node.id)
                      actions.setNodes(prev => prev.map(n => n.id === node.id ? { ...n, type: modeType, settings } : n))
                    } catch { toast.error('The card changed or could not be saved. Reload before switching mode.') }
                  }
                  if (canvasCards && node.type === CANVAS_NODE) canvasCards.beforeSwitch(null, () => { void change() }); else await change()
                  return
                }
                actions.setNodes((prev: InstanceNode[]) =>
                  prev.map((n: InstanceNode) => (n.id === node.id ? { ...n, type: modeType } : n))
                )
                await actions.trackNodeSave(
                  node.id,
                  supabase
                    .from("instance_nodes")
                    .update({ type: modeType })
                    .eq("id", node.id),
                  "type"
                )
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      )
    })()}
    {!hasResult && (
      <>
        <ImprentaAutoResizeTextarea
          data-node-prompt="true"
          dictation={{ scope: node.id, disabled: isGenerating }}
          defaultValue={promptDrafts?.get(node.id) ?? node.prompt?.text ?? ''}
          onInput={(e) => promptDrafts?.set(node.id, e.currentTarget.value)}
          onBlur={async (e) => {
            const newText = e.target.value;
            if (newText !== node.prompt?.text || promptDrafts?.get(node.id) !== undefined) {
              actions.setNodes((prev: InstanceNode[]) => prev.map((n: InstanceNode) => n.id === node.id ? { ...n, prompt: { ...n.prompt, text: newText } } : n));
              try {
                const { error } = await actions.trackNodeSave(
                  node.id,
                  supabase
                    .from('instance_nodes')
                    .update({ prompt: { ...node.prompt, text: newText } })
                    .eq('id', node.id),
                  "prompt"
                );
                if (error) throw error
                promptDrafts?.saved(node.id, newText)
              } catch {
                toast.error("Could not save the prompt. Your draft is kept in this canvas.")
              }
            }
          }}
          className="min-h-[60px] resize-none overflow-hidden rounded-xl bg-muted/30 p-2 pr-11 text-xs text-muted-foreground focus-visible:ring-1 focus-visible:ring-secondary"
          placeholder={node.type === 'publish' ? "Optional: custom instructions for publishing..." : "Type to edit prompt..."}
        />

        {node.type === 'generate-audience' && (
          <ImprentaAudienceChannelSelector
            channels={(node.settings)?.audience_channels}
            onChannelsChange={async (audienceChannels) => {
              actions.setNodes((prev: InstanceNode[]) => prev.map((item: InstanceNode) =>
                item.id === node.id
                  ? { ...item, settings: { ...((item.settings) || {}), audience_channels: audienceChannels } }
                  : item
              ))
              await actions.trackNodeSave(
                node.id,
                supabase.from('instance_nodes').update({
                  settings: { ...((node.settings) || {}), audience_channels: audienceChannels }
                }).eq('id', node.id),
                "settings"
              )
            }}
          />
        )}

        {node.type === 'publish' && (
          <ImprentaPublishDestinationSelector
            site={currentSite}
            destinations={(node.settings)?.publish_destinations}
            onDestinationsChange={async (publishDestinations) => {
              const settings = {
                ...((node.settings) || {}),
                publish_destinations: publishDestinations,
              }
              actions.setNodes((prev: InstanceNode[]) =>
                prev.map((item: InstanceNode) =>
                  item.id === node.id
                    ? { ...item, settings }
                    : item
                )
              )
              await actions.trackNodeSave(
                node.id,
                supabase
                  .from('instance_nodes')
                  .update({ settings })
                  .eq('id', node.id),
                "settings"
              )
            }}
          />
        )}

        {node.type !== 'publish' && node.type !== 'generate-audience' && node.type !== CANVAS_NODE && (
          <div className="flex justify-start w-full">
            <MediaParametersToolbar
              selectedActivity={node.type}
              textParameters={(node.settings)?.parameters || textParams}
              imageParameters={(node.settings)?.parameters || imageParams}
              videoParameters={(node.settings)?.parameters || videoParams}
              audioParameters={(node.settings)?.parameters || audioParams}
              onTextParameterChange={async (key, value) => {
                const currentParams = (node.settings)?.parameters || textParams;
                const newParams = { ...currentParams, [key]: value };
                const updatedSettings = { ...((node.settings) || {}), media_type: 'text', parameters: newParams };
                actions.setNodes((prev: InstanceNode[]) => prev.map((n: InstanceNode) => n.id === node.id ? { ...n, settings: updatedSettings } : n));
                await actions.trackNodeSave(
                  node.id,
                  supabase.from('instance_nodes').update({ settings: updatedSettings }).eq('id', node.id),
                  "settings"
                );
              }}
              onImageParameterChange={async (key, value) => {
                const currentParams = (node.settings)?.parameters || imageParams;
                const newParams = { ...currentParams, [key]: value };
                const updatedSettings = { ...((node.settings) || {}), media_type: 'image', parameters: newParams };
                actions.setNodes((prev: InstanceNode[]) => prev.map((n: InstanceNode) => n.id === node.id ? { ...n, settings: updatedSettings } : n));
                await actions.trackNodeSave(
                  node.id,
                  supabase.from('instance_nodes').update({ settings: updatedSettings }).eq('id', node.id),
                  "settings"
                );
              }}
              onVideoParameterChange={async (key, value) => {
                const currentParams = (node.settings)?.parameters || videoParams;
                const newParams = applyVideoParameterChange(currentParams, key, value);
                const updatedSettings = { ...((node.settings) || {}), media_type: 'video', parameters: newParams };
                actions.setNodes((prev: InstanceNode[]) => prev.map((n: InstanceNode) => n.id === node.id ? { ...n, settings: updatedSettings } : n));
                await actions.trackNodeSave(
                  node.id,
                  supabase.from('instance_nodes').update({ settings: updatedSettings }).eq('id', node.id),
                  "settings"
                );
              }}
              onAudioParameterChange={async (key, value) => {
                const currentParams = (node.settings)?.parameters || audioParams;
                const newParams = { ...currentParams, [key]: value };
                const updatedSettings = { ...((node.settings) || {}), media_type: 'audio', parameters: newParams };
                actions.setNodes((prev: InstanceNode[]) => prev.map((n: InstanceNode) => n.id === node.id ? { ...n, settings: updatedSettings } : n));
                await actions.trackNodeSave(
                  node.id,
                  supabase.from('instance_nodes').update({ settings: updatedSettings }).eq('id', node.id),
                  "settings"
                );
              }}
            />
          </div>
        )}
      </>
    )}</>
}
