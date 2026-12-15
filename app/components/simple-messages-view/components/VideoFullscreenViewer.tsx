"use client"

import { displayVideoUrl } from '@/lib/supabase/public-storage-url'
import { legacyStorageOrigin } from '@/lib/supabase/public-origins.cjs'
import React, { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/app/components/ui/dialog'
import { Download, ExternalLink, Copy, Check, ChevronLeft, ChevronRight } from '@/app/components/ui/icons'
import { Button } from '@/app/components/ui/button'
import { useToast } from '@/app/components/ui/use-toast'

function isLegacySignedObject(value: string): boolean {
  const legacy = legacyStorageOrigin()
  if (!legacy) return false
  try {
    const url = new URL(value)
    // Only navigate to the original signed object, never a normalized or rebound URL.
    return url.origin === legacy && !url.username && !url.password &&
      value.slice(0, legacy.length).toLowerCase() === legacy &&
      url.href.slice(legacy.length) === value.slice(legacy.length) &&
      /^\/storage\/v1\/object\/sign\/[^/]+\/.+/.test(url.pathname) && !!url.searchParams.get('token')
  } catch { return false }
}

interface VideoFullscreenViewerProps {
  isOpen: boolean
  onClose: () => void
  videos: Array<{ url?: string; mimeType?: string } | string>
  metadata?: {
    aspectRatio?: string
    resolution?: string
    duration?: number
    generated_at?: string
    [key: string]: unknown
  }
  prompt?: string
}

export const VideoFullscreenViewer: React.FC<VideoFullscreenViewerProps> = ({
  isOpen,
  onClose,
  videos,
  metadata,
  prompt
}) => {
  const [selectedVideoIndex, setSelectedVideoIndex] = useState(0)
  const [copied, setCopied] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const { toast } = useToast()

  // Start each viewing session at the first video, before rendering the reopened dialog.
  const [wasOpen, setWasOpen] = useState(isOpen)
  if (isOpen !== wasOpen) {
    setWasOpen(isOpen)
    if (isOpen) setSelectedVideoIndex(0)
  }

  const currentVideo = videos[selectedVideoIndex]
  const originalUrl = typeof currentVideo === 'string' ? currentVideo : currentVideo?.url || ''
  const videoUrl = displayVideoUrl(originalUrl)

  const mimeType = typeof currentVideo === 'string' 
    ? 'video/mp4' 
    : currentVideo?.mimeType || 'video/mp4'

  const handlePrevious = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (selectedVideoIndex > 0) {
      setSelectedVideoIndex(selectedVideoIndex - 1)
    }
  }

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (selectedVideoIndex < videos.length - 1) {
      setSelectedVideoIndex(selectedVideoIndex + 1)
    }
  }

  const handleCopyUrl = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try {
      await navigator.clipboard.writeText(videoUrl)
      setCopied(true)
      toast({
        title: "Copied to clipboard",
        description: "Video URL has been copied",
      })
      setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      console.error('Failed to copy URL:', err)
      toast({
        title: "Failed to copy",
        description: "Could not copy URL to clipboard",
        variant: "destructive"
      })
    }
  }

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation()
    setIsDownloading(true)
    try {
      const response = await fetch(videoUrl)
      if (!response.ok) throw new Error(`Download failed (${response.status})`)
      const blob = await response.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `video-${selectedVideoIndex + 1}.${blob.type.split('/')[1] || 'mp4'}`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)
      toast({
        title: "Download started",
        description: "Video is being downloaded",
      })
    } catch (err) {
      console.error('Failed to download video:', err)
      toast({
        title: "Download failed",
        description: "Could not download video",
        variant: "destructive"
      })
    } finally {
      setIsDownloading(false)
    }
  }

  useEffect(() => {
    if (!isOpen || videos.length === 0) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft' && selectedVideoIndex > 0) {
        setSelectedVideoIndex(selectedVideoIndex - 1)
      } else if (event.key === 'ArrowRight' && selectedVideoIndex < videos.length - 1) {
        setSelectedVideoIndex(selectedVideoIndex + 1)
      } else if (event.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, selectedVideoIndex, videos.length, onClose])

  if (!videos || videos.length === 0) {
    return null
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-[95vw] max-h-[95vh] w-[95vw] h-[95vh] p-0 gap-0 flex flex-row overflow-hidden sm:rounded-lg">
        {/* Left side: Video display */}
        <div className="flex-1 relative flex items-center justify-center bg-background overflow-hidden">
          {/* Navigation arrows */}
          {videos.length > 1 && (
            <>
              {selectedVideoIndex > 0 && (
                <button
                  onClick={handlePrevious}
                  className="absolute left-4 z-10 p-2 rounded-full font-inter bg-background/80 backdrop-blur-sm border dark:border-white/5 border-black/5 hover:bg-accent transition-colors"
                  aria-label="Previous video"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
              )}
              {selectedVideoIndex < videos.length - 1 && (
                <button
                  onClick={handleNext}
                  className="absolute right-4 z-10 p-2 rounded-full font-inter bg-background/80 backdrop-blur-sm border dark:border-white/5 border-black/5 hover:bg-accent transition-colors"
                  aria-label="Next video"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
              )}
            </>
          )}

          {/* Video counter */}
          {videos.length > 1 && (
            <div className="absolute top-4 left-1/2 transform -translate-x-1/2 z-10 px-3 py-1 rounded-full font-inter bg-background/80 backdrop-blur-sm border dark:border-white/5 border-black/5 text-sm">
              {selectedVideoIndex + 1} / {videos.length}
            </div>
          )}

          {/* Video */}
          <video
            key={selectedVideoIndex}
            src={videoUrl || undefined}
            controls
            autoPlay
            className="max-w-full max-h-full"
            style={{ maxWidth: '100%', maxHeight: '100%' }}
          >
            <source src={videoUrl} type={mimeType} />
            <source src={videoUrl} type="video/mp4" />
            <source src={videoUrl} type="video/webm" />
            Your browser does not support the video tag.
          </video>
        </div>

        {/* Right side: Metadata panel */}
        <div className="w-[400px] border-l dark:border-white/5 border-black/5 bg-card overflow-y-auto flex flex-col">
          <div className="p-6 space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
              <DialogTitle className="text-lg font-semibold">Detalles del Video</DialogTitle>
            </div>

            {/* Action buttons */}
            <div className="flex flex-col gap-2">
              {isLegacySignedObject(originalUrl) ? (
                <>
                  <Button asChild className="w-full" variant="outline">
                    <a href={originalUrl} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()}>
                      <ExternalLink className="h-4 w-4 mr-2" />
                      Open video to save
                    </a>
                  </Button>
                  <p className="text-sm text-muted-foreground">
                    If the video opens in a new tab, use your browser’s save video option.
                  </p>
                </>
              ) : (
                <Button onClick={handleDownload} disabled={isDownloading} className="w-full">
                  <Download className="h-4 w-4 mr-2" />
                  {isDownloading ? 'Downloading...' : 'Download Video'}
                </Button>
              )}
              <Button
                onClick={handleCopyUrl}
                className="w-full"
                variant="outline"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4 mr-2 text-green-600" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 mr-2" />
                    Copy URL
                  </>
                )}
              </Button>
            </div>

            {/* Metadata sections */}
            <div className="space-y-4">
              {/* Prompt */}
              {prompt && (
                <div>
                  <h4 className="text-sm font-semibold mb-2">Prompt</h4>
                  <div className="p-3 bg-muted/30 rounded text-sm">
                    {prompt}
                  </div>
                </div>
              )}

              {/* Video metadata */}
              {metadata && (
                <div>
                  <h4 className="text-sm font-semibold mb-2">Detalles de Generación</h4>
                  <div className="space-y-2">
                    {metadata.aspectRatio && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Aspect Ratio:</span>
                        <span className="font-medium">{metadata.aspectRatio}</span>
                      </div>
                    )}
                    {metadata.resolution && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Resolution:</span>
                        <span className="font-medium">{metadata.resolution}</span>
                      </div>
                    )}
                    {metadata.duration && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Duration:</span>
                        <span className="font-medium">{metadata.duration}s</span>
                      </div>
                    )}
                    {metadata.generated_at && (
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Generado:</span>
                        <span className="font-medium">
                          {new Date(metadata.generated_at).toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Video URL */}
              <div>
                <h4 className="text-sm font-semibold mb-2">URL del Video</h4>
                <div className="p-3 bg-muted/30 rounded text-xs break-all font-mono">
                  {videoUrl}
                </div>
              </div>

              {/* Video info */}
              <div>
                <h4 className="text-sm font-semibold mb-2">Información del Video</h4>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Format:</span>
                    <span className="font-medium">
                      {videoUrl.split('.').pop()?.toUpperCase() || 'Unknown'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Index:</span>
                    <span className="font-medium">
                      {selectedVideoIndex + 1} of {videos.length}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

