export const AboutView = ({
  brandName = "Barkuva",
  shopName = "",
  brandLogo = "",
  brandIcon = "inventory_2"
}) => {
  const companyName = brandName || "Barkuva";

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Page Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-gutter-md">
        <div className="flex flex-col gap-1">
          <h1 className="font-headline text-headline-lg text-light-on-surface text-balance">
            About {companyName}
          </h1>
          <p className="font-body text-body-md text-light-on-surface-variant text-pretty">
            Company profile, our mission, and support channels whenever you need help.
          </p>
        </div>
        {shopName && shopName !== companyName && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface-variant self-start sm:self-auto">
            <span className="material-symbols-outlined text-[16px] text-light-primary" aria-hidden="true">
              storefront
            </span>
            <span>Active Shop: <strong className="text-light-on-surface">{shopName}</strong></span>
          </span>
        )}
      </section>

      {/* Company Overview & Mission Cards */}
      <section
        aria-label="Company details and mission"
        className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch"
      >
        <article className="lg:col-span-7 p-6 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-4">
          <div className="flex items-center gap-3.5 pb-4 border-b border-light-outline-variant">
            {brandLogo ? (
              <img
                src={brandLogo}
                alt={`${companyName} logo`}
                className="w-12 h-12 rounded-md object-cover border border-light-outline-variant bg-light-surface-container-low shrink-0"
              />
            ) : (
              <span className="w-12 h-12 rounded-md bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]" aria-hidden="true">
                  {brandIcon}
                </span>
              </span>
            )}
            <div className="min-w-0">
              <span className="font-label text-label-sm text-light-primary uppercase tracking-wider">
                Company Name
              </span>
              <h2 className="font-headline text-title-lg text-light-on-surface truncate">
                {companyName}
              </h2>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <h3 className="font-headline text-title-md text-light-on-surface">
              About Us
            </h3>
            <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
              {companyName} is a modern retail catalog, inventory, pricing, and GST billing
              platform built to make everyday shop operations effortless. Whether you run a single
              outlet or manage multiple counters, {companyName} keeps your product SKUs, stock
              levels, and customer invoices organized in one reliable workspace.
            </p>
            <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
              Designed for speed and simplicity, it works both online with live cloud sync and
              offline with automatic synchronization — along with instant receipt printing, HTML
              invoice downloads, and Windows desktop (.exe) support.
            </p>
          </div>
        </article>

        <article className="lg:col-span-5 p-6 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-4 justify-between">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded bg-light-surface-container-low text-light-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  flag
                </span>
              </span>
              <h2 className="font-headline text-title-lg text-light-on-surface">
                Our Mission
              </h2>
            </div>

            <p className="font-body text-body-md text-light-on-surface-variant leading-relaxed">
              Our goal is to empower local businesses and growing retail stores with fast,
              dependable, and easy-to-use billing &amp; inventory tools — without expensive
              hardware lock-ins or complicated training.
            </p>
          </div>

          <ul className="flex flex-col gap-2.5 pt-3 border-t border-light-outline-variant text-body-sm text-light-on-surface">
            <li className="flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] text-light-primary shrink-0 mt-0.5" aria-hidden="true">
                check_circle
              </span>
              <span>Accurate GST-ready retail invoices in seconds</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] text-light-primary shrink-0 mt-0.5" aria-hidden="true">
                check_circle
              </span>
              <span>Real-time stock alerts and transparent margin tracking</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="material-symbols-outlined text-[18px] text-light-primary shrink-0 mt-0.5" aria-hidden="true">
                check_circle
              </span>
              <span>Uninterrupted offline billing with safe auto-sync</span>
            </li>
          </ul>
        </article>
      </section>

      {/* Contact for Help & Support */}
      <section
        aria-label="Contact for help"
        className="p-6 rounded-md bg-light-surface-container-lowest border border-light-outline-variant flex flex-col gap-5"
      >
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-light-outline-variant">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                support_agent
              </span>
            </span>
            <div>
              <h2 className="font-headline text-title-lg text-light-on-surface">
                Contact for Help &amp; Support
              </h2>
              <p className="font-body text-body-sm text-light-on-surface-variant">
                Need assistance with setup, GST configuration, or billing? Reach out to our team.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-light-surface-container-low text-light-on-surface-variant font-label text-label-sm self-start sm:self-auto">
            <span className="w-2 h-2 rounded-full bg-success" aria-hidden="true" />
            <span>Mon – Sat · 9:30 AM – 6:30 PM IST</span>
          </span>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
          <a
            href="tel:+919847000000"
            className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary transition-colors flex items-start gap-3"
          >
            <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0 mt-0.5" aria-hidden="true">
              call
            </span>
            <div className="min-w-0">
              <div className="font-label text-label-sm text-light-on-surface-variant">
                Phone / WhatsApp Support
              </div>
              <div className="font-headline text-title-md text-light-on-surface mt-0.5">
                +91 98470 00000
              </div>
            </div>
          </a>

          <a
            href="mailto:support@barkuva.in"
            className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary transition-colors flex items-start gap-3"
          >
            <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0 mt-0.5" aria-hidden="true">
              mail
            </span>
            <div className="min-w-0">
              <div className="font-label text-label-sm text-light-on-surface-variant">
                Email Support
              </div>
              <div className="font-headline text-title-md text-light-on-surface mt-0.5 truncate">
                support@barkuva.in
              </div>
            </div>
          </a>

          <div className="p-4 rounded bg-light-surface-container-low border border-light-outline-variant flex items-start gap-3">
            <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0 mt-0.5" aria-hidden="true">
              location_on
            </span>
            <div className="min-w-0">
              <div className="font-label text-label-sm text-light-on-surface-variant">
                Headquarters
              </div>
              <div className="font-headline text-title-md text-light-on-surface mt-0.5">
                Kerala, India
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
