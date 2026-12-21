import { Link } from "react-router-dom";

export default function Brand({ to = "/", label = "FlowDraw home" }: { to?: string; label?: string }) {
  return <Link className="fd-brand" to={to} aria-label={label}>
    <svg width="25" height="25" viewBox="0 0 25 25" fill="none" aria-hidden="true">
      <rect width="25" height="25" rx="5" fill="var(--action)" />
      <path d="M7 17v-7h4m-4 7h7v-3m-3-4h7v7m-7-7V7h7v3" stroke="var(--on-action)" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
    FlowDraw
  </Link>;
}
