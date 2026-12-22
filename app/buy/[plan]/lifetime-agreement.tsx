// Published English agreement, version 1.1. Keep this snapshot in sync with the checkout revision.
function PlanLimits() {
  const limits = [
    ['Active sites at a time', 1, 1],
    ['Team seats', 5, 10],
    ['Social accounts', 3, 6],
    ['Web channel', 1, 1],
    ['Custom agent channels', 1, 3],
    ['Credits per month, months 1–12', 20, 100],
    ['Guaranteed credits from month 13', 0, 0],
  ]
  return (
    <table className="w-full text-xs sm:text-sm">
      <caption className="pb-3 text-left font-semibold">Limits per Lifetime license</caption>
      <thead>
        <tr>
          <th scope="col" className="text-left">Included</th>
          <th scope="col" className="px-2 text-center">Engine</th>
          <th scope="col" className="px-2 text-center">Foundry</th>
        </tr>
      </thead>
      <tbody>
        {limits.map(([label, engine, foundry]) => (
          <tr key={label} className="border-t border-border">
            <th scope="row" className="py-2 pr-2 text-left font-normal">{label}</th>
            <td className="w-1/5 text-center">{engine}</td>
            <td className="w-1/5 text-center">{foundry}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function LifetimeAgreement() {
  return (
    <section lang="en" aria-labelledby="lifetime-heading-en" className="space-y-3 text-sm leading-relaxed [&_a]:underline [&_h2]:text-base [&_h2]:font-semibold [&_h3]:pt-3 [&_h3]:font-semibold">
      <h2 id="lifetime-heading-en">License term and promotional credits</h2>
      <p>Lifetime License Agreement · Version 1.1 · December 19, 2026</p>
      <p><strong>You pay once for access to Makinari for the commercial life of the service.</strong> Promotional credits last 12 months from first activation. From month 13 you keep your plan without a subscription, but credit usage is billed separately.</p>
      <PlanLimits />

      <h3>1. Who is buying and what the purchase covers</h3>
      <p>This agreement is between Uncodie Corp (“we”) and the individual or business purchasing Engine Lifetime or Foundry Lifetime directly through Stripe (“you” or “the holder”). If buying for a business, you confirm you can represent it. The plan and price are those you accept at checkout. The license does not renew or incur recurring fees.</p>
      <p>This version applies from the purchase at which you accept it. It does not change earlier purchases or Credits Monthly subscriptions. It supplements the Makinari <a target="_blank" rel="noopener noreferrer" href="https://www.makinari.com/terms">Terms of Service</a> and <a target="_blank" rel="noopener noreferrer" href="https://www.makinari.com/aup">Acceptable Use Policy</a>. If terms conflict on this license, this agreement controls. Publishing a new version does not itself reduce rights you already acquired.</p>

      <h3>2. What “Lifetime” means</h3>
      <p>You receive a non-exclusive right to use the cloud features offered with your plan at purchase, subject to the limits in the table. You do not acquire the software, code or infrastructure. The term depends on the commercial life of Makinari, not the lifespan of any person or company. No minimum number of years is guaranteed.</p>
      <p>Commercial life ends if we permanently and in good faith discontinue Makinari for all users. Ending Lifetime sales, rebranding, reorganizing plans or changing ownership alone does not end your license. Section 9 explains what happens if the service closes.</p>

      <h3>3. Activation, team and site changes</h3>
      <p>Sign in to Makinari with your purchase email. First activation occurs when you first assign the license to a site under Licenses, not when you pay or receive an invitation. A site is a Makinari workspace you are authorized to manage. You can deactivate the license and assign it to another site you manage without changing the holder.</p>
      <p>You and your team may use the plan for lawful business purposes, including authorized agents, integrations and automations. You may not resell, rent, sublicense or transfer the license without our written consent, or rotate sites to multiply the limits.</p>

      <h3>4. When credits begin and expire</h3>
      <p>We provide <strong>20 promotional credits per month for Engine Lifetime</strong> or <strong>100 per month for Foundry Lifetime</strong> for the first <strong>12 consecutive months from first activation</strong>. Each allowance covers one monthly period. Unused promotional credits expire at the end of that period. They do not roll over, cannot be transferred to another holder and cannot be exchanged for cash.</p>
      <p>Deactivating, reactivating or moving the license does not pause or restart this period or create another allowance. We may extend the promotion but are not obliged to do so. <strong>Using up or losing unused credits does not cancel the license.</strong> Separately purchased credits are subject to their own terms, not this promotional period.</p>

      <h3>5. What costs extra</h3>
      <p>With no balance, you can still use plan features that do not consume credits without having to purchase a subscription. For other features, even if you run out in the first year, you can buy credits or configure a compatible external provider where supported. That provider may bill you directly.</p>
      <p>The one-time price does not cover unlimited AI, messaging, storage or processing. Credit prices, credits per operation and payment fees may change for future transactions. We will tell you about changes before applying them. This license does not itself authorize automatic purchases or top-ups.</p>

      <h3>6. Product changes and external services</h3>
      <p>We may update or replace features for technical, commercial, legal or security reasons while preserving the agreed limits and substantially equivalent core functionality. We will give reasonable advance notice of material changes affecting you unless urgent circumstances or legal restrictions prevent this.</p>
      <p>Separately sold new products, premium modules, capacity upgrades, professional services and priority support are not automatically included. Integrations depend on third parties and may change. We do not guarantee continued access to a particular provider, accurate AI output, sales or revenue. Review the results and the actions you authorize your agents to take.</p>

      <h3>7. Suspension and termination for breach</h3>
      <p>We may restrict access proportionately for fraud, unlawful use, serious abuse, actual nonpayment or material breach. We will explain why and allow a reasonable time to correct the issue where possible. If the law or a serious risk requires immediate action, we may suspend first and notify you as soon as lawful and safe.</p>
      <p>We will restore access when the issue is resolved. We may terminate the license for a material breach that remains unresolved after that period or cannot be corrected. A complaint or payment dispute alone does not cancel your license. You can request review using the contact in section 10.</p>

      <h3>8. Refunds and purchase issues</h3>
      <p>If you cannot activate the license, receive the wrong plan or find a duplicate charge, contact us with your purchase reference so we can correct it. You can request a refund the same way. The refund terms offered at purchase and any legal rights of withdrawal, warranty, repair and refund apply.</p>
      <p>Deactivating a site is not a refund request. A full refund of the license price to reverse a purchase ends the access granted by that purchase.</p>

      <h3>9. If ownership changes or Makinari closes</h3>
      <p>We may assign this agreement to a successor that assumes its obligations, subject to law. If we permanently discontinue the service, we will email you reasonable advance notice with the shutdown date and instructions to export your data before that date. If legal obligations or technical impossibility prevent advance notice or export, we will inform you as soon as possible.</p>
      <p>Access ends at shutdown. If we cannot deliver what you purchased, including the remaining promotional period, you retain any applicable rights to remedies or refunds. Shutdown does not convert promotional credits into cash.</p>

      <h3>10. Liability, governing law and contact</h3>
      <p>For this license, the following replaces the general exclusion of damages in section 8 of the Terms of Service: if you buy for business or professional purposes, our total liability for the license is limited to the amount paid for it, to the extent permitted by law. This cap does not apply to consumers, fraud, intentional misconduct, gross negligence or liabilities that cannot legally be limited.</p>
      <p>Delaware law and courts in the United States apply under section 7 of the Terms of Service, without displacing mandatory rules or your legally protected right to use other courts. Nothing in this agreement limits rights you cannot waive.</p>
      <p>For questions, complaints or license requests, email <a href="mailto:contact@makinari.com">contact@makinari.com</a>. Include your purchase email and reference, but no card details.</p>
    </section>
  )
}
