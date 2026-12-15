import {
  AlertDialog, AlertDialogCancel, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle,
} from '@/app/components/ui/alert-dialog'
import { DialogBody, DialogFooter } from '@/app/components/ui/dialog'
import { CanvasAlertDialogContent, CanvasOverlayButton } from './CanvasOverlay'
import { formatTime } from './clock'
import css from './canvas-overlay.module.css'

export function PoseKeyframeDialog({ name, time, replacesKeys, restoreFocus, cancel, choose }: {
  name: string; time: number; replacesKeys: boolean; restoreFocus: () => void; cancel: () => void; choose: (choice: 'keyframe'|'wholeClip') => void
}) {
  return <AlertDialog open onOpenChange={open=>{if(!open)cancel()}}>
    <CanvasAlertDialogContent size="md" onCloseAutoFocus={e=>{e.preventDefault();restoreFocus()}}>
      <DialogBody><AlertDialogHeader>
        <AlertDialogTitle>Add a keyframe?</AlertDialogTitle>
        <AlertDialogDescription>
          For {name}, add a keyframe at {formatTime(time)} to keep the animation before the playhead unchanged and start the new value there.
          {replacesKeys ? ' Applying to the whole clip replaces existing keyframes for the edited properties only.' : ' Or use the new value for the whole clip.'}
        </AlertDialogDescription>
      </AlertDialogHeader></DialogBody>
      <DialogFooter>
        <AlertDialogCancel className={css.action}>Cancel</AlertDialogCancel>
        <CanvasOverlayButton type="button" onClick={()=>choose('wholeClip')}>Apply to whole clip</CanvasOverlayButton>
        <CanvasOverlayButton type="button" data-canvas-primary onClick={()=>choose('keyframe')}>Add keyframe</CanvasOverlayButton>
      </DialogFooter>
    </CanvasAlertDialogContent>
  </AlertDialog>
}