import { EmployeeWorkspace } from '../employee-workspace'

export default async function EmployeePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <EmployeeWorkspace key={id} employee={id} />
}