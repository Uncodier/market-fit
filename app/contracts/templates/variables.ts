export const variableGroups={
  Lead:['lead.name','lead.email','lead.phone','lead.position'],
  Company:['company.name'],
  Employee:['employee.name','employee.title','employee.department'],
  Deal:['deal.name'],
  Quotation:['quotation.items','quotation.total'],
  Subscription:['subscription.name','subscription.amount'],
  Contract:['contract.start_date','contract.end_date'],
}

export function fillVariables(body:string,values:Record<string,string>) {
  return body.replace(/\{\{[^{}\n]{1,120}\}\}/g,token=>values[token]?.trim() || token)
}