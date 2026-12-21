import Brand from "./Brand";

export function MissingConfiguration() {
  return <div className="fd-product">
    <header className="fd-topbar"><Brand /></header>
    <main className="fd-auth">
      <h1>Workspace unavailable.</h1>
      <p role="alert">Sign-in has not been configured for this deployment.</p>
    </main>
  </div>;
}
