import { AuthCard, FormMessage } from "@smart-bet/ui";
import { getTranslations } from "next-intl/server";
import { checkAdmin } from "../../features/access/admin-gate.ts";
import { EndSession } from "../../features/access/end-session.tsx";
import { SignInForm } from "../../features/access/sign-in-form.tsx";

// Outside the admin check: the one page a visitor without an admin session can open. A refusal
// in the URL is only a hint: the session is ended only when the API itself refuses it, so a
// crafted link cannot sign an admin out.
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { notice } = await searchParams;
  const refused = notice === "refused" && (await checkAdmin()).kind === "refused";
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("signIn.title")}>
      {refused && (
        <div className="mb-4 flex flex-col gap-2">
          <FormMessage tone="error">{t("notices.refused")}</FormMessage>
          <EndSession key={crypto.randomUUID()} />
        </div>
      )}
      {notice === "unavailable" && (
        <div className="mb-4">
          <FormMessage tone="error">{t("notices.unavailable")}</FormMessage>
        </div>
      )}
      <SignInForm />
    </AuthCard>
  );
}
