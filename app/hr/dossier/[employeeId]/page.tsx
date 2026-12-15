import { PrivateDossier } from '../private-dossier'
export default async function EmployeeDossierPage({ params }: { params: Promise<{ employeeId: string }> }) {
  return <PrivateDossier employee={(await params).employeeId} />
}
