import { ArrowDown, ArrowRight, Boxes, GitBranch, Network, Repeat } from "lucide-react";
import { Link } from "react-router-dom";
import Brand from "../components/Brand";
import { useAuthContext } from "../contexts/AuthContext/AuthContext";

const pillars = [
  { label: "Design", copy: "Give structure to complex ideas. Map the components, decisions and relationships that make a system work." },
  { label: "Reason", copy: "Put ideas side by side and trace what changes. AI assistance is part of the direction for this workspace." },
  { label: "Collaborate", copy: "Share a diagram with your team and refine it together. Give collaborators edit or view access." },
];
const domains = [
  { icon: Boxes, label: "Software architecture", copy: "Services, infrastructure and dependencies." },
  { icon: GitBranch, label: "Business processes", copy: "Decisions, approvals and responsibilities." },
  { icon: Repeat, label: "Workflow design", copy: "Tasks, automation logic and orchestration." },
  { icon: Network, label: "Data and information flows", copy: "How information moves and transforms." },
];

function ProductPreview() {
  return <figure className="fd-preview" aria-label="Example diagram of an order approval and fulfilment workflow">
    <figcaption><span>FlowDraw <span aria-hidden="true">/</span> Order fulfilment workflow</span><span>Example diagram</span></figcaption>
    <div className="fd-preview-body">
      <aside>
        <strong>Order fulfilment</strong>
        <p>Review an order before processing it. Route exceptions to a separate review step.</p>
        <span>Process model</span>
      </aside>
      <svg viewBox="0 0 540 270" role="img" aria-label="Approved orders proceed to fulfilment. Other orders go to review.">
        <defs>
          <pattern id="grid" width="15" height="15" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="0.8" fill="var(--line)" /></pattern>
          <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0l8 4-8 4" fill="var(--muted)" /></marker>
        </defs>
        <path d="M0 0h540v270H0z" fill="url(#grid)" />
        <g fill="none" stroke="var(--muted)" markerEnd="url(#arrow)">
          <path d="M270 59v20" /><path d="M208 113h-78v53" /><path d="M332 113h78v53" />
          <path d="M130 200v31h78" />
        </g>
        <g fill="var(--surface)" stroke="var(--muted)">
          <rect x="208" y="25" width="124" height="34" rx="17" />
          <path d="m270 79 62 34-62 34-62-34z" />
          <rect x="69" y="166" width="122" height="34" rx="4" />
          <rect x="349" y="166" width="122" height="34" rx="4" />
          <rect x="208" y="214" width="124" height="34" rx="17" />
        </g>
        <g textAnchor="middle" fill="var(--ink)" fontSize="12">
          <text x="270" y="46">Order received</text><text x="270" y="117">Approved?</text>
          <text x="163" y="104" fill="var(--muted)">Yes</text><text x="380" y="104" fill="var(--muted)">No</text>
          <text x="130" y="187">Process order</text><text x="410" y="187">Request review</text>
          <text x="270" y="235">Fulfil order</text>
        </g>
      </svg>
    </div>
  </figure>;
}

export default function Home() {
  const { user } = useAuthContext();
  const workspace = user ? "/dashboard" : "/auth?mode=signup";
  return <div className="fd-product">
    <header className="fd-topbar">
      <Brand />
      <nav aria-label="Product navigation" className="fd-marketing-nav"><a href="#product">Product</a><a href="#use-cases">Use cases</a></nav>
      <div className="fd-actions">
        {!user && <Link to="/auth">Sign in</Link>}
        <Link className="fd-button fd-primary" to={workspace}>{user ? "Open workspace" : "Get started"}</Link>
      </div>
    </header>
    <main className="fd-marketing">
      <section className="fd-hero">
        <p className="fd-kicker">The intelligent visual workspace</p>
        <h1>Think in Systems.<br />Design with Intelligence.</h1>
        <p className="fd-hero-copy">Design systems, map workflows and turn complex ideas into structured visual models — together, with AI.</p>
        <p className="fd-vision">Visual design and collaboration are available today. AI assistance is in development.</p>
        <div className="fd-actions fd-center">
          <Link className="fd-button fd-primary" to={workspace}>{user ? "Open workspace" : "Start designing"} <ArrowRight size={15} /></Link>
          <a className="fd-button" href="#product">Explore product <ArrowDown size={15} /></a>
        </div>
      </section>
      <section id="product" aria-label="Product preview"><ProductPreview /></section>
      <section className="fd-landing-section">
        <h2>From ideas to structured understanding.</h2>
        <div className="fd-pillar-grid">{pillars.map(({label, copy}) => <article key={label} className="fd-card">
          <h3>{label}</h3><p>{copy}</p>
        </article>)}</div>
      </section>
      <section id="use-cases" className="fd-landing-section">
        <h2>One canvas. Many domains.</h2>
        <p>A flexible workspace that adapts to what you're designing.</p>
        <div className="fd-domain-grid">{domains.map(({icon: Icon, label, copy}) => <article key={label} className="fd-card fd-domain">
          <Icon size={19} aria-hidden="true" /><div><h3>{label}</h3><p>{copy}</p></div>
        </article>)}</div>
      </section>
      <section className="fd-cta">
        <h2>Make complex ideas clear.</h2><p>Your next design starts with a blank canvas.</p>
        <Link className="fd-button" to={workspace}>Open workspace <ArrowRight size={15} /></Link>
      </section>
      <footer className="fd-footer"><div><Brand /><p>An intelligent visual design workspace.</p><p>Designed and developed by Mayur Shastri.</p></div>
        <a href="https://github.com/mayur-shastri/flowdraw-monorepo">GitHub ↗</a></footer>
    </main>
  </div>;
}
