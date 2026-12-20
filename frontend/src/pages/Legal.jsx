import { Link } from "react-router-dom";
import SiteHeader from "@/components/marketing/SiteChrome";
import "@/landing.css";

const PAGES = {
  privacy: {
    title: "Privacy",
    lead: "What Postry collects, and what we do with it.",
    sections: [
      {
        h: "Account data",
        p: "When you sign up we store your name, email, and workspace settings so you can sign back in and keep your drafts.",
      },
      {
        h: "Content you write",
        p: "Drafts, schedules, and brand voice notes stay in your workspace. We use them to run the product for you, not to sell advertising profiles.",
      },
      {
        h: "Connected channels",
        p: "If you connect a network, we store the tokens needed to publish and read what that connection allows. You can disconnect a channel at any time on Channels.",
      },
      {
        h: "AI requests",
        p: "When you use AI writing, the text you send is processed to return a draft. We do not use your private drafts to train a public model.",
      },
      {
        h: "Contact",
        p: "Questions about privacy: sign in and use the email on your account, or open Settings and contact support from the workspace.",
      },
    ],
  },
  terms: {
    title: "Terms",
    lead: "The short version of how Postry works as a paid product.",
    sections: [
      {
        h: "The service",
        p: "Postry is a social workspace for writing, planning, and publishing. Features depend on your plan and on the networks you connect.",
      },
      {
        h: "Trials and billing",
        p: "Starter and Pro can start with a $1 trial. We remind you before it ends. Cancel anytime from Billing. After the trial, the listed monthly or yearly price applies.",
      },
      {
        h: "Your content",
        p: "You own the posts and drafts you create. You are responsible for what you publish on connected networks.",
      },
      {
        h: "Acceptable use",
        p: "Do not use Postry to spam, harass, or break the rules of the networks you post to. We may suspend accounts that abuse the product or the AI limits.",
      },
      {
        h: "Changes",
        p: "We may update these terms as the product changes. Continued use after a notice means you accept the update.",
      },
    ],
  },
};

export default function Legal({ kind }) {
  const page = PAGES[kind] || PAGES.privacy;
  return (
    <div className="pl">
      <SiteHeader />
      <main className="pl-wrap pl-legal">
        <p className="pl-kicker">Postry</p>
        <h1 className="pl-h2">{page.title}</h1>
        <p className="pl-products-blurb">{page.lead}</p>
        <div className="pl-legal-body">
          {page.sections.map((s) => (
            <section key={s.h}>
              <h2>{s.h}</h2>
              <p>{s.p}</p>
            </section>
          ))}
        </div>
        <p className="pl-legal-back">
          <a href="/welcome.html">Back to Postry</a>
        </p>
      </main>
    </div>
  );
}
