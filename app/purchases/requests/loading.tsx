import { RoutePending } from '@/app/workspace-preview/preview-handoff'
import { ProcurementListLoading } from '../procurement/ui/list-loading'
export default function Loading() { return <RoutePending screen="purchaseRequests"><ProcurementListLoading columns={6} minWidth="min-w-[900px]" /></RoutePending> }
