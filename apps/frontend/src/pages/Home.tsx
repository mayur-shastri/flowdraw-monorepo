import { ArrowDown, ArrowRight, Boxes, GitBranch, Network, Repeat } from "lucide-react";
import { Link } from "react-router-dom";
import { useState } from "react";
import Brand from "../components/Brand";
import { useAuthContext } from "../contexts/AuthContext/AuthContext";
import diagramUrl from "../fixtures/multiplayer.svg?url";
import fixtureUrl from "../fixtures/multiplayer.json?url";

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
  const [zoomed, setZoomed] = useState(false);
  return <figure className="fd-preview">
    <figcaption>
      <span><strong>Multiplayer Game Infrastructure</strong><span className="fd-preview-attribution">Designed in FlowDraw</span></span>
      <a href={diagramUrl} target="_blank" rel="noreferrer">Open full size ↗</a>
    </figcaption>
    <div className="fd-preview-controls">
      <button className="fd-button" type="button" aria-pressed={zoomed} aria-controls="architecture-preview"
        onClick={() => setZoomed(value => !value)}>{zoomed ? "Fit diagram" : "Zoom diagram"}</button>
      {zoomed && <span>Scroll horizontally to explore.</span>}
    </div>
    <div className={`fd-preview-viewport${zoomed ? " fd-preview-zoomed" : ""}`} id="architecture-preview"
      tabIndex={zoomed ? 0 : undefined} role="region" aria-label="Multiplayer infrastructure diagram">
      <img src={diagramUrl} width={1128} height={767}
        alt="Real-time multiplayer game architecture across three AWS regions. Cognito authenticates players and the matchmaker allocates an Agones server. Global Accelerator maps the assigned UDP listener port to that exact node and game server port. Kafka distributes match events, and OpenTelemetry feeds the monitoring stack." />
    </div>
    <div className="fd-preview-footer">
      <a href={fixtureUrl} download="multiplayer-game-infrastructure.json">Download editable FlowDraw diagram</a>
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
