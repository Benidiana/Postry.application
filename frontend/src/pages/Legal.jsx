import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import SiteHeader from "@/components/marketing/SiteChrome";
import "@/landing.css";

export const LEGAL_EMAIL = "Info.tualainfinity@yahoo.com";

const NAV = [
  { id: "impressum", label: "Impressum" },
  { id: "privacy", label: "Privacy Policy" },
  { id: "terms", label: "Terms of Use" },
];

function MailLink() {
  return <a href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</a>;
}

export default function Legal({ focus = "" }) {
  const { hash, pathname } = useLocation();
  const target = (hash || "").replace(/^#/, "") || focus;

  useEffect(() => {
    if (!target) {
      window.scrollTo(0, 0);
      return;
    }
    const el = document.getElementById(target);
    if (el) el.scrollIntoView({ block: "start" });
  }, [target, pathname]);

  return (
    <div className="pl">
      <SiteHeader />
      <main className="pl-wrap pl-legal" data-testid="legal-page">
        <p className="pl-kicker">Postry</p>
        <h1 className="pl-h2">Legal</h1>
        <p className="pl-products-blurb">
          Impressum, privacy policy, and terms of use for Postry, the social scheduling and publishing workspace operated by Tuala Infinity.
        </p>
        <p className="pl-legal-updated">Last updated December 2026</p>
        <nav className="pl-legal-nav" aria-label="Legal sections">
          {NAV.map((item) => (
            <Link
              key={item.id}
              to={`/legal#${item.id}`}
              aria-current={target === item.id ? "page" : undefined}
              data-testid={`legal-nav-${item.id}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="pl-legal-body">
          <section id="impressum" className="pl-legal-section" data-testid="legal-impressum" aria-labelledby="impressum-title">
            <h2 id="impressum-title">Impressum</h2>

            <div className="pl-legal-block">
              <h3>Service provider</h3>
              <address data-testid="legal-address">
                Tuala Infinity<br />
                Sparrstraße 7<br />
                13353 Berlin<br />
                Germany
              </address>
              <p>
                Postry (<a href="https://postry.onrender.com">postry.onrender.com</a>) is a social media scheduling, automation, and publishing platform operated by Tuala Infinity.
              </p>
              <p>Email: <MailLink /></p>
            </div>

            <div className="pl-legal-block">
              <h3>Responsible for content</h3>
              <p>Responsible for journalistic and editorial content under MStV § 18 Abs. 2: Tuala Infinity.</p>
            </div>

            <div className="pl-legal-block">
              <h3>EU dispute resolution</h3>
              <p>
                The European Commission provides a platform for online dispute resolution (ODR):{" "}
                <a href="https://ec.europa.eu/consumers/odr/" target="_blank" rel="noreferrer">https://ec.europa.eu/consumers/odr/</a>.
                We are not obliged and not willing to participate in dispute resolution proceedings before a consumer arbitration board.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Liability for content and links</h3>
              <p>
                As a service provider we are responsible for our own content on these pages under general laws. We are not obliged to monitor transmitted or stored third-party information. Obligations to remove or block use of information under general laws remain unaffected. Liability in this regard is only possible from the time of knowledge of a specific infringement; upon notification we will remove such content promptly. Our offer contains links to external websites of third parties over whose content we have no influence. The respective provider is always responsible for the content of linked pages.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Copyright</h3>
              <p>
                Content and works created by the site operators on these pages are subject to German copyright law. Reproduction, editing, distribution, and any kind of use beyond the limits of copyright require written consent of the respective author or creator. Downloads and copies of this site are only permitted for private, non-commercial use.
              </p>
            </div>
          </section>

          <section id="privacy" className="pl-legal-section" data-testid="legal-privacy" aria-labelledby="privacy-title">
            <h2 id="privacy-title">Privacy Policy</h2>

            <div className="pl-legal-block">
              <h3>Who we are</h3>
              <p>
                Postry is operated by Tuala Infinity, Sparrstraße 7, 13353 Berlin, Germany. This policy describes how Postry at postry.onrender.com handles personal data. Contact: <MailLink />.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Data we collect</h3>
              <p>Depending on how you use Postry, we process:</p>
              <ul className="pl-legal-list">
                <li>Account details from Clerk authentication: your name and email.</li>
                <li>Workspace and onboarding preferences you save.</li>
                <li>Connected social accounts you explicitly link: OAuth tokens and channel profiles for X, LinkedIn, Threads, Facebook, YouTube, TikTok, Bluesky, Instagram, and Mastodon.</li>
                <li>Posts, drafts, and media you upload, write, or schedule.</li>
                <li>Subscription and payment references from Stripe. Card details are collected and stored by Stripe, not by Postry.</li>
                <li>Basic technical logs needed to run the service, such as request time, browser type, and error records.</li>
                <li>Text you send to writing and assistant features, so those features can return a draft.</li>
              </ul>
            </div>

            <div className="pl-legal-block">
              <h3>How we use data</h3>
              <p>
                We use this information to operate Postry, publish and schedule posts to accounts you explicitly connect, process subscriptions via Stripe, send transactional emails, prevent abuse, and improve the product. We do not sell personal data. We do not use your private drafts to train a model of our own.
              </p>
              <p>
                Hosting (Render), authentication (Clerk), payment (Stripe), the AI providers used to generate drafts, and the social platforms you connect process data under their own terms, only as needed to provide those parts of the service.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Retention and rights</h3>
              <p>
                You may request access, correction, or deletion of your account data by emailing <MailLink />. You can disconnect a social account at any time from Channels. Disconnecting stops new publishing to that account and removes the stored connection from Postry. Some records, including completed payments, may be kept where the law requires it.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Contact</h3>
              <p>Questions about privacy: <MailLink />.</p>
            </div>
          </section>

          <section id="terms" className="pl-legal-section" data-testid="legal-terms" aria-labelledby="terms-title">
            <h2 id="terms-title">Terms of Use</h2>

            <div className="pl-legal-block">
              <h3>The service</h3>
              <p>
                Postry provides tools to draft, schedule, automate, and publish social media content across connected platforms. Features may change as we improve the product. The service is operated by Tuala Infinity, Sparrstraße 7, 13353 Berlin, Germany.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Accounts and connected channels</h3>
              <p>
                You are responsible for your account credentials, the social accounts you connect, and the content you publish. You must comply with applicable laws and with the rules of each platform you connect, including X, LinkedIn, Threads, Facebook, YouTube, TikTok, Bluesky, Instagram, and Mastodon. You can disconnect a channel at any time.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Payments and subscriptions</h3>
              <p>
                Subscription and trial payments, including the $1 / 8-day introductory trial on Starter and Pro, are processed by Stripe. Plan prices are listed on the Pricing page and again at checkout. Postry is operated as a German Kleingewerbe under § 19 UStG (Kleinunternehmerregelung). No VAT is charged on listed prices. You can manage or cancel a subscription in the Stripe billing portal from Billing.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Acceptable use</h3>
              <p>
                Do not publish illegal, deceptive, spammy, or infringing content. Do not scrape the service abusively, or attempt to disrupt its security. We may suspend accounts that violate these terms.
              </p>
            </div>

            <div className="pl-legal-block">
              <h3>Contact</h3>
              <p>Questions about these terms: <MailLink />.</p>
            </div>
          </section>
        </div>

        <p className="pl-legal-copy">© 2026 Postry · Tuala Infinity</p>
        <p className="pl-legal-back">
          <a href="/welcome.html">Back to Postry</a>
        </p>
      </main>
    </div>
  );
}
