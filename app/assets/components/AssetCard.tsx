"use client"

import { useState } from "react"
import { Button } from "@/app/components/ui/button"
import { Card } from "@/app/components/ui/card"
import { Badge } from "@/app/components/ui/badge"
import { AssetPreview } from "./AssetPreview"
import { ExternalLink, Trash2, Download, Link as LinkIcon, Unlink } from "@/app/components/ui/icons"
import { toast } from "sonner"
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/app/components/ui/tooltip"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/app/components/ui/alert-dialog"
import { deleteAsset } from "@/app/assets/actions"
import { assetBrowserUrl, assetDisplayLabel, getFileTypeCategory, getTypeColor, formatFileSize, type AssetWithThumbnail } from "./asset-utils"

export function AssetCard({ 
  asset, 
  onDelete, 
  onAttach, 
  onDetach, 
  onAsk,
  isCompatibleWithAgent = false, 
  agentId 
}: { 
  asset: AssetWithThumbnail
  onDelete: () => void
  onAttach?: (assetId: string) => void
  onDetach?: (assetId: string) => void
  onAsk?: (assetId: string) => void
  isCompatibleWithAgent?: boolean
  agentId?: string
}) {
  const label = assetDisplayLabel(asset)
  const url = assetBrowserUrl(asset.file_path)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [showDeleteDialog, setShowDeleteDialog] = useState(false)
  const handleDelete = async () => {
    setIsDeleting(true)
    try {
      const result = await deleteAsset(asset.id)
      if (result.error) {
        throw new Error(result.error)
      }
      onDelete()
      toast.success("Asset deleted successfully")
    } catch (error) {
      console.error("Error deleting asset:", error)
      toast.error("Error deleting asset")
    } finally {
      setIsDeleting(false)
      setShowDeleteDialog(false)
    }
  }

  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (url) window.open(url, '_blank', 'noopener,noreferrer')
  }

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!url) return
    setIsDownloading(true)
    
    try {
      const link = document.createElement('a')
      link.href = url
      link.download = label
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      
      toast.success("Download started")
    } catch (error) {
      console.error("Error downloading asset:", error)
      toast.error("Error downloading file")
    } finally {
      setIsDownloading(false)
    }
  }

  return (
    <>
      <Card className="group relative overflow-hidden transition-all duration-300 hover:shadow-lg hover:-translate-y-1">
        <div className="aspect-square w-full relative overflow-hidden bg-gradient-to-br from-muted/40 to-muted/60">
          <AssetPreview asset={asset} />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent opacity-0 group-hover:opacity-100 transition-all duration-300 flex items-end justify-center gap-2 p-4">
            <div className="flex items-center gap-2">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon"
                      className="h-8 w-8 bg-white/90 hover:bg-white dark:bg-gray-800/90 dark:hover:bg-gray-800 transition-colors duration-200"
                      onClick={handleOpen}
                      aria-label={`Open ${label}`}
                      disabled={!url}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Open</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>

              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon"
                      className="h-8 w-8 bg-white/90 hover:bg-white dark:bg-gray-800/90 dark:hover:bg-gray-800 transition-colors duration-200"
                      onClick={handleDownload}
                      aria-label={`Download ${label}`}
                      disabled={!url || isDownloading}
                    >
                      <Download className={`h-4 w-4 ${isDownloading ? 'animate-pulse' : ''}`} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Download</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>

              {/* Agent attach/detach buttons - only show if compatible and agentId is provided */}
              {isCompatibleWithAgent && agentId && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="secondary"
                        size="icon"
                        className={`h-8 w-8 transition-colors duration-200 ${
                          asset.isAttachedToAgent 
                            ? 'bg-green-500/90 hover:bg-red-500 text-white dark:bg-green-600/90 dark:hover:bg-red-600' 
                            : 'bg-white/90 hover:bg-green-500 hover:text-white dark:bg-gray-800/90 dark:hover:bg-green-600'
                        }`}
                        onClick={(e) => {
                          e.stopPropagation()
                          if (asset.isAttachedToAgent) {
                            onDetach?.(asset.id)
                          } else {
                            onAttach?.(asset.id)
                          }
                        }}
                      >
                        {asset.isAttachedToAgent ? (
                          <Unlink className="h-4 w-4" />
                        ) : (
                          <LinkIcon className="h-4 w-4" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>{asset.isAttachedToAgent ? 'Detach from Agent' : 'Attach to Agent'}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}

              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="secondary"
                      size="icon"
                      className="h-8 w-8 bg-white/90 hover:bg-red-500 hover:text-white dark:bg-gray-800/90 dark:hover:bg-red-500 transition-colors duration-200"
                      onClick={(e) => {
                        e.stopPropagation()
                        setShowDeleteDialog(true)
                      }}
                      aria-label={`Delete ${label}`}
                      disabled={isDeleting}
                    >
                      <Trash2 className={`h-4 w-4 ${isDeleting ? 'animate-pulse' : ''}`} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>Delete</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
          </div>
          <div className="absolute top-2 right-2 flex flex-col gap-1 items-end">
            <Badge variant="secondary" className={`${getTypeColor(asset.file_type)} text-xs font-medium capitalize px-1 py-0.5 w-fit`}>
              {getFileTypeCategory(asset.file_type)}
            </Badge>
            {isCompatibleWithAgent && (
              <Badge variant="outline" className="bg-blue-50 text-blue-700 border-blue-200 text-[10px] font-medium px-1 py-0.5 w-fit">
                Agent Compatible
              </Badge>
            )}
            {asset.isAttachedToAgent && (
              <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200 text-[10px] font-medium px-1 py-0.5 w-fit">
                Attached
              </Badge>
            )}
          </div>
        </div>
        <div className="p-4">
          <div className="flex flex-col gap-3">
            <div>
              <div className="font-medium truncate text-sm">{label}</div>
              {onAsk && <Button type="button" size="sm" variant="ghost" data-screen-assistant-toggle aria-label={`Ask Robots about ${label}`} onClick={() => onAsk(asset.id)}>Assistant</Button>}
              <div className="text-xs text-muted-foreground flex items-center gap-2 mt-1">
                <span>{formatFileSize(asset.file_size)}</span>
                <span className="w-1 h-1 rounded-full bg-muted-foreground/40" />
                <span>{new Date(asset.created_at).toLocaleDateString()}</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {asset.tags.map((tag) => (
                <Badge
                  key={tag}
                  variant="secondary"
                  className="bg-gray-100 text-gray-700 hover:bg-gray-200 border-gray-200 text-[10px] px-2 py-0.5 h-auto whitespace-nowrap"
                >
                  {tag}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Asset</AlertDialogTitle>
            <AlertDialogDescription>
              This action cannot be undone. This will permanently delete the asset 
              &quot;{label}&quot; from your media library and remove it from your projects.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDelete}
              className="!bg-destructive hover:!bg-destructive/90 !text-destructive-foreground"
              disabled={isDeleting}
            >
              {isDeleting ? "Deleting..." : "Delete Asset"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

