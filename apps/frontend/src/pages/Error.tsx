import { Link } from "react-router-dom";
import Brand from "../components/Brand";

export default function ErrorPage({ errorCode = 500, errorMessage = "Something went wrong." }: {
  errorCode?: number; errorMessage?: string;
}) {
  return <div className="fd-product">
    <header className="fd-topbar"><Brand /></header>
    <main className="fd-auth">
      <p className="fd-kicker">{errorCode}</p>
      <h1>{errorMessage}</h1>
      <Link className="fd-button" to="/">Back to home</Link>
    </main>
  </div>;
}
