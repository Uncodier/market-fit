import { Button } from "@/app/components/ui/button";
import { X } from "@/app/components/ui/icons";
import { PosCartShape } from "./PosCartShape";
export { PosOrderLinesSkeleton } from "./PosCartShape";

export function PosCartPanelSkeleton({
  isMobile,
  closeCart,
}: {
  isMobile?: boolean;
  closeCart?: () => void;
}) {
  return <PosCartShape close={isMobile && closeCart && (
    <Button variant="ghost" size="icon" onClick={closeCart} aria-label="Close cart" className="md:hidden shrink-0">
      <X className="h-5 w-5" />
    </Button>
  )} />;
}
