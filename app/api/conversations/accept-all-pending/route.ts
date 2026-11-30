import { moderatePending } from '../bulk-moderation'

export function POST(request: Request) {
  return moderatePending(request, 'accept')
}