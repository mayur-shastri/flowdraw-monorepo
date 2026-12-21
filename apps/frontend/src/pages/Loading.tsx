import Brand from "../components/Brand";

export default function Loading() {
  return <div className="fd-product fd-loading">
    <Brand />
    <p role="status">Loading your workspace…</p>
  </div>;
}
