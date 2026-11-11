import { cookies, headers } from "next/headers";
import AccountGate from "./account-gate";
import { Landing } from "./landing/landing";
import { shouldShowLanding } from "./landing/landing-route";

/* "/" decide no servidor, antes de qualquer HTML: visitante sem sessão vê a landing; quem está logado (marcador de
   sessão), o app desktop e qualquer "/?…" caem direto no portão de conta/workspace, sem piscar a landing. */
export default async function Page({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const [cookieStore, headerStore, params] = await Promise.all([cookies(), headers(), searchParams]);
  const cookieHeader = cookieStore.getAll().map(({ name, value }) => `${name}=${value}`).join("; ");
  if (shouldShowLanding({ cookieHeader, userAgent: headerStore.get("user-agent"), searchParams: params })) return <Landing />;
  return <AccountGate />;
}
