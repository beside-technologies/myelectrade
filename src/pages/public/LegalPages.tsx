import React from 'react';

const LegalShell: React.FC<{ title: string; subtitle: string; children: React.ReactNode }> = ({
  title,
  subtitle,
  children,
}) => (
  <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
    <div className="border-b border-line pb-6">
      <div className="font-mono-tabular text-xs font-bold uppercase tracking-wider text-accent">
        MyElectrade Governance &amp; Policy
      </div>
      <h1 className="mt-2 text-2xl font-bold text-ink sm:text-3xl">{title}</h1>
      <p className="mt-2 text-sm text-ink-muted">{subtitle}</p>
    </div>
    <div className="mt-8 space-y-6 text-sm leading-relaxed text-ink-muted">{children}</div>
  </div>
);

export const WarrantyPolicyPage: React.FC = () => (
  <LegalShell
    title="Untampered Hardware Warranty Policy"
    subtitle="Commercially bounded post-dispatch coverage for verified MyElectrade wholesale electronics."
  >
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">1. Standard Coverage Windows by Grade</h2>
      <p>
        Coverage begins on the original Lagos Central Hub dispatch date recorded on the dealer IMEI
        manifest: Grade A+ (90 days), Grade A (60 days), Grade B (30 days), and Brand New Sealed
        (OEM warranty plus DOA intake verification). Grade D (As-Is / Parts-Only Clearance) units
        are explicitly sold without warranty.
      </p>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">2. Five Mandatory Approval Criteria</h2>
      <ol className="list-decimal space-y-1.5 pl-5">
        <li>The claim is opened inside the unit's active warranty window.</li>
        <li>The MyElectrade holographic screw seal (MET-SEAL) remains completely intact and untampered.</li>
        <li>The device shows zero physical impact damage, cracked glass, bent frame, or triggered liquid contact indicators.</li>
        <li>The returned IMEI or serial number matches the original dealer dispatch manifest.</li>
        <li>Activation Lock (Find My iPhone, iCloud, Google FRP, or MDM) is completely disabled prior to inspection.</li>
      </ol>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">3. Inherited Swap Window Rule</h2>
      <p>
        Where a claim is resolved by hardware swap, the replacement unit inherits the original
        unit's warranty expiration date (with a minimum 14-day swap assurance if fewer than 14 days
        remained on the original window).
      </p>
    </section>
  </LegalShell>
);

export const TermsPage: React.FC = () => (
  <LegalShell
    title="Wholesale Trade Terms"
    subtitle="Operating terms governing direct wholesale orders, stock holds, settlement, and transit risk."
  >
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">1. Pure Electronics Distributor</h2>
      <p>
        MyElectrade operates exclusively as a direct wholesale consumer electronics distributor.
        MyElectrade does not operate customer withdrawable e-money wallets or consumer lending.
        Overpayments and approved credit resolutions are returned to the originating bank account
        or applied via single-merchant closed-loop store credit notes.
      </p>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">2. Pro-Forma Invoices vs. 60-Minute Order Holds</h2>
      <p>
        Pro-Forma Invoices remain valid for reference for 6 hours and do not reserve inventory.
        Formal checkout places a 60-minute soft stock hold subject to account open-order limits and
        price-change confirmation. Three expired unpaid holds within 7 days suspends soft-hold priority.
      </p>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">3. Delivery Risk &amp; Unboxing Evidence</h2>
      <p>
        Every order explicitly records buyer selection across Lagos Hub PIN-verified pickup, Lagos
        bonded delivery, interstate buyer-risk cargo, or insured interstate cargo. Interstate
        transit discrepancy claims require a continuous unedited unboxing video showing the sealed
        carton and shipping label prior to opening.
      </p>
    </section>
  </LegalShell>
);

export const PrivacyPage: React.FC = () => (
  <LegalShell
    title="Privacy & Statutory Tax Retention Notice (NDPA 2023)"
    subtitle="How MyElectrade protects dealer records while satisfying Nigerian statutory tax law."
  >
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">1. Data Minimization &amp; Private Storage</h2>
      <p>
        Business verification certificates, bank transfer receipts, pickup representative IDs, and
        warranty evidence are stored privately behind time-limited access links with strict
        isolation between buyer accounts.
      </p>
    </section>
    <section className="space-y-2">
      <h2 className="text-base font-bold text-ink">2. NDPA 2023 Deletion vs. 6-Year NTAA Retention</h2>
      <p>
        Verified account holders may request account closure and anonymization of non-statutory
        profile fields under the Nigeria Data Protection Act 2023. Issued sequential VAT invoices,
        fiscal credit notes, and settlement records are retained immutably for 6 years as mandated
        by the Nigeria Tax Act 2025.
      </p>
    </section>
  </LegalShell>
);
