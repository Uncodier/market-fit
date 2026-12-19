import { changeLicense } from '../license-mutation'

export function POST(request: Request) { return changeLicense(request, 'deactivate') }