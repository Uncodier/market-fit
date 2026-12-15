"use client"

import React, { useState } from "react"
import { format } from "date-fns"
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/app/components/ui/table"
import { Button } from "@/app/components/ui/button"
import { EmptyCard } from "@/app/components/ui/empty-card"
import { Download, ExternalLink, FileText, FileVideo, Image as ImageIcon, Link as LinkIcon, Trash2, Unlink, UploadCloud } from "@/app/components/ui/icons"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/app/components/ui/tooltip"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/app/components/ui/alert-dialog"
import { useLocalization } from "@/app/context/LocalizationContext"
import { deleteAsset } from "@/app/assets/actions"
import { toast } from "sonner"
import {
  DocumentListHead,
  DocumentListRow,
  documentListShellClassName,
} from "@/app/components/documents/document-list"
import { AssetPreview } from "./AssetPreview"
import {
  type AssetWithThumbnail,
  assetBrowserUrl,
  assetDisplayLabel,
  formatFileSize,
  getFileTypeCategory,
} from "./asset-utils"

interface AssetsTableProps {
  assets: AssetWithThumbnail[]
  onDelete: (id: string) => void
  onAttach?: (assetId: string) => void
  onDetach?: (assetId: string) => void
  onAsk?: (assetId: string) => void
  agentId?: string
  emptyType?: "all" | "images" | "videos" | "documents"
}

export function AssetsTable({
  assets,
  onDelete,
  onAttach,
  onDetach,
  onAsk,
  agentId,
  emptyType = "all",
}: AssetsTableProps) {
  const { t } = useLocalization()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const handleDownload = (url: string, label: string) => {
    const link = document.createElement("a")
    link.href = url
    link.download = label
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    toast.success(t("assets.toast.downloadStarted") || "Download started")
  }

  const handleDelete = async (asset: AssetWithThumbnail) => {
    setIsDeleting(true)
    try {
      const result = await deleteAsset(asset.id)
      if (result.error) throw new Error(result.error)
      onDelete(asset.id)
      toast.success(t("assets.toast.deleted") || "Asset deleted successfully")
    } catch {
      toast.error(t("assets.toast.deleteFailed") || "Error deleting asset")
    } finally {
      setIsDeleting(false)
      setDeletingId(null)
    }
  }

  if (assets.length === 0) {
    const empty = {
      all: { icon: <UploadCloud className="w-10 h-10 text-muted-foreground" />, title: t("assets.empty.title"), description: t("assets.empty.desc") },
      images: { icon: <ImageIcon className="w-10 h-10 text-muted-foreground" />, title: t("assets.empty.images"), description: t("assets.empty.imagesDesc") },
      videos: { icon: <FileVideo className="w-10 h-10 text-muted-foreground" />, title: t("assets.empty.videos"), description: t("assets.empty.videosDesc") },
      documents: { icon: <FileText className="w-10 h-10 text-muted-foreground" />, title: t("assets.empty.documents"), description: t("assets.empty.documentsDesc") },
    }[emptyType]
    return <EmptyCard fill icon={empty.icon} title={empty.title} description={empty.description} />
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className={documentListShellClassName()}>
        <Table className="min-w-[760px]">
          <TableHeader className="sticky top-0 z-10 bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
            <TableRow className="hover:bg-transparent">
              <DocumentListHead className="w-[42%]">{t("assets.table.name") || "Name"}</DocumentListHead>
              <DocumentListHead className="w-[20%]">{t("assets.table.status") || "Status"}</DocumentListHead>
              <DocumentListHead className="w-[18%]">{t("assets.table.date") || "Date"}</DocumentListHead>
              <DocumentListHead className="w-[20%]" align="right">{t("assets.table.actions") || "Actions"}</DocumentListHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {assets.map((asset) => {
              const url = assetBrowserUrl(asset.file_path)
              const label = assetDisplayLabel(asset)
              const openAsset = url ? () => window.open(url, "_blank", "noopener,noreferrer") : undefined
              const category = getFileTypeCategory(asset.file_type)
              const meta = [category, formatFileSize(asset.file_size)].join(" · ")
              const status = asset.isAttachedToAgent
                ? (t("assets.table.attached") || "Attached")
                : (t("assets.table.library") || "Library")
              const dateLabel = asset.created_at ? format(new Date(asset.created_at), "MMM d, yyyy") : "—"

              return (
                <DocumentListRow
                  key={asset.id}
                  onClick={openAsset}
                  className={url ? undefined : "cursor-default"}
                  accent="none"
                >
                  <TableCell className="py-3.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <AssetPreview asset={asset} compact />
                      <div className="min-w-0 space-y-0.5">
                        <p className="truncate text-sm font-medium leading-tight text-foreground">{label}</p>
                        <p className="truncate text-[11px] leading-tight text-muted-foreground">{meta}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="py-3.5 text-sm text-muted-foreground">
                    {status}
                  </TableCell>
                  <TableCell className="py-3.5 text-sm text-muted-foreground">
                    {dateLabel}
                  </TableCell>
                  <TableCell className="py-3.5 text-right" onClick={(event) => event.stopPropagation()}>
                    <div className="flex justify-end gap-0.5 opacity-100 md:opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      {onAsk && <Button type="button" size="sm" variant="ghost" data-screen-assistant-toggle aria-label={`Ask Robots about ${label}`} onClick={() => onAsk(asset.id)}>Assistant</Button>}
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Open ${label}`} onClick={openAsset} disabled={!url}>
                            <ExternalLink className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("common.open") || "Open"}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Download ${label}`} onClick={() => url && handleDownload(url, label)} disabled={!url}>
                            <Download className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("common.download") || "Download"}</TooltipContent>
                      </Tooltip>
                      {agentId && (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => asset.isAttachedToAgent ? onDetach?.(asset.id) : onAttach?.(asset.id)}
                            >
                              {asset.isAttachedToAgent ? <Unlink className="h-4 w-4" /> : <LinkIcon className="h-4 w-4" />}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            {asset.isAttachedToAgent ? (t("assets.detach") || "Detach") : (t("assets.attach") || "Attach")}
                          </TooltipContent>
                        </Tooltip>
                      )}
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive"
                            onClick={() => setDeletingId(asset.id)}
                            aria-label={`Delete ${label}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("common.delete") || "Delete"}</TooltipContent>
                      </Tooltip>
                    </div>
                  </TableCell>
                </DocumentListRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      <AlertDialog open={!!deletingId} onOpenChange={(open) => !open && setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("assets.delete.title") || "Delete Asset"}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("assets.delete.description") || "This action cannot be undone. This will permanently delete the asset from your media library."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel") || "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const asset = assets.find((row) => row.id === deletingId)
                if (asset) handleDelete(asset)
              }}
              className="!bg-destructive hover:!bg-destructive/90 !text-destructive-foreground"
              disabled={isDeleting}
            >
              {isDeleting ? (t("common.deleting") || "Deleting...") : (t("common.delete") || "Delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TooltipProvider>
  )
}
